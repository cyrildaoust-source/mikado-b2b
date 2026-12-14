import { useFetcher } from "react-router";
import { useUndoAfter } from "../ui/undo";
import {
  BRAND_STEP_LABEL,
  PROJECT_STEP_LABEL,
  brandStep,
  projectProgress,
  type BrandOrderView,
  type OrderLine,
} from "../../domain/orders";
import type { ProjectOrders } from "../../services/orders.server";

// Commandes par marque : Mikado Deco coche, l'architecte et le client lisent
// (Cyril, 02/12/2026). Chaque clic part vers /app/suivi et s'affiche aussitôt.

const TZ = "Europe/Brussels";
export const orderDay = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-BE", {
    day: "numeric",
    month: "short",
    timeZone: TZ,
  });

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
function ReceivedInput({ quoteId, vendor, line }: { quoteId: number; vendor: string; line: OrderLine }) {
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

export function BrandLines({
  brand,
  quoteId,
  editable = false,
}: {
  brand: BrandOrderView;
  quoteId?: number;
  editable?: boolean;
}) {
  if (!brand.lines.length)
    return <p className="muted orders-lines">Retirée du devis depuis la commande.</p>;
  const receiving = Boolean(editable && quoteId && brand.orderedAt);
  return (
    <ul className={`orders-lines${receiving ? " is-receiving" : ""}`}>
      {brand.lines.map((l) => (
        <li key={l.key}>
          <span className="orders-line-name">
            <span className="orders-qty">{l.qty} ×</span> {l.name}
            {l.sku && <small> · {l.sku}</small>}
            {!receiving && l.received > 0 && l.received < l.qty && (
              <small className="orders-partial">
                {" "}
                · {l.received} reçu{l.received > 1 ? "s" : ""} sur {l.qty}, {l.qty - l.received} restant
                {l.qty - l.received > 1 ? "s" : ""}
              </small>
            )}
          </span>
          {receiving && <ReceivedInput quoteId={quoteId!} vendor={brand.vendor} line={l} />}
        </li>
      ))}
    </ul>
  );
}

/** Dates annoncée et révisée, et cause du retard (constat 36). */
export function BrandSchedule({ brand }: { brand: BrandOrderView }) {
  if (!brand.expectedAt && !brand.revisedAt) return null;
  return (
    <p className="orders-schedule muted">
      {brand.expectedAt && <>Arrivée annoncée le {orderDay(brand.expectedAt)}</>}
      {brand.revisedAt && (
        <>
          {brand.expectedAt ? " · " : ""}
          <strong>révisée au {orderDay(brand.revisedAt)}</strong>
          {brand.delayCause && ` (${brand.delayCause})`}
        </>
      )}
    </p>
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
            Date révisée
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

/**
 * Constat 16 (Cyril, 14/12/2026) : avec Shopify, Commandé et Arrivé se lisent
 * sur le bon ; la saisie passe derrière « Saisir à la main ».
 */
export function BrandControls({
  quoteId,
  brand,
}: {
  quoteId: number;
  brand: BrandOrderView;
}) {
  if (brand.link === "offline")
    return <ManualControls quoteId={quoteId} brand={brand} />;
  const p = brand.purchase;
  return (
    <div className="orders-controls">
      <span className={`orders-state${brand.arrivedAt ? " is-done" : ""}`}>
        {p
          ? `${p.arrived ? "Reçu" : "Commandé"} · bon ${p.orders.map((o) => o.name).join(", ")}${p.of > p.found ? ` (${p.found}/${p.of} réf.)` : ""}`
          : "Aucun bon Shopify avec ces références"}
      </span>
      <details className="orders-manual">
        <summary>Saisir à la main</summary>
        <ManualControls quoteId={quoteId} brand={brand} />
      </details>
    </div>
  );
}

function ManualControls({
  quoteId,
  brand: saved,
}: {
  quoteId: number;
  brand: BrandOrderView;
}) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const b = optimistic(saved, f.formData);
  // Audit, constat 2 : « Commandé » et « Arrivé » s'annulent du toast ou de Cmd+Z.
  useUndoAfter(f, (sent) => {
    const done = sent.get("step");
    if (sent.get("done") !== "1" || (done !== "ordered" && done !== "arrived")) return null;
    return {
      label: done === "ordered" ? `${saved.vendor} : commandé` : `${saved.vendor} : arrivé chez Mikado`,
      action: "/app/suivi",
      data: { quote: String(quoteId), vendor: saved.vendor, step: done, done: "0" },
    };
  });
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
          <input
            name="reference"
            aria-label="N° de commande chez la marque (facultatif)"
            placeholder="Réf. marque (facultatif)"
            title="N° de commande chez la marque, ex. PO-1234"
            maxLength={120}
          />
          <button className="primary">Marquer commandé</button>
        </f.Form>
      )}
      {step === "ordered" && (
        <>
          <f.Form method="post" action="/app/suivi" className="orders-row">
            {hidden}
            <input type="hidden" name="step" value="arrived" />
            <input type="hidden" name="done" value="1" />
            <span className="orders-state">
              Commandé le {orderDay(b.orderedAt!)}
              {b.reference && <small>réf. {b.reference}</small>}
            </span>
            <button className="primary">Marquer arrivé</button>
          </f.Form>
          <ScheduleForm quoteId={quoteId} brand={b} onCancel={undo} />
        </>
      )}
      {step === "arrived" && (
        <div className="orders-row">
          <span className="orders-state is-done">
            Arrivé le {orderDay(b.arrivedAt!)}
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
  const deliveredAt = f.formData
    ? f.formData.get("done") === "1"
      ? new Date().toISOString()
      : null
    : saved;
  useUndoAfter(f, (sent) =>
    sent.get("done") === "1"
      ? {
          label: "Livré au client",
          action: "/app/suivi",
          data: { quote: String(quoteId), step: "delivered", done: "0" },
        }
      : null,
  );
  return (
    <f.Form method="post" action="/app/suivi" className="orders-controls orders-deliver-form">
      <input type="hidden" name="quote" value={quoteId} />
      <input type="hidden" name="step" value="delivered" />
      <input type="hidden" name="done" value={deliveredAt ? "0" : "1"} />
      {deliveredAt ? (
        <div className="orders-row">
          <span className="orders-state is-done">Livré le {orderDay(deliveredAt)}</span>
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

/** Suivi d'un projet, dans le devis : par marque, puis la livraison. */
export function ProjectOrdersPanel({
  project,
  editable,
}: {
  project: ProjectOrders;
  editable: boolean;
}) {
  const p = projectProgress(project.brands, project.deliveredAt);
  return (
    <section className="orders-panel" aria-labelledby="orders-panel-title">
      <div className="orders-panel-head">
        <h2 id="orders-panel-title">Suivi de commande</h2>
        <s-badge tone={p.step === "delivered" || p.step === "arrived" ? "success" : undefined}>
          {PROJECT_STEP_LABEL[p.step]}
        </s-badge>
      </div>
      <ul className="orders-brands">
        {project.brands.map((b) => {
          const step = brandStep(b);
          return (
            <li key={b.vendor} className={`is-${step}`}>
              <div className="orders-brand">
                <strong>{b.vendor}</strong>
                <BrandLines brand={b} quoteId={project.quoteId} editable={editable} />
                {!(editable && step === "ordered") && <BrandSchedule brand={b} />}
              </div>
              {editable ? (
                <BrandControls quoteId={project.quoteId} brand={b} />
              ) : (
                <span className={`orders-state${step === "arrived" ? " is-done" : ""}`}>
                  {BRAND_STEP_LABEL[step]}
                  {step === "ordered" && b.orderedAt && ` le ${orderDay(b.orderedAt)}`}
                  {step === "arrived" && b.arrivedAt && ` le ${orderDay(b.arrivedAt)}`}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <div className="orders-delivery">
        <strong>Livraison au client</strong>
        {editable ? (
          <DeliveredControl
            quoteId={project.quoteId}
            deliveredAt={project.deliveredAt}
            missing={project.brands.filter((b) => !b.arrivedAt).map((b) => b.vendor)}
          />
        ) : (
          <span className={`orders-state${project.deliveredAt ? " is-done" : ""}`}>
            {project.deliveredAt
              ? `Livré le ${orderDay(project.deliveredAt)}`
              : "Mikado Pro vous contacte pour fixer la date"}
          </span>
        )}
      </div>
    </section>
  );
}
