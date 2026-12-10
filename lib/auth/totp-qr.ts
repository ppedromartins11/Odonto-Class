// Supabase Auth returns an SVG data URI which may end in a newline.
// Next Image rejects leading/trailing whitespace even with unoptimized.
export function normalizeTotpQrCode(value: string): string | null {
  const normalized = value.trim();
  return /^data:image\/svg\+xml(?:;[^,]*)?,/i.test(normalized) ? normalized : null;
}
