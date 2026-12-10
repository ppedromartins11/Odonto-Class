import { CLINIC_TIME_ZONE, isValidDateKey } from "../agenda/dates";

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

// HTML datetime-local has no offset. Resolve it in the same zone used by the
// appointment screen, then verify the round trip rather than using host TZ.
export function parseDocumentLocalDateTime(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) || !isValidDateKey(value.slice(0, 10))) return null;
  const wall = Date.parse(`${value}:00Z`);
  const observed = dateTimeInputValueInCuiaba(new Date(wall).toISOString());
  const offset = Date.parse(`${observed}:00Z`) - wall;
  const instant = new Date(wall - offset).toISOString();
  return dateTimeInputValueInCuiaba(instant) === value ? instant : null;
}
