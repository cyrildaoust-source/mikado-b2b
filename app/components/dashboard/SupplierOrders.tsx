import { screenIntl } from "../../i18n/core";
import {
  PURCHASE_STEP_LABEL,
  type PurchaseStep,
  type PurchaseView,
  type SupplierBlock,
} from "../../domain/supplier-orders";
import { useT } from "../../i18n/react";

// Commandes fournisseurs (Cyril, 13/12/2026) : par marque, ce qui est commandé,
// en route et reçu, lu dans les bons de commande Shopify. Lecture seule.

const TZ = "Europe/Brussels";
const day = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString(
    screenIntl(),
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
  const { t, tx } = useT();
  return (
    <li>
      <s-badge tone={TONE[o.step]}>{t(PURCHASE_STEP_LABEL[o.step])}</s-badge>{" "}{tx("{gras} · {v1} le {v2} · {v3}{v4}", { gras: <b>{o.name}</b>, v1: o.step === "draft" ? t("créé") : t("commandé"), v2: day(o.orderedAt), v3: o.step === "partial"
        ? t("{accepted} sur {v2} reçues", { accepted: o.accepted, v2: pieces(o.ordered) })
        : pieces(o.ordered), v4: o.arrivesAt &&
        o.step !== "draft" &&
        t(" · arrivée annoncée le {v1}", { v1: day(o.arrivesAt) }) })}
    </li>
  );
}

export function SupplierOrdersSection({ block }: { block: SupplierBlock }) {
  const { t } = useT();
  return (
    <section className="list-card dash-section" aria-labelledby="dash-supplier">
      <div className="dash-section-head">
        <h2 id="dash-supplier">{t("Commandes fournisseurs")}</h2>
      </div>
      {block.state === "access" ? (
        <p className="dash-empty">
          {t("L'outil n'a pas encore le droit de lire les bons de commande. Dans l'admin Shopify, acceptez la mise à jour de l'app (lecture des bons de commande et des transferts), puis rechargez cette page.")}
        </p>
      ) : block.state === "error" ? (
        <p className="dash-empty">
          {t("Shopify n'a pas répondu : les bons de commande s'afficheront au prochain chargement.")}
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
  const { t, tx } = useT();
  const { open, received, missingTransfer } = block.summary;
  if (!open.length && !received.length)
    return (
      <p className="dash-empty">
        {t("Aucun bon de commande dans Shopify. Créez le bon le jour de la commande chez la marque (Produits › Bons de commande), il apparaîtra ici.")}
      </p>
    );
  return (
    <>
      {missingTransfer > 0 && (
        <p className="dash-late" role="status">
          {tx("{v1} : sur le bon, cliquez « Créer un transfert », sinon la marchandise ne pourra pas être reçue.", { v1: missingTransfer > 1
            ? t("{missingTransfer} bons commandés n'ont pas de transfert", { missingTransfer })
            : t("Un bon commandé n'a pas de transfert") })}
        </p>
      )}
      {open.length > 0 && (
        <table className="dash-table supplier-table">
          <thead>
            <tr>
              <th>{t("Marque")}</th>
              <th>{t("Bons")}</th>
              <th>{t("À recevoir")}</th>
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
          <summary>{tx("Derniers bons reçus ({length})", { length: received.length })}</summary>
          <ul className="supplier-orders">
            {received.map((o) => (
              <Order key={o.id} o={o} />
            ))}
          </ul>
        </details>
      )}
      <p className="dash-note">
        {tx("Lu dans les bons de commande Shopify, sans rien y changer. La réception se fait dans Shopify, sur le transfert du bon (Produits › Transferts › Recevoir des articles) : le stock monte à ce moment-là.{v1}", { v1: block.truncated && t(" Seuls les 100 bons les plus récents sont lus.") })}
      </p>
    </>
  );
}
