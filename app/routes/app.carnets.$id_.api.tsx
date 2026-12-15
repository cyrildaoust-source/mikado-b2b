import type { ActionFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { publicError } from "../services/errors.server";
import { FILE_MAX_BYTES } from "../domain/notebook";
import { PAPERS, type Paper } from "../domain/carnet";
import {
  Conflict,
  addFile,
  addPage,
  attachNotebook,
  deleteFile,
  deleteNotebook,
  deletePage,
  photoToMoodBoard,
  renameNotebook,
  restorePage,
  savePage,
  whoOf,
} from "../services/carnets.server";
import { publicMessage } from "../services/errors.server";

/** Carnet : pages, photos, titre et projet (réponses JSON). */
export async function action({ request, params }: ActionFunctionArgs) {
  const c = await context(request);
  const who = whoOf(c);
  const id = String(params.id);
  if (Number(request.headers.get("content-length")) > FILE_MAX_BYTES + 400_000)
    return Response.json({ error: "Envoi trop volumineux (4 Mo au plus)." }, { status: 413 });
  try {
    const json = (request.headers.get("content-type") || "").includes("application/json");
    const form = json ? null : await request.formData();
    const body: Record<string, unknown> = json ? await request.json() : Object.fromEntries(form!.entries());
    const str = (k: string) => String(body[k] ?? "");
    switch (str("intent")) {
      case "save-page":
        return Response.json(await savePage(who, id, str("page"), Number(body.version), body.content));
      case "add-page": {
        const paper: Paper = PAPERS.find((p) => p.value === body.paper)?.value ?? "blank";
        return Response.json({ page: await addPage(who, id, str("after") || null, paper) });
      }
      case "delete-page":
        await deletePage(who, id, str("page"));
        return Response.json({ ok: true });
      case "restore-page":
        return Response.json({ page: await restorePage(who, id, str("page"), Number(body.index), body.content) });
      case "rename":
        await renameNotebook(who, id, body.title);
        return Response.json({ ok: true });
      case "attach":
        await attachNotebook(who, id, body.quote ? Number(body.quote) : null, c.shop);
        return Response.json({ ok: true });
      case "delete":
        await deleteNotebook(who, id);
        return Response.json({ ok: true });
      case "upload": {
        const file = form?.get("file");
        if (!(file instanceof File)) throw Error("Aucun fichier reçu.");
        return Response.json({ file: await addFile(who, id, file) });
      }
      case "delete-file":
        await deleteFile(who, id, str("file"));
        return Response.json({ ok: true });
      case "to-moodboard":
        await photoToMoodBoard(who, id, str("file"), c.shop);
        return Response.json({ ok: true });
      default:
        return Response.json({ error: "Action inconnue." }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof Response) throw e;
    return Response.json(publicError(e, "carnet", "Action impossible."), {
      status: e instanceof Conflict ? 409 : 400,
    });
  }
}
