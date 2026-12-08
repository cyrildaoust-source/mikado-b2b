import type { ActionFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { readForm } from "../services/form.server";
import {
  createFolder,
  deleteFolder,
  favoritesOwner,
  renameFolder,
  setFavorite,
  setFolderItem,
} from "../services/favorites.server";

/** Favoris et dossiers de favoris : ajout, retrait, rangement (réponses JSON). */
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
  const folder = form.get("dossier"),
    product = form.get("produit"),
    variant = form.get("variante");
  try {
    switch (intent) {
      case "add":
      case "remove":
        await setFavorite(owner, product, intent === "add");
        return Response.json({ ok: true });
      case "folder-create": {
        const id = await createFolder(owner, form.get("nom"));
        // Créé depuis le cœur d'un produit : le produit y est rangé tout de suite.
        if (product) await setFolderItem(owner, id, product, variant, true);
        return Response.json({ ok: true, folder: id });
      }
      case "folder-rename":
        await renameFolder(owner, folder, form.get("nom"));
        return Response.json({ ok: true });
      case "folder-delete":
        await deleteFolder(owner, folder);
        return Response.json({ ok: true });
      case "folder-put":
      case "folder-take":
        await setFolderItem(owner, folder, product, variant, intent === "folder-put");
        return Response.json({ ok: true });
    }
    return Response.json({ error: "Action inconnue." }, { status: 400 });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Favori non enregistré." },
      { status: 400 },
    );
  }
}

export const loader = () => new Response(null, { status: 404 });
