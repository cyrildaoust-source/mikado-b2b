/**
 * Sélecteur de date de l'outil (relecture 2, défaut 9) : le date picker de
 * shadcn, un bouton contour qui ouvre Calendar dans un Popover. Jamais le
 * champ de date natif du navigateur (tests/systeme.test.ts le refuse). La date s'affiche au format de l'outil (« 15 déc. »,
 * lib/dates.ts) ; la valeur envoyée reste AAAA-MM-JJ, dans un champ qui
 * porte `name` : les actions serveur ne changent pas.
 */
import * as React from "react";
import { CalendarIcon } from "lucide-react";
import { fr, nl, enGB } from "react-day-picker/locale";
import { Calendar } from "./calendar";
import { Button } from "./button";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { cn } from "~/lib/utils";
import { useLang, useT } from "~/i18n/react";
import { formatDate } from "~/lib/dates";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** « 2027-01-13 » → date locale, ou null. */
export function fromIso(v: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? "");
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return iso(d) === v ? d : null;
}
/** « 2027-01-13 » → « 13/01/2027 ». */
export function isoToBelgian(v: string | null | undefined): string {
  const d = fromIso(v);
  return d ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : "";
}

type DateInputProps = {
  name?: string;
  /** AAAA-MM-JJ */
  defaultValue?: string;
  /** AAAA-MM-JJ, champ contrôlé. */
  value?: string;
  onChange?: (iso: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
  "aria-label"?: string;
};

export const DateInput = React.forwardRef<HTMLButtonElement, DateInputProps>(function DateInput(
  { name, defaultValue, value, onChange, min, max, required, disabled, id, className, ...rest },
  ref,
) {
  const { t } = useT();
  const lang = useLang();
  const controlled = value !== undefined;
  const [inner, setInner] = React.useState(defaultValue ?? "");
  const current = controlled ? value : inner;
  const [open, setOpen] = React.useState(false);
  const commit = (next: string) => {
    if (!controlled) setInner(next);
    onChange?.(next);
  };
  const selected = fromIso(current) ?? undefined;
  const locale = lang === "nl" ? nl : lang === "en" ? enGB : fr;
  const invalid =
    required && !current
      ? t("Choisir une date")
      : current && min && current < min
        ? t("Date au plus tôt le {date}", { date: isoToBelgian(min) })
        : current && max && current > max
          ? t("Date au plus tard le {date}", { date: isoToBelgian(max) })
          : "";

  return (
    <div className={cn("relative w-full", className)}>
      {/* Valeur envoyée, contrôlée par le formulaire (obligatoire, bornes). */}
      {name && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          name={name}
          value={current}
          required={required}
          readOnly
          ref={(el) => el?.setCustomValidity(invalid)}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0"
        />
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            ref={ref}
            id={id}
            type="button"
            variant="outline"
            disabled={disabled}
            aria-label={rest["aria-label"]}
            data-empty={!selected}
            className="w-full justify-start gap-2 px-3 text-left font-normal tabular-nums data-[empty=true]:text-muted-foreground"
          >
            <CalendarIcon aria-hidden="true" className="text-muted-foreground" />
            {selected ? formatDate(current, "fiche") : t("Choisir une date")}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            locale={locale}
            weekStartsOn={1}
            selected={selected}
            defaultMonth={selected}
            disabled={[
              ...(min && fromIso(min) ? [{ before: fromIso(min)! }] : []),
              ...(max && fromIso(max) ? [{ after: fromIso(max)! }] : []),
            ]}
            onSelect={(d) => {
              if (!d) return;
              commit(iso(d));
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
});
