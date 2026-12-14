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
  );
  return ok ? { ok: "Commande mise à jour." } : { error: "Projet introuvable." };
}
