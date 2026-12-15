import db from "../db.server";
import { withOrderAddress } from "../domain/order-address";
import { quoteSchema, reference } from "../domain/quote";
import { readChoices, selectChoices } from "../domain/proposal";
import { sheetCsv, sheetRows, type SheetMode } from "../domain/site-sheet";
import { architectStatus } from "./classes.server";
import { LIVE_DECISION_STATUS } from "../domain/quote-status";

const day = (d: Date) => d.toLocaleDateString("fr-BE", { timeZone: "Europe/Brussels" });

/**
 * Constat 50 : bordereau des choix retenus. Après un accord, la révision
 * acceptée avec les choix du client ; sinon la sélection actuelle du devis,
 * marquée « non acceptée ». La version interne compte le coût au prix pro
 * de la classe du propriétaire du devis.
 */
export async function siteSheet(shop: string, quoteId: number, mode: SheetMode) {
  const q = await db.quote.findFirstOrThrow({
    where: { id: quoteId, shop },
    select: { id: true, number: true, title: true, state: true, createdAt: true, ownerId: true },
  });
  const d = await db.quoteDecision.findFirst({
    where: { quoteId, status: LIVE_DECISION_STATUS },
    orderBy: { acceptedAt: "desc" },
    select: { choices: true, direct: true, acceptedAt: true, deliveryAddress: true, revision: { select: { state: true, publishedNumber: true } } },
  });
  const state = d
    ? selectChoices(
        // Adresse donnée à la commande, si le devis n'en avait pas (13/12/2026).
        withOrderAddress(quoteSchema.parse(JSON.parse(d.revision.state)), d.deliveryAddress),
        readChoices(d.choices),
      )
    : quoteSchema.parse(JSON.parse(q.state));
  const statut = d
    ? `${d.direct ? "Commande directe" : "Accepté par le client"} le ${day(d.acceptedAt)}${d.revision.publishedNumber ? `, version R${d.revision.publishedNumber}` : ""}`
    : "Non accepté : sélection actuelle du devis";
  const discount =
    mode === "interne" && q.ownerId
      ? ((await architectStatus(shop, q.ownerId))?.current?.discount ?? null)
      : null;
  const numero = q.number || reference(q.id, q.createdAt);
  const csv = sheetCsv(sheetRows(state, mode, discount), mode, {
    numero,
    projet: state.project || q.title,
    statut,
  });
  return { csv, name: `${numero}-bordereau-${mode}.csv` };
}
