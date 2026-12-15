import { useFetcher } from "react-router";
import { brandStep, type BrandOrderView, type OrderLine } from "../../domain/orders";
import { useLang } from "../../i18n/react";
import { orderDay } from "./order-day";

// Contrôles de commande cochés par l'équipe Mikado Deco, en français
// (Cyril, 02/12/2026). Chaque clic part vers /app/suivi et s'affiche aussitôt.

/** État d'une marque, avec le clic en cours appliqué tout de suite. */
function optimistic(b: BrandOrderView, form: FormData | undefined): BrandOrderView {
  if (!form) return b;
  const now = new Date().toISOString();
  const done = form.get("done") === "1";
  const step = String(form.get("step"));
  if (step === "ordered")
    return done
      ? { ...b, orderedAt: b.orderedAt ?? now, reference: String(form.get("reference") || b.reference) }
      : { ...b, orderedAt: null, arrivedAt: null };
  if (step === "arrived")
    return done
      ? { ...b, arrivedAt: now, orderedAt: b.orderedAt ?? now }
      : { ...b, arrivedAt: null };
  return b;
}

/** Constat 36 : quantité reçue d'une ligne, saisie par Mikado Deco. */
export function ReceivedInput({ quoteId, vendor, line }: { quoteId: number; vendor: string; line: OrderLine }) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  return (
    <f.Form method="post" action="/app/suivi" className="orders-received">
      <input type="hidden" name="quote" value={quoteId} />
      <input type="hidden" name="vendor" value={vendor} />
      <input type="hidden" name="step" value="received" />
      <input type="hidden" name="line" value={line.key} />
      <span aria-hidden="true">Reçu</span>
      <input
        type="number"
        name="qty"
        inputMode="numeric"
        min={0}
        max={line.qty}
        defaultValue={line.received}
        key={line.received}
        aria-label={`Quantité reçue de ${line.name}, sur ${line.qty}`}
      />
      <span className="orders-received-of" aria-hidden="true">/ {line.qty}</span>
      <button className="text-button">Noter</button>
      {f.data?.error && <span className="error orders-received-error">{f.data.error}</span>}
    </f.Form>
  );
}

/**
 * Délai d'une marque commandée : les dates sur une rangée, la cause en
 * dessous, puis « Enregistrer le délai » et l'annulation sur une même ligne
 * (Cyril, 10/12/2026 : plus rien d'empilé de travers).
 */
function ScheduleForm({
  quoteId,
  brand,
  onCancel,
}: {
  quoteId: number;
  brand: BrandOrderView;
  onCancel: () => void;
}) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const iso = (v: string | null) => (v ? v.slice(0, 10) : "");
  return (
    <f.Form method="post" action="/app/suivi" className="orders-schedule-form">
      <input type="hidden" name="quote" value={quoteId} />
      <input type="hidden" name="vendor" value={brand.vendor} />
      <input type="hidden" name="step" value="schedule" />
      <div className="orders-dates">
        <label>
          Arrivée annoncée
          <input type="date" name="expected" defaultValue={iso(brand.expectedAt)} />
        </label>
        {brand.expectedAt && (
          <label>
            Nouvelle date
            <input type="date" name="revised" defaultValue={iso(brand.revisedAt)} />
          </label>
        )}
      </div>
      {brand.expectedAt && (
        <label>
          Cause du retard
          <input name="cause" maxLength={200} defaultValue={brand.delayCause} placeholder="Ex. rupture chez la marque" />
        </label>
      )}
      <div className="orders-row">
        <button>Enregistrer le délai</button>
        <button type="button" className="text-button" onClick={onCancel}>
          Annuler la commande
        </button>
      </div>
      {f.data?.error && <span className="error" role="alert">{f.data.error}</span>}
    </f.Form>
  );
}

export function BrandControls({
  quoteId,
  brand: saved,
}: {
  quoteId: number;
  brand: BrandOrderView;
}) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const lang = useLang();
  const b = optimistic(saved, f.formData);
  const step = brandStep(b);
  const hidden = (
    <>
      <input type="hidden" name="quote" value={quoteId} />
      <input type="hidden" name="vendor" value={b.vendor} />
    </>
  );
  const undo = () =>
    f.submit(
      { quote: String(quoteId), vendor: b.vendor, step, done: "0" },
      { method: "post", action: "/app/suivi" },
    );
  return (
    <div className="orders-controls">
      {step === "todo" && (
        <f.Form method="post" action="/app/suivi" className="orders-order-form">
          {hidden}
          <input type="hidden" name="step" value="ordered" />
          <input type="hidden" name="done" value="1" />
          <label>
            Référence chez la marque
            <input name="reference" placeholder="Facultatif, ex. PO-1234" maxLength={120} />
          </label>
          <button className="primary">Commandé</button>
        </f.Form>
      )}
      {step === "ordered" && (
        <>
          <f.Form method="post" action="/app/suivi" className="orders-row">
            {hidden}
            <input type="hidden" name="step" value="arrived" />
            <input type="hidden" name="done" value="1" />
            <span className="orders-state">
              Commandé le {orderDay(lang, b.orderedAt!)}
              {b.reference && <small>réf. {b.reference}</small>}
            </span>
            <button className="primary">Arrivé chez Mikado</button>
          </f.Form>
          <ScheduleForm quoteId={quoteId} brand={b} onCancel={undo} />
        </>
      )}
      {step === "arrived" && (
        <div className="orders-row">
          <span className="orders-state is-done">
            Arrivé le {orderDay(lang, b.arrivedAt!)}
            {b.reference && <small>réf. {b.reference}</small>}
          </span>
          <button type="button" className="text-button" onClick={undo}>
            Annuler l’arrivée
          </button>
        </div>
      )}
      {f.data?.error && <span className="error" role="alert">{f.data.error}</span>}
    </div>
  );
}

export function DeliveredControl({
  quoteId,
  deliveredAt: saved,
  missing = [],
}: {
  quoteId: number;
  deliveredAt: string | null;
  /** Constat 72 : marques pas encore arrivées ; la livraison exige alors un motif. */
  missing?: string[];
}) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const lang = useLang();
  const deliveredAt = f.formData
    ? f.formData.get("done") === "1"
      ? new Date().toISOString()
      : null
    : saved;
  return (
    <f.Form method="post" action="/app/suivi" className="orders-controls">
      <input type="hidden" name="quote" value={quoteId} />
      <input type="hidden" name="step" value="delivered" />
      <input type="hidden" name="done" value={deliveredAt ? "0" : "1"} />
      {deliveredAt ? (
        <div className="orders-row">
          <span className="orders-state is-done">Livré le {orderDay(lang, deliveredAt)}</span>
          <button className="text-button">Annuler la livraison</button>
        </div>
      ) : missing.length ? (
        <>
          <p className="orders-missing">
            Pas encore arrivé chez Mikado : {missing.join(", ")}.
          </p>
          <label>
            Motif de la livraison
            <input name="reason" required minLength={5} maxLength={300} placeholder="Ex. livraison en deux fois, accord du client" />
          </label>
          <div className="orders-row is-end">
            <button className="primary">Livré au client malgré tout</button>
          </div>
        </>
      ) : (
        <div className="orders-row is-end">
          <button className="primary">Livré au client</button>
        </div>
      )}
      {f.data?.error && <span className="error" role="alert">{f.data.error}</span>}
    </f.Form>
  );
}
