import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { APPLIED_VERSIONS, LOCAL_VERSIONS, PENDING_VERSIONS, EXPECTED_COUNT, EXPECTED_MAX, exactVersions, migrationVersionsFromFiles } from './production-baseline.mjs';

test('repo migration filenames match the reviewed production and pending ledger exactly', async () => {
  const versions = migrationVersionsFromFiles(await readdir('supabase/migrations'));
  assert.deepEqual(versions, LOCAL_VERSIONS);
  assert.equal(EXPECTED_COUNT, 34);
  assert.equal(EXPECTED_MAX, '20261124031011');
  assert.deepEqual(versions.filter(v => !APPLIED_VERSIONS.includes(v)), PENDING_VERSIONS);
});
test('rejects duplicate versions and malformed SQL migration filenames', () => {
  assert.throws(() => migrationVersionsFromFiles(['0031_a.sql','0031_b.sql']), /DUPLICATE_MIGRATION_VERSION/);
  assert.throws(() => migrationVersionsFromFiles(['not_versioned.sql']), /UNRECOGNIZED_MIGRATION_FILENAME/);
  assert.equal(exactVersions([...APPLIED_VERSIONS,'0034'],APPLIED_VERSIONS),false);
  assert.equal(exactVersions([...APPLIED_VERSIONS].reverse(),APPLIED_VERSIONS),false);
});
