import db from "../db.server";
import { publicMessage } from "./errors.server";

export const RENDER_LEASE = 75_000;
export const MAX_WAIT = 8_000;

export type PdfStatus = {
  state: "ready" | "rendering" | "queued" | "failed" | "idle";
  startedAt: string | null;
  error: string | null;
  attempts: number;
};

export class PdfPending extends Error {
  constructor(public status: PdfStatus) {
    super(
      status.state === "failed"
        ? `Le PDF n'a pas pu être produit : ${status.error}. Réessayez.`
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

export async function releaseRender(revisionId: number, e: unknown) {
  const error =
    e === null
      ? null
      : publicMessage(e, "pdf", "Le PDF n'a pas pu être produit. Réessayez.").slice(0, 300);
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

