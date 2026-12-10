import { describe, expect, it } from "vitest";
import { dateInputValueInCuiaba, dateTimeInputValueInCuiaba, parseDocumentLocalDateTime } from "./date";
import { formatDocumentDate, formatDocumentDateTime, formatDocumentTime } from "./format";

describe("datas documentais em America/Cuiaba", () => {
  it("mantém 01/09/2026 no input yyyy-MM-dd", () => {
    expect(dateInputValueInCuiaba(new Date("2026-09-01T12:00:00Z"))).toBe("2026-09-01");
    expect(dateTimeInputValueInCuiaba("2026-09-01T13:00:00-04:00")).toBe("2026-09-01T13:00");
  });
  it("converte a hora local para um instante UTC sem depender do fuso do servidor", () => {
    expect(parseDocumentLocalDateTime("2026-12-10T09:00")).toBe("2026-12-10T13:00:00.000Z");
    expect(parseDocumentLocalDateTime("2026-12-10T20:30")).toBe("2026-12-11T00:30:00.000Z");
    expect(parseDocumentLocalDateTime("2026-12-10T23:59")).toBe("2026-12-11T03:59:00.000Z");
  });
  it("rejeita datas inválidas e valores que não são datetime-local", () => {
    for (const value of ["2026-02-30T09:00", "2026-12-10T24:00", "2026-12-10T09:00Z", "invalid"]) {
      expect(parseDocumentLocalDateTime(value)).toBeNull();
    }
  });
  it("formata o instante no dia e horário da clínica, inclusive após a virada UTC", () => {
    const instant = "2026-12-11T00:30:00.000Z";
    expect(formatDocumentDate(instant)).toBe("10 de dezembro de 2026");
    expect(formatDocumentDate(new Date(instant))).toBe("10 de dezembro de 2026");
    expect(formatDocumentDate("2026-12-10")).toBe("10 de dezembro de 2026");
    expect(formatDocumentTime(instant)).toBe("20:30");
    expect(formatDocumentDateTime(instant)).toContain("10/12/2026");
    expect(formatDocumentDateTime(instant)).toContain("20:30");
  });
});
