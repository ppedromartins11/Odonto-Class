/** Production Storage recovery. Never logs raw errors, paths, keys or responses. */
import { readFile, realpath, lstat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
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

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || (args.length === 1 && args[0] === '--plan')) {
    console.log(JSON.stringify({ mode: 'PLAN_ONLY', prerequisites: ['DATABASE BACKUP PASS', 'DATABASE INTEGRITY PASS', 'DATABASE RESTORE REHEARSAL PASS including owned cleanup'], credentialSources: 'existing process environment or existing local production environment files; memory only', missingCredential: 'ACTION_REQUIRED: STORAGE_BACKUP_CREDENTIAL', operations: ['GET buckets', 'POST list (read-only, recursive, paginated)', 'GET authenticated object download', 'repeat full inventory and compare', 'local SHA-256 and count/size/etag parity'], persistence: 'private backup root only; hashed filenames; private restore mapping; no-clobber', remoteMutation: false }));
    return;
  }
  if(args.length===5 && args[0]==='--run' && args[2]==='--restore-id' && args[4]==='--probe-only') {
    const gate=await verifyRun(args[1],args[3]);
    console.log(JSON.stringify({databaseRestoreGate:'PASS',databaseIntegrity:'PASS',localProtection:'PASS',bitlockerEvidence:gate.bitlockerEvidence}));
    const credential=await detectExistingCredential(fileURLToPath(new URL('../',import.meta.url)));
    if(!credential) fail('ACTION_REQUIRED_STORAGE_BACKUP_CREDENTIAL');
    console.log(JSON.stringify(await probeStorage(credential,gate)));
    return;
  }
  fail('STORAGE_EXECUTION_NOT_YET_ENABLED');
}

export { PRODUCTION, ORIGIN, exactProductionOrigin, candidateFromEnvironment, detectExistingCredential, requireDatabaseRecoveryPass };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((error) => {
  console.error(/^[A-Z][A-Z0-9_]+$/.test(error.message) ? error.message : 'STORAGE_OPERATION_FAILED_REDACTED');
  process.exitCode = 1;
});
