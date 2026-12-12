import { bearerOk } from "./internal.server";

/** « Authorization: Bearer $CRON_SECRET » envoyé par Vercel. Sans secret, refus. */
export function cronAuthorized(request: Request) {
  return bearerOk(request, process.env.CRON_SECRET, 16);
}
