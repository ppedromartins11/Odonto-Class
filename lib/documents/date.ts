import { CLINIC_TIME_ZONE } from "../agenda/dates";

function parts(value: Date) {
  const values = new Intl.DateTimeFormat("en-CA", {
    timeZone: CLINIC_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
  return Object.fromEntries(values.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
}

export function dateInputValueInCuiaba(value = new Date()) {
  const valueParts = parts(value);
  return `${valueParts.year}-${valueParts.month}-${valueParts.day}`;
}

export function dateTimeInputValueInCuiaba(value: string | null) {
  if (!value) return "";
  const valueParts = parts(new Date(value));
  return `${valueParts.year}-${valueParts.month}-${valueParts.day}T${valueParts.hour}:${valueParts.minute}`;
}

export function parseClinicDocumentDateTime(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const wall = Date.parse(value + ":00Z");
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 16) !== value) return null;
  const candidates = new Set<string>();
  // Check offsets on both sides of possible historical DST transitions.
  for (const shift of [-86400000, 0, 86400000]) {
    const probe = new Date(wall + shift);
    const local = dateTimeInputValueInCuiaba(probe.toISOString());
    const offset = Date.parse(local + ":00Z") - probe.getTime();
    const instant = new Date(wall - offset).toISOString();
    if (dateTimeInputValueInCuiaba(instant) === value) candidates.add(instant);
  }
  return candidates.size === 1 ? [...candidates][0] : null;
}
