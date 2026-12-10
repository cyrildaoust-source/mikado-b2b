import type { ActionFunctionArgs } from "react-router";
import { context, ownerScope } from "../services/context.server";
import { assertQuoteAccess, getQuote } from "../services/quotes.server";
import { FILE_MAX_BYTES } from "../domain/notebook";
import {
  addFile,
  createNote,
  deleteFile,
  deleteNote,
  dropIfEmpty,
  photoToMoodBoard,
  updateNote,
} from "../services/notebook.server";

/** Carnet du projet : notes et fichiers (réponses JSON). */
export async function action({ request, params }: ActionFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const q = await getQuote(c.shop, id);
  if (q.status === "deleted")
    return Response.json({ error: "Ce devis est à la corbeille." }, { status: 409 });
  if (Number(request.headers.get("content-length")) > FILE_MAX_BYTES + 200_000)
    return Response.json({ error: "Envoi trop volumineux (4 Mo au plus par fichier)." }, { status: 413 });
  try {
    const form = await request.formData();
    const intent = String(form.get("intent"));
    const note = String(form.get("note") ?? "");
    switch (intent) {
      case "create":
        return Response.json({
          note: await createNote(id, c.user?.id || null, form.get("text"), form.get("room")),
        });
      case "update":
        await updateNote(id, note, form.get("text"), form.get("room"));
        return Response.json({ ok: true });
      case "delete":
        await deleteNote(id, note);
        return Response.json({ ok: true });
      case "drop-if-empty":
        await dropIfEmpty(id, note);
        return Response.json({ ok: true });
      case "upload": {
        const file = form.get("file");
        if (!(file instanceof File)) throw Error("Aucun fichier reçu.");
        return Response.json({ file: await addFile(id, note, file) });
      }
      case "delete-file":
        await deleteFile(id, String(form.get("file")));
        return Response.json({ ok: true });
      case "to-moodboard":
        await photoToMoodBoard(id, String(form.get("file")));
        return Response.json({ ok: true });
      default:
        return Response.json({ error: "Action inconnue." }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof Response) throw e;
    return Response.json(
      { error: e instanceof Error ? e.message : "Action impossible." },
      { status: 400 },
    );
  }
}
