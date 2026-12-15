import { cn } from "~/lib/utils";
import { dateFiche } from "~/lib/dates";
import { FormField } from "~/components/ui/form-field";
import { PROJECT_STEP_STATUS, StatusBadge } from "../StatusBadge";
import { DateInput } from "~/components/ui/date-input";
import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { useUndoAfter } from "../ui/undo";
import { ChevronRightIcon } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Steps, type Step } from "./Steps";
import {
  PROJECT_STEP_LABEL,
  brandItemsLabel,
  brandStep,
  projectProgress,
  type BrandOrderView,
  type OrderLine,
} from "../../domain/orders";
import type { ProjectOrders } from "../../services/orders.server";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { Modal } from "../quote/Modal";
import { money } from "../../domain/format";

// Commandes par marque : Mikado Deco coche, l'architecte et le client lisent
// (Cyril, 02/12/2026). Chaque clic part vers /app/suivi et s'affiche aussitôt.

const TZ = "Europe/Brussels";
export const orderDay = (iso: string) => dateFiche(iso);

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
      <Input
        type="number"
        name="qty"
        min={0}
        max={line.qty}
        defaultValue={line.received}
        key={line.received}
        aria-label={`Quantité reçue de ${line.name}, sur ${line.qty}`}
      />
      <span className="orders-received-of" aria-hidden="true">/ {line.qty}</span>
      <Button variant="link">Noter</Button>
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
            {l.sku && <small className="block [overflow-wrap:anywhere]">{l.sku}</small>}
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
          <DateInput name="expected" defaultValue={iso(brand.expectedAt)} />
        </label>
        {brand.expectedAt && (
          <label>
            Date révisée
            <DateInput name="revised" defaultValue={iso(brand.revisedAt)} />
          </label>
        )}
      </div>
      {brand.expectedAt && (
        <label>
          Cause du retard
          <Input name="cause" maxLength={200} defaultValue={brand.delayCause} placeholder="Ex. rupture chez la marque" />
        </label>
      )}
      <div className="orders-row">
        <Button variant="outline">Enregistrer le délai</Button>
        <Button variant="link" type="button" onClick={onCancel}>
          Annuler la commande
        </Button>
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
  compact = false,
}: {
  quoteId: number;
  brand: BrandOrderView;
  compact?: boolean;
}) {
  if (brand.link === "offline")
    return <ManualControls quoteId={quoteId} brand={brand} compact={compact} />;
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
  compact = false,
}: {
  quoteId: number;
  brand: BrandOrderView;
  /** Liste Commandes : le délai et l'annulation passent dans le détail replié. */
  compact?: boolean;
}) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const [asking, setAsking] = useState(false);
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
        <>
          {/* Défaut 14 : un bouton secondaire, la référence se demande dans la fenêtre. */}
          <Button type="button" variant="outline" size="sm" className="self-end justify-self-end" onClick={() => setAsking(true)}>
            Marquer commandé
          </Button>
          {asking && (
            <MarkOrderedDialog
              orders={[{ quoteId, brand: b }]}
              fetcher={f}
              onClose={() => setAsking(false)}
            />
          )}
        </>
      )}
      {step === "ordered" && (
        <>
          <f.Form method="post" action="/app/suivi" className="orders-row">
            {hidden}
            <input type="hidden" name="step" value="arrived" />
            <input type="hidden" name="done" value="1" />
            {!compact && (
              <span className="orders-state">
                Commandé le {orderDay(b.orderedAt!)}
                {b.reference && <small>réf. {b.reference}</small>}
              </span>
            )}
            <Button variant="outline" size="sm">Marquer arrivé</Button>
          </f.Form>
          {!compact && <ScheduleForm quoteId={quoteId} brand={b} onCancel={undo} />}
        </>
      )}
      {step === "arrived" && (
        <div className="orders-row">
          <span className="orders-state is-done">
            Arrivé le {orderDay(b.arrivedAt!)}
            {b.reference && <small>réf. {b.reference}</small>}
          </span>
          <Button variant="link" type="button" onClick={undo}>
            Annuler l’arrivée
          </Button>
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
  grid = false,
}: {
  quoteId: number;
  deliveredAt: string | null;
  /** Constat 72 : marques pas encore arrivées ; la livraison exige alors un motif. */
  missing?: string[];
  /** Dans le suivi du devis : l'état dans la colonne de la frise, l'action
   * dans celle des boutons, sur la ligne de base du titre (relecture 5, défauts 14 et 29). */
  grid?: boolean;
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
  // Livrer avant l'arrivée de tout : une exception, repliée dans une fenêtre
  // avec son motif (relecture 4, défaut 3) ; la section garde une ligne d'état.
  const [anyway, setAnyway] = useState(false);
  useEffect(() => {
    if (anyway && f.state === "idle" && f.data?.ok) setAnyway(false);
  }, [anyway, f.state, f.data]);
  const anywayButton = (
    <Button variant="link" type="button" className="h-auto self-start p-0" onClick={() => setAnyway(true)}>
      Livrer malgré tout…
    </Button>
  );
  if (!deliveredAt && missing.length)
    return (
      <div className={grid ? "contents" : "orders-controls orders-deliver-form"}>
        {grid ? (
          <>
            <span className="text-[0.8125rem] text-(--warn) [overflow-wrap:anywhere]">
              Pas encore arrivé : {missing.join(", ")}
            </span>
            <span className="md:justify-self-end">{anywayButton}</span>
          </>
        ) : (
          <div className="orders-row">
            <span className="orders-missing">Pas encore arrivé : {missing.join(", ")}</span>
            {anywayButton}
          </div>
        )}
        {anyway && (
          <Modal title="Livrer malgré tout" onClose={() => setAnyway(false)}>
            <p className="text-sm text-muted-foreground">Pas encore arrivé chez Mikado : {missing.join(", ")}</p>
            <f.Form method="post" action="/app/suivi" className="lt-form">
              <input type="hidden" name="quote" value={quoteId} />
              <input type="hidden" name="step" value="delivered" />
              <input type="hidden" name="done" value="1" />
              <FormField label="Motif">
                <Input name="reason" required minLength={5} maxLength={300} placeholder="Ex. livraison en deux fois" autoComplete="off" />
              </FormField>
              {f.data?.error && <span className="error" role="alert">{f.data.error}</span>}
              <div className="modal-actions">
                <Button variant="outline" type="button" onClick={() => setAnyway(false)}>
                  Annuler
                </Button>
                <Button disabled={f.state !== "idle"}>Marquer livré</Button>
              </div>
            </f.Form>
          </Modal>
        )}
      </div>
    );
  if (grid)
    return (
      <f.Form method="post" action="/app/suivi" className="contents">
        <input type="hidden" name="quote" value={quoteId} />
        <input type="hidden" name="step" value="delivered" />
        <input type="hidden" name="done" value={deliveredAt ? "0" : "1"} />
        <span className={cn("text-[0.8125rem]", deliveredAt ? "text-(--ok)" : "max-md:hidden")}>
          {deliveredAt ? `Livré le ${orderDay(deliveredAt)}` : null}
        </span>
        <span className="md:justify-self-end">
          {deliveredAt ? (
            <Button variant="link" className="h-auto p-0">Annuler la livraison</Button>
          ) : (
            // Verbe à l'infinitif, comme « Marquer commandé » (relecture 3, défaut 13).
            <Button variant="outline" size="sm" className="-my-1.5">Marquer livré</Button>
          )}
        </span>
        {f.data?.error && <span className="error col-span-full" role="alert">{f.data.error}</span>}
      </f.Form>
    );
  return (
    <f.Form method="post" action="/app/suivi" className="orders-controls orders-deliver-form">
      <input type="hidden" name="quote" value={quoteId} />
      <input type="hidden" name="step" value="delivered" />
      <input type="hidden" name="done" value={deliveredAt ? "0" : "1"} />
      {deliveredAt ? (
        <div className="orders-row">
          <span className="orders-state is-done">Livré le {orderDay(deliveredAt)}</span>
          <Button variant="link">Annuler la livraison</Button>
        </div>
      ) : (
        <div className="orders-row is-end">
          {/* Verbe à l'infinitif, comme « Marquer commandé » (relecture 3, défaut 13) ;
              aligné sur la première ligne, comme lui (relecture 7, défaut 13). */}
          <Button variant="outline" size="sm" className="sm:-my-1.5">Marquer livré</Button>
        </div>
      )}
      {f.data?.error && <span className="error" role="alert">{f.data.error}</span>}
    </f.Form>
  );
}

/** Étapes d'une commande marque : Commandé → Arrivé → Livré (M3 On). */
export function brandSteps(b: BrandOrderView, deliveredAt: string | null): Step[] {
  const late = !!b.revisedAt && !b.arrivedAt;
  return [
    { label: "Commandé", at: b.orderedAt },
    {
      label: "Arrivé",
      at: b.arrivedAt,
      note: b.arrivedAt
        ? undefined
        : b.revisedAt
          ? `révisée au ${orderDay(b.revisedAt)}`
          : b.expectedAt
            ? `annoncée le ${orderDay(b.expectedAt)}`
            : undefined,
      warn: late,
    },
    { label: "Livré", at: deliveredAt },
  ];
}

/**
 * Une commande marque sur la fiche (relecture du 15/12/2026, défaut 3 et
 * « atteindre 9 » C2) : la marque, sa frise datée et une seule action ; les
 * articles, la réception, le délai et les annulations dans le détail replié.
 * Un seul fetcher : la frise suit le clic aussitôt.
 */
function BrandTrack({
  quoteId,
  brand: saved,
  deliveredAt,
  editable,
}: {
  quoteId: number;
  brand: BrandOrderView;
  deliveredAt: string | null;
  editable: boolean;
}) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const [asking, setAsking] = useState(false);
  const b = optimistic(saved, f.formData);
  const step = brandStep(b);
  useUndoAfter(f, (sent) => {
    const done = sent.get("step");
    if (sent.get("done") !== "1" || (done !== "ordered" && done !== "arrived")) return null;
    return {
      label: done === "ordered" ? `${saved.vendor} : commandé` : `${saved.vendor} : arrivé chez Mikado`,
      action: "/app/suivi",
      data: { quote: String(quoteId), vendor: saved.vendor, step: done, done: "0" },
    };
  });
  const undo = (what: "ordered" | "arrived") =>
    f.submit(
      { quote: String(quoteId), vendor: b.vendor, step: what, done: "0" },
      { method: "post", action: "/app/suivi" },
    );
  const manual = editable && b.link === "offline";
  return (
    <Collapsible asChild>
      <li className="grid gap-3 border-t border-border py-3">
        <div className="grid items-start gap-x-6 gap-y-3 md:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)_9.5rem]">
          <div className="grid min-w-0 gap-0.5">
            <strong className="font-medium [overflow-wrap:anywhere]">{b.vendor}</strong>
            {b.reference && (
              <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">réf. {b.reference}</span>
            )}
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="link"
                className="h-auto min-h-6 w-fit gap-1 p-0 has-[>svg]:px-0 text-xs text-muted-foreground [&[data-state=open]>svg]:rotate-90"
              >
                <ChevronRightIcon className="size-3 transition-transform" aria-hidden="true" />
                {brandItemsLabel(b)}
                <span className="sr-only"> de {b.vendor}</span>
              </Button>
            </CollapsibleTrigger>
          </div>
          <Steps steps={brandSteps(b, deliveredAt)} day={orderDay} horizontal label={`Commande ${b.vendor}`} />
          {editable && (
            <div className="flex justify-start md:justify-end">
              {!manual ? (
                <BrandControls quoteId={quoteId} brand={b} />
              ) : step === "todo" ? (
                <Button type="button" variant="outline" size="sm" onClick={() => setAsking(true)}>
                  Marquer commandé
                </Button>
              ) : step === "ordered" ? (
                <f.Form method="post" action="/app/suivi">
                  <input type="hidden" name="quote" value={quoteId} />
                  <input type="hidden" name="vendor" value={b.vendor} />
                  <input type="hidden" name="step" value="arrived" />
                  <input type="hidden" name="done" value="1" />
                  <Button variant="outline" size="sm">Marquer arrivé</Button>
                </f.Form>
              ) : null}
            </div>
          )}
        </div>
        {f.data?.error && <span className="error" role="alert">{f.data.error}</span>}
        <CollapsibleContent>
          <div className="grid gap-3 rounded-md bg-muted/40 p-3 text-sm">
            <BrandLines brand={b} quoteId={quoteId} editable={manual} />
            {manual && step === "ordered" && (
              <ScheduleForm quoteId={quoteId} brand={b} onCancel={() => undo("ordered")} />
            )}
            {manual && step === "arrived" && (
              <Button variant="link" type="button" className="h-auto w-fit p-0" onClick={() => undo("arrived")}>
                Annuler l’arrivée
              </Button>
            )}
          </div>
        </CollapsibleContent>
        {asking && (
          <MarkOrderedDialog orders={[{ quoteId, brand: b }]} fetcher={f} onClose={() => setAsking(false)} />
        )}
      </li>
    </Collapsible>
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
        <StatusBadge status={PROJECT_STEP_STATUS[p.step]}>{PROJECT_STEP_LABEL[p.step]}</StatusBadge>
      </div>
      <ul className="m-0 list-none p-0">
        {project.brands.map((b) => (
          <BrandTrack
            key={b.vendor}
            quoteId={project.quoteId}
            brand={b}
            deliveredAt={project.deliveredAt}
            editable={editable}
          />
        ))}
      </ul>
      {/* Même grille que les marques au-dessus : titre, état sous la frise,
          action au bord droit, tous sur la même ligne de base (relecture 5,
          défauts 14 et 29). */}
      <div className="grid items-baseline gap-x-6 gap-y-2 border-t border-border pt-3 md:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)_9.5rem]">
        <strong className="font-medium">Livraison au client</strong>
        {editable ? (
          <DeliveredControl
            grid
            quoteId={project.quoteId}
            deliveredAt={project.deliveredAt}
            missing={project.brands.filter((b) => !b.arrivedAt).map((b) => b.vendor)}
          />
        ) : (
          <span className={cn("text-[0.8125rem] md:col-span-2", project.deliveredAt ? "text-(--ok)" : "text-muted-foreground")}>
            {project.deliveredAt
              ? `Livré le ${orderDay(project.deliveredAt)}`
              : "Mikado Pro vous contacte pour fixer la date"}
          </span>
        )}
      </div>
    </section>
  );
}

type Fetcher = ReturnType<typeof useFetcher<{ ok?: string; error?: string }>>;

/**
 * « Marquer commandé » (relecture du 14/12/2026, défaut 14) : rappel des
 * articles, référence chez la marque (facultative) et date de la commande.
 * Une ou plusieurs commandes : une même référence couvre souvent un bon
 * groupé chez la marque.
 */
export function MarkOrderedDialog({
  orders,
  fetcher: f,
  onClose,
  step = "ordered",
  label,
}: {
  orders: { quoteId: number; brand: BrandOrderView; project?: string }[];
  fetcher: Fetcher;
  onClose: () => void;
  step?: "ordered" | "arrived";
  label?: string;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (sent && f.state === "idle" && f.data?.ok) onClose();
  }, [sent, f.state, f.data]);
  const one = orders.length === 1 ? orders[0] : null;
  const action = step === "ordered" ? "Marquer commandé" : "Marquer arrivé";
  const title = label ?? `${action} : ${one ? one.brand.vendor : `${orders.length} commandes`}`;
  const total = orders.reduce((n, o) => n + o.brand.lines.reduce((m, l) => m + l.net, 0), 0);
  return (
    <Modal title={title} onClose={onClose}>
      <ul className="m-0 grid max-h-64 list-none gap-3 overflow-y-auto rounded-md border border-border p-3 text-sm">
        {orders.map((o) => (
          <li key={`${o.quoteId}-${o.brand.vendor}`} className="grid gap-1">
            {!one && (
              <span className="flex justify-between gap-3 font-medium">
                <span className="min-w-0 break-words">
                  {o.brand.vendor}
                  {o.project && <span className="font-normal text-muted-foreground"> · {o.project}</span>}
                </span>
                <span className="tabular-nums">{money(o.brand.lines.reduce((m, l) => m + l.net, 0))}</span>
              </span>
            )}
            <ul className="m-0 grid list-none gap-1 p-0 text-muted-foreground">
              {o.brand.lines.map((l) => (
                <li key={l.key} className="grid min-w-0">
                  <span>
                    <span className="text-foreground tabular-nums">{l.qty} ×</span> {l.name}
                  </span>
                  {/* Défaut 32 : la référence sur sa ligne, sans point médian orphelin. */}
                  {l.sku && <span className="text-xs [overflow-wrap:anywhere]">{l.sku}</span>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        <span className="tabular-nums">{money(total)}</span> prix public HTVA
      </p>
      <f.Form method="post" action="/app/suivi" className="lt-form grid gap-4 [&>label]:grid [&>label]:gap-1.5" onSubmit={() => setSent(true)}>
        {one ? (
          <>
            <input type="hidden" name="quote" value={one.quoteId} />
            <input type="hidden" name="vendor" value={one.brand.vendor} />
          </>
        ) : (
          <input
            type="hidden"
            name="items"
            value={JSON.stringify(orders.map((o) => ({ quote: o.quoteId, vendor: o.brand.vendor })))}
          />
        )}
        <input type="hidden" name="step" value={step} />
        <input type="hidden" name="done" value="1" />
        {step === "ordered" && (
          <FormField label="Réf. chez la marque" hint="facultatif">
            <Input name="reference" maxLength={120} placeholder="PO-1234" autoComplete="off" />
          </FormField>
        )}
        <FormField label={step === "ordered" ? "Commandé le" : "Arrivé le"}>
          <DateInput name="on" defaultValue={today} max={today} required />
        </FormField>
        {f.data?.error && <span className="error" role="alert">{f.data.error}</span>}
        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={onClose}>
            Annuler
          </Button>
          <Button disabled={f.state !== "idle"}>{f.state !== "idle" ? "Enregistrement…" : action}</Button>
        </div>
      </f.Form>
    </Modal>
  );
}

/**
 * Détail replié d'une commande marque (liste Commandes) : articles et
 * réception, dates annoncées, délai, annulation de la commande.
 */
export function BrandDetail({ quoteId, brand }: { quoteId: number; brand: BrandOrderView }) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const step = brandStep(brand);
  const cancel = () =>
    f.submit(
      { quote: String(quoteId), vendor: brand.vendor, step: "ordered", done: "0" },
      { method: "post", action: "/app/suivi" },
    );
  return (
    <div className="grid gap-3">
      <BrandLines brand={brand} quoteId={quoteId} editable />
      {!(step === "ordered" && brand.link === "offline") && <BrandSchedule brand={brand} />}
      {step === "ordered" && brand.link === "offline" && (
        <ScheduleForm quoteId={quoteId} brand={brand} onCancel={cancel} />
      )}
    </div>
  );
}
