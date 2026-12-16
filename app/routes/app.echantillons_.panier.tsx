import { data, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { decodeJson } from "../domain/json-tree";
import { rawText } from "../domain/form-value";
import { canCreateQuotes, context } from "../services/context.server";
import { readForm } from "../services/form.server";
import {
  addToBasket,
  basketVersion,
  importToBasket,
  listBasket,
  removeFromBasket,
  sendBasket,
} from "../services/sample-basket.server";
import { sampleNumber } from "../domain/samples";

// Panier d'échantillons (audit architecte, constat 11) : route de ressource,
// lue par le panneau de la fiche et par la page Sélection.

async function who(request: Request) {
  const c = await context(request);
  if (!c.user || c.user.id <= 0 || !canCreateQuotes(c))
    throw new Response("Ce compte ne demande pas d'échantillons.", { status: 403 });
  return c.user.id;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const items = await listBasket(await who(request));
  return { items, version: basketVersion(items) };
}

export async function action({ request }: ActionFunctionArgs) {
  const userId = await who(request);
  const form = await readForm(request);
  const intent = form.get("intent");
  if (intent === "add") {
    const added = await addToBasket(userId, decodeJson(rawText(form.get("item")) ?? ""));
    if (added === "full")
      return data({ error: "Trente échantillons au plus par demande." }, { status: 409 });
    if (added === "invalid") return data({ error: "Finition illisible. Rechargez la page." }, { status: 400 });
    return { ok: true, added };
  }
  if (intent === "remove") {
    await removeFromBasket(userId, String(form.get("variant") || ""));
    return { ok: true };
  }
  if (intent === "import") {
    return { ok: true, imported: await importToBasket(userId, form.get("items")) };
  }
  if (intent === "send") {
    const r = await sendBasket(userId, {
      version: form.get("version"),
      project: form.get("project"),
      neededBy: form.get("before"),
      delivery: form.get("delivery"),
      note: form.get("note"),
    });
    if (!r.ok) return data({ error: r.error }, { status: "stale" in r ? 409 : 400 });
    return { ok: true, sent: sampleNumber(r.id) };
  }
  throw new Response("Action inconnue", { status: 400 });
}
