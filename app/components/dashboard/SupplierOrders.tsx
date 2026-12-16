import { StatusBadge } from "~/components/StatusBadge";
import { Link } from "react-router";
import { Disclosure } from "../Disclosure";
import { INTL, type Lang } from "../../i18n/core";
import {
  PURCHASE_STEP_LABEL,
  PURCHASE_PAGE_COUNT,
  PURCHASE_PAGE_SIZE,
  type PurchaseStep,
  type PurchaseView,
  type SupplierBlock,
} from "../../domain/supplier-orders";
import { useT } from "../../i18n/react";

const TZ = "Europe/Brussels";
const day = (lang: Lang, iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString(
    INTL[lang],
    {
      day: "numeric",
      month: "short",
      timeZone: TZ,
    },
  );
const pieces = (t: ReturnType<typeof useT>["t"], n: number) =>
  n > 1 ? t("{n} pièces", { n }) : t("{n} pièce", { n });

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
  const { t, tx, lang } = useT();
  return (
    <li>
      <StatusBadge tone={TONE[o.step]}>{t(PURCHASE_STEP_LABEL[o.step])}</StatusBadge>{" "}{tx("{gras} · {v1} le {v2} · {v3}{v4}", { gras: <b>{o.name}</b>, v1: o.step === "draft" ? t("créé") : t("commandé"), v2: day(lang, o.orderedAt), v3: o.step === "partial"
        ? t("{accepted} sur {v2} reçues", { accepted: o.accepted, v2: pieces(t, o.ordered) })
        : pieces(t, o.ordered), v4: o.arrivesAt &&
        o.step !== "draft" &&
        t(" · arrivée annoncée le {v1}", { v1: day(lang, o.arrivesAt) }) })}
    </li>
  );
}

export function SupplierOrdersSection({ block }: { block: SupplierBlock }) {
  const { t } = useT();
  return (
    <section className="dash-section" aria-labelledby="dash-supplier">
      <div className="dash-section-head">
        <h2 id="dash-supplier">{t("Commandes fournisseurs")}</h2>
        <Link to="/app/commandes">{t("Commandes par marque")}</Link>
      </div>
      {block.state === "access" ? (
        <p className="dash-empty">
          {t("Accès aux bons de commande refusé. Acceptez la mise à jour de l’app dans l’admin Shopify, puis rechargez.")}
        </p>
      ) : block.state === "error" ? (
        <p className="dash-empty">
          {t("Shopify n’a pas répondu. Rechargez la page.")}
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
        {t("Aucun bon de commande. Créez-le dans Shopify (Produits › Bons de commande) le jour de la commande.")}
      </p>
    );
  return (
    <>
      {missingTransfer > 0 && (
        <p className="dash-late" role="status">
          {missingTransfer > 1
            ? t("{n} transferts à créer dans Shopify avant réception.", { n: missingTransfer })
            : t("Un transfert à créer dans Shopify avant réception.")}
        </p>
      )}
      {open.length > 0 && (
        <table className="dash-table">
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
                <td data-label={t("Marque")}>
                  <b>{r.supplier}</b>
                </td>
                <td data-label={t("Bons")}>
                  <ul className="supplier-orders">
                    {r.orders.map((o) => (
                      <Order key={o.id} o={o} />
                    ))}
                  </ul>
                </td>
                <td data-label={t("À recevoir")} className="dash-num">
                  {r.pending ? (
                    pieces(t, r.pending)
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {block.projects.length > 0 && (
        <Disclosure title={t("Bons par projet")} aside={block.projects.length}>
          <ul className="supplier-orders">
            {block.projects.map((p) => (
              <li key={p.id}>
                <Link to={`/app/commandes?projet=${p.id}`}>{p.title}</Link>{" · "}
                {tx("{found}/{of} réf. sur un bon fournisseur ({v1}){v2}", {
                  found: p.found, of: p.of, v1: p.orders.join(", "),
                  v2: p.received > 0 && (p.received > 1
                    ? t(" · {received} reçues", { received: p.received })
                    : t(" · {received} reçue", { received: p.received })),
                })}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
      {received.length > 0 && (
        <Disclosure title={t("Derniers bons reçus ({length})", { length: received.length })}>
          <ul className="supplier-orders">
            {received.map((o) => (
              <Order key={o.id} o={o} />
            ))}
          </ul>
        </Disclosure>
      )}
      <p className="dash-note">
        {t("Réception dans Shopify › Produits › Transferts.")}
        {block.truncated && " " + t("Les {n} derniers bons sont affichés.", { n: PURCHASE_PAGE_SIZE * PURCHASE_PAGE_COUNT })}
      </p>
    </>
  );
}
