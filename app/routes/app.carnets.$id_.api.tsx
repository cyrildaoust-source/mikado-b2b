import type { FormFields } from "../domain/form-value";
import { decodeJson, objectOf, type Json, type JsonObject } from "../domain/json-tree";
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
  keepBothPages,
  photoToMoodBoard,
  renameNotebook,
  restorePage,
  savePage,
  whoOf,
} from "../services/carnets.server";

/** Carnet : pages, photos, titre et projet (réponses JSON). */
/** Corps JSON de l'éditeur : un objet, sinon la requête est refusée. */
function jsonBody(parsed: Json | null): JsonObject {
  const body = objectOf(parsed);
  if (!body) throw Error("Action impossible.");
  return body;
}

export async function action({ request, params }: ActionFunctionArgs) {
  const c = await context(request);
  const who = whoOf(c);
  const id = String(params.id);
  if (Number(request.headers.get("content-length")) > FILE_MAX_BYTES + 400_000)
    return Response.json({ error: "Envoi trop volumineux (4 Mo au plus)." }, { status: 413 });
  try {
    const json = (request.headers.get("content-type") || "").includes("application/json");
    const form = json ? null : await request.formData();
    const body: FormFields = json ? jsonBody(decodeJson(await request.text())) : Object.fromEntries(form!.entries());
    const str = (k: string) => String(body[k] ?? "");
    switch (str("intent")) {
      case "save-page":
        return Response.json(await savePage(who, id, str("page"), Number(body.version), body.content));
      case "keep-both":
        return Response.json(await keepBothPages(who, id, str("page"), body.content, str("copyId") || undefined));
      case "add-page": {
        const paper: Paper = PAPERS.find((p) => p.value === body.paper)?.value ?? "blank";
        return Response.json({ page: await addPage(who, id, str("after") || null, paper) });
      }
      case "delete-page":
        await deletePage(who, id, str("page"));
        return Response.json({ ok: true });
      case "restore-page":
      case "copy-page":
        return Response.json({ page: await restorePage(who, id, str("page"), Number(body.index), body.content, body.intent === "copy-page") });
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
    const error = publicError(e, "carnet", "Action impossible.");
    if (e instanceof Conflict) return Response.json({ ...error, page: e.page }, { status: 409 });
    return Response.json(error, { status: 400 });
  }
}
