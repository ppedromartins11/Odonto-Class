import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";
import { createServer } from "vite";
import tailwindcss from "@tailwindcss/postcss";

if (process.env.GITHUB_ACTIONS !== "true" || process.env.RUNNER_ENVIRONMENT !== "github-hosted" || !process.env.RUNNER_TEMP || process.argv[2] !== "--disposable") {
  throw new Error("This fixture is restricted to disposable GitHub-hosted runners.");
}
const root = process.cwd();
for (const name of [".env", ".env.local", ".env.production", ".env.production.local", ".env.test.local"]) {
  try { await readFile(join(root, name), { flag: "r" }); throw new Error("Unexpected environment file; visual fixture blocked."); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
}
if (Object.keys(process.env).some(key => /SUPABASE|VERCEL_TOKEN/i.test(key))) throw new Error("Unexpected deployment/backend environment.");
const require = createRequire(join(process.env.RUNNER_TEMP, "odonto-ux-deps", "package.json"));
const { chromium } = require("playwright");
const axePath = require.resolve("axe-core/axe.min.js");
const parent = resolve(root, "scripts/tmp");
await mkdir(parent, { recursive: true });
const fixture = await mkdtemp(join(parent, "ux-"));
let server;
let browser;
const put = (name, value) => writeFile(join(fixture, name), value, "utf8");

try {
  await put("index.html", '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fixture visual Odonto Class</title></head><body><div id="root"></div><script type="module" src="/fixture.jsx"></script></body></html>');
  await put("link.jsx", 'import React from "react"; export default function Link({href,prefetch,onClick,children,...props}) { return <a {...props} href={href} onClick={event=>{onClick?.(event);if(event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); history.pushState(null,"",href); window.dispatchEvent(new Event("popstate"));}}>{children}</a>; }');
  await put("navigation.js", 'import {useSyncExternalStore} from "react";const subscribe=cb=>{window.addEventListener("popstate",cb);return ()=>window.removeEventListener("popstate",cb);};export function usePathname(){return useSyncExternalStore(subscribe,()=>location.pathname,()=>"/dashboard");}');
  await put("image.jsx", 'import React from "react";export default function Image({priority,...props}){return <img {...props}/>;}');
  await put("auth.js", 'export async function signOut(){ throw new Error("No authentication exists in this fixture."); }');
  await put("fixture.jsx", [
    'import React from "react";',
    'import {createRoot} from "react-dom/client";',
    'import {usePathname} from "next/navigation";',
    'import "@/app/globals.css";',
    'import {AppNavigation} from "@/components/layout/AppNavigation";',
    'import {WelcomeGuide} from "@/components/help/WelcomeGuide";',
    'import {WorkflowTip} from "@/components/help/WorkflowTip";',
    'import {guidesForRole} from "@/components/help/workflows";',
    'import {QuickActions,dashboardActions} from "@/components/ui/QuickActions";',
    'import {PatientPicker} from "@/app/(app)/agenda/PatientPicker";',
    'import {SubmissionFeedback} from "@/components/ui/FormFeedback";',
    'const role=new URLSearchParams(location.search).get("role")||"recepcao";',
    'const user={id:"fixture-"+role,nome:"Funcionário fictício",email:"fixture@invalid.test",perfil:role,status:"ativo"};',
    'function Fixture(){const pathname=usePathname();return <AppNavigation usuario={user}><div className="mx-auto max-w-7xl space-y-5"><h1>{pathname==="/ajuda"?"Ajuda e primeiros passos":"Rotina da clínica (fixture)"}</h1>{pathname==="/ajuda"?<section aria-label="Guias fictícios">{guidesForRole(role).map(g=><details key={g.id}><summary>{g.title}</summary><ol>{g.steps.map(s=><li key={s}>{s}</li>)}</ol></details>)}</section>:<><WelcomeGuide userId={user.id} role={role}/><QuickActions title="O que você precisa fazer?" description="Atividades do perfil" headingId="actions" actions={dashboardActions(role)}/><WorkflowTip>Confira o paciente e o profissional.</WorkflowTip><section className="rounded-lg border bg-card p-4"><h2>Busca de paciente</h2><PatientPicker/><SubmissionFeedback pending={false} error="Revise os campos destacados."/></section></>}</div></AppNavigation>;}',
    'createRoot(document.getElementById("root")).render(<Fixture/>);'
  ].join("\n"));

  server = await createServer({
    configFile: false,
    root: fixture,
    publicDir: resolve(root, "public"),
    resolve: { alias: [
      { find: "@/lib/auth/actions", replacement: join(fixture, "auth.js") },
      { find: "next/link", replacement: join(fixture, "link.jsx") },
      { find: "next/navigation", replacement: join(fixture, "navigation.js") },
      { find: "next/image", replacement: join(fixture, "image.jsx") },
      { find: "@", replacement: root },
    ] },
    esbuild: { jsx: "automatic" },
    css: { postcss: { plugins: [tailwindcss({ base: root })] } },
    server: { host: "127.0.0.1", port: 4173, strictPort: true, hmr: false, fs: { allow: [root] } },
  });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const origin = "http://127.0.0.1:4173";
  const errors = [];
  const blocked = [];
  let searchFails = false;
  const patient = { id: "11111111-1111-4111-8111-111111111111", nome: "Paciente fictício", telefone_contato: null };
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) { blocked.push(url.origin); return route.abort(); }
    if (url.pathname === "/api/pacientes/busca") {
      return route.fulfill({ status: searchFails ? 503 : 200, json: searchFails ? {} : { patients: [patient] } });
    }
    if (url.pathname.startsWith("/api/")) { blocked.push(url.pathname); return route.abort(); }
    return route.continue();
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  async function go(role) {
    await page.goto(origin + "/dashboard?role=" + role);
    await page.locator(".app-shell").waitFor();
    await page.getByRole("heading", { name: "O que você precisa fazer?" }).waitFor();
  }
  async function fit(width) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    assert.equal(await page.locator("main").count(), 1);
  }
  async function axe(label) {
    await page.addScriptTag({ path: axePath });
    const violations = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } })).violations.map(v => ({ id:v.id, nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary})) })));
    assert.deepEqual(violations, [], label);
    console.log("AXE_PASS", label);
  }

  for (const role of ["administrador", "recepcao", "dentista"]) {
    await go(role);
    for (const width of [320, 390, 768, 1366, 1920]) {
      await fit(width);
      console.log("VIEWPORT_PASS", role, width);
    }
    const desktop = page.getByRole("navigation", { name: "Navegação principal" });
    assert.equal(await desktop.getByRole("link", { name: "Usuários" }).count(), role === "administrador" ? 1 : 0);
    assert.equal(await page.getByRole("link", { name: "Registrar pagamento Vincular um recebimento" }).count(), role === "dentista" ? 0 : 1);
  }
  await go("recepcao");
  await fit(1366);
  await page.getByRole("button", { name: "Recolher menu lateral" }).click();
  await page.waitForFunction(() => document.querySelector(".app-shell__sidebar").getBoundingClientRect().width === 72);
  await page.reload();
  await page.waitForFunction(() => document.querySelector(".app-shell")?.dataset.sidebarCollapsed === "true");
  await page.getByRole("button", { name: "Expandir menu lateral" }).click();
  await page.waitForFunction(() => document.querySelector(".app-shell__sidebar").getBoundingClientRect().width === 256);
  await page.getByRole("button", { name: "Operação", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("#sidebar-group-operacao").inert);
  await page.getByRole("button", { name: "Operação", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector("#sidebar-group-operacao").inert);
  await axe("desktop");

  await fit(390);
  await page.getByRole("button", { name: "Abrir menu de módulos" }).click();
  const dialog = page.getByRole("dialog", { name: "Menu de módulos" });
  await dialog.waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Fechar menu");
  await page.keyboard.press("Shift+Tab");
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "Ajuda");
  await page.keyboard.press("Tab");
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Fechar menu");
  await axe("drawer mobile");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement?.id === "mobile-menu-trigger");
  await page.getByRole("button", { name: "Abrir menu de módulos" }).click();
  await dialog.getByRole("link", { name: "Ajuda" }).click();
  await page.getByRole("heading", { name: "Ajuda e primeiros passos" }).waitFor();
  await page.goto(origin + "/dashboard?role=recepcao");

  await page.getByRole("button", { name: "Não mostrar novamente" }).click();
  await page.reload();
  await page.getByRole("heading", { name: "O que você precisa fazer?" }).waitFor();
  await page.waitForFunction(() => localStorage.getItem("odonto-class-welcome-v1:fixture-recepcao:recepcao") === "1");
  assert.equal(await page.getByRole("heading", { name: "Primeira vez no Odonto Class?" }).count(), 0);
  await page.getByText("Como preencher esta tela?", { exact: true }).click();
  await page.getByText("Confira o paciente e o profissional.").waitFor();

  const search = page.getByRole("searchbox", { name: "Buscar paciente para agendamento" });
  searchFails = true;
  await search.fill("Paciente");
  await page.getByText("Não foi possível consultar os pacientes.", { exact: false }).waitFor();
  searchFails = false;
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await page.getByRole("button", { name: "Paciente fictício Telefone não informado" }).click();
  assert.equal(await page.locator('input[type="hidden"][name="pacienteId"]').inputValue(), patient.id);
  await page.getByRole("button", { name: "Trocar paciente" }).click();
  await search.waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Buscar paciente para agendamento");
  await axe("mobile");
  assert.deepEqual(errors, [], "Browser runtime errors");
  assert.deepEqual(blocked, [], "Unexpected network calls");
  console.log("UX_BROWSER_FIXTURE_PASS: actual components, synthetic data, zero external requests");
} finally {
  await browser?.close();
  await server?.close();
  await rm(fixture, { recursive: true, force: true });
}
