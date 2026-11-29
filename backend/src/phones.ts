import { HttpError } from "./http";

export function normalizePhone(value: string): string {
  const trimmed = value.trim();
  const digits = trimmed.replace(/\D/g, "");
  const normalized = digits.length === 10
    ? `+91${digits}`
    : trimmed.startsWith("+")
      ? `+${digits}`
      : digits.startsWith("91") && digits.length === 12
        ? `+${digits}`
        : "";
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
    throw new HttpError(400, "INVALID_PHONE", "Phone number must be a valid E.164 number or a 10-digit Indian number");
  }
  return normalized;
}
