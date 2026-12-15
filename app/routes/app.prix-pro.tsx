import { redirect, type ActionFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { safeNext } from "../services/auth.server";
import { PRICE_VIEW_COOKIE, PRICE_VIEWS, LEGACY_PRO_COOKIE, type PriceView } from "../domain/pro";
import { isOneOf } from "../domain/one-of";

export async function action({ request }: ActionFunctionArgs) {
  await context(request);
  const form = await request.formData();
  const raw = String(form.get("view") || "");
  const view: PriceView = isOneOf(PRICE_VIEWS, raw) ? raw : "htva";
  const next = safeNext(String(form.get("next") || "/app"));
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  const headers = new Headers();
  headers.append(
    "Set-Cookie",
    `${PRICE_VIEW_COOKIE}=${view}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly${secure}`,
  );
  headers.append(
    "Set-Cookie",
    `${LEGACY_PRO_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly${secure}`,
  );
  return redirect(next, { headers });
}
export function loader() {
  return redirect("/app");
}
