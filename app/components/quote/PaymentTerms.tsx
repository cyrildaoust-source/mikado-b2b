import { INTL, type Lang } from "../../i18n/core";
import type { DeliveryEstimate } from "../../domain/lead-time";
import { DeliveryEstimateNote } from "./DeliveryEstimate";
import {
  type QuoteState,
  PAYMENT_MODES,
  paymentText,
  setDeliveryFee,
  DELIVERY_OPTIONS,
  lineTotal,
  DELIVERY_WISH_NOTE,
  accessMissing,
  accessSchema,
  type DeliveryAccess,
} from "../../domain/quote";
import { isOneOf } from "../../domain/one-of";
import { useT } from "../../i18n/react";
import { DecimalField } from "./NumberField";
import { Disclosure } from "../Disclosure";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { ChoiceSelect } from "../ChoiceSelect";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";

const longDay = (lang: Lang, iso: string) => {
  const t = new Date(`${iso}T12:00:00Z`).toLocaleDateString(INTL[lang], {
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
  delivery?: DeliveryEstimate | null;
  state: QuoteState;
  onChange: (s: QuoteState) => void;
  hint?: string;
}) {
  const { t, tx, lang, money } = useT();
  const fee = s.extras.find((e) => e.deliveryFee && e.selected);
  const deliveryChoice = fee ? String(fee.chargePercent) : "none";
  const value =
    s.payment === "deposit" && [30, 40, 50].includes(s.depositPercent || 0)
      ? `deposit${s.depositPercent}`
      : s.payment;
  function choose(value: string) {
    const payment = value.startsWith("deposit") ? "deposit" : value;
    if (!isOneOf(PAYMENT_MODES, payment)) return;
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
      <div className="full-width grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <label className="grid min-w-0 content-start gap-1.5" data-condition="payment">
          {t("Modalités de paiement")}
          <ChoiceSelect label={t("Modalités de paiement")} value={value} onChange={choose}
            options={[
              { value: "unspecified", label: t("À convenir") },
              { value: "cash", label: t("Paiement comptant") },
              { value: "deposit40", label: t("Acompte de 40 %, solde avant livraison") },
              { value: "deposit30", label: t("Acompte de 30 %, solde avant livraison") },
              { value: "deposit50", label: t("Acompte de 50 %, solde avant livraison") },
              { value: "installments", label: t("30 % à la commande, 50 % avant livraison, 20 % après livraison") },
              { value: "full", label: t("Paiement intégral à la commande") },
              { value: "custom", label: t("Conditions personnalisées") },
              ...(s.payment === "legacy" ? [{ value: "legacy", label: t("Conditions existantes") }] : []),
              ...(value === "deposit" ? [{ value: "deposit", label: t("Acompte personnalisé") }] : []),
            ]}
          />
        </label>
        {s.payment === "deposit" && (
          <label className="sm:w-28">
            {t("Acompte %")}
            <DecimalField
              value={s.depositPercent ?? undefined}
              onValue={(depositPercent) => {
                onChange({
                  ...s,
                  depositPercent,
                  terms: paymentText("deposit", depositPercent),
                });
              }}
            />
          </label>
        )}
      </div>
      {["custom", "legacy"].includes(s.payment) && (
        <>
          <label className="full-width">
            {t("Conditions du devis")}
            <Textarea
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
            {t("Choisissez une modalité d’acompte pour afficher son montant.")}
          </p>
        </>
      )}
      <fieldset className="full-width delivery-choice">
        <legend>{t("Livraison")}</legend>
        <RadioGroup
          name="delivery-fee"
          aria-label={t("Livraison")}
          className="gap-0"
          value={deliveryChoice}
          onValueChange={(choice) => {
            const option = DELIVERY_OPTIONS.find((o) => String(o.percent) === choice);
            onChange(setDeliveryFee(s, !!option, fee?.id ?? crypto.randomUUID(), option?.percent));
          }}
        >
          <label className="check">
            <RadioGroupItem value="none" />
            {t("Sans livraison")}
          </label>
          {DELIVERY_OPTIONS.map((o) => (
            <label className="check" key={o.percent}>
              <RadioGroupItem value={String(o.percent)} />
              {t(o.label)} · {o.percent} %
            </label>
          ))}
        </RadioGroup>
        <p className="muted">
          {t("Sur les produits retenus après remise, HTVA.")}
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
        <Input
          data-condition="delivery"
          value={s.delivery}
          maxLength={4000}
          onChange={(e) => onChange({ ...s, delivery: e.target.value })}
        />
        <small className="muted">{t(DELIVERY_WISH_NOTE)}</small>
      </label>
      <div className="validity-fixed">
        <span className="field-label">{t("Valable jusqu’au")}</span>
        <span className="validity-date">{longDay(lang, s.validity)}</span>
        <small className="muted">
          {t("1 mois par version")}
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
    <Disclosure
      className="full-width delivery-access-band"
      title={t("Accès au lieu de livraison")}
      aside={missing.length ? t("À préciser : {v1}", { v1: missing.join(" et ") }) : t("Renseigné")}
    >
    <fieldset className="delivery-access">
      <label>
        {t("Étage")}
        <Input
          value={a.floor}
          maxLength={40}
          placeholder={t("Rez, 3e, duplex 4e-5e…")}
          onChange={(e) => set({ floor: e.target.value })}
        />
      </label>
      <label>
        {t("Ascenseur")}
        <ChoiceSelect label={t("Ascenseur")} value={a.lift} options={KNOWS}
          onChange={(v) => set({ lift: KNOWS.find((o) => o.value === v)?.value ?? a.lift })}
        />
      </label>
      <label>
        {t("Monte-meubles nécessaire")}
        <ChoiceSelect label={t("Monte-meubles nécessaire")} value={a.hoist} options={KNOWS}
          onChange={(v) => set({ hoist: KNOWS.find((o) => o.value === v)?.value ?? a.hoist })}
        />
      </label>
      <label>
        {t("Stationnement")}
        <Input
          value={a.parking}
          maxLength={300}
          placeholder={t("Zone de livraison, rue piétonne, garage…")}
          onChange={(e) => set({ parking: e.target.value })}
        />
      </label>
      <label>
        {t("Horaires possibles")}
        <Input
          value={a.hours}
          maxLength={300}
          placeholder={t("Jours et heures d'accès, syndic…")}
          onChange={(e) => set({ hours: e.target.value })}
        />
      </label>
      <label className="full-width">
        {t("Autres contraintes")}
        <Input
          value={a.notes}
          maxLength={1000}
          placeholder={t("Cage d'escalier étroite, porte de 80 cm…")}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </label>
      {/* Ce qui manque est déjà dans l'en-tête : la phrase ne le répète pas. */}
      <p className="muted full-width">
        {t("Mikado Pro vérifie avant de fixer la date.")}
      </p>
    </fieldset>
    </Disclosure>
  );
}
