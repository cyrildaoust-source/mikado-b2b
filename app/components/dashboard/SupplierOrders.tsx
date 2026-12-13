import {
  PURCHASE_STEP_LABEL,
  type PurchaseStep,
  type PurchaseView,
  type SupplierBlock,
} from "../../domain/supplier-orders";

// Commandes fournisseurs (Cyril, 13/12/2026) : par marque, ce qui est commandé,
// en route et reçu, lu dans les bons de commande Shopify. Lecture seule.

const TZ = "Europe/Brussels";
const day = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString(
    "fr-BE",
    {
      day: "numeric",
      month: "short",
      timeZone: TZ,
    },
  );
const pieces = (n: number) => `${n} pièce${n > 1 ? "s" : ""}`;

const TONE: Record<
  PurchaseStep,
  "success" | "warning" | "critical" | "info" | undefined
> = {
  draft: undefined,
  "no-transfer": "critical",
  waiting: "info",
  partial: "warning",
  received: "success",
};

function Order({ o }: { o: PurchaseView }) {
  return (
    <li>
      <s-badge tone={TONE[o.step]}>{PURCHASE_STEP_LABEL[o.step]}</s-badge>{" "}
      <b>{o.name}</b> · {o.step === "draft" ? "créé" : "commandé"} le{" "}
      {day(o.orderedAt)} ·{" "}
      {o.step === "partial"
        ? `${o.accepted} sur ${pieces(o.ordered)} reçues`
        : pieces(o.ordered)}
      {o.arrivesAt &&
        o.step !== "draft" &&
        ` · arrivée annoncée le ${day(o.arrivesAt)}`}
    </li>
  );
}

export function SupplierOrdersSection({ block }: { block: SupplierBlock }) {
  return (
    <section className="list-card dash-section" aria-labelledby="dash-supplier">
      <div className="dash-section-head">
        <h2 id="dash-supplier">Commandes fournisseurs</h2>
      </div>
      {block.state === "access" ? (
        <p className="dash-empty">
          L'outil n'a pas encore le droit de lire les bons de commande. Dans
          l'admin Shopify, acceptez la mise à jour de l'app (lecture des bons de
          commande et des transferts), puis rechargez cette page.
        </p>
      ) : block.state === "error" ? (
        <p className="dash-empty">
          Shopify n'a pas répondu : les bons de commande s'afficheront au
          prochain chargement.
        </p>
      ) : (
        <SupplierBody block={block} />
      )}
    </section>
  );
}

function SupplierBody({
  block,
}: {
  block: Extract<SupplierBlock, { state: "ok" }>;
}) {
  const { open, received, missingTransfer } = block.summary;
  if (!open.length && !received.length)
    return (
      <p className="dash-empty">
        Aucun bon de commande dans Shopify. Créez le bon le jour de la commande
        chez la marque (Produits › Bons de commande), il apparaîtra ici.
      </p>
    );
  return (
    <>
      {missingTransfer > 0 && (
        <p className="dash-late" role="status">
          {missingTransfer > 1
            ? `${missingTransfer} bons commandés n'ont pas de transfert`
            : "Un bon commandé n'a pas de transfert"}{" "}
          : sur le bon, cliquez « Créer un transfert », sinon la marchandise ne
          pourra pas être reçue.
        </p>
      )}
      {open.length > 0 && (
        <table className="dash-table supplier-table">
          <thead>
            <tr>
              <th>Marque</th>
              <th>Bons</th>
              <th>À recevoir</th>
            </tr>
          </thead>
          <tbody>
            {open.map((r) => (
              <tr key={r.supplier}>
                <td data-label="Marque">
                  <b>{r.supplier}</b>
                </td>
                <td data-label="Bons">
                  <ul className="supplier-orders">
                    {r.orders.map((o) => (
                      <Order key={o.id} o={o} />
                    ))}
                  </ul>
                </td>
                <td data-label="À recevoir" className="dash-num">
                  {r.pending ? (
                    pieces(r.pending)
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {received.length > 0 && (
        <details className="supplier-received">
          <summary>Derniers bons reçus ({received.length})</summary>
          <ul className="supplier-orders">
            {received.map((o) => (
              <Order key={o.id} o={o} />
            ))}
          </ul>
        </details>
      )}
      <p className="dash-note">
        Lu dans les bons de commande Shopify, sans rien y changer. La réception
        se fait dans Shopify, sur le transfert du bon (Produits › Transferts ›
        Recevoir des articles) : le stock monte à ce moment-là.
        {block.truncated && " Seuls les 100 bons les plus récents sont lus."}
      </p>
    </>
  );
}
