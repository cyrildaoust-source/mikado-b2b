import { useEffect, useRef, useState } from "react";
import { jeton } from "../design/jetons";
import { NativeSelect } from "./ui/native-select";

type Choice = { value: string; label: string; detail?: string };
const fullLabel = (choice: Choice) => [choice.label, choice.detail].filter(Boolean).join(" · ");

export function ChoiceSelect({
  label, options, value, onChange, name, disabled, describedBy, inline = false, compact = !!name, placeholder, contentClassName, nativeWhenShort, centered,
}: {
  label: string;
  options: readonly Choice[];
  value?: string;
  onChange?: (value: string) => void;
  name?: string;
  disabled?: boolean;
  describedBy?: string;
  inline?: boolean;
  compact?: boolean;
  placeholder?: string;
  contentClassName?: string;
  nativeWhenShort?: boolean;
  centered?: boolean;
}) {
  const control = useRef<HTMLSelectElement>(null);
  const [parts, setParts] = useState<typeof import("./ui/select")>();
  const [short, setShort] = useState(false);
  useEffect(() => {
    if (!nativeWhenShort) return;
    const media = window.matchMedia(`(max-height: ${jeton("--rupture-420")})`);
    const update = () => setShort(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [nativeWhenShort]);
  useEffect(() => {
    const field = control.current;

    if (!field || !navigator.onLine) return;

    let active = true;
    const enhance = () => {
      void import("./ui/select").then((ui) => {
        if (!active) return;

        // Conserver le sélecteur natif tant que l’utilisateur s’en sert.
        if (document.activeElement === field) {
          field.addEventListener("blur", () => setParts(ui), { once: true });
        } else setParts(ui);
      }).catch(() => { /* Le formulaire reste utilisable hors ligne. */ });
    };
    const details = field.closest("details:not([open])");

    if (details) details.addEventListener("toggle", enhance, { once: true });
    else enhance();

    return () => {
      active = false;
      details?.removeEventListener("toggle", enhance);
    };
  }, []);
  const [local, setLocal] = useState<string>();
  const current = options.find((option) => option.value === (value ?? local)) ?? (placeholder ? undefined : options[0]);
  const choose = (next: string) => {
    if (value === undefined) setLocal(next);
    onChange?.(next);
  };

  // La fiche produit doit aussi pouvoir envoyer son formulaire sans JavaScript.
  if (short || !parts) {
    return (
      <NativeSelect ref={control} centered={centered} systemPicker={short} name={name} className="min-h-touch" disabled={disabled} aria-label={label} aria-describedby={describedBy}
        value={current?.value ?? ""} onChange={(event) => choose(event.target.value)}>
        {placeholder && <option value="" disabled>{placeholder}</option>}
        {options.map((item) => <option key={item.value} value={item.value}>{fullLabel(item)}</option>)}
      </NativeSelect>
    );
  }
  const { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } = parts;

  return (
    <Select value={current ? "option:" + current.value : ""} onValueChange={(v) => choose(v.slice("option:".length))} disabled={disabled}>
      <SelectTrigger data-field={name} data-centered={centered || undefined} aria-label={label} aria-describedby={describedBy} title={current && fullLabel(current)}
        className="w-full min-w-0 cursor-pointer gap-3 bg-background px-3.5 py-2.5 text-left whitespace-normal shadow-none data-[size=default]:h-auto min-h-touch hover:border-muted-foreground data-[state=open]:border-(--choix)">
        {inline && <span className="shrink-0 text-muted-foreground">{label}</span>}
        <span className={compact ? "min-w-0 flex-1 truncate font-medium" : "min-w-0 flex-1 leading-snug font-medium wrap-anywhere"}
          data-coupe-admise={compact ? "Intitulé complet dans la liste" : undefined}>
          <SelectValue placeholder={placeholder}>{current && fullLabel(current)}</SelectValue>
        </span>
      </SelectTrigger>
      <SelectContent position="popper" align="start" sideOffset={2} collisionPadding={12} data-centered={centered || undefined}
        className={`w-(--radix-select-trigger-width) max-h-[min(var(--taille-380),var(--radix-select-content-available-height))] rounded-lg border-border shadow-lg [&_[data-radix-select-viewport]]:min-w-0 ${contentClassName ?? ""}`}>
        {options.map((item) => (
          <SelectItem key={item.value} value={"option:" + item.value} textValue={item.label} data-value={item.value}
            className="min-h-touch cursor-pointer rounded-md py-2.5 pr-10 pl-3 leading-snug whitespace-normal wrap-anywhere *:data-[slot=select-item-indicator]:right-3">
            <span className="block min-w-0">
              {item.label}
              {item.detail && <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{item.detail}</span>}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
      {name && <input type="hidden" name={name} value={current?.value ?? ""} disabled={disabled} />}
    </Select>
  );
}
