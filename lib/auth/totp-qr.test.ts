import { describe, expect, it } from "vitest";
import { normalizeTotpQrCode } from "./totp-qr";

describe("TOTP QR image source", () => {
  const qr = 'data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>';
  it("removes outer whitespace from the synthetic Auth SVG URI", () => {
    expect(normalizeTotpQrCode(qr + "\r\n")).toBe(qr);
    expect(normalizeTotpQrCode(" " + qr)).toBe(qr);
  });
  it("preserves an already normalized source", () => {
    expect(normalizeTotpQrCode(qr)).toBe(qr);
  });
  it("does not pass arbitrary URLs or empty values to the image", () => {
    expect(normalizeTotpQrCode("https://example.invalid/qr")).toBeNull();
    expect(normalizeTotpQrCode(" ")).toBeNull();
  });
});
