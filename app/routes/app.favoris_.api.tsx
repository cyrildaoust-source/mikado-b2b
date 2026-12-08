import type { ActionFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { readForm } from "../services/form.server";
import { favoritesOwner, setFavorite } from "../services/favorites.server";

/** Favoris : ajout et retrait d'un produit (réponses JSON, compte connecté). */
export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  const owner = favoritesOwner(c);
  if (owner === null)
    return Response.json(
      { error: "Les favoris se gardent dans un compte architecte." },
      { status: 403 },
    );
  const form = await readForm(request);
  const intent = String(form.get("intent"));
  if (intent !== "add" && intent !== "remove")
    return Response.json({ error: "Action inconnue." }, { status: 400 });
  try {
    await setFavorite(owner, form.get("produit"), intent === "add");
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Favori non enregistré." },
      { status: 400 },
    );
  }
}

export const loader = () => new Response(null, { status: 404 });
