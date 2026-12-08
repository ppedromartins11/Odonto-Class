/**
 * Disposable release lab on a GitHub-hosted runner. No hosted project,
 * production secrets, backups or external credentials are accepted.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readdir, copyFile, rm, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServerClient } from "@supabase/ssr";
import { elevateQaAdminToAal2 } from "../tests/integration/helpers.ts";
import { resolve, join } from "node:path";
import { Client } from "pg";
import { createClient } from "@supabase/supabase-js";
import { migrationVersionsFromFiles, LOCAL_VERSIONS, exactVersions } from "./recovery/production-baseline.mjs";

const root = process.cwd();
const cli = resolve(root, "node_modules/supabase/dist/supabase.js");
const localEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(PATH|Path|HOME|USER|LOGNAME|LANG|LC_[A-Z_]+|TMPDIR|TMP|TEMP|CI|TERM|RUNNER_TEMP|GITHUB_ACTIONS|RUNNER_ENVIRONMENT|SYSTEMROOT|SystemRoot)$/.test(key)));
const allowedApi = "http://127.0.0.1:54321";
const origin = "http://127.0.0.1:4174";
const require = createRequire(join(process.env.RUNNER_TEMP ?? "/invalid", "odonto-ux-deps", "package.json"));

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
  const mode = process.argv.slice(2).join(" ");
  const atomicBrowser = mode === "--github-hosted-disposable --budget-atomic-browser";
  const atomicCandidate = mode === "--github-hosted-disposable --budget-atomic" || atomicBrowser;
  const integrationOnly = mode === "--github-hosted-disposable --integration" || (atomicCandidate && !atomicBrowser);
  if ((mode !== "--github-hosted-disposable" && !integrationOnly && !atomicBrowser) ||
      process.env.GITHUB_ACTIONS !== "true" ||
      process.env.RUNNER_ENVIRONMENT !== "github-hosted" || !process.env.RUNNER_TEMP)
    throw new Error("DISPOSABLE_GITHUB_RUNNER_REQUIRED");
  const workdir = await mkdtemp(join(process.env.RUNNER_TEMP, "odonto-v1-"));
  const local = (args) => command(process.execPath, [cli, ...args, "--workdir", workdir]);
  let db;
  let browser;
  let app;
  let startAttempted = false;
  try {
    // Generated TOML belongs only to this temporary workdir.
    for (const name of [".env", ".env.local", ".env.production", ".env.production.local", ".env.test", ".env.test.local", ".env.development", ".env.development.local"]) {
      try { await readFile(join(root, name)); throw new Error("UNEXPECTED_ENV_FILE"); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    if (Object.keys(process.env).some(key => /SUPABASE|VERCEL_TOKEN/i.test(key))) throw new Error("UNEXPECTED_BACKEND_ENV");
    local(["init"]);
    const configPath = join(workdir, "supabase", "config.toml");
    let config = await readFile(configPath, "utf8");
    const section = /^\[auth\.mfa\.totp\]\s*\r?\n([\s\S]*?)(?=^\[|$(?![\s\S]))/m;
    assert.equal((config.match(/^\[auth\.mfa\.totp\]/gm) ?? []).length, 1, "TOTP_CONFIG_SECTION");
    config = config.replace(section, (whole, body) => {
      for (const key of ["enroll_enabled", "verify_enabled"]) {
        const pattern = new RegExp("^" + key + "\\s*=\\s*(?:true|false)\\s*$", "gm");
        assert.equal((body.match(pattern) ?? []).length, 1, "TOTP_CONFIG_KEY");
        body = body.replace(pattern, key + " = true");
      }
      return "[auth.mfa.totp]\n" + body;
    });
    await writeFile(configPath, config);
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
    if (atomicCandidate) {
      // Only after the loopback and empty-database guards above. This is not
      // in the migration ledger and must never be installed on a hosted DB.
      const candidate = await readFile(join(root, "tests", "fixtures", "budget-atomic-candidate.sql"), "utf8");
      await db.query(candidate);
      await db.query("notify pgrst, 'reload schema'");
      console.log("ATOMIC_BUDGET_CANDIDATE_INSTALLED_LOCAL_ONLY");
    }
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
    if (integrationOnly) {
      // Use the same already-proven local MFA configuration and empty database
      // as the browser laboratory. Never inherit remote project settings.
      const testEnv = {
        ...localEnv,
        SUPABASE_TEST_HOMOLOGATION: "I_ACKNOWLEDGE_FAKE_DATA_ONLY",
        SUPABASE_TEST_ENVIRONMENT: "local",
        SUPABASE_TEST_URL: status.API_URL,
        NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
        SUPABASE_TEST_DB_URL: status.DB_URL,
        SUPABASE_TEST_ANON_KEY: status.ANON_KEY,
        SUPABASE_TEST_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
        SUPABASE_TEST_ADMIN_EMAIL: email,
        SUPABASE_TEST_ADMIN_PASSWORD: password,
      };
      const suites = atomicCandidate ? ["tests/integration/budgets.authorization.test.ts"] : [
        "tests/integration/documents-official.authorization.test.ts",
        "tests/integration/operational.authorization.test.ts",
        "tests/integration/budgets.authorization.test.ts",
        "tests/integration/agenda-return-consistency.test.ts",
      ];
      if (atomicCandidate) testEnv.BUDGET_ATOMIC_LOCAL_CANDIDATE = "1";
      command("npm", ["run", "test:integration", "--", ...suites], testEnv, "inherit");
      console.log("LOCAL_RELEASE_INTEGRATION_PASS");
      return;
    }
    const authCookies = new Map();
    const admin = createServerClient(status.API_URL, status.ANON_KEY, {
      cookies: {
        getAll: () => [...authCookies].map(([name, value]) => ({ name, value })),
        setAll: values => { for (const { name, value, options } of values) {
          if (options?.maxAge === 0) authCookies.delete(name); else authCookies.set(name, value);
        }},
      },
    });
    assert.equal((await admin.auth.signInWithPassword({ email, password })).error, null, "ADMIN_SIGN_IN");
    await elevateQaAdminToAal2(admin);
    assert.equal((await admin.auth.mfa.getAuthenticatorAssuranceLevel()).data?.currentLevel, "aal2", "ADMIN_AAL2");
    const credentials = {};
    for (const role of ["recepcao", "dentista"]) {
      const identity = { email: "qa_" + role + "_" + randomUUID() + "@example.com", password: "Qa-" + randomBytes(24).toString("base64url") + "!9" };
      const invite = await admin.rpc("prepare_user_invitation", { p_email: identity.email, p_nome: "QA_UX_" + role, p_perfil: role });
      if (invite.error || !invite.data) throw new Error("LOCAL_INVITATION_FAILED:" + role);
      const generated = await service.auth.admin.generateLink({ type: "invite", email: identity.email, options: { data: { provisioning_token: invite.data.token } } });
      if (generated.error || !generated.data.user) throw new Error("LOCAL_USER_FAILED:" + role);
      const updated = await service.auth.admin.updateUserById(generated.data.user.id, { password: identity.password, email_confirm: true });
      if (updated.error) throw new Error("LOCAL_USER_PASSWORD_FAILED:" + role);
      credentials[role] = identity;
    }
    console.log("LOCAL_REAL_AUTH_PASS: synthetic roles and real administrative MFA");
    const env = {
      ...localEnv,
      NEXT_PUBLIC_SUPABASE_URL: allowedApi,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: status.ANON_KEY,
      SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
      NEXT_PUBLIC_SITE_URL: origin,
      NEXT_TELEMETRY_DISABLED: "1",
    };
    console.log("Building full application against local stack...");
    command("npm", ["run", "build"], env);
    app = spawn(process.execPath, [resolve(root, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", "4174"], { cwd: root, env, stdio: "ignore" });
    for (let i = 0; i < 100; i++) {
      if (app.exitCode !== null) throw new Error("NEXT_SERVER_EXITED");
      try { const response = await fetch(origin + "/login"); if (response.ok) break; } catch { /* starting */ }
      if (i === 99) throw new Error("NEXT_SERVER_NOT_READY");
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    const { chromium } = require("playwright");
    const axePath = require.resolve("axe-core/axe.min.js");
    browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
    const routes = ["/dashboard","/agenda","/pacientes","/retornos","/tarefas","/documentos","/estoque","/validade","/esterilizacao","/orcamentos","/financeiro","/ajuda","/pacientes/novo","/documentos/novo","/orcamentos/novo"];
    const errors = [];
    const blocked = [];
    const findings = [];
    let patientId;
    async function contextFor() {
      const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, reducedMotion: "reduce" });
      await context.route("**/*", route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin && url.origin !== allowedApi) { blocked.push(url.origin); return route.abort(); }
        return route.continue();
      });
      return context;
    }
    async function checkFit(page, path, role) {
      // Measure after responsive styles, fonts and layout frames settle.
      // Do not hide or tolerate persistent document overflow.
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      const layout = await page.evaluate(() => ({
        viewport: innerWidth, document: document.documentElement.scrollWidth,
        overflowing: Array.from(document.querySelectorAll("body *")).filter(el => {
          const box = el.getBoundingClientRect();
          return box.width > 0 && (box.right > innerWidth + 2 || el.scrollWidth > el.clientWidth + 2) &&
            !el.closest(".overflow-x-auto, .overflow-auto, [inert]");
        }).slice(0, 10).map(el => ({ tag: el.tagName, classes: String(el.className).slice(0, 160), right: Math.round(el.getBoundingClientRect().right), scroll: el.scrollWidth, client: el.clientWidth })),
      }));
      if (layout.document > layout.viewport + 1) {
        const label = path.split("?")[0].replace(/\/[0-9a-f-]{36}/g, "/fixture");
        findings.push("OVERFLOW:" + role + ":" + label + ":" + layout.viewport);
        console.log("OVERFLOW_DETAIL", role, label, JSON.stringify(layout));
      }
    }
    async function attempt(label, callback) {
      try { await callback(); }
      catch (error) { findings.push(label); console.log("CHECK_FAILED", label, error.name); }
    }
    async function verify(page, path, role) {
      const response = await page.goto(origin + path);
      assert.equal(response?.status(), 200, "PAGE_HTTP:" + path);
      await page.locator("#main-content").waitFor();
      assert.equal(new URL(page.url()).pathname, path.split("?")[0], "UNEXPECTED_REDIRECT:" + path);
      assert.equal(await page.locator("main").count(), 1, "MAIN_LANDMARK:" + path);
      assert.equal(await page.getByText(/Application error:|Something went wrong|Ocorreu um erro inesperado/i).count(), 0, "PAGE_ERROR:" + path);
      // Desktop first. Mobile checks run for primary modified pages below.
      await checkFit(page, path, role);
      console.log("PAGE_PASS", role, path.split("?")[0].replace(/\/[0-9a-f-]{36}/g, "/fixture"));
    }
    const anon = await contextFor();
    const guest = await anon.newPage();
    await guest.goto(origin + "/dashboard");
    assert.equal(new URL(guest.url()).pathname, "/login", "ANONYMOUS_ACCESS");
    await anon.close();
    for (const role of ["recepcao","dentista","administrador"]) {
      const context = await contextFor();
      const page = await context.newPage();
      page.on("pageerror", () => errors.push(role + ":PAGE_RUNTIME_ERROR"));
      if (role === "administrador") {
        // Genuine locally issued AAL2 cookie, not an authorization bypass.
        await context.addCookies([...authCookies].map(([name,value]) => ({ name, value, url: origin })));
        await page.goto(origin + "/dashboard");
      } else {
        await page.goto(origin + "/login");
        await page.locator("#email").fill(credentials[role].email);
        await page.locator("#password").fill(credentials[role].password);
        await page.getByRole("button", { name: "Entrar", exact: true }).click();
        await page.waitForURL("**/dashboard");
      }
      await page.locator("#main-content").waitFor();
      console.log("LOGIN_PASS", role);
      const allowed = [...routes, ...(role === "dentista" ? [] : ["/agenda/novo", "/financeiro/novo"]), ...(role === "administrador" ? ["/usuarios","/servicos"] : [])];
      for (const path of allowed) await attempt("PAGE:" + role + ":" + path, () => verify(page, path, role));
      for (const path of ["/dashboard","/ajuda","/pacientes/novo","/documentos/novo","/orcamentos/novo", ...(role === "dentista" ? [] : ["/agenda/novo","/financeiro/novo"])]) {
        await page.setViewportSize({ width: 390, height: 844 });
        await attempt("MOBILE:" + role + ":" + path, () => verify(page, path, role));
        await page.setViewportSize({ width: 320, height: 800 });
        await checkFit(page, path, role);
        console.log("MOBILE_PASS", role, path);
        await page.setViewportSize({ width: 1366, height: 900 });
      }
      await page.goto(origin + "/ajuda");
      await page.locator("main details").first().locator("summary").click();
      assert.equal(await page.locator("main details").first().getAttribute("open"), "", "HELP_DISCLOSURE");
      await page.addScriptTag({ path: axePath });
      const violations = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a","wcag2aa","wcag21a","wcag21aa"] } })).violations.map(v => ({id:v.id,targets:v.nodes.map(n=>n.target)})));
      assert.deepEqual(violations, [], "HELP_AXE:" + role);
      if (role === "recepcao") {
        await page.goto(origin + "/pacientes/novo");
        await page.locator("#nome").fill("QA UX Paciente fictício");
        await page.locator("#telefoneContato").fill("67999990000");
        await page.getByRole("button", {name:"Cadastrar paciente", exact:true}).click();
        await page.waitForURL(/\/pacientes\/[0-9a-f-]{36}$/);
        patientId = new URL(page.url()).pathname.split("/").at(-1);
        await page.getByRole("heading",{name:"QA UX Paciente fictício",exact:true}).waitFor();
        console.log("PATIENT_CREATE_PASS");
        await verify(page, "/pacientes/" + patientId, role);
        if (atomicBrowser) {
          let stage = "OPEN_FORM";
          try {
          await page.goto(origin + "/orcamentos/novo?paciente=" + patientId);
          assert.equal(new URL(page.url()).pathname, "/orcamentos/novo", "ATOMIC_FORM_ROUTE");
          console.log("ATOMIC_BROWSER_OPEN_PASS");
          stage = "SELECT_PROFESSIONAL";
          const professional = page.locator('select[name="professionalId"]');
          const available = professional.locator('option:not([value=""])');
          await available.first().waitFor({ state: "attached" });
          const professionalId = await available.first().getAttribute("value");
          assert.ok(professionalId);
          await professional.selectOption(professionalId);
          console.log("ATOMIC_BROWSER_PROFESSIONAL_PASS");
          stage = "FILL_ITEM";
          await page.getByRole("textbox", { name: "Descrição do item 1" }).fill("QA UX orçamento atômico");
          await page.getByRole("textbox", { name: "Valor unitário do item 1 em reais" }).fill("125,50");
          console.log("ATOMIC_BROWSER_FIELDS_PASS");
          stage = "CREATE_AND_REDIRECT";
          await page.getByRole("button", { name: "Salvar rascunho", exact: true }).click();
          await page.waitForURL(/\/orcamentos\/[0-9a-f-]{36}$/);
          console.log("ATOMIC_BROWSER_REDIRECT_PASS");
          stage = "VERIFY_CREATED_BUDGET";
          const budgetUrl = page.url();
          const id = new URL(budgetUrl).pathname.split("/").at(-1);
          const initialBudget = await service.from("orcamentos").select("total_centavos,status").eq("id", id).single();
          assert.equal(initialBudget.error, null, "ATOMIC_FORM_READ");
          assert.equal(initialBudget.data.total_centavos, 12550);
          assert.equal(initialBudget.data.status, "rascunho");
          console.log("ATOMIC_BROWSER_CREATED_DB_PASS");
          stage = "EDIT_FORM";
          await page.getByRole("textbox", { name: "Descrição do item 1" }).waitFor();
          await page.getByRole("spinbutton", { name: "Quantidade do item 1" }).fill("2");
          const previousVersion = await page.locator('input[name="expectedUpdatedAt"]').inputValue();
          stage = "EDIT_AND_REFRESH";
          await page.getByRole("button", { name: "Salvar rascunho", exact: true }).click();
          await page.waitForFunction(old => {
            const input = document.querySelector('input[name="expectedUpdatedAt"]');
            return input && input.value !== old;
          }, previousVersion);
          console.log("ATOMIC_BROWSER_REFRESH_PASS");
          stage = "VERIFY_UPDATED_BUDGET";
          const saved = await service.from("orcamentos").select("total_centavos,status").eq("id", id).single();
          assert.equal(saved.error, null, "ATOMIC_FORM_UPDATE_READ");
          assert.equal(saved.data.total_centavos, 25100);
          const persisted = await service.from("orcamento_itens").select("quantidade").eq("orcamento_id", id).eq("ativo", true);
          assert.equal(persisted.error, null);
          assert.deepEqual(persisted.data, [{ quantidade: 2 }]);
          await page.reload();
          await page.getByRole("spinbutton", { name: "Quantidade do item 1" }).waitFor();
          assert.equal(await page.getByRole("spinbutton", { name: "Quantidade do item 1" }).inputValue(), "2");
          console.log("ATOMIC_BUDGET_BROWSER_CREATE_EDIT_PASS");
          } catch (error) {
            // Only fixed stage labels, counts and boolean diagnostics. Never dump form values,
            // arbitrary page text, tokens or network bodies.
            const diagnostic = await page.evaluate(() => ({
              hasForm: Boolean(document.querySelector('input[name="requestId"]')),
              hasError: Boolean(document.querySelector('[role="alert"]')),
              hasNotFound: Boolean(document.body.textContent?.includes("404")),
              hasRuntimeError: Boolean(document.body.textContent?.includes("Application error")),
              pending: Boolean(document.querySelector('form[aria-busy="true"]')),
            })).catch(() => ({}));
            console.log("ATOMIC_BROWSER_FAILURE", stage, error.name, JSON.stringify(diagnostic));
            throw new Error("ATOMIC_BROWSER_" + stage + "_" + error.name);
          }
        }
      } else if (patientId) {
        await verify(page, "/pacientes/" + patientId, role);
      }
      if (role !== "administrador") {
        await page.goto(origin + "/usuarios");
        assert.equal(new URL(page.url()).pathname, "/dashboard", "ADMIN_ROUTE_ACCESS");
      }
      await context.close();
    }
    if (findings.length) console.log("UX_FINDINGS", JSON.stringify(findings));
    assert.equal(findings.length, 0, "FULL_APP_LAYOUT_OR_PAGE_FAILURES");
    assert.deepEqual(errors, [], "BROWSER_RUNTIME_ERRORS");
    assert.deepEqual(blocked, [], "EXTERNAL_BROWSER_REQUESTS");
    console.log("FULL_APP_UX_PASS");
  } finally {
    await browser?.close();
    if (app) { app.kill("SIGTERM"); await new Promise(resolve => { if (app.exitCode !== null) resolve(); else { app.once("exit", resolve); setTimeout(resolve, 3000).unref(); } }); }
    if (db) await db.end();
    if (startAttempted) local(["stop", "--no-backup"]);
    await rm(workdir, { recursive: true, force: true });
  }
}

main().catch(error => {
  // Errors are deliberately reduced to non-sensitive diagnostics.
  const safe = /^[A-Z0-9_: /?=.-]+$/i.test(error.message) && error.message.length < 180 ? error.message : error.name;
  console.error("FULL_APP_UX_FAILED:", safe);
  process.exitCode = 1;
});
