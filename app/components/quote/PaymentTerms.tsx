import { screenIntl } from "../../i18n/core";
import type { DeliveryEstimate } from "../../domain/lead-time";
import { DeliveryEstimateNote } from "./DeliveryEstimate";
import {
  type QuoteState,
  paymentText,
  setDeliveryFee,
  DELIVERY_OPTIONS,
  money,
  lineTotal,
  DELIVERY_WISH_NOTE,
  accessMissing,
  accessSchema,
  type DeliveryAccess,
} from "../../domain/quote";
import { useT } from "../../i18n/react";
const longDay = (iso: string) => {
  const t = new Date(`${iso}T12:00:00Z`).toLocaleDateString(screenIntl(), {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Brussels",
  });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
export function PaymentTerms({
  state: s,
  onChange,
  hint,
  delivery = null,
}: {
  /** Livraison estimée, recalculée sur les produits retenus. */
  delivery?: DeliveryEstimate | null;
  state: QuoteState;
  onChange: (s: QuoteState) => void;
  /** Pour un architecte : ces modalités valent entre lui et son client. */
  hint?: string;
}) {
  const { t, tx } = useT();
  const fee = s.extras.find((e) => e.deliveryFee && e.selected);
  // Un ancien devis à un autre taux (4 %) ne coche aucune formule tant qu'on n'en choisit pas une.
  const deliveryChoice = fee ? String(fee.chargePercent) : "none";
  const value =
    s.payment === "deposit" && [30, 40, 50].includes(s.depositPercent || 0)
      ? `deposit${s.depositPercent}`
      : s.payment;
  function choose(value: string) {
    const payment = value.startsWith("deposit")
      ? "deposit"
      : (/* SAFETY: value vient du select des conditions, qui ne propose que ces valeurs. */ value as QuoteState["payment"]);
    const depositPercent =
      value === "deposit30"
        ? 30
        : value === "deposit40"
          ? 40
          : value === "deposit50"
            ? 50
            : payment === "full"
              ? 100
              : payment === "installments"
                ? 30
                : null;
    onChange({
      ...s,
      payment,
      depositPercent,
      terms: paymentText(
        payment,
        depositPercent,
        payment === "custom" ? "" : s.terms,
      ),
    });
  }
  return (
    <div className="fields">
      {hint && <p className="full-width payment-between">{hint}</p>}
      <label>
        {t("Modalités de paiement")}
        <select value={value} onChange={(e) => choose(e.target.value)}>
          <option value="unspecified">{t("À convenir")}</option>
          <option value="cash">{t("Paiement comptant")}</option>
          <option value="deposit40">
            {t("Acompte de 40 %, solde avant livraison")}
          </option>
          <option value="deposit30">
            {t("Acompte de 30 %, solde avant livraison")}
          </option>
          <option value="deposit50">
            {t("Acompte de 50 %, solde avant livraison")}
          </option>
          <option value="installments">
            {t("30 % à la commande, 50 % avant livraison, 20 % après livraison")}
          </option>
          <option value="full">{t("Paiement intégral à la commande")}</option>
          <option value="custom">{t("Conditions personnalisées")}</option>
          {s.payment === "legacy" && (
            <option value="legacy">{t("Conditions existantes")}</option>
          )}
          {value === "deposit" && (
            <option value="deposit">{t("Acompte personnalisé")}</option>
          )}
        </select>
      </label>
      {s.payment === "deposit" && (
        <label>
          {t("Acompte %")}
          <input
            type="number"
            min="0"
            max="100"
            step=".01"
            value={s.depositPercent ?? ""}
            onChange={(e) => {
              const depositPercent =
                e.target.value === "" ? null : Number(e.target.value);
              onChange({
                ...s,
                depositPercent,
                terms: paymentText("deposit", depositPercent),
              });
            }}
          />
        </label>
      )}
      {["custom", "legacy"].includes(s.payment) && (
        <>
          <label className="full-width">
            {t("Conditions du devis")}
            <textarea
              value={s.terms}
              maxLength={4000}
              onChange={(e) =>
                onChange({
                  ...s,
                  terms: e.target.value,
                  payment: "custom",
                  depositPercent: null,
                })
              }
            />
          </label>
          <p className="muted full-width">
            {t("Pour afficher un acompte chiffré, choisissez une modalité d’acompte. Les conditions libres n’ajoutent pas d’échéance automatique.")}
          </p>
        </>
      )}
      <fieldset className="full-width delivery-choice">
        <legend>{t("Livraison")}</legend>
        {[
          { value: "none", label: "Sans livraison", percent: null },
          ...DELIVERY_OPTIONS.map((o) => ({
            value: String(o.percent),
            label: `${o.label} · ${o.percent} %`,
            percent: o.percent,
          })),
        ].map((o) => (
          <label className="check" key={o.value}>
            <input
              type="radio"
              name="delivery-fee"
              value={o.value}
              checked={deliveryChoice === o.value}
              onChange={() =>
                onChange(
                  setDeliveryFee(
                    s,
                    o.percent !== null,
                    fee?.id ?? crypto.randomUUID(),
                    o.percent ?? undefined,
                  ),
                )
              }
            />
            {o.label}
          </label>
        ))}
        <p className="muted">
          {t("Pourcentage du montant des produits retenus après remise, hors TVA. Il se recalcule lorsque les produits changent.")}
        </p>
        {fee && (
          <strong>
            {tx("{name} : {v1} HTVA", { name: fee.name, v1: money(lineTotal(fee)) })}
          </strong>
        )}
      </fieldset>
      {fee && <AccessFields state={s} onChange={onChange} />}
      <DeliveryEstimateNote delivery={delivery} />
      <label>
        {t("Livraison souhaitée")}
        <input
          value={s.delivery}
          maxLength={4000}
          onChange={(e) => onChange({ ...s, delivery: e.target.value })}
        />
        <small className="muted">{t(DELIVERY_WISH_NOTE)}</small>
      </label>
      {/* Un mois, fixe : les prix peuvent changer (Cyril, 05/12/2026). */}
      <div className="validity-fixed">
        <span className="field-label">{t("Valable jusqu’au")}</span>
        <span className="validity-date">{longDay(s.validity)}</span>
        <small className="muted">
          {t("Un mois, recompté à chaque version PDF : les prix des marques peuvent changer.")}
        </small>
      </div>
    </div>
  );
}

const KNOWS = [
  { value: "unknown", label: "À vérifier" },
  { value: "yes", label: "Oui" },
  { value: "no", label: "Non" },
] as const;

/**
 * Constat 37 : accès au lieu de livraison. L'étage, l'ascenseur, le
 * monte-meubles et le stationnement changent la faisabilité ; Mikado Deco les
 * lit avant de fixer une date.
 */
function AccessFields({
  state: s,
  onChange,
}: {
  state: QuoteState;
  onChange: (s: QuoteState) => void;
}) {
  const { t } = useT();
  const a = s.access ?? accessSchema.parse({});
  const set = (patch: Partial<DeliveryAccess>) =>
    onChange({ ...s, access: { ...a, ...patch } });
  const missing = accessMissing(s);
  return (
    // Replié par défaut : ces détails se précisent plus tard, ils ne doivent
    // pas allonger le devis sur téléphone (Cyril, 06/12/2026).
    <details className="full-width delivery-access-band">
      <summary>
        <span>{t("Accès au lieu de livraison")}</span>
        <small className="muted">
          {missing.length ? t("À préciser : {v1}", { v1: missing.join(" et ") }) : t("Renseigné")}
        </small>
      </summary>
    <fieldset className="delivery-access">
      <label>
        {t("Étage")}
        <input
          value={a.floor}
          maxLength={40}
          placeholder={t("Rez, 3e, duplex 4e-5e…")}
          onChange={(e) => set({ floor: e.target.value })}
        />
      </label>
      <label>
        {t("Ascenseur")}
        <select
          value={a.lift}
          onChange={(e) =>
            // SAFETY: le select ne propose que les valeurs de DeliveryAccess["lift"].
            set({ lift: e.target.value as DeliveryAccess["lift"] })
          }
        >
          {KNOWS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("Monte-meubles nécessaire")}
        <select
          value={a.hoist}
          onChange={(e) =>
            // SAFETY: le select ne propose que les valeurs de DeliveryAccess["hoist"].
            set({ hoist: e.target.value as DeliveryAccess["hoist"] })
          }
        >
          {KNOWS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("Stationnement")}
        <input
          value={a.parking}
          maxLength={300}
          placeholder={t("Zone de livraison, rue piétonne, garage…")}
          onChange={(e) => set({ parking: e.target.value })}
        />
      </label>
      <label>
        {t("Horaires possibles")}
        <input
          value={a.hours}
          maxLength={300}
          placeholder={t("Jours et heures d'accès, syndic…")}
          onChange={(e) => set({ hours: e.target.value })}
        />
      </label>
      <label className="full-width">
        {t("Autres contraintes")}
        <input
          value={a.notes}
          maxLength={1000}
          placeholder={t("Cage d'escalier étroite, porte de 80 cm…")}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </label>
      <p className="muted full-width">
        {missing.length
          ? t("À préciser : {v1}. Mikado Pro confirme la faisabilité avant de fixer la date.", { v1: missing.join(" et ") })
          : t("Mikado Pro relit ces informations avant de fixer la date.")}
      </p>
    </fieldset>
    </details>
  );
}
