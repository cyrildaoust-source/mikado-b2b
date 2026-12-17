import { useState, type ComponentPropsWithoutRef } from "react";
import { cents, useManualPrices } from "./ManualPrices";
import { dashed, type Line } from "../../domain/quote";
import { UNASSIGNED_ROOM } from "../../domain/add-target";
import { ChoiceSelect } from "../ChoiceSelect";
import {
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
  Partial<Pick<Line, "price" | "manualGross" | "vatRate" | "priceConfirmed">>;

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

export function ManualLineDialog({ entry, rooms, currentRoom, onClose, onSave }: {
  entry: ManualEntry;
  rooms: { id: string; title: string }[];
  currentRoom?: string;
  onClose: () => void;
  onSave: (values: Fields, include: boolean, room?: string) => void;
}) {
  const { t } = useT();
  const { kind, line } = entry;
  const check = useVerification();
  const chooseRoom = kind === "product" && !line && rooms.length > 0;
  const [room, setRoom] = useState(currentRoom ?? UNASSIGNED_ROOM);
  const fixed = line?.chargePercent == null;
  const { rate, format, field: source, calculation, value, setDraft } = useManualPrices(line);
  const [cost, setCost] = useState(() => format(line?.unitCost));
  const labels = {
    product: { title: t("Ajouter une ligne personnalisée"), edit: t("Modifier la ligne personnalisée"), submit: t("Ajouter la ligne") },
    option: { title: t("Ajouter une option"), edit: t("Modifier l’option"), submit: t("Ajouter l'option") },
    service: { title: t("Ajouter une prestation"), edit: t("Modifier la prestation"), submit: t("Ajouter la prestation") },
  }[kind];

  function priceField(field: ManualPriceField) {
    const active = field === source;

    return (
      <Champ
        label={field === "net" ? t("Prix hors TVA") : t("Prix TVAc")}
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
    <Modal title={line ? labels.edit : labels.title} onClose={onClose}>
      <form
        className="grid min-w-0 grid-cols-1 gap-3 [&_.champ-nom]:text-sm"
        {...check.props}
        onSubmit={(event) => {
          check.props.onSubmit(event);

          if (event.defaultPrevented) return;
          event.preventDefault();

          if (fixed && !calculation) return;

          const data = new FormData(event.currentTarget);
          onSave({
            name: dashed(String(data.get("name")).trim()),
            detail: String(data.get("detail")),
            unitCost: cents(cost),
            requiresShipping: data.has("shipping"),
            ...(kind === "product" && { vendor: String(data.get("vendor") ?? "").trim() || undefined }),
            ...(fixed && calculation?.patch),
          }, data.has("selected"), chooseRoom ? room : undefined);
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
            <p className="champ-aide">{t("TVA {rate} %", { rate })} · {t("Saisissez l’un des deux prix.")}</p>
          </div>
        ) : (
          <p>{t("Pourcentage des produits")} · {line.chargePercent} %</p>
        )}
        <Champ label={t("Coût interne hors TVA")} facultatif aide={t("Ce coût reste invisible pour le client.")}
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
          <div className={chooseRoom ? "grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2" : "min-w-0"}>
            <Champ label={t("Marque")} facultatif>
              <Input className="min-h-touch" name="vendor" maxLength={120} autoComplete="off" defaultValue={line?.vendor} />
            </Champ>
            {chooseRoom && (
              <Champ label={t("Pièce")}>
                <ChoiceSelect
                  label={t("Pièce")}
                  name="room"
                  value={room}
                  onChange={setRoom}
                  options={[
                    { value: UNASSIGNED_ROOM, label: t("À répartir") },
                    ...rooms.filter((r) => r.id !== UNASSIGNED_ROOM).map((r) => ({
                      value: r.id, label: r.title || t("Produits"),
                    })),
                  ]}
                />
              </Champ>
            )}
          </div>
        )}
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
        <footer className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">
          <Button variant="secondary" type="button" className="max-sm:px-2" onClick={onClose}>{t("Annuler")}</Button>
          <Button type="submit" className="max-sm:px-2">{line ? t("Enregistrer") : labels.submit}</Button>
        </footer>
      </form>
    </Modal>
  );
}
