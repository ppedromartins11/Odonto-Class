/** Production Storage recovery. Never logs raw errors, paths, keys or responses. */
import { readFile, realpath, lstat, mkdir, writeFile } from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { Transform, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import { validateBackupManifest } from './recovery-restore-rehearsal.mjs';
import { parseEnv } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PRODUCTION = 'sqouddqzpmkofenyufuj';
const ORIGIN = `https://${PRODUCTION}.supabase.co`;
const ENV_FILES = ['.env.local', '.env.production', '.env.production.local'];
const KEY_FIELDS = ['PRODUCTION_SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_PRODUCTION_SERVICE_ROLE_KEY', 'PRODUCTION_SERVICE_ROLE_KEY', 'PRODUCTION_SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY'];
const URL_FIELDS = ['PRODUCTION_SUPABASE_URL', 'SUPABASE_PRODUCTION_URL', 'PRODUCTION_STORAGE_URL', 'SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'];
function fail(code) { throw new Error(code); }

function exactProductionOrigin(raw) {
  try {
    const u = new URL(raw);
    return u.origin === ORIGIN && !u.username && !u.password && u.pathname === '/' && !u.search && !u.hash;
  } catch { return false; }
}

// Claim checks select a candidate only; the HTTPS Storage server authenticates the key.
// An anon/publishable key or another project's key is never tried remotely.
function candidateFromEnvironment(env) {
  const productionUrlPresent = URL_FIELDS.some((name) => exactProductionOrigin(env[name]));
  for (const name of KEY_FIELDS) {
    const key = env[name];
    if (typeof key !== 'string' || !key || /[\r\n\0]/.test(key)) continue;
    if (key.startsWith('sb_secret_')) {
      if (productionUrlPresent) return { origin: ORIGIN, key, credentialClass: 'SECRET_KEY' };
      continue;
    }
    try {
      const parts = key.split('.');
      if (parts.length !== 3) continue;
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (claims.role === 'service_role' && claims.ref === PRODUCTION &&
          (!claims.exp || (typeof claims.exp === 'number' && claims.exp > Date.now() / 1000))) {
        return { origin: ORIGIN, key, credentialClass: 'PROJECT_SERVICE_ROLE' };
      }
    } catch { /* Candidate rejected without exposing it. */ }
  }
  return null;
}

async function detectExistingCredential(root, inherited = process.env, read = readFile) {
  const inheritedCandidate = candidateFromEnvironment(inherited);
  if (inheritedCandidate) return inheritedCandidate;
  // Files are evaluated separately. A QA URL/key is never combined with another file.
  for (const name of ENV_FILES) {
    let env;
    try { env = parseEnv(await read(path.join(root, name), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') continue; fail('STORAGE_CREDENTIAL_FILE_UNREADABLE'); }
    const candidate = candidateFromEnvironment(env);
    if (candidate) return candidate;
  }
  return null;
}

async function requireDatabaseRecoveryPass(run, read = readFile) {
  const manifest = JSON.parse(await read(path.join(run, 'manifests', 'database-backup-manifest.json'), 'utf8'));
  if (manifest.sourceProjectRef !== PRODUCTION || manifest.authBackupStrategy !== 'REDUCED AUTH BACKUP' ||
      manifest.tlsMode !== 'verify-full' || manifest.connectionMode !== 'SESSION_POOLER') fail('DATABASE_BACKUP_GATE_NOT_PASS');
  // Root passes the exact independently reviewed restore evidence filename later.
  return manifest;
}

// Explicitly select the reviewed restore report, never the latest file implicitly.
export function validateRestoreEvidence(report, id) {
  const required = ['postgresVersion','managedVersionParity','restore','realtimePermission','publicTables','functions','triggers','policies','tableGrants','constraints','indexes','sequences','authUserColumns','authIdentityColumns','managedSecurity','schema','criticalCounts','authIdentities','storageMetadata','rls','foreignKeys'];
  if (report.runId !== id || report.mode !== 'RESTORE_REHEARSAL' || report.verdict !== 'PASS' || report.cleanup !== 'PASS' ||
      report.failure != null || !required.every(k=>report.stages?.[k]==='PASS') ||
      report.stages?.auth !== 'PASS_WITH_DOCUMENTED_RECOVERY_GAP' ||
      report.isolation?.network !== 'internal' || report.isolation?.publishedPorts !== 0 ||
      report.isolation?.dataStorage !== 'tmpfs' || report.isolation?.productionConnections !== 0) fail('DATABASE_RESTORE_GATE_NOT_PASS');
}
async function readPrivateJson(file) {
  const info=await lstat(file);
  if(!info.isFile() || info.isSymbolicLink() || await realpath(file)!==path.resolve(file)) fail('UNSAFE_EVIDENCE_FILE');
  return JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,''));
}
async function verifyRun(run,id) {
  if (!path.isAbsolute(run) || await realpath(run)!==path.resolve(run) || /onedrive/i.test(run)) fail('UNSAFE_BACKUP_LOCATION');
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id)) fail('RESTORE_ID_REQUIRED');
  const env=Object.fromEntries(['PATH','Path','SystemRoot','SYSTEMROOT','WINDIR','COMSPEC','PATHEXT','USERPROFILE','HOME','TEMP','TMP','APPDATA','LOCALAPPDATA','OneDrive','OneDriveConsumer','OneDriveCommercial'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
  const ps=spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('./recovery/verify-local-protection.ps1',import.meta.url)),'-Run',run],{encoding:'utf8',env,windowsHide:true,timeout:30000});
  if(ps.status!==0) fail('LOCAL_PROTECTION_CHECK_FAILED');
  const protection=JSON.parse(ps.stdout.replace(/^\uFEFF/,''));
  if(!['parentAcl','backupAcl','outsideOneDrive','reparsePoints','bitlocker'].every(k=>protection[k]==='PASS') || !['FRESH_PASS','CHECKPOINT_PASS'].includes(protection.bitlockerEvidence)) fail('LOCAL_PROTECTION_CHECK_FAILED');
  const manifest=await requireDatabaseRecoveryPass(run,async file=>JSON.stringify(await readPrivateJson(file)));
  validateBackupManifest(manifest);
  for(const entry of manifest.files) {
    const file=path.join(run,'database',entry.filename), info=await lstat(file);
    if(!info.isFile() || info.isSymbolicLink() || await realpath(file)!==path.resolve(file) || info.size!==entry.size) fail('DATABASE_INTEGRITY_FAILED');
    const hash=createHash('sha256'); for await(const chunk of createReadStream(file)) hash.update(chunk);
    if(hash.digest('hex')!==entry.sha256) fail('DATABASE_INTEGRITY_FAILED');
  }
  const report=await readPrivateJson(path.join(run,'manifests','database-restore-rehearsal-'+id+'.json'));
  validateRestoreEvidence(report,id);
  const counts=await readPrivateJson(path.join(run,'manifests','source-counts.json'));
  if(!['storage.buckets','storage.objects'].every(k=>Number.isSafeInteger(counts[k])&&counts[k]>=0)) fail('STORAGE_COUNT_EVIDENCE_REQUIRED');
  return {expectedBuckets:counts['storage.buckets'],expectedObjects:counts['storage.objects'],bitlockerEvidence:protection.bitlockerEvidence};
}
async function probeStorage(credential,gate) {
  if(process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0') fail('INSECURE_TLS_ENVIRONMENT');
  const headers={apikey:credential.key,Accept:'application/json'};
  if(credential.credentialClass==='PROJECT_SERVICE_ROLE') headers.Authorization='Bearer '+credential.key;
  const response=await fetch(ORIGIN+'/storage/v1/bucket',{method:'GET',headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});
  if(!response.ok) fail('STORAGE_PROBE_HTTP_'+response.status);
  const buckets=await response.json();
  if(!Array.isArray(buckets) || buckets.some(b=>!b||typeof b.id!=='string') || new Set(buckets.map(b=>b.id)).size!==buckets.length) fail('INVALID_STORAGE_BUCKET_RESPONSE');
  if(buckets.length!==gate.expectedBuckets) fail('STORAGE_BUCKET_COUNT_DRIFT');
  return {storageCredential:'PASS',credentialClass:credential.credentialClass,bucketCount:buckets.length,expectedObjects:gate.expectedObjects,storageBackup:'NOT_RUN',remoteMutation:false};
}

const sha = value => createHash('sha256').update(value).digest('hex');
const canonical = rows => JSON.stringify([...rows].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))));
function decodeCopy(value) {
  if(value==='\\N') return null;
  // Reject unreviewed octal/hex COPY escapes rather than silently changing keys.
  if(/\\(?:[0-7]|x)/.test(value.replace(/\\\\/g,''))) fail('UNSUPPORTED_STORAGE_COPY_ESCAPE');
  return value.replace(/\\(.)/g,(_,ch)=>({b:'\b',f:'\f',n:'\n',r:'\r',t:'\t',v:'\v','\\':'\\'}[ch]??ch));
}
function validKey(name) {
  return typeof name==='string' && name.length>0 && !/[\u0000-\u001f\u007f\\]/.test(name) &&
    name.split('/').every(p=>p && p!=='.' && p!=='..');
}
function normalizeMetadata(metadata) {
  const size=metadata?.size;
  const raw=metadata?.eTag??metadata?.etag;
  if(!Number.isSafeInteger(size)||size<0||typeof raw!=='string'||!raw.length) fail('STORAGE_METADATA_INCOMPLETE');
  return {size,etag:raw.replace(/^"|"$/g,'')};
}
export async function snapshotStorage(file,gate) {
  const buckets=[],objects=[]; let active=null, columns=null, seen=new Set();
  const lines=createInterface({input:createReadStream(file),crlfDelay:Infinity});
  for await(const line of lines) {
    if(active) {
      if(line==='\\.') {active=null;columns=null;continue;}
      if(active==='other') continue;
      const cells=line.split('\t').map(decodeCopy);
      if(cells.length!==columns.length) fail('STORAGE_COPY_ROW_INVALID');
      const row=Object.fromEntries(columns.map((name,i)=>[name,cells[i]]));
      if(active==='buckets') {
        if(!validKey(row.id)||row.id.includes('/')) fail('INVALID_BUCKET_ID');
        buckets.push(row.id);
      } else {
        if(!validKey(row.bucket_id)||row.bucket_id.includes('/')||!validKey(row.name)||!row.id) fail('INVALID_STORAGE_OBJECT_KEY');
        objects.push({bucket:row.bucket_id,name:row.name,id:row.id, ...normalizeMetadata(JSON.parse(row.metadata))});
      }
      continue;
    }
    if(!line.startsWith('COPY ')) continue;
    const m=/^COPY "storage"\."(buckets|objects)" \((.+)\) FROM stdin;$/.exec(line);
    if(!m) { if(/ FROM stdin;$/.test(line)) active='other'; continue; }
    if(seen.has(m[1])) fail('DUPLICATE_STORAGE_COPY');
    seen.add(m[1]);active=m[1];
    columns=m[2].split(', ').map(col=>{if(!/^"[a-z_][a-z0-9_]*"$/.test(col)) fail('STORAGE_COPY_COLUMN_INVALID');return col.slice(1,-1);});
  }
  if(active||seen.size!==2||buckets.length!==gate.expectedBuckets||objects.length!==gate.expectedObjects||new Set(buckets).size!==buckets.length||new Set(objects.map(o=>JSON.stringify([o.bucket,o.name]))).size!==objects.length||objects.some(o=>!buckets.includes(o.bucket))) fail('STORAGE_SNAPSHOT_COUNT_MISMATCH');
  return {buckets,objects};
}
function storageClient(credential) {
  if(process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0') fail('INSECURE_TLS_ENVIRONMENT');
  const headers={apikey:credential.key,Accept:'application/json'};
  if(credential.credentialClass==='PROJECT_SERVICE_ROLE') headers.Authorization='Bearer '+credential.key;
  return async (endpoint, body) => {
    const response=await fetch(ORIGIN+'/storage/v1/'+endpoint,{method:body===undefined?'GET':'POST',headers:{...headers,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(120000)});
    if(!response.ok) fail('STORAGE_HTTP_'+response.status);
    return response;
  };
}
async function inventory(client,gate) {
  const bucketRows=await (await client('bucket')).json();
  if(!Array.isArray(bucketRows)||bucketRows.length!==gate.expectedBuckets) fail('STORAGE_BUCKET_COUNT_DRIFT');
  const buckets=bucketRows.map(b=>b.id), objects=[];
  if(new Set(buckets).size!==buckets.length||buckets.some(b=>!validKey(b)||b.includes('/'))) fail('INVALID_BUCKET_ID');
  let requests=0;
  for(const bucket of buckets) {
    const pending=[''], visited=new Set();
    while(pending.length) {
      const prefix=pending.shift();
      if(visited.has(prefix)) fail('DUPLICATE_STORAGE_PREFIX');
      visited.add(prefix);
      for(let offset=0;;offset+=100) {
        if(++requests>10000) fail('STORAGE_INVENTORY_LIMIT');
        const rows=await (await client('object/list/'+encodeURIComponent(bucket),{prefix,limit:100,offset,sortBy:{column:'name',order:'asc'}})).json();
        if(!Array.isArray(rows)||rows.length>100) fail('INVALID_STORAGE_LIST');
        for(const row of rows) {
          if(!validKey(row.name)||row.name.includes('/')) fail('INVALID_STORAGE_LIST_NAME');
          const name=prefix?prefix+'/'+row.name:row.name;
          if(row.id===null&&row.metadata===null) pending.push(name);
          else {
            if(typeof row.id!=='string'||!row.id) fail('INVALID_STORAGE_LIST_OBJECT');
            objects.push({bucket,name,id:row.id,...normalizeMetadata(row.metadata)});
            if(objects.length>gate.expectedObjects) fail('STORAGE_OBJECT_COUNT_DRIFT');
          }
        }
        if(rows.length<100) break;
      }
    }
  }
  if(objects.length!==gate.expectedObjects||new Set(objects.map(o=>JSON.stringify([o.bucket,o.name]))).size!==objects.length) fail('STORAGE_OBJECT_COUNT_DRIFT');
  return {buckets,objects};
}
export function assertInventoryParity(snapshot, live) {
  if(canonical(snapshot.buckets)!==canonical(live.buckets)||canonical(snapshot.objects)!==canonical(live.objects)) fail('STORAGE_SNAPSHOT_DRIFT');
}
async function hashLocal(file) {
  const h=createHash('sha256'); let size=0;
  for await(const chunk of createReadStream(file)) {h.update(chunk);size+=chunk.length;}
  return {sha256:h.digest('hex'),size};
}
async function backupStorage(run,id,credential,gate) {
  const source=await snapshotStorage(path.join(run,'database','data.sql'),gate);
  const client=storageClient(credential);
  const before=await inventory(client,gate);
  assertInventoryParity(source,before);
  // Each attempt gets a private fresh directory. Failed attempts have no PASS manifest.
  const attempt=randomUUID(), dir=path.join(run,'storage',attempt);
  await mkdir(dir,{recursive:false,mode:0o700});
  const mapping=[];
  for(const object of before.objects) {
    const key=sha(JSON.stringify([object.bucket,object.name])), file=path.join(dir,key+'.bin');
    const endpoint='object/authenticated/'+[object.bucket,...object.name.split('/')].map(encodeURIComponent).join('/');
    const response=await client(endpoint);
    const etag=response.headers.get('etag')?.replace(/^"|"$/g,'');
    if(etag!==object.etag||!response.body) fail('STORAGE_DOWNLOAD_ETAG_MISMATCH');
    let size=0;const hash=createHash('sha256');
    const meter=new Transform({transform(chunk,enc,cb){size+=chunk.length;if(size>object.size)return cb(new Error('STORAGE_DOWNLOAD_SIZE_MISMATCH'));hash.update(chunk);cb(null,chunk);}});
    await pipeline(Readable.fromWeb(response.body),meter,createWriteStream(file,{flags:'wx',mode:0o600}));
    const digest=hash.digest('hex'), check=await hashLocal(file);
    if(size!==object.size||check.size!==size||check.sha256!==digest) fail('STORAGE_DOWNLOAD_INTEGRITY_FAILED');
    mapping.push({...object,file:key+'.bin',sha256:digest});
  }
  const after=await inventory(client,gate);
  assertInventoryParity(source,after);
  const report={timestamp:new Date().toISOString(),sourceProjectRef:PRODUCTION,restoreId:id,attempt,storageBackup:'PASS',storageIntegrity:'PASS',snapshotParity:'PASS',inventoryParity:'PASS',remoteMutation:false,buckets:before.buckets,objects:mapping};
  await writeFile(path.join(dir,'storage-manifest.json'),JSON.stringify(report,null,2),{flag:'wx',mode:0o600});
  return {storageBackup:'PASS',storageIntegrity:'PASS',snapshotParity:'PASS',inventoryParity:'PASS',bucketCount:before.buckets.length,objectCount:mapping.length,totalBytes:mapping.reduce((n,o)=>n+o.size,0),attempt,remoteMutation:false};
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || (args.length === 1 && args[0] === '--plan')) {
    console.log(JSON.stringify({ mode: 'PLAN_ONLY', prerequisites: ['DATABASE BACKUP PASS', 'DATABASE INTEGRITY PASS', 'DATABASE RESTORE REHEARSAL PASS including owned cleanup'], credentialSources: 'existing process environment or existing local production environment files; memory only', missingCredential: 'ACTION_REQUIRED: STORAGE_BACKUP_CREDENTIAL', operations: ['GET buckets', 'POST list (read-only, recursive, paginated)', 'GET authenticated object download', 'repeat full inventory and compare', 'local SHA-256 and count/size/etag parity'], persistence: 'private backup root only; hashed filenames; private restore mapping; no-clobber', remoteMutation: false }));
    return;
  }
  if(args.length===5 && args[0]==='--run' && args[2]==='--restore-id' && ['--probe-only','--backup'].includes(args[4])) {
    const gate=await verifyRun(args[1],args[3]);
    console.log(JSON.stringify({databaseRestoreGate:'PASS',databaseIntegrity:'PASS',localProtection:'PASS',bitlockerEvidence:gate.bitlockerEvidence}));
    const credential=await detectExistingCredential(fileURLToPath(new URL('../',import.meta.url)));
    if(!credential) fail('ACTION_REQUIRED_STORAGE_BACKUP_CREDENTIAL');
    console.log(JSON.stringify(args[4]==='--backup'?await backupStorage(args[1],args[3],credential,gate):await probeStorage(credential,gate)));
    return;
  }
  fail('STORAGE_EXECUTION_NOT_YET_ENABLED');
}

export { PRODUCTION, ORIGIN, exactProductionOrigin, candidateFromEnvironment, detectExistingCredential, requireDatabaseRecoveryPass };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((error) => {
  console.error(/^[A-Z][A-Z0-9_]+$/.test(error.message) ? error.message : 'STORAGE_OPERATION_FAILED_REDACTED');
  process.exitCode = 1;
});
