import { useEffect, useRef, useState } from "react";
import { useFetcher, useLocation, useSearchParams } from "react-router";
import { NEW_ROOM, targetRoomId } from "../../domain/add-target";
import { tidy } from "../../domain/typography";
import { readRoom, saveRoom } from "../../lib/room-choice";
import { useToast } from "../ui/Toast";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { useAfterProductAdd } from "./QuoteDestination";
import { RoomAllocation } from "./RoomAllocation";
import { ChoiceSelect } from "../ChoiceSelect";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";

export type QuotePanel = {
  id: number;
  title: string;
  sections: { id: string; title: string; groups: { id: string; name: string }[] }[];
};
export type QuoteChoice = { id: number; title: string; customer: string | null; number: string | null };
export type AddResult = {
  ok?: string;
  error?: string;
  quote?: number;
  quoteTitle?: string;
  line?: string;
  lines?: string[];
};

/**
 * Un seul « Ajouter au devis » sur la fiche (audit architecte, constat 10) :
 * devis (le devis cible d'abord), pièce, comme produit, alternative ou
 * option, quantité. Un panneau <details> : il s'ouvre et s'envoie sans
 * JavaScript, le formulaire part alors en page entière.
 */
export function AddToQuote({
  panels,
  target,
  quotes,
  variantId,
  qty,
  onQty,
  canCreate,
  disabled,
}: {
  target: string | null;
  panels: QuotePanel[];
  quotes: QuoteChoice[];
  variantId: string;
  qty: number;
  onQty: (n: number) => void;
  canCreate: boolean;
  disabled: boolean;
}) {
  const { t } = useT();
  const toast = useToast();
  const afterAdd = useAfterProductAdd();
  const [params, setParams] = useSearchParams();
  const add = useFetcher<AddResult>({ key: "ajout-fiche" });
  const undo = useFetcher<AddResult>();
  const box = useRef<HTMLDetailsElement>(null);
  const initialQuote = target ?? (!quotes.length && canCreate ? "new" : "");
  const [quoteId, setQuoteId] = useState(initialQuote);
  // Les pièces des devis moins récents ne sont pas préchargées.
  function selectQuote(id: string) {
    setQuoteId(id);
    if (!id || id === "new" || panels.some((p) => String(p.id) === id)) return;
    const search = new URLSearchParams(params);
    search.set("devis", id);
    search.set("variante", variantId.split("/").pop() || "");
    setParams(search, { replace: true, preventScrollReset: true });
  }
  const { key } = useLocation();
  // Reprendre le devis de la nouvelle adresse, y compris au retour arrière.
  useEffect(() => {
    setQuoteId(initialQuote);
  }, [key]);
  const panel = panels.find((p) => String(p.id) === quoteId);
  const sections = panel?.sections ?? [];
  const [room, setRoom] = useState(panel ? "project" : "");
  const [rooms, setRooms] = useState<string[]>([]);
  // Pièce proposée : celle de la barre du catalogue pour ce devis.
  useEffect(() => {
    const initial = panel ? targetRoomId(sections, readRoom(panel.id)) : "";
    setRoom(panel ? initial || "project" : "");
    setRooms(initial ? [initial] : []);
  }, [quoteId, sections.length]);
  const groups = sections.find((s) => s.id === room)?.groups ?? [];
  const hasGroups = panels.some((p) => p.sections.some((s) => s.groups.length > 0));
  const [as, setAs] = useState<"produit" | "alternative" | "option">("produit");
  const kind = groups.length ? as : "produit";
  const busy = add.state !== "idle";
  // Pièce de l'ajout en cours, pour le message : elle peut changer ensuite.
  const sent = useRef("");
  // Ajout réussi : message avec « Annuler », le panneau se referme, et le
  // devis choisi devient le devis cible de l'adresse.
  useEffect(() => {
    const d = add.data;
    if (add.state !== "idle" || !d?.ok || !d.quote) return;
    afterAdd(d.quote);
    if (box.current) box.current.open = false;
    if (room && room !== NEW_ROOM) saveRoom(d.quote, room === "project" || room === "multiple" ? "" : room);
    const revert = new FormData();
    revert.set("intent", "undo");
    revert.set("quote", String(d.quote));
    revert.set("line", String(d.line));
    d.lines?.slice(1).forEach((id) => revert.append("otherLine", id));
    toast(
      sent.current
        ? t("Ajouté à {quote}, {room}.", { quote: d.quoteTitle ?? "", room: sent.current })
        : t("Ajouté à {quote}.", { quote: d.quoteTitle ?? "" }),
      d.line
        ? () =>
            undo.submit(
              revert,
              { method: "post", preventScrollReset: true },
            )
        : undefined,
    );
    if (params.get("devis") !== String(d.quote)) {
      const p = new URLSearchParams(params);
      p.set("devis", String(d.quote));
      p.set("variante", variantId.split("/").pop() || "");
      setParams(p, { replace: true, preventScrollReset: true });
      setQuoteId(String(d.quote));
    }
  }, [add.state, add.data]);
  useEffect(() => {
    if (undo.state !== "idle" || !undo.data) return;
    if (undo.data.ok) toast(t("Ajout annulé."));
    else if (undo.data.error) toast(t(undo.data.error));
  }, [undo.state, undo.data]);
  const ordered = [
    ...panels.map((p) => ({ id: p.id, title: p.title, customer: quotes.find((q) => q.id === p.id)?.customer, number: quotes.find((q) => q.id === p.id)?.number })),
    ...quotes.filter((q) => !panels.some((p) => p.id === q.id)),
  ];
  return (
    <details className="product-add" ref={box} open={params.get("ajout") === "1" || undefined}>
      <summary className="button primary">{t("Ajouter au devis")}</summary>
      <add.Form
        method="post"
        id="product-add"
        className="product-add-form"
        preventScrollReset
        onSubmit={(e) => {
          const f = new FormData(e.currentTarget);
          sent.current =
            kind !== "produit"
              ? ""
              : room === NEW_ROOM
                ? String(f.get("roomTitle") || "")
                : room === "multiple" ? sections.filter((s) => rooms.includes(s.id)).map((s) => s.title).join(", ") || t("À répartir")
                  : room === "project" ? t("À répartir") : (sections.find((s) => s.id === room)?.title ?? "");
        }}
      >
        <input type="hidden" name="variant" value={variantId} />
        <label>
          {t("Devis")}
          <ChoiceSelect label={t("Devis")} name="quote" value={quoteId} placeholder={t("Choisir…")} onChange={selectQuote}
            options={[
              ...ordered.map((q) => ({
                value: String(q.id),
                label: tidy(q.title),
                detail: [q.number, q.customer].filter(Boolean).join(" · "),
              })),
              ...(canCreate ? [{ value: "new", label: t(LIBELLES.nouveauDevis) }] : []),
            ]}
          />
        </label>
        {ordered.length > 0 && (
          <label>
            {t("Pièce")}
            <ChoiceSelect centered label={t("Pièce")} name="room" value={room} onChange={setRoom}
              disabled={!panel} describedBy={panel ? undefined : "emplacement-unique"}
              options={[
                ...(panel ? [{ value: "project", label: t("À répartir") }] : []),
                ...(sections.length > 1 ? [{ value: "multiple", label: t("Plusieurs pièces…") }] : []),
                ...sections.map((s) => ({ value: s.id, label: s.title || t("Produits") })),
                ...(!panel ? [{ value: "", label: t("Dans le devis") }] : []),
                ...(panel ? [{ value: NEW_ROOM, label: t("Nouvelle pièce…") }] : []),
              ]}
            />
          </label>
        )}
        {ordered.length > 0 && !panel && (
          <span id="emplacement-unique" className="visually-hidden">
            {t("Pas d'autre emplacement dans ce devis")}
          </span>
        )}
        {panel && room === "multiple" && (
          <>
            <input type="hidden" name="distribute" value="1" />
            {rooms.map((id) => <input key={id} type="hidden" name="roomId" value={id} />)}
            <RoomAllocation project={panel.title} options={sections} rooms={rooms} setRooms={setRooms} qty={qty} />
          </>
        )}
        {room === NEW_ROOM && (
          <label>
            {t("Nom de la pièce")}
            <Input name="roomTitle" required maxLength={120} autoComplete="off" />
          </label>
        )}
        {hasGroups && groups.length > 0 && (
          <fieldset className="product-add-as" disabled={!groups.length}>
            <legend>{t("Comme")}</legend>
            <RadioGroup
              name="as"
              aria-label={t("Comme")}
              className="flex flex-wrap gap-y-1 gap-x-3.5"
              value={kind}
              onValueChange={(value) => {
                if (value === "produit" || value === "alternative" || value === "option") setAs(value);
              }}
            >
              <label className="check">
                <RadioGroupItem value="produit" />
                {t("Produit")}
              </label>
              <label className="check">
                <RadioGroupItem value="alternative" />
                {t("Variante")}
              </label>
              <label className="check">
                <RadioGroupItem value="option" />
                {t("Option")}
              </label>
            </RadioGroup>
          </fieldset>
        )}
        {kind !== "produit" && (
          <label>
            {kind === "alternative" ? t("Variante de") : t("Option de")}
            <ChoiceSelect key={room} name="group"
              label={kind === "alternative" ? t("Variante de") : t("Option de")}
              options={groups.map((g) => ({ value: g.id, label: tidy(g.name) }))}
            />
            <small className="muted">
              {kind === "alternative"
                ? t("Le client choisit une seule variante.")
                : t("Le client peut ajouter cette option ou la laisser de côté.")}
            </small>
          </label>
        )}
        <div className="product-add-row">
          <div className="stepper" role="group" aria-label={t("Quantité")}>
            <Button variant="secondary" type="button" aria-label={t("Moins")} onClick={() => onQty(Math.max(1, qty - 1))}>
              −
            </Button>
            <Input
              className="w-14 px-0 text-center"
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
            <Button variant="secondary" type="button" aria-label={t("Plus")} onClick={() => onQty(Math.min(10000, qty + 1))}>
              +
            </Button>
          </div>
          <Button className="min-w-0 flex-1 px-1 py-0 leading-tight" disabled={!quoteId || (!panel && quoteId !== "new") || busy || disabled || (room === "multiple" && rooms.length > 100)} aria-busy={busy || undefined}>
            {quoteId === "new" ? t("Créer le devis") : t("Ajouter")}
          </Button>
        </div>
        {add.data?.error && add.state === "idle" && (
          <p role="alert" className="error">
            {t(add.data.error)}
          </p>
        )}
      </add.Form>
    </details>
  );
}
