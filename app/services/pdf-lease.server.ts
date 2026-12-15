import db from "../db.server";
import { publicMessage } from "./errors.server";
import { KeyedError } from "../lib/keyed-error";

// Constat 80 : rendu d'un PDF réservé par révision, en base, pour que deux
// instances ne lancent pas le même rendu ; état lisible par le navigateur.

/** Bail d'un rendu : au-delà, une autre instance peut le reprendre. */
export const RENDER_LEASE = 75_000;
/** Attente maximale dans la file locale avant de rendre la main au navigateur. */
export const MAX_WAIT = 8_000;

export type PdfStatus = {
  state: "ready" | "rendering" | "queued" | "failed" | "idle";
  startedAt: string | null;
  error: string | null;
  attempts: number;
};

const PDF_FAILED = "Le PDF n'a pas pu être produit. Réessayez.";

/** PDF pas encore prêt : le navigateur redemande (202, Retry-After). */
export class PdfPending extends KeyedError {
  constructor(public status: PdfStatus) {
    // releaseRender garde déjà une phrase complète (clé traduite) : on la
    // renvoie seule, sans l'insérer dans une seconde phrase.
    super(
      status.state === "failed"
        ? status.error || PDF_FAILED
        : "Le PDF de cette version est en préparation.",
    );
  }
}

export async function claimRender(revisionId: number, now = new Date()) {
  const r = await db.revision.updateMany({
    where: {
      id: revisionId,
      pdf: null,
      OR: [
        { pdfRenderStartedAt: null },
        { pdfRenderStartedAt: { lt: new Date(now.getTime() - RENDER_LEASE) } },
      ],
    },
    data: { pdfRenderStartedAt: now, pdfRenderAttempts: { increment: 1 }, pdfRenderError: null },
  });
  return r.count === 1;
}

export async function releaseRender(revisionId: number, cause: unknown) {
  // L'architecte lit ce texte : une panne du moteur PDF ou de la base n'y
  // montre que le message neutre (le détail part au journal par son nom).
  const error =
    cause === null
      ? null
      : publicMessage(cause, "pdf", PDF_FAILED).slice(0, 300);
  await db.revision
    .updateMany({
      where: { id: revisionId, pdf: null },
      data: { pdfRenderStartedAt: null, pdfRenderError: error },
    })
    .catch(() => {});
}

export async function pdfStatus(revisionId: number, now = new Date()): Promise<PdfStatus> {
  const r = await db.revision.findUnique({
    where: { id: revisionId },
    select: { pdfGeneratedAt: true, pdfRenderStartedAt: true, pdfRenderError: true, pdfRenderAttempts: true },
  });
  const attempts = r?.pdfRenderAttempts ?? 0;
  if (r?.pdfGeneratedAt) return { state: "ready", startedAt: null, error: null, attempts };
  if (r?.pdfRenderStartedAt && now.getTime() - r.pdfRenderStartedAt.getTime() < RENDER_LEASE)
    return { state: "rendering", startedAt: r.pdfRenderStartedAt.toISOString(), error: null, attempts };
  if (r?.pdfRenderError) return { state: "failed", startedAt: null, error: r.pdfRenderError, attempts };
  return { state: "idle", startedAt: null, error: null, attempts };
}


/** État du PDF d'une version du devis ; null si la version n'existe pas. */
export async function versionPdfStatus(quoteId: number, version: number) {
  const r = await db.revision.findUnique({
    where: { quoteId_version: { quoteId, version } },
    select: { id: true },
  });
  return r ? pdfStatus(r.id) : null;
}
