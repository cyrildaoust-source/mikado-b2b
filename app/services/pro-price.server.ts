import type { Context } from "./context.server";
import { architectStatus, listClasses } from "./classes.server";
import { memo } from "./memo.server";
import { getMarginAlert } from "./firm.server";
import { readPriceView, type ProPricing } from "../domain/pro";

export function priceView(request: Request) {
  return readPriceView(request.headers.get("cookie"));
}

function showProCookie(request: Request) {
  return priceView(request) === "pro";
}

export async function proPricing(
  request: Request,
  c: Context,
): Promise<ProPricing | null> {
  // Le Studio facture le client au prix public, même après une vue pro mémorisée.
  if (c.user?.team) return null;
  const show = showProCookie(request);
  if (c.demo) {
    const cls = (await listClasses())
      .filter((k) => k.discountPercent > 0)
      .sort((a, b) => a.discountPercent - b.discountPercent)[0];
    return {
      discount: cls?.discountPercent ?? null,
      className: cls?.name ?? null,
      show,
      marginAlert: c.user ? await getMarginAlert(c.user.id).catch(() => null) : null,
    };
  }
  if (!c.user || c.user.role === "admin") return null;
  const user = c.user;
  const status = await memo(`pro:${c.shop}:${user.id}`, 60_000, () =>
    architectStatus(c.shop, user.id),
  );
  const cur = status?.current;
  return {
    discount: cur ? cur.discountPercent : null,
    className: cur ? cur.name : null,
    show,
    marginAlert: await getMarginAlert(user.id),
  };
}
