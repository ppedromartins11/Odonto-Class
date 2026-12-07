import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { lstat, open, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, localEnvironment } from "./lib/env.mjs";
import { execute } from "./lib/process.mjs";
import { assertGuard } from "./lib/safety.mjs";
import { isLocalDockerEndpoint, mapLocalStatus, projectIdForRoot } from "./local-stack.mjs";

const SYSTEM_ENV = new Set(["PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "COMSPEC", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "HOME", "LANG"]);
const NEXT_ENV_KEYS = new Set(["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_SITE_URL", "SUPABASE_SERVICE_ROLE_KEY", "AUTH_FLOW_COOKIE_SECRET"]);
const SITE_URL = "http://127.0.0.1:3000";
const pathKey = path => process.platform === "win32" ? path.toLowerCase() : path;

function systemEnvironment(inherited) {
  return Object.fromEntries(Object.entries(inherited).filter(([name]) => SYSTEM_ENV.has(name.toUpperCase())));
}

export function visualProcessEnvironment(status, inherited = {}) {
  const local = mapLocalStatus(status, {});
  const env = localEnvironment(systemEnvironment(inherited), local);
  env.NEXT_PUBLIC_SITE_URL = SITE_URL;
  env.AUTH_FLOW_COOKIE_SECRET = randomBytes(32).toString("hex");
  env.NODE_ENV = "production";
  assertGuard(env, null, "local");
  return env;
}

function targetSha256(env) {
  return createHash("sha256").update(JSON.stringify([
    env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    env.SUPABASE_TEST_DB_URL, env.SUPABASE_TEST_SERVICE_ROLE_KEY,
    env.NEXT_PUBLIC_SITE_URL,
  ])).digest("hex");
}

export function assertMatchingBuildSeal(seal, buildId, env) {
  if (!buildId || seal?.buildId !== buildId || seal?.targetSha256 !== targetSha256(env)) {
    throw new Error("VISUAL_LOCAL_BUILD_MISMATCH");
  }
}

export function verifyPublishedPorts(containers, projectId, apiUrl, dbUrl) {
  const apiPort = new URL(apiUrl).port;
  const dbPort = new URL(dbUrl).port;
  if (!apiPort || !dbPort || !Array.isArray(containers) || containers.length === 0) {
    throw new Error("VISUAL_LOCAL_PORTS_UNVERIFIED");
  }
  const owned = new RegExp(`^supabase_[A-Za-z0-9_-]+_${projectId}$`);
  if (containers.some(container => !owned.test(container.name) || !container.ports || typeof container.ports !== "object")) {
    throw new Error("VISUAL_LOCAL_PORTS_UNVERIFIED");
  }
  const published = containers.flatMap(container => Object.values(container.ports).flatMap(bindings => bindings ?? []));
  if (published.some(binding => !["127.0.0.1", "::1"].includes(binding?.HostIp) || !/^\d+$/.test(binding?.HostPort ?? ""))) {
    throw new Error("VISUAL_LOCAL_PORT_EXPOSED");
  }
  const api = containers.find(container => container.name === `supabase_kong_${projectId}`);
  const database = containers.find(container => container.name === `supabase_db_${projectId}`);
  const hasPort = (container, port) => container && Object.values(container.ports)
    .some(bindings => (bindings ?? []).some(binding => binding.HostPort === port));
  if (!hasPort(api, apiPort) || !hasPort(database, dbPort)) {
    throw new Error("VISUAL_LOCAL_PORTS_UNVERIFIED");
  }
}

async function assertNoLink(path) {
  try { if ((await lstat(path)).isSymbolicLink()) throw new Error("VISUAL_LOCAL_PATH_LINK"); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
}

async function assertNoEnvFallback(root) {
  for (const name of [".env.production.local", ".env.local", ".env.production", ".env"]) {
    const path = resolve(root, name);
    let info;
    try { info = await lstat(path); }
    catch (error) { if (error.code === "ENOENT") continue; throw error; }
    if (!info.isFile() || info.isSymbolicLink()) throw new Error("VISUAL_LOCAL_ENV_FALLBACK");
    for (const line of (await readFile(path, "utf8")).split(/\r?\n/)) {
      if (!line.trim() || /^\s*#/.test(line)) continue;
      const assignment = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
      if (!assignment || !NEXT_ENV_KEYS.has(assignment[1])) throw new Error("VISUAL_LOCAL_ENV_FALLBACK");
    }
  }
}

async function inspectOwnedStack(root, inherited, run = execute, lockHeld = false) {
  const realRoot = await realpath(root);
  const projectId = projectIdForRoot(realRoot);
  const workdir = resolve(realRoot, "artifacts/homologacao/local-stack");
  for (const path of [resolve(realRoot, "artifacts"), resolve(realRoot, "artifacts/homologacao"), workdir,
    join(workdir, "runner-owner.json"), join(workdir, "runner.lock"), join(workdir, "supabase"), join(workdir, "supabase/config.toml"),
    join(workdir, "supabase/.temp"), join(workdir, "supabase/.temp/project-ref")]) await assertNoLink(path);
  if (pathKey(await realpath(workdir)) !== pathKey(workdir)) throw new Error("VISUAL_LOCAL_PATH_LINK");
  if (!lockHeld) {
    try { await lstat(join(workdir, "runner.lock")); throw new Error("VISUAL_LOCAL_STACK_BUSY"); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  const owner = JSON.parse(await readFile(join(workdir, "runner-owner.json"), "utf8"));
  if (owner.root !== realRoot || owner.projectId !== projectId || owner.stackOwned !== true) {
    throw new Error("VISUAL_LOCAL_OWNER_MISMATCH");
  }
  const config = await readFile(join(workdir, "supabase/config.toml"), "utf8");
  const ids = [...config.matchAll(/^project_id\s*=\s*"([^"]+)"\s*$/gm)];
  if (ids.length !== 1 || ids[0][1] !== projectId) throw new Error("VISUAL_LOCAL_PROJECT_MISMATCH");
  try { await lstat(join(workdir, "supabase/.temp/project-ref")); throw new Error("VISUAL_LOCAL_LINKED_PROJECT"); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  await assertNoEnvFallback(realRoot);

  if (inherited.DOCKER_HOST && !isLocalDockerEndpoint(inherited.DOCKER_HOST)) throw new Error("VISUAL_LOCAL_REMOTE_DOCKER");
  const dockerEnv = { ...systemEnvironment(inherited) };
  if (inherited.DOCKER_HOST) dockerEnv.DOCKER_HOST = inherited.DOCKER_HOST;
  if (inherited.DOCKER_CONTEXT) dockerEnv.DOCKER_CONTEXT = inherited.DOCKER_CONTEXT;
  const context = await run("docker", ["context", "inspect", ...(inherited.DOCKER_CONTEXT ? [inherited.DOCKER_CONTEXT] : []),
    "--format", "{{json .Endpoints.docker.Host}}"], { env: dockerEnv, cwd: realRoot, timeoutMs: 20_000 });
  let endpoint;
  try { endpoint = JSON.parse(context.stdout.trim()); } catch { throw new Error("VISUAL_LOCAL_DOCKER_UNVERIFIED"); }
  if (context.code !== 0 || !isLocalDockerEndpoint(endpoint)) throw new Error("VISUAL_LOCAL_REMOTE_DOCKER");

  const cli = resolve(realRoot, "node_modules/supabase/dist/supabase.js");
  const status = await run(process.execPath, [cli, "status", "--output", "json", "--workdir", workdir],
    { env: dockerEnv, cwd: realRoot, timeoutMs: 30_000 });
  if (status.code !== 0) throw new Error("VISUAL_LOCAL_STATUS_UNAVAILABLE");
  let parsed;
  try { parsed = JSON.parse(status.stdout); } catch { throw new Error("VISUAL_LOCAL_STATUS_INVALID"); }
  const env = visualProcessEnvironment(parsed, inherited);
  const ps = await run("docker", ["ps", "--format", "{{.Names}}"], { env: dockerEnv, cwd: realRoot, timeoutMs: 20_000 });
  if (ps.code !== 0) throw new Error("VISUAL_LOCAL_DOCKER_UNVERIFIED");
  const names = ps.stdout.split(/\r?\n/).filter(name => name.startsWith("supabase_") && name.endsWith(`_${projectId}`));
  if (!names.length) throw new Error("VISUAL_LOCAL_PORTS_UNVERIFIED");
  const containers = [];
  for (const name of names) {
    const inspected = await run("docker", ["inspect", "--format", "{{json .NetworkSettings.Ports}}", name],
      { env: dockerEnv, cwd: realRoot, timeoutMs: 20_000 });
    if (inspected.code !== 0) throw new Error("VISUAL_LOCAL_PORTS_UNVERIFIED");
    try { containers.push({ name, ports: JSON.parse(inspected.stdout) }); }
    catch { throw new Error("VISUAL_LOCAL_PORTS_UNVERIFIED"); }
  }
  verifyPublishedPorts(containers, projectId, env.SUPABASE_TEST_URL, env.SUPABASE_TEST_DB_URL);
  return { realRoot, workdir, projectId, env };
}

export async function preflightVisualLocal(options = {}) {
  try { return await inspectOwnedStack(options.root ?? ROOT, options.inherited ?? process.env, options.run ?? execute); }
  catch (error) {
    if (error instanceof Error && /^(VISUAL_LOCAL_|LOCAL_STACK_STATUS_)/.test(error.message)) throw error;
    throw new Error("VISUAL_LOCAL_PREFLIGHT_FAILED");
  }
}

async function withVisualLock(state, work) {
  const lockPath = join(state.workdir, "runner.lock");
  await assertNoLink(lockPath);
  let lock;
  try { lock = await open(lockPath, "wx", 0o600); }
  catch { throw new Error("VISUAL_LOCAL_STACK_BUSY"); }
  try {
    const fresh = await inspectOwnedStack(state.realRoot, process.env, execute, true);
    if (fresh.projectId !== state.projectId || targetSha256(fresh.env) !== targetSha256(state.env)) {
      throw new Error("VISUAL_LOCAL_TARGET_CHANGED");
    }
    return await work(fresh);
  } finally {
    await lock.close();
    await rm(lockPath, { force: true });
  }
}

async function buildVisualLocal(state, run = execute) {
  const sealPath = join(state.workdir, "visual-build.json");
  await assertNoLink(sealPath);
  await assertNoLink(resolve(state.realRoot, ".next"));
  await rm(sealPath, { force: true });
  const buildStarted = Date.now();
  const result = await run(process.execPath, [resolve(state.realRoot, "node_modules/next/dist/bin/next"), "build"],
    { env: state.env, cwd: state.realRoot, timeoutMs: 600_000 });
  if (result.code !== 0 || result.timedOut || result.overflow) throw new Error("VISUAL_LOCAL_BUILD_FAILED");
  const buildFile = resolve(state.realRoot, ".next/BUILD_ID");
  const buildInfo = await lstat(buildFile);
  if (!buildInfo.isFile() || buildInfo.isSymbolicLink() || buildInfo.mtimeMs < buildStarted) {
    throw new Error("VISUAL_LOCAL_BUILD_MISMATCH");
  }
  const buildId = (await readFile(buildFile, "utf8")).trim();
  if (!buildId) throw new Error("VISUAL_LOCAL_BUILD_MISMATCH");
  await writeFile(sealPath, JSON.stringify({ projectId: state.projectId, buildId,
    targetSha256: targetSha256(state.env) }), { mode: 0o600 });
}

async function assertFreshVisualBuild(state) {
  const sealPath = join(state.workdir, "visual-build.json");
  await assertNoLink(sealPath);
  await assertNoLink(resolve(state.realRoot, ".next"));
  await assertNoLink(resolve(state.realRoot, ".next/BUILD_ID"));
  const seal = JSON.parse(await readFile(sealPath, "utf8"));
  const buildId = (await readFile(resolve(state.realRoot, ".next/BUILD_ID"), "utf8")).trim();
  if (seal.projectId !== state.projectId) throw new Error("VISUAL_LOCAL_BUILD_MISMATCH");
  assertMatchingBuildSeal(seal, buildId, state.env);
}

async function startVisualLocal(state) {
  await assertFreshVisualBuild(state);
  const child = spawn(process.execPath, [resolve(state.realRoot, "node_modules/next/dist/bin/next"),
    "start", "--hostname", "127.0.0.1", "--port", "3000"],
  { env: state.env, cwd: state.realRoot, windowsHide: true, shell: false, stdio: "ignore" });
  process.once("SIGINT", () => child.kill());
  process.once("SIGTERM", () => child.kill());
  const exitCode = await new Promise((resolveExit, reject) => {
    child.once("error", () => reject(new Error("VISUAL_LOCAL_SERVER_FAILED")));
    child.once("exit", code => resolveExit(code ?? 1));
  });
  if (exitCode !== 0) throw new Error("VISUAL_LOCAL_SERVER_FAILED");
}

async function main(argv = process.argv.slice(2)) {
  if (argv.length !== 2 || argv[0] !== "--phase" || !["preflight", "build", "start"].includes(argv[1])) {
    throw new Error("VISUAL_LOCAL_USAGE_INVALID");
  }
  const state = await preflightVisualLocal();
  if (argv[1] === "preflight") { console.log("VISUAL LOCAL PREFLIGHT: PASS"); return; }
  if (argv[1] === "build") { await withVisualLock(state, buildVisualLocal); console.log("VISUAL LOCAL BUILD: PASS"); return; }
  await withVisualLock(state, startVisualLocal);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { await main(); }
  catch (error) {
    console.error(error instanceof Error && /^VISUAL_LOCAL_[A-Z_]+$/.test(error.message) ? error.message : "VISUAL_LOCAL_FAILED");
    process.exitCode = 1;
  }
}
