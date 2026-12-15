import { type ActionFunctionArgs } from "react-router";
import { context, isExternal, requireAdmin } from "../services/context.server";
import { readForm } from "../services/form.server";
import {
  DeliveryRefused,
  isBrandAction,
  setBrandStep,
  setDelivered,
  setReceived,
  setSchedule,
} from "../services/orders.server";
import { loadPurchases } from "../services/supplier-orders.server";

// Suivi des commandes : Mikado Deco coche ce qui est commandé et arrivé chez
// chaque marque, puis la livraison du projet. L'architecte et le client lisent.
export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  if (isExternal(c)) throw new Response("Réservé à Mikado Deco", { status: 403 });
  const form = await readForm(request);
  // « Marquer commandé » ou « arrivé » sur plusieurs commandes à la fois
  // (relecture du 14/12/2026, défaut 14) : `items` = [{ quote, vendor }].
  if (form.has("items")) return many(c.shop, form);
  // « Marquer livré » sur plusieurs projets de la vue En boutique (relecture 7,
  // défaut 13) : `quotes` = [id, …].
  if (form.has("quotes")) {
    let ids: number[] = [];
    try {
      ids = (JSON.parse(String(form.get("quotes"))) as unknown[]).map(Number).filter(Number.isSafeInteger);
    } catch {
      ids = [];
    }
    if (!ids.length || ids.length > 200) return { error: "Aucun projet choisi." };
    const done = form.get("done") === "1";
    let n = 0;
    for (const id of ids) {
      try {
        if (await setDelivered(c.shop, id, done, new Date(), { reason: "", actor: c.actor, purchases: () => loadPurchases(c.demo) })) n++;
      } catch (e) {
        if (!(e instanceof DeliveryRefused)) throw e;
      }
    }
    return n
      ? { ok: `${n} projet${n > 1 ? "s" : ""} mis à jour.` }
      : { error: "Livraison impossible : une marque n'est pas encore arrivée." };
  }
  const id = Number(form.get("quote")),
    step = String(form.get("step") || ""),
    done = form.get("done") === "1";
  if (!Number.isSafeInteger(id)) return { error: "Projet inconnu." };
  const vendor = String(form.get("vendor") || "");
  try {
    if (step === "delivered") {
      const ok = await setDelivered(c.shop, id, done, new Date(), {
        reason: String(form.get("reason") || ""),
        actor: c.actor,
        // Constat 16 : une marque reçue sur son bon Shopify compte comme arrivée.
        purchases: () => loadPurchases(c.demo),
      });
      return ok ? { ok: "Livraison notée." } : { error: "Projet introuvable." };
    }
    if (step === "received") {
      const ok = await setReceived(c.shop, id, vendor, String(form.get("line") || ""), Number(form.get("qty")));
      return ok ? { ok: "Réception notée." } : { error: "Ligne introuvable. Rechargez la page." };
    }
    if (step === "schedule") {
      const ok = await setSchedule(c.shop, id, vendor, {
        expected: String(form.get("expected") ?? ""),
        revised: form.has("revised") ? String(form.get("revised")) : undefined,
        cause: form.has("cause") ? String(form.get("cause")) : undefined,
      });
      return ok ? { ok: "Délai noté." } : { error: "Projet introuvable." };
    }
  } catch (e) {
    if (e instanceof DeliveryRefused) return { error: e.message };
    throw e;
  }
  if (!isBrandAction(step)) return { error: "Étape inconnue." };
  const ok = await setBrandStep(
    c.shop,
    id,
    vendor,
    step,
    done,
    String(form.get("reference") || ""),
    dayOf(form.get("on")),
  );
  return ok ? { ok: "Commande mise à jour." } : { error: "Projet introuvable." };
}

/** Date choisie dans la fenêtre (AAAA-MM-JJ, jamais dans le futur), sinon maintenant. */
function dayOf(raw: FormDataEntryValue | null) {
  const now = new Date();
  const v = String(raw || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return now;
  const d = new Date(`${v}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d > now ? now : d;
}

async function many(shop: string, form: FormData) {
  const step = String(form.get("step") || "");
  if (!isBrandAction(step)) return { error: "Étape inconnue." };
  let items: { quote: number; vendor: string }[] = [];
  try {
    items = (JSON.parse(String(form.get("items"))) as unknown[]).flatMap((x) => {
      const o = x as { quote?: unknown; vendor?: unknown };
      const quote = Number(o?.quote);
      return Number.isSafeInteger(quote) && typeof o?.vendor === "string" ? [{ quote, vendor: o.vendor }] : [];
    });
  } catch {
    items = [];
  }
  if (!items.length || items.length > 200) return { error: "Aucune commande choisie." };
  const done = form.get("done") === "1";
  const at = dayOf(form.get("on"));
  let n = 0;
  for (const i of items)
    if (await setBrandStep(shop, i.quote, i.vendor, step, done, String(form.get("reference") || ""), at)) n++;
  return n ? { ok: `${n} commande${n > 1 ? "s" : ""} mise${n > 1 ? "s" : ""} à jour.` } : { error: "Projet introuvable." };
}
