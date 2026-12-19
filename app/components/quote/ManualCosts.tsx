import { useState } from "react";
import { LockKeyhole } from "lucide-react";
import { unitLabel } from "../../domain/manual-display";
import { breakdownCost, type ManualUnit } from "../../domain/manual-pricing";
import { isOneOf } from "../../domain/one-of";
import { LINE_PRICE_MAX, lineTotal, MAX_AREA_HUNDREDTHS, type Line } from "../../domain/quote";
import { useT } from "../../i18n/react";
import { Champ, type useVerification } from "../form/Champ";
import { MoneyInput } from "../MoneyInput";
import { Button } from "../ui/button";
import { NativeSelect } from "../ui/native-select";
import { cents } from "./ManualPrices";
import { presets, type ManualPreset } from "./manual-presets";

type Props = {
  line?: Line;
  preset: ManualPreset;
  net?: number;
  manualGross?: number;
  rate?: number;
  measured?: boolean;
  check?: ReturnType<typeof useVerification>;
  onChange: (cost: number | undefined, breakdown: Line["costBreakdown"]) => void;
};

const units: readonly ManualUnit[] = ["l", "roll", "m", "m2", "piece", "h"];
const empty = { materialQty: "", materialCost: "", hours: "", hourlyCost: "", subcontract: "" };
const row = "grid min-w-0 grid-cols-2 items-start gap-2 sm:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,0.8fr)]";

type Fields = typeof empty & { cost: string };

const pairs = { materialQty: "materialCost", materialCost: "materialQty", hours: "hourlyCost", hourlyCost: "hours" } as const;

function calculate(fields: Fields, unit: ManualUnit, detailed: boolean) {
  const materials = Boolean(fields.materialQty || fields.materialCost);
  const labour = Boolean(fields.hours || fields.hourlyCost);
  const subcontract = Boolean(fields.subcontract);
  const active = detailed && (materials || labour || subcontract);
  const errors = new Set<keyof Fields>();
  const items: NonNullable<Line["costBreakdown"]> = {};

  const number = (name: keyof Fields) => {
    const n = cents(fields[name]);
    const quantity = name === "hours" || name === "materialQty";

    if (n === undefined || (quantity ? n < 1 || n > MAX_AREA_HUNDREDTHS : n > LINE_PRICE_MAX))
      errors.add(name);

    return n ?? 0;
  };

  if (active) {
    if (materials) items.materials = { unit, hundredths: number("materialQty"), unitCents: number("materialCost") };

    if (labour) items.labour = { hundredths: number("hours"), unitCents: number("hourlyCost") };

    if (subcontract) items.subcontract = number("subcontract");
  }

  const total = active ? breakdownCost(items) : fields.cost ? number("cost") : undefined;

  const overflow = active && !errors.size && total === undefined
    ? subcontract ? "subcontract" : labour ? "hourlyCost" : "materialCost"
    : undefined;

  return {
    errors, overflow, active,
    total: errors.size ? undefined : total,
    breakdown: active && total !== undefined && !errors.size ? items : undefined,
  };
}

export function ManualCosts({ line, preset, net, manualGross, rate, measured, check, onChange }: Props) {
  const { t, lang, money } = useT();
  const format = (n?: number) => n === undefined ? "" : (n / 100).toFixed(2).replace(".", lang === "en" ? "." : ",");
  const saved = line?.costBreakdown;

  const [fields, setFields] = useState<Fields>(() => ({
    cost: saved ? "" : format(line?.unitCost),
    materialQty: format(saved?.materials?.hundredths),
    materialCost: format(saved?.materials?.unitCents),
    hours: format(saved?.labour?.hundredths),
    hourlyCost: format(saved?.labour?.unitCents),
    subcontract: format(saved?.subcontract),
  }));

  const model = presets.find((p) => p.id === preset);
  const [mode, setMode] = useState<boolean>();
  const [extra, setExtra] = useState({ materials: false, labour: false, subcontract: false });
  const [chosenUnit, setChosenUnit] = useState(saved?.materials?.unit);
  const unit = chosenUnit ?? model?.material ?? model?.optionalMaterial ?? "piece";
  const detailed = mode ?? (Boolean(saved) || (!fields.cost && preset !== "custom"));
  const result = calculate(fields, unit, detailed);
  const materials = model?.material || extra.materials || fields.materialQty || fields.materialCost || preset === "custom";
  const labour = model?.labour || extra.labour || fields.hours || fields.hourlyCost || preset === "custom";
  const subcontract = model?.subcontract || extra.subcontract || fields.subcontract;
  const qty = line?.qty ?? 1;
  const cost = result.total === undefined ? undefined : result.total * qty;

  const sale = line && net !== undefined
    ? lineTotal({ ...line, price: net, manualGross, vatRate: rate ?? line.vatRate })
    : net;

  const margin = sale !== undefined && cost !== undefined ? sale - cost : undefined;

  function update(next: Fields, nextUnit = unit, nextMode = detailed) {
    const value = calculate(next, nextUnit, nextMode);
    // L'ancien coût unique n'est remplacé que par une ventilation complète.
    setFields(value.breakdown ? { ...next, cost: "" } : next);
    setMode(nextMode);
    onChange(value.total, value.breakdown);
  }

  function subtotal(item: "materials" | "labour") {
    const amount = breakdownCost({ [item]: result.breakdown?.[item] });

    return (
      <output className="col-start-2 row-start-1 flex min-h-touch items-center justify-end self-end text-right text-sm tabular-nums wrap-anywhere sm:col-start-4">
        {amount === undefined ? "—" : money(amount)}
      </output>
    );
  }

  function field(name: keyof Fields, label: string) {
    const quantity = name === "hours" || name === "materialQty";
    const required = name !== "cost" && name !== "subcontract" && Boolean(fields[pairs[name]]);
    const invalid = result.errors.has(name);
    const overflow = result.overflow === name;

    const error = overflow ? t("Le coût total ne peut pas dépasser 1 000 000 €.")
      : !invalid || !fields[name] ? ""
      : quantity ? t("Saisissez une quantité de 0,01 à 1 000 000.")
      : t("Le maximum est de {max}.", { max: money(LINE_PRICE_MAX) });

    return (
      <Champ label={label} facultatif={name === "cost"} erreur={invalid || overflow ? check?.erreurs[name] : undefined}>
        <MoneyInput
          name={name}
          value={fields[name]}
          required={required}
          ref={(input) => input?.setCustomValidity(error)}
          data-chiffres="1"
          data-format={t("Saisissez une valeur.")}
          className="min-h-touch text-right tabular-nums md:text-base"
          placeholder={lang === "en" ? "0.00" : "0,00"}
          onValueChange={(value) => {
            check?.effacer(name);

            // Un changement de modèle ne doit jamais convertir des litres déjà saisis en mètres.
            if (name === "materialQty" || name === "materialCost") setChosenUnit(unit);

            if (name === "cost") update({ ...empty, cost: value });
            else update({ ...fields, [name]: value });
          }}
          onBlur={() => {
            if (!quantity && !invalid && fields[name]) setFields({ ...fields, [name]: format(cents(fields[name])) });
          }}
        />
      </Champ>
    );
  }

  return (
    <section className="grid min-w-0 gap-1 border-t border-border pt-1">
      <div className="grid grid-cols-[1fr_auto] items-center gap-x-2 sm:grid-cols-[auto_1fr_auto]">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <LockKeyhole className="size-4 text-primary" aria-hidden="true" />
          {t("Calcul interne")}
        </h3>
        <p className="champ-aide max-sm:col-span-2 max-sm:row-start-2 sm:text-center">{t("Coûts HTVA et marge réservés aux éditeurs du devis.")}</p>
        <Button type="button" size="sm" variant="link" className="h-auto px-0 py-1" aria-expanded={detailed}
          onClick={() => update({ ...fields, cost: format(result.total) }, unit, !detailed)}>
          {detailed ? t("Coût unique") : t("Détailler les coûts")}
        </Button>
      </div>
      {qty > 1 && <p className="champ-aide">{t("Coûts par unité, totaux pour {qty} unités.", { qty })}</p>}
      {detailed ? (
        <>
          {materials && (
            <div className={row}>
              <Champ label={t("Fournitures")}>
                <NativeSelect className="min-h-touch" name="materialUnit" value={unit} aria-label={t("Unité des fournitures")}
                  onChange={(event) => {
                    const value = event.currentTarget.value;

                    if (!isOneOf(units, value)) return;
                    setChosenUnit(value);
                    update(fields, value);
                  }}>
                  {units.map((u) => <option key={u} value={u}>{unitLabel(u, lang)}</option>)}
                </NativeSelect>
              </Champ>
              {field("materialQty", t("Quantité achetée"))}
              {field("materialCost", t("Coût (€/{unit})", { unit: unitLabel(unit, lang) }))}
              {subtotal("materials")}
            </div>
          )}
          {labour && (
            <div className={row}>
              <span className="self-center text-sm font-medium">{t("Main-d’œuvre")}</span>
              {field("hours", t("Heures"))}
              {field("hourlyCost", t("Coût horaire (€)"))}
              {subtotal("labour")}
            </div>
          )}
          {subcontract && field("subcontract", t("Sous-traitance (€)"))}
          {preset === "curtains" && (
            <p className="champ-aide">{t("Indiquez le forfait HTVA de l’atelier. Ajoutez uniquement le tissu ou les heures que vous payez en plus.")}</p>
          )}
          {(!materials || !labour || !subcontract) && (
            <div className="flex flex-wrap gap-x-4">
              {!materials && <Button type="button" size="sm" variant="link" className="h-auto px-0 py-1"
                onClick={() => setExtra({ ...extra, materials: true })}>{t("+ Fournitures")}</Button>}
              {!labour && <Button type="button" size="sm" variant="link" className="h-auto px-0 py-1"
                onClick={() => setExtra({ ...extra, labour: true })}>{t("+ Main-d’œuvre")}</Button>}
              {!subcontract && <Button type="button" size="sm" variant="link" className="h-auto px-0 py-1"
                onClick={() => setExtra({ ...extra, subcontract: true })}>{t("+ Sous-traitance")}</Button>}
            </div>
          )}
          {fields.cost && !result.active && <p className="champ-aide">{t("Le coût unique reste actif tant que le détail est vide.")}</p>}
        </>
      ) : field("cost", measured ? t("Coût interne total HTVA") : t("Coût interne hors TVA"))}
      {(detailed || cost !== undefined) && (
        <div className="flex flex-wrap justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm tabular-nums wrap-anywhere" aria-live="polite">
          <span>{t("Coût total")} <strong>{cost === undefined ? "—" : money(cost)}</strong></span>
          <span>{t("Marge estimée")} <strong className={!margin ? "" : margin < 0 ? "text-destructive" : "text-(--ok)"}>
            {margin === undefined ? "—" : money(margin)}
          </strong></span>
        </div>
      )}
    </section>
  );
}
