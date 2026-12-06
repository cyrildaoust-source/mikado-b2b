import type { Context } from "./context.server";
import { architectStatus, listClasses } from "./classes.server";
import { memo } from "./memo.server";
import { getMarginAlert } from "./firm.server";
import {
  readPresentation,
  readPriceView,
  type ProPricing,
} from "../domain/pro";

export function presentation(request: Request) {
  return readPresentation(request.headers.get("cookie"));
}

export function priceView(request: Request) {
  const view = readPriceView(request.headers.get("cookie"));
  // Constat 13 : jamais le prix pro devant le client.
  return view === "pro" && presentation(request) ? "htva" : view;
}

function showProCookie(request: Request) {
  return priceView(request) === "pro";
}

/**
 * Remise pro du compte connecté. Architecte : la classe de son tableau de bord.
 * Démo : la plus petite classe à remise non nulle, pour voir le rendu.
 * Mikado Deco et l'admin Shopify : rien, ils voient le prix public.
 */
export async function proPricing(
  request: Request,
  c: Context,
): Promise<ProPricing | null> {
  if (c.embedded) return null;
  // Constat 13 : en présentation, ni remise, ni classe, ni prix pro.
  if (presentation(request)) return null;
  const show = showProCookie(request);
  if (c.demo) {
    const cls = (await listClasses())
      .filter((k) => k.discount > 0)
      .sort((a, b) => a.discount - b.discount)[0];
    return {
      discount: cls?.discount ?? null,
      className: cls?.name ?? null,
      show,
      marginAlert: c.user ? await getMarginAlert(c.user.id).catch(() => null) : null,
    };
  }
  if (!c.user || c.user.role === "admin") return null;
  const user = c.user;
  // Le chiffre des 12 mois change peu : une minute de cache par compte.
  const status = await memo(`pro:${c.shop}:${user.id}`, 60_000, () =>
    architectStatus(c.shop, user.id),
  );
  const cur = status?.current;
  return {
    discount: cur ? cur.discount : null,
    className: cur ? cur.name : null,
    show,
    marginAlert: await getMarginAlert(user.id),
  };
}
