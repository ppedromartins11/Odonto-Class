// Approved, read-only inventory of clinica on 2026-11-30. Changes require a
// new catalog review; never derive the allowed remote state from the remote itself.
export const EXPECTED_SERVER = '17.11';
export const APPLIED_VERSIONS = Object.freeze([
  ...Array.from({length:31}, (_, i) => String(i + 1).padStart(4, '0')),
  '20261123133303', '20261124022940', '20261124031011',
]);
export const PENDING_VERSIONS = Object.freeze(['0032', '0033', '0034']);
export const EXPECTED_COUNT = APPLIED_VERSIONS.length;
export const EXPECTED_MAX = APPLIED_VERSIONS.at(-1);
export const LOCAL_VERSIONS = Object.freeze([...APPLIED_VERSIONS, ...PENDING_VERSIONS].sort());

export const exactVersions = (actual, expected) =>
  Array.isArray(actual) && actual.length === expected.length &&
  actual.every((value, index) => value === expected[index]);

export function migrationVersionsFromFiles(files) {
  const versions = files.filter(name => name.endsWith('.sql')).map(name => {
    const match = name.match(/^([0-9]{4}|[0-9]{14})_.+\.sql$/);
    if (!match) throw new Error('UNRECOGNIZED_MIGRATION_FILENAME');
    return match[1];
  }).sort();
  if (new Set(versions).size !== versions.length) throw new Error('DUPLICATE_MIGRATION_VERSION');
  return versions;
}
