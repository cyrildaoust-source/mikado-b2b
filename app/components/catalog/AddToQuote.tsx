import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFetcher, useSearchParams } from "react-router";
import { NEW_ROOM, targetRoomId, type QuoteChoice } from "../../domain/add-target";
import { tidy } from "../../domain/typography";
import { readRoom, saveRoom } from "../../lib/room-choice";
import { useToast } from "../ui/Toast";
import { useT } from "../../i18n/react";
import { QuotePicker } from "./QuotePicker";
import type { additionPanel } from "../../services/current-quote.server";

type QuotePanel = ReturnType<typeof additionPanel>;
export type AddResult = {
  ok?: string;
  error?: string;
  quote?: number;
  quoteTitle?: string;
  line?: string;
};

/**
 * Un seul « Ajouter au devis » sur la fiche (audit architecte, constat 10) :
 * devis (le devis cible d'abord), pièce, comme produit, alternative ou
 * option, quantité. Un panneau <details> : il s'ouvre et s'envoie sans
 * JavaScript, le formulaire part alors en page entière.
 */
export function AddToQuote({
  initialPanel,
  quotes,
  variantId,
  qty,
  onQty,
  canCreate,
  subtotal,
  onStatus,
}: {
  initialPanel: QuotePanel;
  quotes: QuoteChoice[];
  variantId: string;
  qty: number;
  onQty: (n: number) => void;
  canCreate: boolean;
  subtotal: ReactNode;
  onStatus: (status: { blocked: boolean; product: boolean }) => void;
}) {
  const { t } = useT();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const add = useFetcher<AddResult>({ key: "ajout-fiche" });
  const undo = useFetcher<AddResult>();
  const box = useRef<HTMLDetailsElement>(null);
  const [quoteId, setQuoteId] = useState<number | null>(quotes[0]?.id ?? null);
  const current = quotes.find((q) => q.id === quoteId) ?? null;
  const missing = quoteId !== null && !current;
  const [loaded, setLoaded] = useState<QuotePanel>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const initial = initialPanel?.id === quoteId ? initialPanel : null;
  const panel = initial ?? (loaded?.id === quoteId ? loaded : null);
  const waiting = quoteId !== null && !panel;
  useEffect(() => {
    setFailed(false);
    setLoaded(null);
    if (initial || quoteId === null) return;
    const controller = new AbortController();
    fetch(`/app/catalog?kind=rooms&devis=${quoteId}`, { signal: controller.signal })
      .then(async (response) => {
        const data: QuotePanel = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok || data?.id !== quoteId) setFailed(true);
        else setLoaded(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [quoteId, initial, attempt]);
  const sections = panel?.sections ?? [];
  const [selectedRoom, setRoom] = useState("");
  useEffect(() => {
    setRoom(panel ? targetRoomId(panel.sections, readRoom(panel.id)) : "");
  }, [panel?.id]);
  const room = panel && selectedRoom === NEW_ROOM ? NEW_ROOM : targetRoomId(sections, selectedRoom);
  const groups = sections.find((s) => s.id === room)?.groups ?? [];
  const hasGroups = [initialPanel, panel].some((p) => p?.sections.some((s) => s.groups.length > 0));
  const [as, setAs] = useState<"produit" | "alternative" | "option">("produit");
  const kind = groups.length ? as : "produit";
  const busy = add.state !== "idle";
  const blocked = busy || missing || waiting;
  useEffect(() => onStatus({ blocked, product: kind === "produit" }), [blocked, kind, onStatus]);
  // Pièce de l'ajout en cours, pour le message : elle peut changer ensuite.
  const sent = useRef({ room: "", title: "" });
  // Ajout réussi : message avec « Annuler », le panneau se referme, et le
  // devis choisi devient le devis cible de l'adresse.
  useEffect(() => {
    const d = add.data;
    if (add.state !== "idle" || !d?.ok || !d.quote) return;
    if (box.current) box.current.open = false;
    if (sent.current.room && sent.current.room !== NEW_ROOM) saveRoom(d.quote, sent.current.room);
    toast(
      sent.current.title
        ? t("Ajouté à {quote}, {room}.", { quote: d.quoteTitle ?? "", room: sent.current.title })
        : t("Ajouté à {quote}.", { quote: d.quoteTitle ?? "" }),
      d.line
        ? () =>
            undo.submit(
              { intent: "undo", quote: String(d.quote), line: String(d.line) },
              { method: "post", preventScrollReset: true },
            )
        : undefined,
    );
    if (params.get("devis") !== String(d.quote)) {
      const p = new URLSearchParams(params);
      p.set("devis", String(d.quote));
      setParams(p, { replace: true, preventScrollReset: true });
      setQuoteId(d.quote);
    }
  }, [add.state, add.data]);
  useEffect(() => {
    if (undo.state !== "idle" || !undo.data) return;
    if (undo.data.ok) toast(t("Ajout annulé."));
    else if (undo.data.error) toast(t(undo.data.error));
  }, [undo.state, undo.data]);
  return (
    <details className="product-add" ref={box}>
      <summary className="button primary">{t("Ajouter au devis")}</summary>
      <add.Form
        method="post"
        id="product-add"
        className="product-add-form"
        preventScrollReset
        onSubmit={(e) => {
          if (blocked) return e.preventDefault();
          const f = new FormData(e.currentTarget);
          sent.current.room = room;
          sent.current.title =
            kind !== "produit"
              ? ""
              : room === NEW_ROOM
                ? String(f.get("roomTitle") || "")
                : (sections.find((s) => s.id === room)?.title ?? "");
        }}
      >
        <input type="hidden" name="variant" value={variantId} />
        <QuotePicker
          mode="product"
          variantId={variantId}
          quotes={quotes}
          current={current}
          canCreate={canCreate}
          onChoose={(id) => {
            setRoom("");
            setAs("produit");
            setQuoteId(id);
          }}
        />
        {missing && <p role="alert" className="error">{t("Devis introuvable.")}</p>}
        {!missing && waiting && failed && (
          <div role="alert" className="error">
            {t("Impossible de charger les pièces de ce devis.")}{" "}
            <button type="button" className="text-button" onClick={() => setAttempt((n) => n + 1)}>
              {t("Réessayer")}
            </button>
          </div>
        )}
        {quotes.length > 0 && (
          <label>
            {t("Pièce")}
            <select
              name="room"
              disabled={!panel}
              aria-describedby={quoteId === null ? "emplacement-unique" : undefined}
              aria-busy={(waiting && !failed) || undefined}
              value={room}
              onChange={(e) => setRoom(e.target.value)}
            >
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
              {!sections.length && (
                <option value="">{waiting ? failed ? "—" : t("Chargement…") : t("Dans le devis")}</option>
              )}
              {panel && <option value={NEW_ROOM}>{t("Nouvelle pièce…")}</option>}
            </select>
          </label>
        )}
        {quotes.length > 0 && quoteId === null && (
          <span id="emplacement-unique" className="visually-hidden">
            {t("Pas d'autre emplacement dans ce devis")}
          </span>
        )}
        {room === NEW_ROOM && (
          <label>
            {t("Nom de la pièce")}
            <input name="roomTitle" required maxLength={120} autoComplete="off" />
          </label>
        )}
        {hasGroups && (
          <fieldset className="product-add-as" disabled={!groups.length}>
            <legend>{t("Comme")}</legend>
            {(
              [
                ["produit", t("Produit")],
                ["alternative", t("Alternative")],
                ["option", t("Option, hors total")],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="check">
                <input
                  type="radio"
                  name="as"
                  value={value}
                  checked={kind === value}
                  onChange={() => setAs(value)}
                />
                {label}
              </label>
            ))}
          </fieldset>
        )}
        {kind !== "produit" && (
          <label>
            {kind === "alternative" ? t("Alternative à") : t("Option de")}
            <select name="group">
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {tidy(g.name)}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="product-add-row">
          <div className="stepper" role="group" aria-label={t("Quantité")}>
            <button type="button" aria-label={t("Moins")} onClick={() => onQty(Math.max(1, qty - 1))}>
              −
            </button>
            <input
              name="qty"
              type="number"
              inputMode="numeric"
              aria-label={t("Quantité")}
              min={1}
              max={10000}
              value={qty}
              onChange={(e) => onQty(Math.min(10000, Math.max(1, Number(e.target.value) || 1)))}
              required
            />
            <button type="button" aria-label={t("Plus")} onClick={() => onQty(Math.min(10000, qty + 1))}>
              +
            </button>
          </div>
          <button className="primary" disabled={blocked} aria-busy={busy || undefined}>
            {quoteId === null ? t("Créer le devis") : t("Ajouter")}
          </button>
        </div>
        {kind === "produit" && subtotal}
        {add.data?.error && add.state === "idle" && (
          <p role="alert" className="error">
            {t(add.data.error)}
          </p>
        )}
      </add.Form>
    </details>
  );
}
