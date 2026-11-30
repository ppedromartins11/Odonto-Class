/**
 * Disposable release lab on a GitHub-hosted runner. No hosted project,
 * production secrets, backups or external credentials are accepted.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readdir, copyFile, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { Client } from "pg";
import { createClient } from "@supabase/supabase-js";
import { migrationVersionsFromFiles, LOCAL_VERSIONS, exactVersions } from "../recovery/production-baseline.mjs";

const root = process.cwd();
const cli = resolve(root, "node_modules/supabase/dist/supabase.js");
const localEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(PATH|Path|HOME|USER|LOGNAME|LANG|LC_[A-Z_]+|TMPDIR|TMP|TEMP|CI|TERM|RUNNER_TEMP|GITHUB_ACTIONS|RUNNER_ENVIRONMENT|SYSTEMROOT|SystemRoot)$/.test(key)));
const allowedApi = "http://127.0.0.1:54321";
const ack = "I_ACKNOWLEDGE_FAKE_DATA_ONLY";

function command(exe, args, env = localEnv, stdio = "pipe") {
  const result = spawnSync(exe, args, { cwd: root, env, encoding: "utf8", stdio, maxBuffer: 32 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    // Only local synthetic CLI diagnostics; never display CLI stdout (local keys).
    if (stdio === "pipe" && typeof result.stderr === "string") {
      const diagnostic = result.stderr.split("\n").filter(line =>
        /error|failed|migration|SQLSTATE/i.test(line) && !/token|key|password|postgresql:\/\//i.test(line)).slice(-12).join("\n");
      if (diagnostic) console.error(diagnostic.slice(0, 2500));
    }
    throw new Error("LOCAL_LAB_COMMAND_FAILED:" + (args[1] ?? args[0] ?? "unknown"));
  }
  return result.stdout;
}

async function main() {
  if (process.argv.slice(2).join(" ") !== "--github-hosted-disposable" ||
      process.env.GITHUB_ACTIONS !== "true" ||
      process.env.RUNNER_ENVIRONMENT !== "github-hosted" || !process.env.RUNNER_TEMP)
    throw new Error("DISPOSABLE_GITHUB_RUNNER_REQUIRED");
  const workdir = await mkdtemp(join(process.env.RUNNER_TEMP, "odonto-v1-"));
  const local = (args) => command(process.execPath, [cli, ...args, "--workdir", workdir]);
  let db;
  let startAttempted = false;
  try {
    local(["init"]);
    const migrations = join(workdir, "supabase", "migrations");
    await mkdir(migrations, { recursive: true });
    const source = join(root, "supabase", "migrations");
    const files = (await readdir(source)).filter(name => name.endsWith(".sql"));
    assert.ok(exactVersions(migrationVersionsFromFiles(files), LOCAL_VERSIONS), "REPOSITORY_MIGRATION_DRIFT");
    for (const file of files) await copyFile(join(source, file), join(migrations, file));
    startAttempted = true;
    console.log("Starting disposable local Supabase (no hosted project)...");
    local(["start"]);
    const status = JSON.parse(local(["status", "-o", "json"]));
    assert.equal(status.API_URL, allowedApi, "LOCAL_API_ORIGIN_MISMATCH");
    const dbUrl = new URL(status.DB_URL);
    assert.equal(dbUrl.protocol, "postgresql:");
    assert.equal(dbUrl.hostname, "127.0.0.1");
    assert.equal(dbUrl.port, "54322");
    assert.equal(dbUrl.pathname, "/postgres");
    assert.equal(dbUrl.username, "postgres");
    assert.equal(dbUrl.search, "");
    assert.equal(dbUrl.hash, "");
    assert.ok(status.ANON_KEY && status.SERVICE_ROLE_KEY, "LOCAL_LEGACY_KEYS_MISSING");
    db = new Client({ connectionString: status.DB_URL, connectionTimeoutMillis: 10000 });
    await db.connect();
    const ledger = (await db.query("select version::text as version from supabase_migrations.schema_migrations order by version")).rows.map(row => row.version);
    assert.ok(exactVersions(ledger, LOCAL_VERSIONS), "LOCAL_MIGRATIONS_NOT_FULLY_APPLIED");
    const counts = (await db.query("select (select count(*)::int from auth.users) as users, (select count(*)::int from public.usuarios) as profiles, (select count(*)::int from public.pacientes) as patients")).rows[0];
    assert.deepEqual(counts, { users: 0, profiles: 0, patients: 0 }, "LAB_NOT_EMPTY");
    console.log("LOCAL_MIGRATIONS_PASS: " + ledger.length + " migrations");
    // Bootstrap only the first synthetic admin through the same token gate as 0032.
    const email = "qa_release_" + randomUUID() + "@example.com";
    const password = "Qa-" + randomBytes(32).toString("base64url") + "!9";
    const token = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    await db.query("insert into bootstrap_private.initial_admin_authorization (email,nome,token_hash,expires_at) values($1,$2,$3,clock_timestamp()+interval '10 minutes')", [email, "QA_RELEASE_INITIAL_ADMIN", tokenHash]);
    const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } };
    const service = createClient(status.API_URL, status.SERVICE_ROLE_KEY, clientOptions);
    const initial = await service.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { initial_admin_bootstrap_token: token } });
    if (initial.error || !initial.data.user) throw new Error("LOCAL_INITIAL_ADMIN_BOOTSTRAP_FAILED");
    const profile = await db.query("select count(*)::int as n from public.usuarios where id=$1 and perfil='administrador' and status='ativo'", [initial.data.user.id]);
    assert.equal(profile.rows[0].n, 1, "LOCAL_INITIAL_ADMIN_PROFILE_MISSING");
    const login = createClient(status.API_URL, status.ANON_KEY, clientOptions);
    const signed = await login.auth.signInWithPassword({ email, password });
    if (signed.error || signed.data.user?.id !== initial.data.user.id) throw new Error("LOCAL_INITIAL_ADMIN_LOGIN_FAILED");
    await login.auth.signOut();
    console.log("LOCAL_BOOTSTRAP_PASS");
    await db.end(); db = undefined;
    const testEnv = {
      ...localEnv,
      SUPABASE_TEST_HOMOLOGATION: ack,
      SUPABASE_TEST_ENVIRONMENT: "local",
      SUPABASE_TEST_URL: status.API_URL,
      NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
      SUPABASE_TEST_DB_URL: status.DB_URL,
      SUPABASE_TEST_ANON_KEY: status.ANON_KEY,
      SUPABASE_TEST_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
      SUPABASE_TEST_ADMIN_EMAIL: email,
      SUPABASE_TEST_ADMIN_PASSWORD: password,
    };
    command("npm", ["run", "test:integration", "--",
      "tests/integration/documents-official.authorization.test.ts",
      "tests/integration/operational.authorization.test.ts",
      "tests/integration/budgets.authorization.test.ts",
      "tests/integration/agenda-return-consistency.test.ts"], testEnv, "inherit");
    console.log("LOCAL_RELEASE_INTEGRATION_PASS");
  } finally {
    if (db) await db.end();
    // Only this disposable local stack; do not invoke any remote cleanup.
    if (startAttempted) local(["stop", "--no-backup"]);
    await rm(workdir, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error("LOCAL_RELEASE_LAB_FAILED:", /^[A-Z0-9_: -]+$/.test(error.message) ? error.message : error.name);
  process.exitCode = 1;
});
