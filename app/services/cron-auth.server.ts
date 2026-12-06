import { timingSafeEqual } from "node:crypto";

/** « Authorization: Bearer $CRON_SECRET » envoyé par Vercel. Sans secret, refus. */
export function cronAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET || "";
  const got = request.headers.get("authorization") || "";
  const want = `Bearer ${secret}`;
  return (
    secret.length >= 16 &&
    got.length === want.length &&
    timingSafeEqual(Buffer.from(got), Buffer.from(want))
  );
}
