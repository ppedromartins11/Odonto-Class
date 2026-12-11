// Only the development server may connect to an explicitly configured local API.
function localApiOrigin(value?: string): string | undefined {
  if (!value || !/^http:\/\/(?:127\.0\.0\.1|localhost):[0-9]{1,5}$/.test(value)) return;
  try {
    const url = new URL(value);
    if (!url.port || Number(url.port) === 0 || url.origin !== value) return;
    return url.origin;
  } catch {
    return;
  }
}

export function buildContentSecurityPolicy(isDevelopment: boolean, supabaseUrl?: string): string {
  const local = isDevelopment ? localApiOrigin(supabaseUrl) : undefined;
  const httpSource = local ? ` ${local}` : "";
  const connectSources = local ? ` ${local} ${local.replace(/^http:/, "ws:")}` : "";
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "img-src 'self' data: blob: https://*.supabase.co" + httpSource,
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self' 'unsafe-inline'" + (isDevelopment ? " 'unsafe-eval'" : ""),
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co" + connectSources,
    "media-src 'self' blob: https://*.supabase.co" + httpSource,
    "worker-src 'self' blob:",
  ].join("; ");
}
