export const CONFIRM_HOURS = 72;
export const MAX_REQUESTS = 5;
export const REQUEST_WINDOW_MINUTES = 60;

export function confirmExpiry(now: Date, shareExpiresAt: Date) {
  const limit = new Date(now.getTime() + CONFIRM_HOURS * 3600_000);
  return limit < shareExpiresAt ? limit : shareExpiresAt;
}

export function maskEmail(email: string) {
  const [local, domain] = email.trim().split("@");
  if (!local || !domain) return "";
  const keep = local.length <= 2 ? 1 : 2;
  return `${local.slice(0, keep)}•••@${domain}`;
}

export const CONFIRM_SECRET = /^[A-Za-z0-9_-]{43}$/;

export const CODE_MINUTES = 30;
export const CODE_ATTEMPTS = 5;
export const CODE_PATTERN = /^\d{6}$/;
export const cleanCode = (raw: unknown) => String(raw ?? "").replace(/[\s.-]/g, "").slice(0, 12);
export function codeExpiry(now: Date, shareExpiresAt: Date) {
  const limit = new Date(now.getTime() + CODE_MINUTES * 60_000);
  return limit < shareExpiresAt ? limit : shareExpiresAt;
}
