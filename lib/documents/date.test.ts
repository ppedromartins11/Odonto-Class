import { describe, expect, it } from "vitest";
import { dateInputValueInCuiaba, dateTimeInputValueInCuiaba, parseClinicDocumentDateTime } from "./date";

import { formatDocumentDate, formatDocumentTime } from "./format";

describe("datas documentais em America/Cuiaba", () => {
  it("mantém 01/09/2026 no input yyyy-MM-dd", () => {
    expect(dateInputValueInCuiaba(new Date("2026-09-01T12:00:00Z"))).toBe("2026-09-01");
    expect(dateTimeInputValueInCuiaba("2026-09-01T13:00:00-04:00")).toBe("2026-09-01T13:00");
  });
});

describe("OC-07", () => {
  it.each([
    ["2026-12-10T09:00", "2026-12-10T13:00:00.000Z"],
    ["2026-12-10T20:30", "2026-12-11T00:30:00.000Z"],
    ["2026-12-10T23:59", "2026-12-11T03:59:00.000Z"],
  ])("converts clinic time %s", (local, utc) => {
    expect(parseClinicDocumentDateTime(local)).toBe(utc);
    expect(dateTimeInputValueInCuiaba(utc)).toBe(local);
    expect(formatDocumentTime(utc)).toBe(local.slice(11));
  });
  it.each(["2026-02-30T09:00", "2026-12-10T24:00", "2026-12-10T09:00Z", "invalid"])("rejects %s", (value) => {
    expect(parseClinicDocumentDateTime(value)).toBeNull();
  });
  it("preserves clinic dates across UTC midnight", () => {
    expect(formatDocumentDate("2026-12-11T00:30:00Z")).toBe("10 de dezembro de 2026");
    expect(formatDocumentDate("2026-12-11")).toBe("11 de dezembro de 2026");
  });
});
