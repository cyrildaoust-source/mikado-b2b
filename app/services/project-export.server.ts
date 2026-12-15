import db from "../db.server";
import { readFile } from "./object-storage.server";
import { readState, reference } from "../domain/quote";
import { projectCsv, type ExportRevision } from "../domain/project-export";
import { withAcceptance } from "../domain/acceptance-pdf";
import { acceptanceForRevision } from "./share.server";
import { readBilling } from "./decision.server";

/**
 * Dossier complet d'un projet (audit, constat 04 ; tableur depuis le constat 31
 * du 15/12/2026) : le PDF de chaque version, le PDF signé s'il y a eu accord,
 * et un tableur CSV des versions, accords et facturation, montants en euros.
 * Ni adresse IP ni navigateur du client dans le tableur.
 */
export async function exportProject(shop: string, quoteId: number) {
  const q = await db.quote.findFirstOrThrow({
    where: { id: quoteId, shop },
    include: {
      revisions: {
        where: { publishedNumber: { not: null } },
        orderBy: { version: "asc" },
        select: { id: true, version: true, publishedNumber: true, state: true, pdf: true, pdfPath: true, issuedAt: true },
      },
      decisions: { orderBy: { acceptedAt: "asc" } },
    },
  });
  const number = q.number || reference(q.id, q.createdAt);
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const root = zip.folder(number)!;
  const revisions: ExportRevision[] = [];
  for (const r of q.revisions) {
    const name = `R${r.publishedNumber}`;
    const state = readState(r.state);
    if (state) revisions.push({ name, issuedAt: r.issuedAt, state });
    const pdf = await readFile(r.pdf, r.pdfPath);
    if (!pdf) continue;
    root.file(`versions/${name}.pdf`, pdf);
    const accepted = await acceptanceForRevision(q.id, r.id);
    if (accepted)
      root.file(
        `versions/${name}-${accepted.direct ? "commande" : "signe"}.pdf`,
        await withAcceptance(pdf, { ...accepted, number, version: r.publishedNumber! }),
      );
  }
  const revisionName = new Map(q.revisions.map((r) => [r.id, `R${r.publishedNumber}`]));
  root.file(
    `${number}-projet.csv`,
    projectCsv(
      { number, title: q.title, customer: q.customer, status: q.status, createdAt: q.createdAt },
      revisions,
      q.decisions.map((d) => ({
        revision: revisionName.get(d.revisionId) ?? null,
        status: d.status,
        direct: d.direct,
        client: `${d.clientFirstName} ${d.clientLastName}`,
        acceptedAt: d.acceptedAt,
        remark: d.remark,
        net: d.net,
        tax: d.tax,
        gross: d.gross,
        architectName: d.architectName,
        architectSignedAt: d.architectSignedAt,
        billing: readBilling(d.billing),
        invoicedAt: d.invoicedAt,
        dueDate: d.dueDate,
      })),
    ),
  );
  root.file(
    "LISEZMOI.txt",
    [
      `Projet ${number} exporté depuis Mikado Pro le ${new Date().toLocaleDateString("fr-BE", { timeZone: "Europe/Brussels" })}.`,
      "",
      "versions/ : le PDF de chaque version envoyée (R1, R2…), et le PDF signé ou commandé s'il y a eu accord.",
      `${number}-projet.csv : les versions, leurs lignes, les accords du client et la facturation de Mikado Deco, montants en euros.`,
    ].join("\n"),
  );
  return { bytes: await zip.generateAsync({ type: "uint8array" }), name: `${number}-export.zip` };
}
