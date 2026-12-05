import {
  type QuoteState,
  paymentText,
  setDeliveryFee,
  DELIVERY_OPTIONS,
  money,
  lineTotal,
  DELIVERY_WISH_NOTE,
} from "../../domain/quote";
const longDay = (iso: string) => {
  const t = new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-BE", {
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
}: {
  state: QuoteState;
  onChange: (s: QuoteState) => void;
  /** Pour un architecte : ces modalités valent entre lui et son client. */
  hint?: string;
}) {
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
      : (value as QuoteState["payment"]);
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
        Modalités de paiement
        <select value={value} onChange={(e) => choose(e.target.value)}>
          <option value="unspecified">À convenir</option>
          <option value="cash">Paiement comptant</option>
          <option value="deposit40">
            Acompte de 40 %, solde avant livraison
          </option>
          <option value="deposit30">
            Acompte de 30 %, solde avant livraison
          </option>
          <option value="deposit50">
            Acompte de 50 %, solde avant livraison
          </option>
          <option value="installments">
            30 % à la commande, 50 % avant livraison, 20 % après livraison
          </option>
          <option value="full">Paiement intégral à la commande</option>
          <option value="custom">Conditions personnalisées</option>
          {s.payment === "legacy" && (
            <option value="legacy">Conditions existantes</option>
          )}
          {value === "deposit" && (
            <option value="deposit">Acompte personnalisé</option>
          )}
        </select>
      </label>
      {s.payment === "deposit" && (
        <label>
          Acompte %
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
            Conditions du devis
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
            Pour afficher un acompte chiffré, choisissez une modalité d’acompte.
            Les conditions libres n’ajoutent pas d’échéance automatique.
          </p>
        </>
      )}
      <fieldset className="full-width delivery-choice">
        <legend>Livraison</legend>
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
          Pourcentage du montant des produits retenus après remise, hors TVA.
          Il se recalcule lorsque les produits changent.
        </p>
        {fee && (
          <strong>
            {fee.name} : {money(lineTotal(fee))} HTVA
          </strong>
        )}
      </fieldset>
      <label>
        Livraison souhaitée
        <input
          value={s.delivery}
          maxLength={4000}
          onChange={(e) => onChange({ ...s, delivery: e.target.value })}
        />
        <small className="muted">{DELIVERY_WISH_NOTE}</small>
      </label>
      {/* Un mois, fixe : les prix peuvent changer (Cyril, 05/12/2026). */}
      <div className="validity-fixed">
        <span className="field-label">Valable jusqu’au</span>
        <span className="validity-date">
          {longDay(s.validity)}
        </span>
        <small className="muted">
          Un mois, recompté à chaque version PDF : les prix des marques peuvent changer.
        </small>
      </div>
    </div>
  );
}
