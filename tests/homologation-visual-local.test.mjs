import { createHash } from "node:crypto";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { projectIdForRoot } from "../scripts/homologacao/local-stack.mjs";
import { assertMatchingBuildSeal, preflightVisualLocal, verifyPublishedPorts, visualProcessEnvironment } from "../scripts/homologacao/visual-local.mjs";

const projectId = "odonto-homologation-123456789abc";
const apiUrl = "http://127.0.0.1:15431";
const dbUrl = "postgresql://postgres:fictional@127.0.0.1:15432/postgres";
const localStatus = {
  API_URL: apiUrl, DB_URL: dbUrl,
  ANON_KEY: "fictional-public-key", SERVICE_ROLE_KEY: "fictional-local-service-key",
};
function containers(apiHost = "127.0.0.1", dbHost = "127.0.0.1") {
  return [
    { name: `supabase_kong_${projectId}`, ports: { "8000/tcp": [{ HostIp: apiHost, HostPort: "15431" }] } },
    { name: `supabase_db_${projectId}`, ports: { "5432/tcp": [{ HostIp: dbHost, HostPort: "15432" }] } },
  ];
}
function seal(buildId, env) {
  const targetSha256 = createHash("sha256").update(JSON.stringify([
    env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    env.SUPABASE_TEST_DB_URL, env.SUPABASE_TEST_SERVICE_ROLE_KEY,
    env.NEXT_PUBLIC_SITE_URL,
  ])).digest("hex");
  return { projectId, buildId, targetSha256 };
}
const temporaryRoots = [];
afterEach(async () => { for (const root of temporaryRoots.splice(0)) await rm(root, { recursive: true, force: true }); });
async function ownedFixture() {
  const root = await mkdtemp(join(tmpdir(), "odonto-visual-test-"));
  temporaryRoots.push(root);
  const realRoot = await realpath(root), id = projectIdForRoot(realRoot);
  const workdir = join(root, "artifacts/homologacao/local-stack");
  await mkdir(join(workdir, "supabase"), { recursive: true });
  await writeFile(join(workdir, "runner-owner.json"), JSON.stringify({ root: realRoot, projectId: id, stackOwned: true }));
  await writeFile(join(workdir, "supabase/config.toml"), `project_id = "${id}"\n`);
  const run = vi.fn(async (command, args) => {
    if (command === "docker" && args[0] === "context") return { code: 0, stdout: '"npipe:////./pipe/dockerDesktopLinuxEngine"' };
    if (command === "docker" && args[0] === "ps") return { code: 0, stdout: `supabase_kong_${id}\nsupabase_db_${id}\n` };
    if (command === "docker" && args[0] === "inspect") {
      const port = args.at(-1).includes("kong") ? "8000/tcp" : "5432/tcp";
      const hostPort = port === "8000/tcp" ? "15431" : "15432";
      return { code: 0, stdout: JSON.stringify({ [port]: [{ HostIp: "127.0.0.1", HostPort: hostPort }] }) };
    }
    if (args.includes("status")) return { code: 0, stdout: JSON.stringify(localStatus) };
    return { code: 1, stdout: "" };
  });
  return { root, realRoot, workdir, id, run };
}

describe("visual QA local preparation is fail-closed", () => {
  it("uses status-derived local targets and excludes inherited Production variables", () => {
    const inherited = {
      PATH: "fictional-path", NEXT_PUBLIC_SUPABASE_URL: "https://production.example.test",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "remote-public", SUPABASE_SERVICE_ROLE_KEY: "remote-service",
      SUPABASE_ACCESS_TOKEN: "remote-token", DATABASE_URL: "postgresql://remote.example.test/db",
      NEXT_PUBLIC_SITE_URL: "https://production.example.test", AUTH_FLOW_COOKIE_SECRET: "remote-cookie-secret",
    };
    const env = visualProcessEnvironment(localStatus, inherited);
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe(apiUrl);
    expect(env.SUPABASE_TEST_DB_URL).toBe(dbUrl);
    expect(env.NEXT_PUBLIC_SUPABASE_ANON_KEY).toBe(localStatus.ANON_KEY);
    expect(env.SUPABASE_SERVICE_ROLE_KEY).toBe(localStatus.SERVICE_ROLE_KEY);
    expect(env.NEXT_PUBLIC_SITE_URL).toBe("http://127.0.0.1:3000");
    expect(env.AUTH_FLOW_COOKIE_SECRET).not.toBe(inherited.AUTH_FLOW_COOKIE_SECRET);
    expect(env.AUTH_FLOW_COOKIE_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(env.SUPABASE_ACCESS_TOKEN).toBeUndefined();
    expect(env.DATABASE_URL).toBeUndefined();
  });
  it("rejects a remote API or database status", () => {
    expect(() => visualProcessEnvironment({ ...localStatus, API_URL: "https://remote.example.test" })).toThrow();
    expect(() => visualProcessEnvironment({ ...localStatus, DB_URL: "postgresql://remote.example.test/db" })).toThrow();
  });
  it("accepts only owned Docker containers with loopback API and database publishes", () => {
    expect(() => verifyPublishedPorts(containers(), projectId, apiUrl, dbUrl)).not.toThrow();
  });
  it.each(["0.0.0.0", "::"])("rejects wildcard publication on %s", host => {
    expect(() => verifyPublishedPorts(containers(host), projectId, apiUrl, dbUrl)).toThrow(/VISUAL_LOCAL_/);
    expect(() => verifyPublishedPorts(containers("127.0.0.1", host), projectId, apiUrl, dbUrl)).toThrow(/VISUAL_LOCAL_/);
  });
  it("rejects missing API or database publishes and foreign containers", () => {
    expect(() => verifyPublishedPorts(containers().slice(1), projectId, apiUrl, dbUrl)).toThrow(/VISUAL_LOCAL_/);
    expect(() => verifyPublishedPorts(containers().slice(0, 1), projectId, apiUrl, dbUrl)).toThrow(/VISUAL_LOCAL_/);
    expect(() => verifyPublishedPorts([...containers(), { name: "supabase_db_other-project", ports: {} }], projectId, apiUrl, dbUrl)).toThrow(/VISUAL_LOCAL_/);
  });
  it("rejects an absent build seal", () => {
    const env = visualProcessEnvironment(localStatus);
    expect(() => assertMatchingBuildSeal(null, "fictional-build-id", env)).toThrow(/VISUAL_LOCAL_/);
  });
  it("accepts the current build seal and rejects an old build or changed local target", () => {
    const env = visualProcessEnvironment(localStatus), current = seal("fictional-build-id", env);
    expect(() => assertMatchingBuildSeal(current, "fictional-build-id", env)).not.toThrow();
    expect(() => assertMatchingBuildSeal(current, "new-build-id", env)).toThrow("VISUAL_LOCAL_BUILD_MISMATCH");
    expect(() => assertMatchingBuildSeal(current, "fictional-build-id", {
      ...env, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:15433",
    })).toThrow("VISUAL_LOCAL_BUILD_MISMATCH");
  });
  it("completes a read-only owned-stack preflight using simulated local CLI results", async () => {
    const { root, id, run } = await ownedFixture();
    const state = await preflightVisualLocal({ root, inherited: {}, run });
    expect(state.projectId).toBe(id);
    expect(state.env.NEXT_PUBLIC_SUPABASE_URL).toBe(apiUrl);
    expect(run.mock.calls.some(([command, args]) => command === "docker" && args[0] === "inspect")).toBe(true);
    expect(run.mock.calls.some(([, args]) => args.includes("start") || args.includes("reset") || args.includes("build"))).toBe(false);
  });
  it("rejects a linked project and mismatched owner before any command", async () => {
    const linked = await ownedFixture();
    await mkdir(join(linked.workdir, "supabase/.temp"), { recursive: true });
    await writeFile(join(linked.workdir, "supabase/.temp/project-ref"), "fictional-remote-ref");
    await expect(preflightVisualLocal({ root: linked.root, inherited: {}, run: linked.run })).rejects.toThrow("VISUAL_LOCAL_LINKED_PROJECT");
    expect(linked.run).not.toHaveBeenCalled();

    const foreign = await ownedFixture();
    await writeFile(join(foreign.workdir, "runner-owner.json"), JSON.stringify({ root: foreign.realRoot, projectId: "foreign", stackOwned: true }));
    await expect(preflightVisualLocal({ root: foreign.root, inherited: {}, run: foreign.run })).rejects.toThrow("VISUAL_LOCAL_OWNER_MISMATCH");
    expect(foreign.run).not.toHaveBeenCalled();
  });
  it("rejects an active runner lock before contacting Docker or the local CLI", async () => {
    const { root, workdir, run } = await ownedFixture();
    await writeFile(join(workdir, "runner.lock"), JSON.stringify({ runId: "fictional-run", pid: 12345 }));
    await expect(preflightVisualLocal({ root, inherited: {}, run })).rejects.toThrow("VISUAL_LOCAL_STACK_BUSY");
    expect(run).not.toHaveBeenCalled();
  });
  it("rejects an unexpected local env key before contacting Docker or the local CLI", async () => {
    const { root, run } = await ownedFixture();
    await writeFile(join(root, ".env.local"), "NEXT_PUBLIC_UNEXPECTED_BACKEND=fictional\n");
    await expect(preflightVisualLocal({ root, inherited: {}, run })).rejects.toThrow("VISUAL_LOCAL_ENV_FALLBACK");
    expect(run).not.toHaveBeenCalled();
  });
});
