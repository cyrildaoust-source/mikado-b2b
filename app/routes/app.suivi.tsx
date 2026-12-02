import { type ActionFunctionArgs } from "react-router";
import { context, isExternal, requireAdmin } from "../services/context.server";
import { readForm } from "../services/form.server";
import { isTrackKey, setTrackStep } from "../services/tracking.server";

// Suivi de commande : Mikado Deco coche une étape depuis son tableau de bord.
export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  if (isExternal(c)) throw new Response("Réservé à Mikado Deco", { status: 403 });
  const form = await readForm(request);
  const id = Number(form.get("quote")),
    step = String(form.get("step") || "");
  if (!Number.isSafeInteger(id) || !isTrackKey(step))
    return { error: "Étape inconnue." };
  const ok = await setTrackStep(c.shop, id, step, form.get("done") === "1");
  return ok ? { ok: "Suivi mis à jour." } : { error: "Commande introuvable." };
}
