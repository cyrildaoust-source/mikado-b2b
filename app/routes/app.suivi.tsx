import { type ActionFunctionArgs } from "react-router";
import { context, isExternal, requireAdmin } from "../services/context.server";
import { readForm } from "../services/form.server";
import {
  isBrandAction,
  setBrandStep,
  setDelivered,
} from "../services/orders.server";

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
  if (step === "delivered") {
    const ok = await setDelivered(c.shop, id, done);
    return ok ? { ok: "Livraison notée." } : { error: "Projet introuvable." };
  }
  if (!isBrandAction(step)) return { error: "Étape inconnue." };
  const ok = await setBrandStep(
    c.shop,
    id,
    String(form.get("vendor") || ""),
    step,
    done,
    String(form.get("reference") || ""),
  );
  return ok ? { ok: "Commande mise à jour." } : { error: "Projet introuvable." };
}
