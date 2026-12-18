import { Check } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { finishChoices, type Finish, type FinishAxis } from "../../domain/finish-choices";
import { matches } from "../../domain/search-fold";
import { useT } from "../../i18n/react";
import { cn } from "../../lib/utils";
import { sized } from "./image";

type PickerProps = {
  variants: Finish[];
  onChange: (id: string) => void;
  taken?: (id: string) => boolean;
};

export function FinishPicker({
  options,
  variants,
  value,
  ...props
}: PickerProps & { options: FinishAxis[]; value: string }) {
  const variant = variants.find((v) => v.id === value) || variants[0];
  const axes = options.filter((o) => o.values.length > 1);
  if (!variant) return null;
  return (
    <>
      {axes.map((axis) => (
        <FinishOptions
          key={axis.name}
          axis={axis}
          selected={variant}
          variants={variants}
          multiple={axes.length > 1}
          {...props}
        />
      ))}
    </>
  );
}

function FinishOptions({
  axis,
  selected,
  variants,
  multiple,
  onChange,
  taken,
}: PickerProps & { axis: FinishAxis; selected: Finish; multiple: boolean }) {
  const { t } = useT();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const value = selected.options.find((o) => o.name === axis.name)?.value || "";
  const choices = finishChoices(axis, variants, selected);
  const long = axis.values.length > 12;
  const grid = multiple || long;
  const visible = axis.values.filter((v) => matches(v, query));
  const images = new Set(Array.from(choices.values(), (c) => c.variant.image).filter(Boolean));
  const previews = grid && axis.values.length > 6 && images.size > 1;

  // Garder le choix visible après l'ouverture d'un lien direct ou l'effacement
  // du filtre, sans déplacer la page ni la fenêtre du devis.
  useEffect(() => {
    const box = list.current;
    if (!box || !grid || expanded) return;
    const active = box.querySelector<HTMLButtonElement>('[aria-checked="true"]');
    if (query || !active) {
      box.scrollTop = 0;
    } else if (active.offsetTop < box.scrollTop || active.offsetTop + active.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = active.offsetTop;
    }
  }, [grid, expanded, query, value]);

  return (
    <fieldset className="product-option">
      <legend>
        <span>{axis.name} · <strong>{value}</strong></span>
        {long ? (
          <Button
            type="button"
            variant="link"
            size="sm"
            className="px-0 font-normal"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => {
              setQuery("");
              setExpanded(!expanded);
            }}
          >
            {expanded ? t("Réduire") : t("Voir les {length} choix", { length: axis.values.length })}
          </Button>
        ) : axis.values.length > 6 && (
          <span className="muted">{t("{length} choix", { length: axis.values.length })}</span>
        )}
      </legend>
      {long && (
        <Input
          type="search"
          className="mb-2"
          placeholder={t("Rechercher…")}
          aria-label={t("Rechercher") + " · " + axis.name}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
        />
      )}
      <div id={listId} ref={list} className={cn("product-values", grid && "finish-list", expanded && "max-h-none")}>
        {visible.length ? (
          <ToggleGroup
            type="single"
            aria-label={axis.name}
            value={value}
            onValueChange={(next) => {
              const choice = choices.get(next);
              if (choice) onChange(choice.variant.id);
            }}
            spacing={grid ? 2 : 1}
            className={grid ? "finish-grid grid w-full items-stretch" : "max-w-full flex-wrap"}
            data-preview={previews || undefined}
          >
            {visible.map((val) => {
              const choice = choices.get(val);
              const used = !!choice && !!taken?.(choice.variant.id);
              const adjusted = !!choice?.changes.length;
              const image = choice?.variant.image;
              return (
                <ToggleGroupItem
                  key={val}
                  value={val}
                  disabled={!choice}
                  className={cn(
                    "h-auto max-w-full whitespace-normal wrap-anywhere",
                    grid ? "min-h-touch justify-start border border-border font-normal text-left data-[state=on]:border-foreground data-[state=on]:bg-background data-[state=on]:ring-1 data-[state=on]:ring-inset data-[state=on]:ring-foreground" : "min-h-control",
                    previews && "px-2 py-1.5",
                    adjusted && "unavailable border-dashed",
                    used && "taken",
                  )}
                  title={used ? t("Déjà proposé dans le devis") : undefined}
                >
                  {previews && image && (
                    <img key={image} alt="" loading="lazy" src={sized(image, 120)} onError={(e) => { e.currentTarget.hidden = true; }} />
                  )}
                  <span className="min-w-0">
                    {val}
                    {!choice && <small className="block">{t("Indisponible")}</small>}
                    {adjusted && <small className="block">{t("Avec {options}", { options: choice.changes.join(" · ") })}</small>}
                  </span>
                  {grid && val === value && <Check size={16} aria-hidden="true" />}
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>
        ) : <p role="status" className="fiche-texte">{t("Aucun résultat.")}</p>}
      </div>
    </fieldset>
  );
}
