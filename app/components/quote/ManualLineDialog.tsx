import { useContext, useId, useState, type ComponentPropsWithoutRef } from "react";
import { Eye } from "lucide-react";
import { UNASSIGNED_ROOM } from "../../domain/add-target";
import { cents, manualPriceLabel, useManualPrices } from "./ManualPrices";
import { canAwaitQuote, dashed, franchiseLine, MAX_AREA_HUNDREDTHS, type Line } from "../../domain/quote";
import { displayLineTotal, type PdfPriceMode } from "../../domain/quote-prices";
import { pendingPrice } from "../../domain/manual-fields";
import { deliveries, measureLabel, saleUnits, unitLabel } from "../../domain/manual-display";
import { isKeyOf, keysOf } from "../../domain/one-of";
import {
  areaPrice,
  manualPriceMax,
  type ManualPriceField,
  type ManualUnit,
} from "../../domain/manual-pricing";
import { useT } from "../../i18n/react";
import { Champ, useVerification } from "../form/Champ";
import { MoneyInput } from "../MoneyInput";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { NativeSelect } from "../ui/native-select";
import { Textarea } from "../ui/textarea";
import { Modal } from "./Modal";
import { ManualCosts } from "./ManualCosts";
import { FranchiseContext } from "./Margin";
import { ManualVat } from "./ManualVat";
import { ManualVisualInput } from "./ManualVisualInput";
import { ManualVisual } from "./ManualVisual";
import { presets, type ManualPreset } from "./manual-presets";

export type ManualEntry =
  | { kind: "product"; line?: Line; allowPending?: boolean; variantOf?: string }
  | { kind: "option"; parent: string; line?: Line }
  | { kind: "service"; line?: Line & { selected: boolean } };

type Fields = Pick<Line, "name" | "detail" | "vendor" | "requiresShipping" | "unitCost" | "costBreakdown"
  | "manualPreset" | "manualDelivery" | "manualPhoto" | "manualColor" | "manualRef"> &
  Partial<Pick<Line, "price" | "areaPricing" | "manualGross" | "vatRate" | "priceConfirmed" | "pendingQuote">>;

function Euros({ max, ...props }: ComponentPropsWithoutRef<typeof MoneyInput> & { max: number }) {
  const { t, money, lang } = useT();
  const amount = cents(props.value);
  const error = amount !== undefined && amount > max ? t("Le maximum est de {max}.", { max: money(max) }) : "";

  return (
    <div className="relative min-w-0">
      <MoneyInput
        {...props}
        ref={(input) => input?.setCustomValidity(error)}
        className="min-h-touch pr-8 font-medium tabular-nums md:text-base"
        placeholder={lang === "en" ? "0.00" : "0,00"}
        data-chiffres="1"
        data-format={t("Saisissez une valeur.")}
      />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-muted-foreground" aria-hidden="true">€</span>
    </div>
  );
}

export function ManualLineDialog({ entry, rooms, roomId, priceMode = "tvac", onClose, onSave, photoFits }: {
  entry: ManualEntry;
  rooms: { id: string; title: string }[];
  roomId?: string;
  priceMode?: PdfPriceMode;
  onClose: () => void;
  onSave: (values: Fields, include: boolean, room: string) => void;
  photoFits: (fields: Fields) => boolean;
}) {
  const { t, money, lang } = useT();
  const { kind, line } = entry;
  const franchise = useContext(FranchiseContext);
  const check = useVerification();
  const formId = useId();
  const fixed = line?.chargePercent == null;
  const variant = entry.kind === "product" && entry.variantOf;
  const destinations = kind === "product" && !variant && !line ? rooms.filter((room) => room.id !== UNASSIGNED_ROOM) : [];
  const service = kind === "service";
  const canWait = entry.kind === "product" && !variant && entry.allowPending !== false && (!line || canAwaitQuote(line));
  const [pending, setPending] = useState(canWait && line?.pendingQuote === true);
  const { rate, format, field: source, calculation: priced, value, draft, setDraft } = useManualPrices(line);
  const calculation = pending ? undefined : priced;
  const [preset, setPreset] = useState<ManualPreset>(line?.manualPreset ?? "custom");
  const [name, setName] = useState(line?.name ?? "");
  const [detail, setDetail] = useState(line?.detail ?? "");
  const [reference, setReference] = useState(line?.manualRef ?? "");
  const [photo, setPhoto] = useState(line?.manualPhoto);
  const [color, setColor] = useState(line?.manualColor);
  const [busy, setBusy] = useState(false);
  const [oversize, setOversize] = useState(false);
  const [delivery, setDelivery] = useState(line?.manualDelivery);
  const [shipping, setShipping] = useState(line?.requiresShipping ?? false);
  const [editing, setEditing] = useState(!service && (!line?.manualPreset || line.manualPreset === "custom"));
  const [costs, setCosts] = useState({ unitCost: line?.unitCost, costBreakdown: line?.costBreakdown });
  const [unit, setUnit] = useState<ManualUnit | null>(line?.areaPricing ? line.areaPricing.unit ?? "m2" : null);
  const [quantity, setQuantity] = useState(() => format(line?.areaPricing?.hundredths));
  const [show, setShow] = useState(line?.areaPricing ? line.areaPricing.show : false);
  const measured = unit !== null;
  const area = measured ? cents(quantity) : undefined;

  const total = measured
    ? calculation && areaPrice(source, calculation[source], area ?? 0, rate,
        show === undefined ? undefined : { unit, show })
    : calculation;

  const net = fixed ? total?.net : line?.price;

  const preview = line && net !== undefined
    ? { ...line, price: net, manualGross: total?.patch.manualGross, vatRate: rate } : undefined;

  const tvac = priceMode === "tvac";
  const offered = preview
    ? displayLineTotal(franchise ? franchiseLine(preview) : preview, priceMode)
    : franchise || tvac ? total?.gross : net;

  const areaError = area !== undefined && (area <= 0 || area > MAX_AREA_HUNDREDTHS)
    ? unit === "m2" ? t("Saisissez une surface de 0,01 à 1 000 000 m².") : t("Saisissez une quantité de 0,01 à 1 000 000.")
    : measured && area && calculation && !total
      ? t("Le maximum est de {max}.", { max: money(manualPriceMax(source, rate)) })
      : "";

  const labels = {
    product: {
      title: variant ? t("Proposer une variante") : t("Ajouter un produit hors catalogue"),
      edit: t("Modifier le produit hors catalogue"),
      submit: variant ? t("Ajouter la variante") : t("Ajouter le produit"),
    },
    option: { title: t("Ajouter une option"), edit: t("Modifier l’option"), submit: t("Ajouter l'option") },
    service: { title: t("Ajouter une prestation"), edit: t("Modifier la prestation"), submit: t("Ajouter la prestation") },
  }[kind];

  function changeUnit(next: ManualUnit | null) {
    if (unit === next || (!measured && line && line.qty !== 1)) return;
    check.effacer("area");

    if (!next) setDraft({ field: source, text: format(total?.[source] ?? calculation?.[source]) });
    setUnit(next);
    setQuantity("");
    setShow(false);
  }

  function choosePreset(id: string) {
    const next = presets.find((p) => p.id === id);

    if (!next || next.id === preset) return;
    const before = presets.find((p) => p.id === preset);

    if (!name.trim() || name === t(before?.label ?? "")) {
      setName(next.id === "custom" ? "" : t(next.label));
      check.effacer("name");
    }

    if (!detail.trim() || detail === t(before?.description ?? "")) setDetail(t(next.description));

    if (!calculation && !quantity) changeUnit(next.unit);

    if (!line && preset === "custom" && !detail && !reference && !photo && !color) setEditing(false);
    setPreset(next.id);
  }

  function priceField(field: ManualPriceField) {
    const active = field === source;

    return (
      <Champ
        label={manualPriceLabel(field, unit, lang)}
        erreur={check.erreurs[field]}
      >
        <Euros
          name={field}
          required={active}
          max={manualPriceMax(field, rate)}
          value={value(field)}
          onValueChange={(text) => {
            check.effacer("net");
            check.effacer("gross");
            check.effacer("area");
            setDraft({ field, text });
          }}
          onBlur={() => {
            if (active && calculation) setDraft({ field, text: format(calculation[field]) });
          }}
        />
      </Champ>
    );
  }

  const editableUnit = !line || line.qty === 1 || measured;

  const priceSummary = total && (
    <output className="flex flex-wrap gap-x-2 tabular-nums wrap-anywhere">
      <strong>{t("{v1} HTVA", { v1: money(total.net) })}</strong>
      <span className="text-muted-foreground">{t("{amount} TVAc", { amount: money(total.gross) })}</span>
    </output>
  );

  return (
    <Modal
      title={line ? labels.edit : labels.title}
      onClose={onClose}
      stable="xl"
      className="overflow-clip sm:max-w-2xl"
      footer={
        <footer className="grid min-w-0 gap-1 border-t border-border pt-3">
          {oversize && <p className="champ-erreur" role="alert">{t("Ce devis est trop volumineux. Retirez la photo ou choisissez une teinte.")}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" type="button" className="max-sm:px-2" onClick={onClose}>{t("Annuler")}</Button>
            <Button type="submit" form={formId} disabled={busy} className="max-sm:px-2">{line ? t("Enregistrer") : labels.submit}</Button>
          </div>
        </footer>
      }
    >
      <form
        id={formId}
        className="grid min-w-0 grid-cols-1 content-start gap-2 [&_.champ-nom]:text-sm"
        {...check.props}
        onSubmit={(event) => {
          check.props.onSubmit(event);

          if (event.defaultPrevented) return;
          event.preventDefault();

          if (busy || (fixed && !pending && !total)) return;
          const data = new FormData(event.currentTarget);
          const measurement = measured && area
            ? { hundredths: area, ...(show !== undefined && { unit, show }) }
            : undefined;

          const fields: Fields = {
            name: dashed(name.trim()), detail,
            ...costs,
            requiresShipping: shipping,
            manualPreset: preset === "custom" ? undefined : preset,
            manualDelivery: delivery,
            manualPhoto: photo,
            manualColor: color,
            manualRef: reference.trim() || undefined,
            ...(kind === "product" && { vendor: String(data.get("vendor") ?? "").trim() || undefined }),
            ...(fixed && (pending
              ? { vatRate: rate, ...pendingPrice(measurement) }
              : { pendingQuote: undefined, areaPricing: undefined, ...total?.patch })),
          };

          if (photo && !photoFits(fields)) {
            setOversize(true);
            setEditing(true);

            return;
          }

          onSave(fields, data.has("selected"), String(data.get("room") ?? ""));
        }}
      >
        {service && (
          <p className="champ-aide">{t("Cette prestation concerne tout le devis. Pour une pose au choix du client, ajoutez une option au produit.")}</p>
        )}
        <div className={service ? "grid min-w-0 gap-2" : "grid min-w-0 gap-3 sm:grid-cols-3"}>
          {destinations.length > 0 && (
            <Champ className="sm:col-span-3" label={t("Pièce")}>
              <NativeSelect centered name="room" className="min-h-touch" defaultValue={roomId === UNASSIGNED_ROOM ? "" : roomId ?? ""}>
                <option value="">{t("À répartir")}</option>
                {destinations.map((room) => <option key={room.id} value={room.id}>{room.title || t("Produits")}</option>)}
              </NativeSelect>
            </Champ>
          )}
          {!service && <Champ label={t("Modèle")}>
            <NativeSelect centered name="preset" className="min-h-touch" value={preset}
              onChange={(e) => choosePreset(e.target.value)}>
              {presets.map((p) => <option key={p.id} value={p.id}>{t(p.label)}</option>)}
            </NativeSelect>
          </Champ>}
          <Champ className={service ? "" : "sm:col-span-2"} label={t("Désignation")} erreur={check.erreurs.name}>
            <Input className="min-h-touch" name="name" required maxLength={250} value={name}
              placeholder={service ? t("Ex. Frais de déplacement") : undefined}
              onChange={(e) => setName(e.target.value)} data-requis={t("La désignation est obligatoire.")} />
          </Champ>
          {entry.kind === "service" && (
            <label className="check">
              <Checkbox name="selected" defaultChecked={entry.line?.selected ?? false} />
              {t("Inclure dans le total et afficher sur le lien client")}
            </label>
          )}
        </div>
        {fixed ? (
          <section className="grid min-w-0 gap-2">
            {canWait && (
              <label className="check">
                <Checkbox name="pendingQuote" checked={pending} onCheckedChange={(checked) => {
                  check.effacer("net");
                  check.effacer("gross");
                  check.effacer("area");
                  // Le zéro technique du brouillon ne vaut jamais confirmation d'un prix.
                  if (!checked && line?.pendingQuote && !draft) setDraft({ field: source, text: "" });
                  setPending(checked === true);
                }} />
                {t("Devis en attente")}
              </label>
            )}
            <div className={measured ? "grid min-w-0 grid-cols-2 items-start gap-2 sm:grid-cols-4" : "grid min-w-0 grid-cols-2 items-start gap-2 sm:grid-cols-3"}>
              {editableUnit ? (
                <Champ className={measured ? "" : "col-span-2 sm:col-span-1"} label={t("Prix de vente")}>
                  <NativeSelect centered name="saleUnit" className="min-h-touch" value={unit ?? ""}
                    onChange={(e) => changeUnit(isKeyOf(saleUnits, e.target.value) ? e.target.value : null)}>
                    <option value="">{t("Forfait")}</option>
                    {keysOf(saleUnits).map((u) => <option key={u} value={u}>{t(saleUnits[u])}</option>)}
                  </NativeSelect>
                </Champ>
              ) : <p className="col-span-2 self-center sm:col-span-1">{t("Prix unitaire")} · {line.qty} ×</p>}
              {measured && (
                <Champ label={unit === "m2" ? t("Surface (m²)") : t("Quantité ({unit})", { unit: unitLabel(unit, lang) })}
                  erreur={check.erreurs.area}>
                  <MoneyInput required={!pending} name="area" value={quantity}
                    ref={(input) => input?.setCustomValidity(areaError)}
                    data-chiffres="1" data-format={t("Saisissez une valeur.")}
                    className="min-h-touch tabular-nums md:text-base"
                    placeholder={lang === "en" ? "0.00" : "0,00"}
                    onValueChange={(next) => {
                      check.effacer("area");
                      setQuantity(next);
                    }}
                  />
                </Champ>
              )}
              {!pending && priceField("net")}
              {!pending && priceField("gross")}
            </div>
            <ManualVat rate={rate} franchise={franchise}
              summary={pending ? (
                <span className="champ-aide">{t("Cette ligne reste hors total. Renseignez son prix avant de partager le devis.")}</span>
              ) : measured && priceSummary ? priceSummary : !total && (
                <span className="champ-aide max-sm:hidden">{t("Saisissez l’un des deux prix.")}</span>
              )}>
              {editableUnit && preset === "custom" && (
                <Button type="button" variant="link" size="sm" className="h-auto px-0 py-1" aria-expanded={measured}
                  onClick={() => changeUnit(measured ? null : "m2")}>
                  {measured ? t("Revenir au prix fixe") : t("Calculer au m²")}
                </Button>
              )}
            </ManualVat>
          </section>
        ) : (
          <ManualVat rate={rate} franchise={franchise}
            summary={<span>{t("Pourcentage des produits")} · {line.chargePercent} %</span>} />
        )}

        <ManualCosts preset={preset} line={line} check={check} net={net} rate={rate}
          measured={measured} manualGross={total?.patch.manualGross}
          onChange={(unitCost, costBreakdown) => setCosts({ unitCost, costBreakdown })} />

        <section className="grid min-w-0 gap-1 border-t border-border pt-1">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Eye className="size-4 text-primary" aria-hidden="true" />{t("Devis client")}
            </h3>
            <Button type="button" size="sm" variant="link" className="h-auto px-0 py-1"
              aria-expanded={editing} aria-controls={formId + "-fiche"} onClick={() => setEditing(!editing)}>
              {editing ? t("Replier la fiche") : t("Modifier la fiche")}
            </Button>
          </div>
          <Champ label={t("Description pour le client")}
            aide={preset === "curtains" ? t("Indiquez si le prix comprend le tissu, la confection et la pose. Précisez les éventuelles options.") : undefined}>
            <Textarea name="detail" rows={2} maxLength={4000} value={detail} onChange={(e) => setDetail(e.target.value)} />
          </Champ>
          <div id={formId + "-fiche"} hidden={!editing} className={editing ? "grid min-w-0 gap-3 sm:grid-cols-2" : "hidden"}>
            {kind === "product" && (
              <Champ label={t("Marque")} facultatif>
                <Input className="min-h-touch" name="vendor" maxLength={120} autoComplete="off" defaultValue={line?.vendor} />
              </Champ>
            )}
            <Champ label={t("Teinte et référence")} facultatif className={kind !== "product" ? "sm:col-span-2" : ""}>
              <Input className="min-h-touch" name="reference" maxLength={120} value={reference}
                onChange={(e) => setReference(e.target.value)} />
            </Champ>
            <div className="sm:col-span-2">
              <ManualVisualInput photo={photo} color={color} onBusy={setBusy} onColor={setColor}
                onPhoto={(value) => { setPhoto(value); setOversize(false); }} />
            </div>
            <div className="grid min-w-0 items-center gap-2 sm:col-span-2 sm:grid-cols-2">
              <label className="check">
                <Checkbox name="shipping" checked={shipping}
                  onCheckedChange={(v) => { setShipping(v === true); setDelivery(undefined); }} />
                {t("Article à livrer")}
              </label>
              <NativeSelect centered name="delivery" aria-label={t("Livraison")} className="min-h-touch" value={delivery ?? ""}
                onChange={(e) => {
                  const v = e.target.value;

                  if (!isKeyOf(deliveries, v)) return setDelivery(undefined);
                  setShipping(v === "included" || v === "extra");
                  setDelivery(v);
                }}>
                <option value="">{t("Livraison non précisée")}</option>
                {keysOf(deliveries).map((v) => <option key={v} value={v}>{t(deliveries[v])}</option>)}
              </NativeSelect>
            </div>
            {measured && (
              <label className="check sm:col-span-2">
                <Checkbox name="showMeasure" checked={show === true} onCheckedChange={(v) => setShow(v === true)} />
                {franchise ? t("Afficher la quantité sur le devis") : t("Afficher la quantité et le tarif de vente sur le devis")}
              </label>
            )}
            {measured && show === undefined && (
              <Button type="button" size="sm" variant="link" className="h-auto justify-self-start px-0 py-1 sm:col-span-2"
                onClick={() => setShow(false)}>{t("Masquer aussi la surface sur ce devis")}</Button>
            )}
          </div>
          <div className="flex min-w-0 flex-wrap items-start gap-3 rounded-lg bg-(--papier-mikado-pro) p-3 wrap-anywhere">
            <ManualVisual className="size-16 shrink-0 rounded-md object-cover"
              line={{ manualColor: color, manualPhoto: photo, manualRef: reference }} />
            <div className="min-w-0 flex-1 basis-40">
              <strong>{name.trim() || (service ? t("Prestation") : kind === "option" ? t("Option") : t("Produit hors catalogue"))}</strong>
              {reference && <span className="block text-muted-foreground">{reference}</span>}
              {detail && <span className="block whitespace-pre-line">{detail}</span>}
              {delivery && <span className="block">{t(deliveries[delivery])}</span>}
              {measured && area && total && calculation && show !== false ? (
                <p>{measureLabel({ unit, hundredths: area, unitCents: calculation[source] }, lang)}
                  {show && !franchise && ` × ${money(tvac ? calculation.gross : calculation.net)} ${tvac ? t("TVAC") : t("HTVA")}`}</p>
              ) : null}
            </div>
            <strong className="tabular-nums">{pending ? t("Devis en attente") : offered === undefined ? "—"
              : franchise ? money(offered) : t(tvac ? "{v1} TVAC" : "{v1} HTVA", { v1: money(offered) })}</strong>
          </div>
        </section>
      </form>
    </Modal>
  );
}
