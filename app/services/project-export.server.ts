import db from "../db.server";
import { reference } from "../domain/quote";
import { withAcceptance } from "../domain/acceptance-pdf";
import { acceptanceForRevision } from "./share.server";
import { readBilling } from "./decision.server";

/**
 * Export complet d'un projet (audit, constat 04) : chaque révision publiée
 * (PDF tel qu'envoyé, PDF signé s'il y a eu accord, données figées), les
 * décisions avec contresignature et facturation, et une fiche du projet.
 * Ni adresse IP ni navigateur du client dans les fichiers de données.
 */
export async function exportProject(shop: string, quoteId: number) {
  const q = await db.quote.findFirstOrThrow({
    where: { id: quoteId, shop },
    include: {
      revisions: {
        where: { publishedNumber: { not: null } },
        orderBy: { version: "asc" },
        select: { id: true, version: true, publishedNumber: true, state: true, pdf: true, issuedAt: true },
      },
      decisions: { orderBy: { acceptedAt: "asc" } },
    },
  });
  const number = q.number || reference(q.id, q.createdAt);
  // JSZip chargé à la demande : hors du démarrage du serveur (14/12/2026).
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const root = zip.folder(number)!;
  root.file(
    "projet.json",
    JSON.stringify(
      {
        numero: number,
        titre: q.title,
        client: q.customer,
        statut: q.status,
        creeLe: q.createdAt.toISOString(),
        modifieLe: q.updatedAt.toISOString(),
        exporteLe: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  for (const r of q.revisions) {
    const name = `R${r.publishedNumber}`;
    root.file(`revisions/${name}.json`, r.state);
    if (!r.pdf) continue;
    root.file(`revisions/${name}.pdf`, r.pdf);
    const accepted = await acceptanceForRevision(q.id, r.id);
    if (accepted)
      root.file(
        `revisions/${name}-${accepted.direct ? "commande" : "signe"}.pdf`,
        await withAcceptance(r.pdf, { ...accepted, number, version: r.publishedNumber! }),
      );
  }
  const revisionName = new Map(q.revisions.map((r) => [r.id, `R${r.publishedNumber}`]));
  root.file(
    "decisions.json",
    JSON.stringify(
      q.decisions.map((d) => ({
        revision: revisionName.get(d.revisionId) ?? null,
        statut: d.status,
        commandeDirecte: d.direct,
        client: `${d.clientFirstName} ${d.clientLastName}`,
        accepteLe: d.acceptedAt.toISOString(),
        cgvAcceptees: d.termsAccepted,
        commandeFerme: d.firmOrder,
        remarque: d.remark,
        montantsClientCentimes: { htva: d.net, tva: d.tax, tvac: d.gross },
        contresignePar: d.architectName,
        contresigneLe: d.architectSignedAt?.toISOString() ?? null,
        facturationMikado: readBilling(d.billing),
        factureLe: d.invoicedAt?.toISOString() ?? null,
        echeance: d.dueDate?.toISOString() ?? null,
      })),
      null,
      2,
    ),
  );
  root.file(
    "LISEZMOI.txt",
    [
      `Projet ${number} exporté depuis Mikado Pro le ${new Date().toLocaleDateString("fr-BE", { timeZone: "Europe/Brussels" })}.`,
      "",
      "revisions/ : chaque révision envoyée (PDF et données figées), et le PDF signé ou commandé s'il y a eu accord.",
      "decisions.json : accords du client, contresignatures et facturation de Mikado Deco (montants en centimes).",
    ].join("\n"),
  );
  return { bytes: await zip.generateAsync({ type: "uint8array" }), name: `${number}-export.zip` };
}
