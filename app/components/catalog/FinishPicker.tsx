import { Button } from "~/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { useState } from "react";
import { useT } from "../../i18n/react";

type Variant = { id: string; options: { name: string; value: string }[] };

export function FinishPicker({
  options,
  variants,
  value,
  onChange,
  taken,
}: {
  options: { name: string; values: string[] }[];
  variants: Variant[];
  value: string;
  onChange: (id: string) => void;
  taken?: (id: string) => boolean;
}) {
  const { t, tx } = useT();
  const [allValues, setAllValues] = useState<string[]>([]);
  const variant = variants.find((v) => v.id === value) || variants[0];
  const axes = options.filter((o) => o.values.length > 1);
  const current = (name: string) =>
    variant?.options.find((o) => o.name === name)?.value || "";
  const match = (name: string, val: string) =>
    variants.find(
      (v) =>
        v.options.some((o) => o.name === name && o.value === val) &&
        axes.every(
          (a) =>
            a.name === name ||
            v.options.some((o) => o.name === a.name && o.value === current(a.name)),
        ),
    ) || null;
  const pick = (name: string, val: string) => {
    const next =
      match(name, val) ||
      variants.find((v) => v.options.some((o) => o.name === name && o.value === val));
    if (next) onChange(next.id);
  };
  return (
    <>
      {axes.map((axis) => {
        const open = allValues.includes(axis.name);
        const values =
          open || axis.values.length <= 12 ? axis.values : axis.values.slice(0, 11);
        const sel = current(axis.name);
        const visible = values.includes(sel) ? values : [...values, sel];
        return (
          <fieldset key={axis.name} className="product-option">
            <legend>
              {axis.name} · <strong>{sel}</strong>
              {axis.values.length > 6 && (
                <span className="muted"> {" "}{tx("{length} choix", { length: axis.values.length })}</span>
              )}
            </legend>
            <div className="product-values">
              <ToggleGroup
                type="single"
                aria-label={axis.name}
                value={sel}
                onValueChange={(next) => { if (next) pick(axis.name, next); }}
                spacing={1}
                className="max-w-full flex-wrap"
              >
                {visible.map((val) => {
                  const exact = match(axis.name, val);
                  const used = !!exact && !!taken?.(exact.id);
                  return (
                    <ToggleGroupItem
                      key={val}
                      value={val}
                      className={["h-auto min-h-control max-w-full whitespace-normal wrap-anywhere", exact ? "" : "unavailable", used ? "taken" : ""]
                        .filter(Boolean)
                        .join(" ")}
                      title={
                        used
                          ? t("Déjà proposé dans le devis")
                          : exact
                            ? undefined
                            : t("Pas avec ce choix : l'autre option changera")
                      }
                    >
                      {val}
                    </ToggleGroupItem>
                  );
                })}
              </ToggleGroup>
              {visible.length < axis.values.length && (
                <Button
                  variant="ghost"
                  type="button"
                  className="more"
                  onClick={() => setAllValues([...allValues, axis.name])}
                >
                  + {axis.values.length - visible.length}
                </Button>
              )}
            </div>
          </fieldset>
        );
      })}
    </>
  );
}
