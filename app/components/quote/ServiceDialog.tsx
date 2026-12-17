import { useState, type ComponentPropsWithoutRef } from "react";
import { cents, useServicePrices } from "./ServicePrices";
import { dashed, lineSchema, type QuoteState } from "../../domain/quote";
import {
  servicePriceMax,
  type ServicePriceField,
} from "../../domain/service-pricing";
import { useT } from "../../i18n/react";
import { Champ, useVerification } from "../form/Champ";
import { ServiceMoneyInput } from "../ServiceMoneyInput";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { Modal } from "./Modal";

type Service = QuoteState["extras"][number];

function Euros({ max, ...props }: ComponentPropsWithoutRef<typeof ServiceMoneyInput> & { max: number }) {
  const { t, money, lang } = useT();
  const amount = cents(props.value);
  const error = amount !== undefined && amount > max ? t("Le maximum est de {max}.", { max: money(max) }) : "";

  return (
    <div className="relative min-w-0">
      <ServiceMoneyInput
        {...props}
        ref={(input) => input?.setCustomValidity(error)}
        className="h-10 pr-8 font-medium tabular-nums md:text-base"
        placeholder={lang === "en" ? "0.00" : "0,00"}
        data-chiffres="1"
        data-format={t("Saisissez une valeur.")}
      />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-muted-foreground" aria-hidden="true">€</span>
    </div>
  );
}

export function ServiceDialog({ line, onClose, onSave }: {
  line?: Service;
  onClose: () => void;
  onSave: (next: Service) => void;
}) {
  const { t } = useT();
  const check = useVerification();
  const fixed = line?.chargePercent == null;
  const { rate, format, field: source, calculation, value, setDraft } = useServicePrices(line);
  const [cost, setCost] = useState(() => format(line?.unitCost));

  function priceField(field: ServicePriceField) {
    const active = field === source;

    return (
      <Champ
        label={field === "net" ? t("Prix hors TVA") : t("Prix TVAc")}
        erreur={check.erreurs[field]}
      >
        <Euros
          name={field}
          required={active}
          max={servicePriceMax(field, rate)}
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
    <Modal title={line ? t("Modifier la prestation") : t("Ajouter une prestation")} onClose={onClose}>
      <form
        className="service-form grid min-w-0 gap-4 [&_.champ-nom]:text-sm"
        {...check.props}
        onSubmit={(event) => {
          check.props.onSubmit(event);
          if (event.defaultPrevented) return;
          event.preventDefault();
          if (fixed && !calculation) return;

          const data = new FormData(event.currentTarget);
          const name = dashed(String(data.get("name")).trim());
          const base = line ?? lineSchema.parse({
            id: crypto.randomUUID(), name, qty: 1, discount: 0, ...calculation?.patch,
          });

          onSave({
            ...base,
            ...(fixed ? calculation?.patch : {}),
            name,
            detail: String(data.get("detail")),
            unitCost: cents(cost),
            selected: data.has("selected"),
            requiresShipping: data.has("shipping"),
          });
        }}
      >
        <Champ label={t("Désignation")} erreur={check.erreurs.name}>
          <Input name="name" required maxLength={250} defaultValue={line?.name}
            data-requis={t("La désignation est obligatoire.")} />
        </Champ>
        {fixed ? (
          <div className="grid min-w-0 gap-2">
            <div className="service-prices grid gap-3">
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
            max={servicePriceMax("net")}
            onValueChange={(next) => {
              check.effacer("cost");
              setCost(next);
            }}
            onBlur={() => {
              const value = cents(cost);
              if (value !== undefined && value <= servicePriceMax("net")) setCost(format(value));
            }}
          />
        </Champ>
        <Champ label={t("Description")}>
          <Textarea name="detail" rows={3} maxLength={4000} defaultValue={line?.detail} />
        </Champ>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
          <label className="check">
            <Checkbox name="selected" defaultChecked={line?.selected ?? false} />
            {t("Inclure dans le total")}
          </label>
          <label className="check">
            <Checkbox name="shipping" defaultChecked={line?.requiresShipping ?? false} />
            {t("Article à livrer")}
          </label>
        </div>
        <footer className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          <Button variant="secondary" type="button" className="max-sm:px-2" onClick={onClose}>{t("Annuler")}</Button>
          <Button type="submit" className="max-sm:px-2">{line ? t("Enregistrer") : t("Ajouter la prestation")}</Button>
        </footer>
      </form>
    </Modal>
  );
}
