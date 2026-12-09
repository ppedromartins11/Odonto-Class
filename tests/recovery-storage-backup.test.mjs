import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { snapshotStorage, assertInventoryParity, validateRestoreEvidence, candidateFromEnvironment, exactProductionOrigin, detectExistingCredential, ORIGIN, PRODUCTION } from '../scripts/recovery-storage-backup.mjs';

const token = (ref, role = 'service_role') => `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify({ref,role})).toString('base64url')}.fake-signature`;
test('accepts only exact Production HTTPS origin', () => {
  assert.equal(exactProductionOrigin(ORIGIN), true);
  for (const value of [ORIGIN.replace('https:', 'http:'), `${ORIGIN}/private`, `${ORIGIN}?secret=x`, ORIGIN.replace('.co', '.co.attacker.invalid'), `https://user:pass@${PRODUCTION}.supabase.co`]) assert.equal(exactProductionOrigin(value), false);
});
test('never selects QA, DR, anon or publishable credentials', () => {
  for (const key of [token('zxvpyxvhymuibaxgxetf'), token('qprzxkolbbnqfopamfhj'), token(PRODUCTION, 'anon'), 'sb_publishable_fake', 'malformed']) assert.equal(candidateFromEnvironment({SUPABASE_SERVICE_ROLE_KEY:key,NEXT_PUBLIC_SUPABASE_URL:ORIGIN}), null);
  assert.equal(candidateFromEnvironment({SUPABASE_SERVICE_ROLE_KEY:token(PRODUCTION)}).credentialClass, 'PROJECT_SERVICE_ROLE');
});
test('opaque secret requires same-source exact Production URL', () => {
  assert.equal(candidateFromEnvironment({SUPABASE_SECRET_KEY:'sb_secret_fake'}), null);
  assert.equal(candidateFromEnvironment({SUPABASE_SECRET_KEY:'sb_secret_fake',NEXT_PUBLIC_SUPABASE_URL:'https://zxvpyxvhymuibaxgxetf.supabase.co'}), null);
  assert.equal(candidateFromEnvironment({SUPABASE_SECRET_KEY:'sb_secret_fake',NEXT_PUBLIC_SUPABASE_URL:ORIGIN}).credentialClass, 'SECRET_KEY');
});
test('does not mix credentials between files and never accesses network', async () => {
  const files = new Map([['.env.local','SUPABASE_SECRET_KEY=sb_secret_fake'],['.env.production',`NEXT_PUBLIC_SUPABASE_URL=${ORIGIN}`]]);
  const read = async (name) => { const value = files.get(name.split(/[\\/]/).at(-1)); if (value === undefined) throw Object.assign(new Error('missing'),{code:'ENOENT'}); return value; };
  assert.equal(await detectExistingCredential('/fake',{},read), null);
  files.set('.env.production.local', `SUPABASE_SERVICE_ROLE_KEY=${token(PRODUCTION)}`);
  assert.equal((await detectExistingCredential('/fake',{},read)).credentialClass, 'PROJECT_SERVICE_ROLE');
});


test('storage gate requires full restore approval, isolation and explicit report ID', () => {
  const id='3b1cc4c8-1fd9-42e9-8731-e1dcb6ae52e1';
  const stages=Object.fromEntries(['postgresVersion','managedVersionParity','restore','realtimePermission','publicTables','functions','triggers','policies','tableGrants','constraints','indexes','sequences','authUserColumns','authIdentityColumns','managedSecurity','schema','criticalCounts','authIdentities','storageMetadata','rls','foreignKeys'].map(k=>[k,'PASS']));
  stages.auth='PASS_WITH_DOCUMENTED_RECOVERY_GAP';
  const report={runId:id,mode:'RESTORE_REHEARSAL',verdict:'PASS',cleanup:'PASS',stages,isolation:{network:'internal',publishedPorts:0,dataStorage:'tmpfs',productionConnections:0}};
  assert.doesNotThrow(()=>validateRestoreEvidence(report,id));
  for(const changed of [{...report,runId:'other'},{...report,mode:'BOOTSTRAP_DIAGNOSTIC'},{...report,cleanup:'FAIL'},{...report,stages:{...stages,rls:'FAIL'}},{...report,isolation:{...report.isolation,publishedPorts:1}}]) assert.throws(()=>validateRestoreEvidence(changed,id),/DATABASE_RESTORE_GATE_NOT_PASS/);
});


test('storage snapshot reads exact keys and metadata from COPY, not unrelated rows',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'storage-synthetic-'));
  try {
    const file=path.join(dir,'data.sql');
    const text=['COPY "public"."other" ("name") FROM stdin;','COPY "storage"."objects" ("id") FROM stdin;','\\.',
      'COPY "storage"."buckets" ("id") FROM stdin;','test-bucket','\\.',
      'COPY "storage"."objects" ("id", "bucket_id", "name", "metadata") FROM stdin;',
      ['id-1','test-bucket','folder/file.pdf',JSON.stringify({size:3,eTag:'"abc"'})].join('\t').replace(/\\/g,'\\\\'),'\\.'].join('\n')+'\n';
    await writeFile(file,text);
    const snapshot=await snapshotStorage(file,{expectedBuckets:1,expectedObjects:1});
    assert.deepEqual(snapshot,{buckets:['test-bucket'],objects:[{id:'id-1',bucket:'test-bucket',name:'folder/file.pdf',size:3,etag:'abc'}]});
    assert.doesNotThrow(()=>assertInventoryParity(snapshot,structuredClone(snapshot)));
    for(const change of [{name:'other.pdf'},{size:4},{etag:'def'},{id:'id-2'}]) assert.throws(()=>assertInventoryParity(snapshot,{...snapshot,objects:[{...snapshot.objects[0],...change}]}),/STORAGE_SNAPSHOT_DRIFT/);
    await assert.rejects(snapshotStorage(file,{expectedBuckets:1,expectedObjects:2}),/STORAGE_SNAPSHOT_COUNT_MISMATCH/);
  } finally {await rm(dir,{recursive:true,force:true});}
});


test('offline recovery retains version and content metadata from the SQL snapshot',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'storage-recovery-synthetic-'));
  try {
    const file=path.join(dir,'data.sql');
    const lines=['COPY "storage"."buckets" ("id") FROM stdin;','test-bucket','\\.',
      'COPY "storage"."objects" ("id", "bucket_id", "name", "metadata", "version") FROM stdin;',
      ['id-1','test-bucket','folder/file.pdf',JSON.stringify({size:3,eTag:'"abc"',mimetype:'application/pdf',cacheControl:'max-age=3600'}),'version-1'].join('\t').replace(/\\/g,'\\\\'),'\\.'];
    await writeFile(file,lines.join('\n')+'\n');
    const gate={expectedBuckets:1,expectedObjects:1};
    const basic=await snapshotStorage(file,gate);
    assert.equal(basic.objects[0].recovery,undefined);
    const enriched=await snapshotStorage(file,gate,{includeRecoveryMetadata:true});
    assert.deepEqual(enriched.objects[0].recovery,{version:'version-1',contentType:'application/pdf',cacheControl:'max-age=3600',contentEncoding:undefined});
    await writeFile(file,lines.join('\n').replace('version-1','../invalid')+'\n');
    await assert.rejects(snapshotStorage(file,gate,{includeRecoveryMetadata:true}),/STORAGE_VERSION_EVIDENCE_REQUIRED/);
  } finally {await rm(dir,{recursive:true,force:true});}
});
