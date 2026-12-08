# Release 1.0: local integration gate

This workflow starts a disposable Supabase stack inside a GitHub-hosted runner, using the repository's locked CLI and migrations. It does not use a linked project, hosted QA, production credentials, clinical data, or billing changes. It checks the complete local ledger, an empty initial database, and initial administrator provisioning. The existing documents, operational/attachments, budgets and agenda suites then exercise Auth, PostgREST, RLS and Storage with synthetic data. An error in initialization, migration, fixture setup, integration or teardown is a failure, not a pass.

The local gate does not prove production recovery or existing-installation upgrade compatibility. A2/A4 remain blocked until tested recovery and migration validation. No cleanup of production HOMOLOG_ records is authorized. The atomic budget PR #14 remains separate until its own SQL tests pass; do not release it based on this workflow alone.

No remote environment or repository secrets are needed. Run only on disposable GitHub-hosted infrastructure, not on a workstation that might already contain a local stack. Never run these tests against a hosted Supabase project.
