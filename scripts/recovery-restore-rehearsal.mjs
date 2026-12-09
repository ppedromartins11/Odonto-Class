/** Local-only disposable recovery rehearsal. Default mode prints a plan, never starts resources. */
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, writeFile, realpath, stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPLIED_VERSIONS, EXPECTED_COUNT, EXPECTED_MAX, EXPECTED_SERVER } from './recovery/production-baseline.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LABEL = 'odonto.recovery.rehearsal';
// Candidate images available locally; bootstrap-only must establish managed-schema compatibility.
const IMAGES = {
  database: 'public.ecr.aws/supabase/postgres:17.11.0.004',
  auth: 'supabase/gotrue:v2.199.0',
  storage: 'supabase/storage-api:v1.98.7',
};
const BASELINE_TRIGGERS = {
  on_auth_user_created: 'CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user()',
  on_auth_user_email_updated: 'CREATE TRIGGER on_auth_user_email_updated AFTER UPDATE OF email ON auth.users FOR EACH ROW EXECUTE FUNCTION public.sync_auth_user_email()',
};
const KEYS = ['publicTables', 'functions', 'triggers', 'policies', 'tableGrants', 'constraints', 'indexes', 'sequences', 'authUserColumns', 'authIdentityColumns', 'managedSecurity'];
const AUTH_JSON_POLICY = {
  users: { raw_user_meta_data: [], raw_app_meta_data: ['provider', 'providers'] },
  identities: { identity_data: ['sub', 'email', 'phone', 'provider_id', 'email_verified', 'phone_verified'] },
};
function fail(code) { throw new Error(code); }
function sanitizedError(error) { return /^[A-Z0-9_]+$/.test(error.message) || /^(LOCAL_DOCKER_EXIT_[0-9]+|RESTORE_SQL_EXIT_[0-9]+)_DIAGNOSTIC_SHA256_[a-f0-9]{64}$/.test(error.message) ? error.message : error instanceof SyntaxError ? 'LOCAL_QUERY_RESPONSE_NOT_JSON' : 'RESTORE_REHEARSAL_FAILED'; }
function digest(value) { return createHash('sha256').update(value).digest('hex'); }
// Only allow machine-readable error codes and numeric line references. Never return error text, DETAIL, CONTEXT, SQL or identifiers.
export function classifyRestoreDiagnostic(bytes) {
  const match = /(?:^|\n)psql:<stdin>:(\d{1,12}):\s+(?:ERROR|FATAL|PANIC):\s+([0-9A-Z]{5}):/.exec(bytes.toString('utf8'));
  return match ? { sqlstate: match[2], inputLine: Number(match[1]) } : { sqlstate: 'UNKNOWN', inputLine: null };
}
function environment() {
  const allow = ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT', 'USERPROFILE', 'HOME', 'TEMP', 'TMP', 'APPDATA', 'LOCALAPPDATA', 'DOCKER_CONFIG'];
  return Object.fromEntries(allow.filter((key) => process.env[key]).map((key) => [key, process.env[key]]));
}
function startDocker(args, input = null, { discardOutput = false } = {}) {
  const child = spawn('docker', args, { shell: false, windowsHide: true, env: environment(), stdio: ['pipe', 'pipe', 'pipe'] });
  const stdout = [], stderr = [];
  child.stdout.on('data', (b) => { if (!discardOutput) stdout.push(b); });
  child.stderr.on('data', (b) => stderr.push(b));
  const done = new Promise((resolve, reject) => {
    child.on('error', () => reject(new Error('DOCKER_UNAVAILABLE')));
    child.on('close', (code) => code === 0 ? resolve(Buffer.concat(stdout).toString('utf8')) : reject(new Error(`LOCAL_DOCKER_EXIT_${code}_DIAGNOSTIC_SHA256_${digest(Buffer.concat(stderr))}`)));
  });
  if (input && typeof input.pipe === 'function') input.on('error', () => child.stdin.destroy()).pipe(child.stdin);
  else child.stdin.end(input ?? undefined);
  child.stdin.on('error', () => {});
  // Attach a rejection handler immediately, including for the long-running local database.
  done.catch(() => {});
  return { child, done };
}
function docker(args, input = null) { return startDocker(args, input).done; }
async function json(file) { return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')); }
async function shaFile(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
function identifier(value) {
  if (typeof value !== 'string' || value.includes('\0')) fail('INVALID_CATALOG_IDENTIFIER');
  return `"${value.replaceAll('"', '""')}"`;
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  return value;
}
function same(a, b) { return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b)); }
 
// Catalog-only diagnostic: never return function bodies, ACL text, arguments, or row data.
export function functionCatalogDiff(expected, observed) {
  const key = (f) => JSON.stringify([f.name, f.args]);
  const left = new Map(expected.map((f) => [key(f), f]));
  const right = new Map(observed.map((f) => [key(f), f]));
  const entries = [];
  const safeName = (f) => /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(f.name) ? f.name : 'REDACTED';
  for (const [id, source] of left) {
    const local = right.get(id);
    const fields = local ? ['definitionHash', 'acl'].filter((field) => !same(source[field], local[field])) : ['missing'];
    if (fields.length) entries.push({ name: safeName(source), signatureHash: digest(id), fields });
  }
  for (const [id, local] of right) if (!left.has(id)) entries.push({ name: safeName(local), signatureHash: digest(id), fields: ['extra'] });
  return { expectedCount: expected.length, observedCount: observed.length, differenceCount: entries.length, differences: entries.slice(0, 40), truncated: entries.length > 40 };
}

// Strictly limited metadata diagnostics; never print policy expressions or constraint definitions.
function safeAcl(value) {
  if (value === null) return null;
  return typeof value === 'string' && /^\{(?:[a-zA-Z0-9_]*=[a-zA-Z*]*\/[a-zA-Z0-9_]+(?:,[a-zA-Z0-9_]*=[a-zA-Z*]*\/[a-zA-Z0-9_]+)*)?\}$/.test(value) ? value : 'REDACTED';
}
function aclOrderOnly(a,b) {
  if (typeof a !== 'string' || typeof b !== 'string' || safeAcl(a) === 'REDACTED' || safeAcl(b) === 'REDACTED') return false;
  return same(a.slice(1,-1).split(','),b.slice(1,-1).split(','));
}
// ACL array order is not permission semantics. Only sort validated, simple aclitem
// lists, preserving every grantee, grantor, privilege, grant option and null value.
export function normalizeFunctionAcls(rows) {
  return rows.map(row => {
    const acl = row.acl;
    if(typeof acl !== 'string' || safeAcl(acl)==='REDACTED' || acl==='{}') return row;
    return {...row,acl:'{'+acl.slice(1,-1).split(',').sort().join(',')+'}'};
  });
}
function detailRows(expected, observed, keys) {
  const id = (r) => JSON.stringify(keys.map(k=>r[k]));
  const clean = (r) => Object.fromEntries(keys.filter(k=>k!=='args').map(k=>[k,typeof r[k]==='string' && /^[a-zA-Z0-9_]{1,63}$/.test(r[k])?r[k]:'REDACTED']));
  const left = new Map(expected.map(r=>[id(r),r])), right = new Map(observed.map(r=>[id(r),r]));
  const diffs = [];
  for(const [k,a] of left) {
    const b=right.get(k);
    if(!b) { diffs.push({...clean(a),fields:['missing']}); continue; }
    const fields = [...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>!same(a[k],b[k]));
    if(fields.length) {
      const d={...clean(a),fields};
      if(fields.includes('acl')) d.acl={expected:safeAcl(a.acl),observed:safeAcl(b.acl),orderOnly:aclOrderOnly(a.acl,b.acl)};
      if(fields.includes('validated')) d.validated={expected:a.validated,observed:b.validated};
      diffs.push(d);
    }
  }
  for(const [k,b] of right) if(!left.has(k)) diffs.push({...clean(b),fields:['extra']});
  return {expectedCount:expected.length,observedCount:observed.length,differenceCount:diffs.length,sample:diffs.slice(0,5),aclOrderOnlyCount:diffs.filter(d=>d.fields.length===1&&d.acl?.orderOnly).length};
}
function catalogDetails(source, actual) {
  const keys={functions:['name','args'],policies:['table','name'],tableGrants:['table','grantee','privilege','grantable'],constraints:['table','name']};
  const out={};
  for(const [name,id] of Object.entries(keys)) if(!same(source[name],actual[name])) out[name]=detailRows(source[name],actual[name],id);
  const managed={tables:['schema','name'],policies:['schema','table','name'],tableGrants:['schema','table','grantee','privilege','grantable'],schemaGrants:['schema'],functionGrants:['schema','name','args']};
  for(const [name,id] of Object.entries(managed)) if(!same(source.managedSecurity[name],actual.managedSecurity[name])) (out.managedSecurity??={})[name]=detailRows(source.managedSecurity[name],actual.managedSecurity[name],id);
  return out;
}

// Only remove directly observed extra grants to application roles. Never add privileges,
// change owners, cascade revocations or modify managed schemas here.
export function planExcessPublicGrants(source, observed) {
  const roles = new Set(['anon','authenticated','service_role']);
  const privileges = new Set(['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']);
  const fnKey = f => JSON.stringify([f.name,f.args]);
  const functions = new Map(source.functions.map(f=>[fnKey(f),f]));
  const plan={functions:[],tables:[]};
  for(const local of observed.functions) {
    const expected=functions.get(fnKey(local));
    if(!expected || expected.definitionHash!==local.definitionHash || typeof expected.acl!=='string' || typeof local.acl!=='string' || safeAcl(expected.acl)==='REDACTED' || safeAcl(local.acl)==='REDACTED') continue;
    const before=expected.acl.slice(1,-1).split(',');
    for(const item of local.acl.slice(1,-1).split(',')) {
      const m=/^(anon|authenticated|service_role)=X\/postgres$/.exec(item);
      if(m && !before.some(x=>x.startsWith(m[1]+'='))) plan.functions.push({name:local.name,args:local.args,grantee:m[1]});
    }
  }
  const key=r=>JSON.stringify([r.table,r.grantee,r.privilege]);
  const grants=new Set(source.tableGrants.map(key));
  const tables=new Set(source.publicTables.map(t=>t.name));
  for(const row of observed.tableGrants) {
    if(roles.has(row.grantee) && privileges.has(row.privilege) && row.grantable==='NO' && tables.has(row.table) && !grants.has(key(row))) plan.tables.push({table:row.table,grantee:row.grantee,privilege:row.privilege});
  }
  return plan;
}
function excessGrantSql(plan) {
  // Base64 JSON is data, not executable SQL; identifiers and function signatures
  // are resolved against the local catalog. No CASCADE and no GRANT.
  const payload=Buffer.from(JSON.stringify(plan)).toString('base64');
  return [
    'BEGIN;',
    'SET LOCAL ROLE postgres;',
    'SET LOCAL search_path = public, extensions;',
    "DO $reconcile$ DECLARE item jsonb; target text; payload jsonb := convert_from(decode('" + payload + "','base64'),'UTF8')::jsonb; BEGIN",
    "FOR item IN SELECT value FROM jsonb_array_elements(payload->'functions') LOOP",
    "IF item->>'grantee' NOT IN ('anon','authenticated','service_role') THEN RAISE EXCEPTION 'unexpected role'; END IF;",
    "SELECT format('%I.%I(%s)',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)) INTO STRICT target FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f' AND p.proname=item->>'name' AND pg_get_function_identity_arguments(p.oid)=item->>'args' AND p.proowner=(SELECT oid FROM pg_roles WHERE rolname='postgres');",
    "EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I RESTRICT',target,item->>'grantee'); END LOOP;",
    "FOR item IN SELECT value FROM jsonb_array_elements(payload->'tables') LOOP",
    "IF item->>'grantee' NOT IN ('anon','authenticated','service_role') OR item->>'privilege' NOT IN ('SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN') THEN RAISE EXCEPTION 'unexpected privilege'; END IF;",
    "SELECT format('%I.%I',n.nspname,c.relname) INTO STRICT target FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=item->>'table' AND c.relkind IN ('r','p') AND c.relowner=(SELECT oid FROM pg_roles WHERE rolname='postgres');",
    "EXECUTE format('REVOKE %s ON TABLE %s FROM %I RESTRICT',item->>'privilege',target,item->>'grantee'); END LOOP;",
    'END $reconcile$;',
    'COMMIT;'
  ].join('\n');
}

// The Windows checkout can have CRLF line endings. Extract the exact managed
// projection with a whitespace-tolerant boundary, failing closed on source drift.
export function managedCatalogQuery(catalogSql) {
  const match = /^\s*(SELECT\s+json_build_object\(\s*'managedSecurity',\s*json_build_object\([\s\S]+?)\s*,\s*'unsafeRoleConfigCount'\s*,/.exec(catalogSql);
  if (!match || !['tables','policies','tableGrants','schemaGrants','functionGrants'].every(key => match[1].includes("'" + key + "'"))) fail('MANAGED_CATALOG_QUERY_UNAVAILABLE');
  return match[1] + ');';
}

export function validateBackupManifest(manifest) {
  if (manifest.sourceProjectRef !== 'sqouddqzpmkofenyufuj' || manifest.authBackupStrategy !== 'REDUCED AUTH BACKUP' || manifest.migrationMax !== EXPECTED_MAX || manifest.migrationCount !== EXPECTED_COUNT || manifest.tlsMode !== 'verify-full' || manifest.connectionMode !== 'SESSION_POOLER') fail('DATABASE_BACKUP_GATE_MISMATCH');
  if (!Array.isArray(manifest.files) || manifest.files.length !== 3 || new Set(manifest.files.map((entry) => entry.filename)).size !== 3) fail('DATABASE_FILE_SET_MISMATCH');
  for (const filename of ['roles.sql', 'schema.sql', 'data.sql']) {
    const entry = manifest.files.find((item) => item.filename === filename);
    if (!entry || !Number.isSafeInteger(entry.size) || entry.size <= 0 || !/^[a-f0-9]{64}$/.test(entry.sha256 ?? '')) fail('DATABASE_INTEGRITY_EVIDENCE_REQUIRED');
  }
}

export function validateAuthReduction(reduction, source) {
  if (reduction.strategy !== 'REDUCED AUTH BACKUP' || !same(reduction.jsonPolicy, AUTH_JSON_POLICY)) fail('AUTH_REDUCTION_EVIDENCE_REQUIRED');
  if (!Array.isArray(reduction.scrubbedAuthUserColumns) || !reduction.scrubbedAuthUserColumns.length || reduction.scrubbedAuthUserColumns.some((name) => !/^[a-z_][a-z0-9_]*$/.test(name))) fail('AUTH_REDUCTION_EVIDENCE_REQUIRED');
  if (!Array.isArray(source.authTables) || !same(reduction.excludedAuthTables, source.authTables.filter((name) => !['users', 'identities'].includes(name)))) fail('AUTH_EXCLUSION_SET_MISMATCH');
  const expectedCounts = [...source.publicTables.map((table) => `public.${table.name}`), 'auth.users', 'auth.identities', 'storage.buckets', 'storage.objects'];
  return expectedCounts;
}

export function validateAuthTriggers(triggers, bindings, sourceFunctions) {
  if (!Array.isArray(triggers) || triggers.length !== 2 || new Set(triggers.map((item) => item.name)).size !== 2 || !Array.isArray(bindings) || bindings.length !== 2 || new Set(bindings.map((item) => item.name)).size !== 2) fail('APP_AUTH_TRIGGER_BINDING_EVIDENCE_REQUIRED');
  for (const trigger of triggers) {
    const expected = BASELINE_TRIGGERS[trigger.name];
    const functionName = trigger.name === 'on_auth_user_created' ? 'handle_new_auth_user' : 'sync_auth_user_email';
    const binding = bindings.find((item) => item.name === trigger.name);
    const candidates = sourceFunctions?.filter((item) => item.name === functionName && item.args === '') ?? [];
    const sourceFunction = candidates.length === 1 ? candidates[0] : null;
    // Only this qualification difference is accepted; event/timing/WHEN/arguments stay exact.
    if (!expected || trigger.schema !== 'auth' || trigger.table !== 'users' || trigger.enabled !== 'O' || ![expected, expected.replace(`public.${functionName}()`, `${functionName}()`)].includes(trigger.definition)) fail('APP_AUTH_TRIGGER_BASELINE_DRIFT');
    if (!binding || binding.schema !== trigger.schema || binding.table !== trigger.table || binding.definition !== trigger.definition || binding.enabled !== trigger.enabled || binding.functionSchema !== 'public' || binding.functionName !== functionName || binding.functionArgs !== '') fail('APP_AUTH_TRIGGER_BINDING_MISMATCH');
    if (!sourceFunction || !/^[a-f0-9]{32}$/.test(sourceFunction.definitionHash ?? '') || binding.functionDefinitionHash !== sourceFunction.definitionHash) fail('APP_AUTH_TRIGGER_FUNCTION_DRIFT');
  }
}

async function preflight(run) {
  let preflightStage = 'RUN_DIRECTORY';
  try {
  if (!run || !path.isAbsolute(run)) fail('ABSOLUTE_SECURE_RUN_REQUIRED');
  if (await realpath(run) !== path.resolve(run) || /onedrive/i.test(run)) fail('UNSAFE_RUN_DIRECTORY');
  preflightStage = 'BACKUP_MANIFESTS';
  const manifestDir = path.join(run, 'manifests');
  const protection = await json(path.join(manifestDir, 'local-protection.json'));
  if (!protection.outsideOneDrive || protection.run?.path !== run || !protection.run?.inheritanceProtected || protection.parent?.untrustedMutationAllowed !== false || protection.root?.untrustedMutationAllowed !== false) fail('PRIVATE_BACKUP_EVIDENCE_REQUIRED');
  const manifest = await json(path.join(manifestDir, 'database-backup-manifest.json'));
  validateBackupManifest(manifest);
  if (manifest.postgresServerVersion !== EXPECTED_SERVER) fail('BACKUP_POSTGRES_VERSION_MISMATCH');
  preflightStage = 'BACKUP_FILE_HASHES';
  for (const filename of ['roles.sql', 'schema.sql', 'data.sql']) {
    const entry = manifest.files?.find((item) => item.filename === filename);
    const file = path.join(run, 'database', filename);
    if (!entry || !entry.size || (await stat(file)).size !== entry.size || await shaFile(file) !== entry.sha256) fail('DATABASE_INTEGRITY_FAILED');
  }
  preflightStage = 'CATALOG_EVIDENCE';
  const source = await json(path.join(manifestDir, 'source-catalog.json'));
  const counts = await json(path.join(manifestDir, 'source-counts.json'));
  const authReduction = await json(path.join(manifestDir, 'auth-reduction.json'));
  if (!same(source.schemaMigrations, APPLIED_VERSIONS)) fail('SOURCE_MIGRATION_STATE_MISMATCH');
  if (!source.managedMigrations?.authMax || !Number.isSafeInteger(source.managedMigrations?.storageMax)) fail('MANAGED_MIGRATION_EVIDENCE_REQUIRED');
  for (const key of KEYS.filter((key) => key !== 'managedSecurity')) if (!Array.isArray(source[key])) fail('SOURCE_CATALOG_EVIDENCE_INCOMPLETE');
  for (const key of ['tables', 'policies', 'tableGrants', 'schemaGrants', 'functionGrants']) if (!Array.isArray(source.managedSecurity?.[key])) fail('SOURCE_MANAGED_SECURITY_EVIDENCE_INCOMPLETE');
  const expectedCounts = validateAuthReduction(authReduction, source);
  if (!same(Object.keys(counts), expectedCounts)) fail('CRITICAL_COUNT_EVIDENCE_INCOMPLETE');
  const authTriggers = source.triggers.filter((t) => t.schema === 'auth');
  const triggerBindings = await json(path.join(manifestDir, 'auth-trigger-bindings.json'));
  if (triggerBindings.sourceProjectRef !== manifest.sourceProjectRef || triggerBindings.triggerCount !== 2 || triggerBindings.sourceCatalogSha256 !== await shaFile(path.join(manifestDir, 'source-catalog.json'))) fail('APP_AUTH_TRIGGER_BINDING_CATALOG_MISMATCH');
  validateAuthTriggers(authTriggers, triggerBindings.triggers, source.functions);
  for (const [table, count] of Object.entries(counts)) if (!/^(public|auth|storage)\.[a-z_][a-z0-9_]*$/.test(table) || !Number.isSafeInteger(count) || count < 0) fail('INVALID_COUNT_EVIDENCE');
  preflightStage = 'DOCKER_CONTEXT';
  const context = JSON.parse(await docker(['context', 'inspect']));
  if (!/^npipe:\/\/\/\/\.\/pipe\/[a-zA-Z0-9_-]+$/.test(context?.[0]?.Endpoints?.docker?.Host ?? '')) fail('DOCKER_CONTEXT_NOT_LOCAL');
  preflightStage = 'DOCKER_SERVER';
  await docker(['version', '--format', '{{.Server.Version}}']);
  const pinned = {};
  let databaseEntrypoint;
  let databaseCommand;
  for (const [name, tag] of Object.entries(IMAGES)) {
    preflightStage = `DOCKER_IMAGE_${name.toUpperCase()}`;
    const info = JSON.parse(await docker(['image', 'inspect', tag]));
    const reference = info?.[0]?.RepoDigests?.find((d) => d.startsWith(`${tag.slice(0, tag.lastIndexOf(':'))}@sha256:`));
    if (!reference || !/@sha256:[0-9a-f]{64}$/.test(reference)) fail('PINNED_LOCAL_IMAGE_REQUIRED');
    pinned[name] = reference;
    if (name === 'database') {
      databaseEntrypoint = info[0].Config?.Entrypoint;
      databaseCommand = info[0].Config?.Cmd;
      if (!info[0].Config?.Env?.includes('PGDATA=/var/lib/postgresql/data') || !same(databaseCommand, ['postgres', '-D', '/etc/postgresql'])) fail('DATABASE_IMAGE_CONFIGURATION_UNPROVED');
    }
  }
  if (!Array.isArray(databaseEntrypoint) || !databaseEntrypoint.length || databaseEntrypoint.some((part) => typeof part !== 'string' || !part || part.includes('\0'))) fail('DATABASE_ENTRYPOINT_UNPROVED');
  preflightStage = 'CATALOG_QUERY_SOURCE';
  const executor = await readFile(path.join(HERE, 'recovery-database-backup.mjs'), 'utf8');
  const catalogSql = executor.match(/const CATALOG = `([\s\S]*?)`;/)?.[1];
  if (!catalogSql) fail('SOURCE_CATALOG_QUERY_UNAVAILABLE');
  return { source, counts, authReduction, pinned, catalogSql, databaseEntrypoint, databaseCommand, postgresServerVersion: manifest.postgresServerVersion };
  } catch (error) {
    const fileCode = ['ENOENT','EACCES','EPERM','EIO','EBUSY'].includes(error.code) ? error.code : null;
    console.error(JSON.stringify({ preflight:'FAIL', preflightStage, failure: fileCode ?? sanitizedError(error) }));
    fail('RESTORE_PREFLIGHT_FAILED');
  }
}

// Run the actual Fastify Storage routes against the restored tenant database.
// No hosted credentials, no public port and no startup migrations or queue.
const STORAGE_HTTP_REHEARSAL = String.raw`
(async()=>{
  let stage='INPUT',app;
  const timer=setTimeout(()=>{console.log(JSON.stringify({status:'FAIL',stage:'TIMEOUT'}));process.exit(1);},90000);
  try {
    const chunks=[];for await(const chunk of process.stdin)chunks.push(chunk);
    const rows=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const {Readable}=require('node:stream'),crypto=require('node:crypto');
    const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
    stage='CONFIG';
    const {getConfig}=require('/app/dist/config.js');
    const config=getConfig();
    if(config.isMultitenant||config.storageBackendType!=='file'||config.storageS3Bucket!=='recovery')throw Error();
    const {FileBackend}=require('/app/dist/storage/backend/file.js');
    const {TenantLocation}=require('/app/dist/storage/locator.js');
    const backend=new FileBackend(),locator=new TenantLocation(config.storageS3Bucket);
    stage='SEED';
    for(const row of rows){
      const raw=Buffer.from(row.body,'base64');
      if(raw.length!==row.size||hash(raw)!==row.sha256)throw Error();
      const key=locator.getKeyLocation({tenantId:config.tenantId,bucketId:row.bucket,objectName:row.name});
      await backend.uploadObject(config.storageS3Bucket,key,row.version,Readable.from([raw]),row.contentType,row.cacheControl,undefined,raw.length,row.contentEncoding);
    }
    stage='APP_START';
    const build=require('/app/dist/app.js').default;
    app=build({logger:false,exposeDocs:false});
    const origin=await app.listen({host:'127.0.0.1',port:0});
    if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))throw Error();
    stage='TOKEN';
    const token=await config.serviceKeyAsync;
    if(typeof token!=='string'||!token)throw Error();
    let verified=0,bytes=0,etagVerified=0,privateDenied=0;
    for(const row of rows){
      stage='HTTP_GET';
      const url=origin+'/object/authenticated/'+[row.bucket,...row.name.split('/')].map(encodeURIComponent).join('/');
      const response=await fetch(url,{headers:{authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(10000)});
      if(response.status!==200){stage='HTTP_GET_STATUS_'+response.status;throw Error();}
      const body=Buffer.from(await response.arrayBuffer());
      stage='HTTP_HASH';
      if(body.length!==row.size||hash(body)!==row.sha256)throw Error();
      stage='HTTP_ETAG';
      if(/^[a-f0-9]{32}$/i.test(row.etag)){
        if(response.headers.get('etag')?.replace(/^"|"$/g,'').toLowerCase()!==row.etag.toLowerCase())throw Error();
        etagVerified++;
      }
      if(row.privateBucket){
        stage='PRIVATE_ACCESS';
        const denied=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000)});
        if(![400,401,403,404].includes(denied.status)){stage='PRIVATE_ACCESS_STATUS_'+denied.status;throw Error();}
        await denied.body?.cancel();privateDenied++;
      }
      verified++;bytes+=body.length;
    }
    stage='APP_CLOSE';await app.close();
    clearTimeout(timer);
    console.log(JSON.stringify({status:'PASS',verified,bytes,etagVerified,privateDenied}));
    process.exit(0);
  }catch{
    clearTimeout(timer);
    console.log(JSON.stringify({status:'FAIL',stage}));
    process.exit(0);
  }
})();
`;

async function execute(run, evidence, { bootstrapOnly = false, storage = null } = {}) {
  const id = randomUUID();
  const network = `odonto-recovery-${id}`;
  const database = `${network}-db`;
  const helpers = [`${network}-auth-migrate`, `${network}-storage-migrate`];
  const password = randomBytes(32).toString('hex');
  const localJwtSecret = randomBytes(40).toString('hex');
  const resultFile = path.join(run, 'manifests', `database-restore-rehearsal-${id}.json`);
  const result = { timestamp: new Date().toISOString(), runId: id, mode: bootstrapOnly ? 'BOOTSTRAP_DIAGNOSTIC' : 'RESTORE_REHEARSAL', authBackupStrategy: 'REDUCED AUTH BACKUP', authRecovery: 'PARTIAL — EXPECTED', recoveryGap: 'sessions/tokens/MFA; user metadata and non-identity/provider metadata omitted', images: evidence.pinned, isolation: { network: 'internal', publishedPorts: 0, dataStorage: 'tmpfs', services: 'database and migration-only helpers', productionConnections: 0 }, stages: {}, cleanup: 'PENDING', verdict: 'FAIL' };
  const owned = new Set();
  let networkCreated = false;
  let databaseProcess;
  const psql = (input) => docker(['exec', '-i', '--user', 'postgres', database, 'psql', '-X', '-qAt', '--no-password', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-f', '-'], input);
  const query = async (sql) => JSON.parse((await psql(sql)).trim());
  async function helper(name, image, script, env = [], payload = '') {
    owned.add(name);
    return await docker(['run', '--name', name, '--network', network, '--label', `${LABEL}=${id}`, '--log-driver', 'none', '--read-only', '--cap-drop=ALL', '--security-opt', 'no-new-privileges', '--tmpfs', '/tmp:rw,noexec,nosuid,size=128m', '-i', ...env.flatMap((v) => ['--env', v]), '--entrypoint', 'sh', image, '-ceu', script], `${password}\n${localJwtSecret}\n${payload}`);
  }
  try {
    result.stage = 'NETWORK_CREATION';
    await docker(['network', 'create', '--internal', '--label', `${LABEL}=${id}`, network]);
    networkCreated = true;
    owned.add(database);
    result.stage = 'DATABASE_START';
    // The secret crosses stdin only; it is absent from files, Docker Config.Env and argv.
    // Keep Docker attached so stdin reaches the entrypoint before PostgreSQL starts.
    databaseProcess = startDocker(['run', '-i', '--sig-proxy=false', '--name', database, '--network', network, '--label', `${LABEL}=${id}`, '--log-driver', 'none', '--tmpfs', '/var/lib/postgresql/data:rw,nosuid,size=3g', '--tmpfs', '/tmp:rw,nosuid,size=128m', '--entrypoint', 'sh', evidence.pinned.database, '-ceu', 'IFS= read -r POSTGRES_PASSWORD; export POSTGRES_PASSWORD; exec "$@"', 'recovery', ...evidence.databaseEntrypoint, ...evidence.databaseCommand, '-c', 'log_statement=none', '-c', 'log_min_error_statement=panic', '-c', 'logging_collector=off'], `${password}\n`, { discardOutput: true });
    let ready = false;
    result.stage = 'DATABASE_READINESS';
    for (let i = 0; i < 90; i++) {
      try {
        // The pinned image entrypoint starts initdb's temporary server with
        // listen_addresses=''. Loopback TCP becomes ready only on the final server.
        await docker(['exec', database, 'pg_isready', '-h', '127.0.0.1', '-p', '5432', '-U', 'supabase_admin', '-d', 'postgres']); ready = true; break;
      } catch { await new Promise((resolve) => setTimeout(resolve, 1000)); }
    }
    if (!ready) fail('LOCAL_DATABASE_NOT_READY');
    result.stage = 'LOCAL_ISOLATION';
    const isolated = JSON.parse(await docker(['inspect', database]));
    const internalNetwork = JSON.parse(await docker(['network', 'inspect', network]));
    if (Object.keys(isolated[0].NetworkSettings.Ports ?? {}).some((key) => isolated[0].NetworkSettings.Ports[key]?.length) || Object.keys(isolated[0].NetworkSettings.Networks ?? {}).some((name) => name !== network) || internalNetwork[0]?.Internal !== true || isolated[0].HostConfig.LogConfig.Type !== 'none' || !isolated[0].HostConfig.Tmpfs?.['/var/lib/postgresql/data'] || (isolated[0].Mounts ?? []).some((mount) => mount.Type === 'bind' || mount.Type === 'volume')) fail('LOCAL_ISOLATION_NOT_PROVED');
    const databaseSettings = await query(`SELECT json_build_object('dataDirectory',current_setting('data_directory'),'logStatement',current_setting('log_statement'),'logMinErrorStatement',current_setting('log_min_error_statement'),'loggingCollector',current_setting('logging_collector'));`);
    if (databaseSettings.dataDirectory !== '/var/lib/postgresql/data' || databaseSettings.logStatement !== 'none' || databaseSettings.logMinErrorStatement !== 'panic' || databaseSettings.loggingCollector !== 'off') fail('LOCAL_DATABASE_SETTINGS_NOT_PROVED');
    result.isolation.databaseSettingsVerified = true;
    result.isolation.readiness = 'LOOPBACK_TCP_FINAL_SERVER';
    result.stage = 'LOCAL_POSTGRES_VERSION';
    const localVersion = await query(`SELECT to_json(split_part(current_setting('server_version'), ' ', 1));`);
    if (localVersion !== evidence.postgresServerVersion) fail('LOCAL_POSTGRES_VERSION_MISMATCH');
    result.postgresVersion = localVersion;
    result.stages.postgresVersion = 'PASS';
    result.stage = 'HELPER_CREDENTIALS';
    await psql(`ALTER ROLE supabase_auth_admin PASSWORD '${password}'; ALTER ROLE supabase_storage_admin PASSWORD '${password}';`);
    result.stage = 'AUTH_BOOTSTRAP';
    await helper(helpers[0], evidence.pinned.auth, `read -r local_password; read -r local_jwt; export GOTRUE_DB_DATABASE_URL="postgres://supabase_auth_admin:$local_password@${database}:5432/postgres"; export GOTRUE_JWT_SECRET="$local_jwt"; exec auth migrate`, ['GOTRUE_DB_DRIVER=postgres', 'GOTRUE_DB_NAMESPACE=auth', 'GOTRUE_SITE_URL=http://127.0.0.1', 'API_EXTERNAL_URL=http://127.0.0.1', 'GOTRUE_API_EXTERNAL_URL=http://127.0.0.1']);
    result.stage = 'STORAGE_BOOTSTRAP';
    await helper(helpers[1], evidence.pinned.storage, `read -r local_password; read -r local_jwt; export DATABASE_URL="postgres://supabase_storage_admin:$local_password@${database}:5432/postgres"; export AUTH_JWT_SECRET="$local_jwt"; exec node dist/scripts/migrate-call.js`, ['MULTI_TENANT=true', 'DB_INSTALL_ROLES=false', 'DB_SUPER_USER=supabase_storage_admin', 'PG_QUEUE_ENABLE=false', 'STORAGE_BACKEND=file', 'FILE_STORAGE_BACKEND_PATH=/tmp/storage']);
    result.stage = 'MANAGED_VERSION_QUERY';
    const managed = await query(`SELECT json_build_object('authMax',(SELECT max(version) FROM auth.schema_migrations),'storageMax',(SELECT max(id) FROM storage.migrations));`);
    const migrationVersions = (value) => ({ authMax: /^\d{1,20}$/.test(value.authMax ?? '') ? value.authMax : 'UNKNOWN', storageMax: Number.isSafeInteger(value.storageMax) && value.storageMax >= 0 ? value.storageMax : 'UNKNOWN' });
    result.managedMigrationVersions = { expected: migrationVersions(evidence.source.managedMigrations), observed: migrationVersions(managed) };
    result.stages.managedSchemaBootstrap = 'PASS';
    result.stages.managedVersionParity = same(managed, evidence.source.managedMigrations) ? 'PASS' : 'FAIL';
    if (bootstrapOnly) {
      result.stage = 'BOOTSTRAP_MANAGED_CATALOG';
      const managedSql = managedCatalogQuery(evidence.catalogSql);
      const bootstrapCatalog = await query('SET ROLE postgres; SET search_path TO public, extensions; ' + managedSql);
      const bootstrapDetails = catalogDetails(evidence.source, {...evidence.source,managedSecurity:bootstrapCatalog.managedSecurity});
      result.bootstrapManagedDiagnostic = bootstrapDetails.managedSecurity ?? {};
      result.stages.bootstrapManagedSecurity = same(bootstrapCatalog.managedSecurity,evidence.source.managedSecurity) ? 'PASS' : 'FAIL';
      result.verdict = 'NOT_RUN';
    }
    else {
    if (!same(managed, evidence.source.managedMigrations)) fail('MANAGED_SCHEMA_VERSION_MISMATCH');
    result.stages.managedSchemas = 'PASS';
    // Hosted Supabase reserves this role, but the self-hosted image may omit it.
    // Its attributes were independently checked against the production role catalog.
    // Never elevate an existing role, and never change the original dump.
    result.stage = 'LOCAL_REALTIME_ROLE';
    const realtimeRoleSql = `SELECT coalesce((SELECT to_json(r) FROM (SELECT rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls, rolconnlimit FROM pg_roles WHERE rolname='supabase_realtime_admin') r),'null'::json);`;
    const expectedRealtimeRole = { rolsuper:false, rolinherit:false, rolcreaterole:false, rolcreatedb:false, rolcanlogin:false, rolreplication:false, rolbypassrls:false, rolconnlimit:-1 };
    const existingRealtimeRole = await query(realtimeRoleSql);
    if (existingRealtimeRole === null) {
      await psql('CREATE ROLE supabase_realtime_admin NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS CONNECTION LIMIT -1;');
    }
    if (!same(await query(realtimeRoleSql), expectedRealtimeRole)) fail('LOCAL_REALTIME_ROLE_ATTRIBUTES_MISMATCH');
    result.stages.realtimeRole = existingRealtimeRole === null ? 'CREATED_LOCAL_ONLY' : 'EXISTING_VERIFIED';
    result.stage = 'RESTORE_SQL';
    // No app services run. Restore all three files in one transaction using Docker stdin.
    const restore = spawn('docker', ['exec', '-i', '--user', 'postgres', database, 'psql', '-X', '-q', '--single-transaction', '--no-password', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-v', 'SHOW_CONTEXT=never', '-f', '-'], { shell: false, windowsHide: true, env: environment(), stdio: ['pipe', 'ignore', 'pipe'] });
    const diagnostics = [];
    restore.stderr.on('data', (b) => diagnostics.push(b));
    const restored = new Promise((resolve, reject) => { restore.on('error', () => reject(new Error('RESTORE_EXECUTOR_UNAVAILABLE'))); restore.on('close', (code) => {
      if (code === 0) return resolve();
      const raw = Buffer.concat(diagnostics);
      result.restoreDiagnostic = classifyRestoreDiagnostic(raw);
      reject(new Error(`RESTORE_SQL_EXIT_${code}_DIAGNOSTIC_SHA256_${digest(raw)}`));
    }); });
    restored.catch(() => {});
    restore.stdin.on('error', () => {});
    async function* sqlFiles() {
      for (const name of ['roles.sql', 'schema.sql', 'data.sql']) {
        yield* createReadStream(path.join(run, 'database', name));
        yield '\n';
      }
    }
    try { await pipeline(Readable.from(sqlFiles()), restore.stdin); }
    catch (error) { await restored; throw error; }
    await restored;
    result.stages.restore = 'PASS';
    result.stage = 'REALTIME_PERMISSION_VERIFICATION';
    const realtimeGrant = await query(`SELECT json_build_object('canSet',has_parameter_privilege('supabase_realtime_admin','log_min_messages','SET'),'canGrant',has_parameter_privilege('supabase_realtime_admin','log_min_messages','SET WITH GRANT OPTION'));`);
    if (!same(await query(realtimeRoleSql), expectedRealtimeRole) || !same(realtimeGrant,{canSet:true,canGrant:false})) fail('REALTIME_ROLE_PERMISSION_MISMATCH');
    result.stages.realtimePermission = 'PASS';
    for (const trigger of evidence.source.triggers.filter((t) => t.schema === 'auth')) await psql(`${BASELINE_TRIGGERS[trigger.name]};`);
    // Reconcile only local migration metadata after schema restoration; no migrations re-executed.
    await psql(`CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations(version text PRIMARY KEY); INSERT INTO supabase_migrations.schema_migrations(version) VALUES ${evidence.source.schemaMigrations.map((v) => `('${v}')`).join(',')} ON CONFLICT DO NOTHING;`);
    // Match the original production catalog's visibility and name resolution.
    const sourceContext = 'SET ROLE postgres; SET search_path TO public, extensions; ';
    result.stage = 'LOCAL_EXCESS_PUBLIC_GRANTS';
    const beforeReconcile = await query(sourceContext + evidence.catalogSql);
    const excessPlan = planExcessPublicGrants(evidence.source,beforeReconcile);
    result.publicGrantReconciliation = { functionRevocations:excessPlan.functions.length, tableRevocations:excessPlan.tables.length };
    if(excessPlan.functions.length || excessPlan.tables.length) await psql(excessGrantSql(excessPlan));
    result.stages.localExcessPublicGrants = 'APPLIED_LOCAL_ONLY';
    result.stage = 'CATALOG_VERIFICATION';
    const actualCatalog = await query(sourceContext + evidence.catalogSql);
    const mismatchedKeys = [];
    for (const key of KEYS) {
      const matches = key==='functions'
        ? same(normalizeFunctionAcls(actualCatalog[key]),normalizeFunctionAcls(evidence.source[key]))
        : same(actualCatalog[key], evidence.source[key]);
      result.stages[key] = matches ? 'PASS' : 'FAIL';
      if (!matches) mismatchedKeys.push(key);
    }
    if (mismatchedKeys.length) {
      result.catalogDiagnostic = { mismatchedKeys, details: catalogDetails(evidence.source, actualCatalog) };
      if (mismatchedKeys.includes('functions')) result.catalogDiagnostic.functions = functionCatalogDiff(evidence.source.functions, actualCatalog.functions);
      if (mismatchedKeys.includes('managedSecurity')) result.catalogDiagnostic.managedSecurity = ['tables', 'policies', 'tableGrants', 'schemaGrants', 'functionGrants'].filter((key) => !same(actualCatalog.managedSecurity?.[key], evidence.source.managedSecurity?.[key]));
      fail(`RESTORE_CATALOG_MISMATCH_${mismatchedKeys[0].toUpperCase()}`);
    }
    result.stages.schema = 'PASS';
    const expectedCounts = Object.entries(evidence.counts);
    const counts = await query(`SELECT json_build_object(${expectedCounts.flatMap(([table]) => [`'${table}'`, `(SELECT count(*) FROM ${table.split('.').map(identifier).join('.')})`]).join(',')});`);
    if (!same(counts, evidence.counts)) fail('RESTORE_CRITICAL_COUNTS_MISMATCH');
    result.stages.criticalCounts = 'PASS';
    result.stages.authIdentities = 'PASS';
    result.stages.storageMetadata = 'PASS';
    result.stages.rls = 'PASS';
    const emptyTables = evidence.authReduction.excludedAuthTables;
    for (const name of emptyTables) {
      if (name === 'schema_migrations') continue;
      const count = await query(`SELECT to_json(count(*)) FROM auth.${identifier(name)};`);
      if (count !== 0) fail('EXCLUDED_AUTH_DATA_PRESENT');
    }
    const tokenWhere = evidence.authReduction.scrubbedAuthUserColumns.map((name) => `coalesce(${identifier(name)},'') <> ''`).join(' OR ');
    if (await query(`SELECT to_json(count(*)) FROM auth.users WHERE ${tokenWhere};`) !== 0) fail('AUTH_TEMPORARY_TOKEN_DATA_PRESENT');
    if (await query(`SELECT to_json(count(*)) FROM auth.users WHERE raw_user_meta_data IS DISTINCT FROM '{}'::jsonb;`) !== 0) fail('AUTH_USER_METADATA_NOT_REDUCED');
    if (await query(`SELECT to_json(count(*)) FROM auth.users WHERE raw_app_meta_data IS NULL OR jsonb_typeof(raw_app_meta_data) <> 'object' OR EXISTS (SELECT FROM jsonb_each(CASE WHEN jsonb_typeof(raw_app_meta_data)='object' THEN raw_app_meta_data ELSE '{}'::jsonb END) item(k,v) WHERE NOT ((k='provider' AND jsonb_typeof(v)='string' AND v #>> '{}' ~ '^[a-z][a-z0-9_-]{0,63}$') OR (k='providers' AND jsonb_typeof(v)='array' AND NOT EXISTS (SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v)='array' THEN v ELSE '[]'::jsonb END) p(value) WHERE jsonb_typeof(p.value)<>'string' OR p.value #>> '{}' !~ '^[a-z][a-z0-9_-]{0,63}$'))));`) !== 0) fail('AUTH_APP_METADATA_NOT_REDUCED');
    if (await query(`SELECT to_json(count(*)) FROM auth.identities WHERE identity_data IS NULL OR jsonb_typeof(identity_data)<>'object' OR EXISTS (SELECT FROM jsonb_each(CASE WHEN jsonb_typeof(identity_data)='object' THEN identity_data ELSE '{}'::jsonb END) item(k,v) WHERE NOT ((k IN ('sub','email','phone','provider_id') AND jsonb_typeof(v)='string') OR (k IN ('email_verified','phone_verified') AND jsonb_typeof(v)='boolean')));`) !== 0) fail('AUTH_IDENTITY_METADATA_NOT_REDUCED');
    result.stages.auth = 'PASS_WITH_DOCUMENTED_RECOVERY_GAP';
    result.stages.reducedAuthGap = 'EXPECTED';
    const fks = await query(`SELECT coalesce(json_agg(json_build_object('schema',ns.nspname,'table',c.relname,'parentSchema',np.nspname,'parent',p.relname,'match',k.confmatchtype,'keys',(SELECT json_agg(json_build_object('child',a.attname,'parent',b.attname) ORDER BY x.i) FROM generate_subscripts(k.conkey,1) x(i) JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=k.conkey[x.i] JOIN pg_attribute b ON b.attrelid=p.oid AND b.attnum=k.confkey[x.i])) ORDER BY ns.nspname,c.relname,k.conname),'[]'::json) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace JOIN pg_class p ON p.oid=k.confrelid JOIN pg_namespace np ON np.oid=p.relnamespace WHERE k.contype='f' AND ns.nspname IN ('public','auth','storage');`);
    for (const fk of fks) {
      const required = fk.keys.map((k) => `c.${identifier(k.child)} IS NOT NULL`).join(' AND ');
      const equality = fk.keys.map((k) => `c.${identifier(k.child)} = p.${identifier(k.parent)}`).join(' AND ');
      const partialNull = fk.match === 'f' ? ` OR ((${fk.keys.map((k) => `c.${identifier(k.child)} IS NULL`).join(' OR ')}) AND (${fk.keys.map((k) => `c.${identifier(k.child)} IS NOT NULL`).join(' OR ')}))` : '';
      if (await query(`SELECT to_json(count(*)) FROM ${identifier(fk.schema)}.${identifier(fk.table)} c WHERE ((${required}) AND NOT EXISTS (SELECT FROM ${identifier(fk.parentSchema)}.${identifier(fk.parent)} p WHERE ${equality}))${partialNull};`) !== 0) fail('RESTORE_FOREIGN_KEY_ORPHANS');
    }
    result.stages.foreignKeys = 'PASS';
    if(storage) {
      result.stage='STORAGE_HTTP_REHEARSAL';
      result.isolation.services='database, migration helpers and isolated Storage HTTP loopback';
      if(storage.storageImage!==evidence.pinned.storage) fail('STORAGE_IMAGE_PARITY_MISMATCH');
      // Compare the original snapshot mapping with the actual restored database.
      const metaSql = "SELECT json_build_object('objects',(SELECT coalesce(json_agg(json_build_object('id',id::text,'bucket',bucket_id,'name',name,'version',version,'size',(metadata->>'size')::bigint,'etag',trim(both '\"' from coalesce(metadata->>'eTag',metadata->>'etag')))),'[]'::json) FROM storage.objects),'buckets',(SELECT coalesce(json_agg(json_build_object('id',id,'public',public)),'[]'::json) FROM storage.buckets));";
      const before = await query(metaSql);
      const expected = storage.rows.map(({id,bucket,name,version,size,etag})=>({id,bucket,name,version,size,etag}));
      if(!same(before.objects,expected)||before.buckets.length!==evidence.counts['storage.buckets']) fail('RESTORED_STORAGE_MAPPING_MISMATCH');
      const bucketVisibility=new Map(before.buckets.map(b=>[b.id,b.public]));
      if(storage.rows.some(r=>!bucketVisibility.has(r.bucket)||typeof bucketVisibility.get(r.bucket)!=='boolean')) fail('RESTORED_BUCKET_VISIBILITY_UNKNOWN');
      const payload=JSON.stringify(storage.rows.map(r=>({...r,privateBucket:bucketVisibility.get(r.bucket)===false})));
      // Password/JWT travel through stdin only. Code, never data, is an argv value.
      const script = "read -r local_password; read -r local_jwt; export DATABASE_URL=\"postgres://supabase_storage_admin:$local_password@"+database+":5432/postgres\"; export AUTH_JWT_SECRET=\"$local_jwt\"; exec node -e '"+STORAGE_HTTP_REHEARSAL.replaceAll("'","'\\''")+"'";
      const output=await helper(network+'-storage-http',evidence.pinned.storage,script,['MULTI_TENANT=false','PROJECT_REF=rehearsal','DB_INSTALL_ROLES=false','DB_SUPER_USER=supabase_storage_admin','PG_QUEUE_ENABLE=false','STORAGE_BACKEND=file','FILE_STORAGE_BACKEND_PATH=/tmp/storage','STORAGE_FILE_ETAG_ALGORITHM=md5','GLOBAL_S3_BUCKET=recovery','EXPOSE_DOCS=false'],payload);
      let observed;
      try {observed=JSON.parse(output.trim().split(/\r?\n/).at(-1));} catch {fail('STORAGE_HTTP_RESULT_INVALID');}
      if(observed.status!=='PASS') {
        result.storageHttpDiagnostic={stage:/^[A-Z0-9_]{1,60}$/.test(observed.stage??'')?observed.stage:'UNKNOWN'};
        fail('STORAGE_HTTP_REHEARSAL_FAILED');
      }
      if(observed.verified!==storage.rows.length||observed.bytes!==storage.total||observed.etagVerified!==storage.rows.filter(r=>/^[a-f0-9]{32}$/i.test(r.etag)).length||observed.privateDenied!==storage.rows.filter(r=>bucketVisibility.get(r.bucket)===false).length) fail('STORAGE_HTTP_RESULT_MISMATCH');
      if(!same(await query(metaSql),before)) fail('STORAGE_HTTP_METADATA_MUTATION');
      const after=await query(sourceContext+evidence.catalogSql);
      if(!KEYS.every(k=>k==='functions'?same(normalizeFunctionAcls(after[k]),normalizeFunctionAcls(evidence.source[k])):same(after[k],evidence.source[k]))) fail('STORAGE_HTTP_CATALOG_MUTATION');
      result.storageHttp={status:'PASS',objectCount:observed.verified,totalBytes:observed.bytes,etagVerified:observed.etagVerified,privateDenied:observed.privateDenied,metadataUnchanged:true,sourceRestoreId:storage.restoreId,storageAttempt:storage.attempt,adapterRehearsalId:storage.rehearsalId};
      result.stages.storageHttp='PASS';
    }
    result.verdict = 'PASS';
    }
  } catch (error) {
    result.failure = sanitizedError(error);
    result.failureStage = result.stage;
  } finally {
    const cleanupErrors = [];
    for (const name of [...owned].reverse()) {
      try {
        const inspected = JSON.parse(await docker(['inspect', name]));
        if (inspected[0]?.Config?.Labels?.[LABEL] !== id || inspected[0]?.Name !== `/${name}`) fail('RESOURCE_OWNERSHIP_MISMATCH');
        await docker(['rm', '-f', '-v', name]);
      } catch { cleanupErrors.push('OWNED_CONTAINER_CLEANUP_UNPROVED'); }
    }
    if (networkCreated) {
      try {
        const inspected = JSON.parse(await docker(['network', 'inspect', network]));
        if (inspected[0]?.Labels?.[LABEL] !== id || inspected[0]?.Name !== network) fail('NETWORK_OWNERSHIP_MISMATCH');
        await docker(['network', 'rm', network]);
      } catch { cleanupErrors.push('OWNED_NETWORK_CLEANUP_UNPROVED'); }
    }
    if (databaseProcess && !cleanupErrors.length) await databaseProcess.done.catch(() => {});
    else if (databaseProcess) {
      // Stop only this attached CLI if ownership cleanup could not be proved.
      // --sig-proxy=false prevents signalling a container of uncertain ownership.
      databaseProcess.child.kill();
      await databaseProcess.done.catch(() => {});
    }
    result.cleanup = cleanupErrors.length ? 'FAIL' : 'PASS';
    if (cleanupErrors.length) { result.verdict = 'FAIL'; result.cleanupErrors = cleanupErrors; }
    await writeFile(resultFile, JSON.stringify(result, null, 2), { flag: 'wx', mode: 0o600 });
  }
  console.log(JSON.stringify({ databaseRestoreRehearsal: result.verdict, cleanup: result.cleanup, stages: result.stages, failure: result.failure ?? null, failureStage: result.failureStage, managedMigrationVersions: result.managedMigrationVersions, postgresVersion: result.postgresVersion, restoreDiagnostic: result.restoreDiagnostic, catalogDiagnostic: result.catalogDiagnostic, publicGrantReconciliation: result.publicGrantReconciliation, bootstrapManagedDiagnostic: result.bootstrapManagedDiagnostic, storageHttp: result.storageHttp, storageHttpDiagnostic: result.storageHttpDiagnostic, runId: id }));
  if (result.verdict === 'FAIL') process.exitCode = 1;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || same(args, ['--plan'])) {
    console.log(JSON.stringify({ mode: 'PLAN_ONLY', images: IMAGES, isolation: 'unique internal network; no published ports; tmpfs PGDATA; no app/Auth/email servers', order: ['managed-schema migration-only bootstrap', 'roles.sql', 'schema.sql', 'data.sql', 'baseline Auth triggers', 'catalog/count/Auth/FK validation', 'destroy owned resources'], prerequisite: 'private-run evidence, database hashes, same-snapshot source catalogs/counts, independent review before execute' }));
    return;
  }
  if(args.length===9 && args[0]==='--run' && args[2]==='--execute' && args[3]==='--restore-id' && args[5]==='--storage-attempt' && args[7]==='--adapter-rehearsal') {
    const run=path.resolve(args[1]);
    const {loadIntegratedStorage}=await import('./recovery-storage-backup.mjs');
    const storage=await loadIntegratedStorage(run,args[4],args[6],args[8]);
    const evidence=await preflight(run);
    await execute(run,evidence,{storage});
    return;
  }
  if (![3, 4].includes(args.length) || args[0] !== '--run' || args[2] !== '--execute' || (args.length === 4 && args[3] !== '--bootstrap-only')) fail('USAGE_RUN_ABSOLUTE_PATH_EXECUTE');
  const run = path.resolve(args[1]);
  const evidence = await preflight(run);
  await execute(run, evidence, { bootstrapOnly: args.includes('--bootstrap-only') });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((error) => { console.error(/^[A-Z0-9_]+$/.test(error.message) ? error.message : 'RESTORE_PREFLIGHT_FAILED'); process.exitCode = 1; });
