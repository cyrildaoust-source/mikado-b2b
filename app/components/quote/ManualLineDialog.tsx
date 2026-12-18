import { useId, useState, type ComponentPropsWithoutRef } from "react";
import { cents, useManualPrices } from "./ManualPrices";
import { dashed, MAX_AREA_HUNDREDTHS, type Line } from "../../domain/quote";
import {
  areaPrice,
  manualPriceMax,
  type ManualPriceField,
} from "../../domain/manual-pricing";
import { useT } from "../../i18n/react";
import { Champ, useVerification } from "../form/Champ";
import { MoneyInput } from "../MoneyInput";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { Modal } from "./Modal";

export type ManualEntry =
  | { kind: "product"; line?: Line }
  | { kind: "option"; parent: string; line?: Line }
  | { kind: "service"; line?: Line & { selected: boolean } };

type Fields = Pick<Line, "name" | "detail" | "vendor" | "requiresShipping" | "unitCost"> &
  Partial<Pick<Line, "price" | "areaPricing" | "manualGross" | "vatRate" | "priceConfirmed">>;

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

export function ManualLineDialog({ entry, onClose, onSave }: {
  entry: ManualEntry;
  onClose: () => void;
  onSave: (values: Fields, include: boolean) => void;
}) {
  const { t, money, lang } = useT();
  const { kind, line } = entry;
  const check = useVerification();
  const formId = useId();
  const fixed = line?.chargePercent == null;
  const { rate, format, field: source, calculation, value, setDraft } = useManualPrices(line);
  const [cost, setCost] = useState(() => format(line?.unitCost));
  const [surface, setSurface] = useState(() => line?.areaPricing ? format(line.areaPricing.hundredths) : null);
  const measured = surface !== null;
  const area = measured ? cents(surface) : undefined;
  const total = measured
    ? calculation && areaPrice(source, calculation[source], area ?? 0, rate)
    : calculation;
  const areaError = area !== undefined && (area <= 0 || area > MAX_AREA_HUNDREDTHS)
    ? t("Saisissez une surface de 0,01 à 1 000 000 m².")
    : measured && area && calculation && !total
      ? t("Le maximum est de {max}.", { max: money(manualPriceMax(source, rate)) })
      : "";
  const labels = {
    product: { title: t("Ajouter une ligne personnalisée"), edit: t("Modifier la ligne personnalisée"), submit: t("Ajouter la ligne") },
    option: { title: t("Ajouter une option"), edit: t("Modifier l’option"), submit: t("Ajouter l'option") },
    service: { title: t("Ajouter une prestation"), edit: t("Modifier la prestation"), submit: t("Ajouter la prestation") },
  }[kind];

  function priceField(field: ManualPriceField) {
    const active = field === source;

    return (
      <Champ
        label={measured
          ? (field === "net" ? t("Prix HTVA/m²") : t("Prix TVAc/m²"))
          : (field === "net" ? t("Prix hors TVA") : t("Prix TVAc"))}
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

  return (
    <Modal
      title={line ? labels.edit : labels.title}
      onClose={onClose}
      stable={fixed ? "xl" : "lg"}
      className="sm:max-w-xl"
      footer={
        <footer className="modal-actions">
          <Button variant="secondary" type="button" className="max-sm:px-2" onClick={onClose}>{t("Annuler")}</Button>
          <Button type="submit" form={formId} className="max-sm:px-2">{line ? t("Enregistrer") : labels.submit}</Button>
        </footer>
      }
    >
      <form
        id={formId}
        className="grid min-w-0 grid-cols-1 gap-3 [&_.champ-nom]:text-sm"
        {...check.props}
        onSubmit={(event) => {
          check.props.onSubmit(event);

          if (event.defaultPrevented) return;
          event.preventDefault();

          if (fixed && !total) return;

          const data = new FormData(event.currentTarget);
          onSave({
            name: dashed(String(data.get("name")).trim()),
            detail: String(data.get("detail")),
            unitCost: cents(cost),
            requiresShipping: data.has("shipping"),
            ...(kind === "product" && { vendor: String(data.get("vendor") ?? "").trim() || undefined }),
            ...(fixed && { areaPricing: undefined, ...total?.patch }),
          }, data.has("selected"));
        }}
      >
        <Champ label={t("Désignation")} erreur={check.erreurs.name}>
          <Input className="min-h-touch" name="name" required maxLength={250} defaultValue={line?.name}
            data-requis={t("La désignation est obligatoire.")} />
        </Champ>
        {fixed ? (
          <div className="grid min-w-0 gap-2">
            <div className="grid grid-cols-2 gap-3">
              {priceField("net")}
              {priceField("gross")}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <p className="champ-aide">
                {t("TVA {rate} %", { rate })}
                <span className="max-sm:hidden"> · {t("Saisissez l’un des deux prix.")}</span>
              </p>
              {(!line || line.qty === 1 || measured) && (
                <Button type="button" variant="link" size="sm" className="w-(--taille-160) justify-end px-0" aria-expanded={measured} onClick={() => {
                  check.effacer("area");
                  if (measured) setDraft({ field: source, text: format((total ?? calculation)?.[source]) });
                  setSurface(measured ? null : "");
                }}>
                  {measured ? t("Revenir au prix fixe") : t("Calculer au m²")}
                </Button>
              )}
            </div>
            {measured && (
              <div className="grid min-w-0 grid-cols-2 items-start gap-3">
                <Champ label={t("Surface (m²)")} erreur={check.erreurs.area}>
                  <MoneyInput
                    required name="area" value={surface}
                    ref={(input) => input?.setCustomValidity(areaError)}
                    data-chiffres="1" data-format={t("Saisissez une valeur.")}
                    className="min-h-touch tabular-nums md:text-base"
                    placeholder={lang === "en" ? "0.00" : "0,00"}
                    onValueChange={(next) => {
                      check.effacer("area");
                      setSurface(next);
                    }}
                  />
                </Champ>
                <output className="grid min-w-0 content-center gap-1 self-center text-sm tabular-nums wrap-anywhere">
                  <span className="text-muted-foreground">{t("Total")}</span>
                  <strong>{total ? t("{v1} HTVA", { v1: money(total.net) }) : "—"}</strong>
                  {total && <span>{t("{amount} TVAc", { amount: money(total.gross) })}</span>}
                </output>
              </div>
            )}
          </div>
        ) : (
          <p>{t("Pourcentage des produits")} · {line.chargePercent} %</p>
        )}
        <div className={kind === "product" ? "grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2" : "min-w-0"}>
          <Champ label={measured ? t("Coût interne total HTVA") : t("Coût interne hors TVA")} facultatif aide={t("Ce coût reste invisible pour le client.")}
            erreur={check.erreurs.cost}>
            <Euros
              name="cost"
              value={cost}
              max={manualPriceMax("net")}
              onValueChange={(next) => {
                check.effacer("cost");
                setCost(next);
              }}
              onBlur={() => {
                const value = cents(cost);

                if (value !== undefined && value <= manualPriceMax("net")) setCost(format(value));
              }}
            />
          </Champ>
          {kind === "product" && (
            <Champ label={t("Marque")} facultatif>
              <Input className="min-h-touch" name="vendor" maxLength={120} autoComplete="off" defaultValue={line?.vendor} />
            </Champ>
          )}
        </div>
        <Champ label={t("Description")}>
          <Textarea name="detail" rows={3} maxLength={4000} defaultValue={line?.detail} />
        </Champ>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
          {entry.kind === "service" && (
            <label className="check">
              <Checkbox name="selected" defaultChecked={entry.line?.selected ?? false} />
              {t("Inclure dans le total")}
            </label>
          )}
          <label className="check">
            <Checkbox name="shipping" defaultChecked={line?.requiresShipping ?? false} />
            {t("Article à livrer")}
          </label>
        </div>
      </form>
    </Modal>
  );
}
