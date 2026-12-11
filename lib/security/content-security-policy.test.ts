import { describe, expect, it } from "vitest";
import { buildContentSecurityPolicy as csp } from "./content-security-policy";

const production = "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: blob: https://*.supabase.co; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self' https://*.supabase.co wss://*.supabase.co; media-src 'self' blob: https://*.supabase.co; worker-src 'self' blob:";

describe("content security policy", () => {
  it("preserves production policy even with a local API configured", () => {
    expect(csp(false, "http://127.0.0.1:55321")).toBe(production);
    expect(csp(false)).toBe(production);
  });

  it.each(["http://127.0.0.1:54321", "http://127.0.0.1:55321", "http://localhost:55321"])("allows the configured development API %s", (origin) => {
    const policy = csp(true, origin);
    const ws = origin.replace(/^http:/, "ws:");
    expect(policy).toContain("connect-src 'self' https://*.supabase.co wss://*.supabase.co " + origin + " " + ws);
    expect(policy).toContain("img-src 'self' data: blob: https://*.supabase.co " + origin);
    expect(policy).toContain("media-src 'self' blob: https://*.supabase.co " + origin);
    expect(policy).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'");
    expect(policy).toContain("frame-ancestors 'none'");
  });

  it.each(["https://example.com", "http://127.0.0.1:0", "http://127.0.0.1:99999", "http://127.0.0.1:55321; script-src *", "http://127.0.0.1:55321/path", "http://127.0.0.1:55321@evil.test", "http://127.0.0.1.evil.test:55321", "http://127.0.0.1:55321/"])("rejects noncanonical or unsafe origins %s", (origin) => {
    expect(csp(true, origin)).toBe(csp(true));
  });
});
