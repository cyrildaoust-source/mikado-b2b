import { useFetcher } from "react-router";
import {
  BRAND_STEP_LABEL,
  PROJECT_STEP_LABEL,
  brandStep,
  projectProgress,
  type BrandOrderView,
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

export function BrandLines({ brand }: { brand: BrandOrderView }) {
  if (!brand.lines.length)
    return <p className="muted orders-lines">Retirée du devis depuis la commande.</p>;
  return (
    <ul className="orders-lines">
      {brand.lines.map((l, i) => (
        <li key={i}>
          <span className="orders-qty">{l.qty} ×</span> {l.name}
          {l.sku && <small> · {l.sku}</small>}
        </li>
      ))}
    </ul>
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
  const b = optimistic(saved, f.formData);
  const step = brandStep(b);
  const hidden = (
    <>
      <input type="hidden" name="quote" value={quoteId} />
      <input type="hidden" name="vendor" value={b.vendor} />
    </>
  );
  return (
    <div className="orders-controls">
      {step === "todo" && (
        <f.Form method="post" action="/app/suivi" className="orders-form">
          {hidden}
          <input type="hidden" name="step" value="ordered" />
          <input type="hidden" name="done" value="1" />
          <input
            name="reference"
            placeholder="Réf. chez la marque (facultatif)"
            maxLength={120}
            aria-label={`Référence de commande chez ${b.vendor}`}
          />
          <button className="primary">Commandé</button>
        </f.Form>
      )}
      {step === "ordered" && (
        <f.Form method="post" action="/app/suivi" className="orders-form">
          {hidden}
          <input type="hidden" name="step" value="arrived" />
          <input type="hidden" name="done" value="1" />
          <span className="orders-state">
            Commandé le {orderDay(b.orderedAt!)}
            {b.reference && <small>réf. {b.reference}</small>}
          </span>
          <button className="primary">Arrivé chez Mikado</button>
        </f.Form>
      )}
      {step === "arrived" && (
        <span className="orders-state is-done">
          Arrivé le {orderDay(b.arrivedAt!)}
          {b.reference && <small>réf. {b.reference}</small>}
        </span>
      )}
      {step !== "todo" && (
        <f.Form method="post" action="/app/suivi">
          {hidden}
          <input type="hidden" name="step" value={step} />
          <input type="hidden" name="done" value="0" />
          <button className="text-button">
            {step === "arrived" ? "Annuler l’arrivée" : "Annuler la commande"}
          </button>
        </f.Form>
      )}
      {f.data?.error && <span className="error">{f.data.error}</span>}
    </div>
  );
}

export function DeliveredControl({
  quoteId,
  deliveredAt: saved,
}: {
  quoteId: number;
  deliveredAt: string | null;
}) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const deliveredAt = f.formData
    ? f.formData.get("done") === "1"
      ? new Date().toISOString()
      : null
    : saved;
  return (
    <f.Form method="post" action="/app/suivi" className="orders-form">
      <input type="hidden" name="quote" value={quoteId} />
      <input type="hidden" name="step" value="delivered" />
      <input type="hidden" name="done" value={deliveredAt ? "0" : "1"} />
      {deliveredAt ? (
        <>
          <span className="orders-state is-done">
            Livré le {orderDay(deliveredAt)}
          </span>
          <button className="text-button">Annuler la livraison</button>
        </>
      ) : (
        <button className="primary">Livré au client</button>
      )}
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
                <BrandLines brand={b} />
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
        <span>Livraison au client</span>
        {editable ? (
          <DeliveredControl quoteId={project.quoteId} deliveredAt={project.deliveredAt} />
        ) : (
          <span className={`orders-state${project.deliveredAt ? " is-done" : ""}`}>
            {project.deliveredAt
              ? `Livré le ${orderDay(project.deliveredAt)}`
              : "Mikado Deco vous contacte pour fixer la date"}
          </span>
        )}
      </div>
    </section>
  );
}
