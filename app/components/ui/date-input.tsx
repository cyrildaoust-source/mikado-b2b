/**
 * Champ de date au format belge, JJ/MM/AAAA, quelle que soit la langue du
 * navigateur (relecture du 14/12/2026, défaut 22 : le champ natif affichait
 * « 01/13/2027 » sur un navigateur anglais). La valeur envoyée reste
 * AAAA-MM-JJ, dans un champ caché qui porte `name`, comme l'ancien
 * `<Input type="date">` : les actions serveur ne changent pas.
 *
 * Calendrier : Calendar shadcn (react-day-picker) dans un Popover.
 */
import * as React from "react";
import { CalendarIcon } from "lucide-react";
import { fr, nl, enGB } from "react-day-picker/locale";
import { Calendar } from "./calendar";
import { Input } from "./input";
import { Button } from "./button";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { cn } from "~/lib/utils";
import { useLang, useT } from "~/i18n/react";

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
/** « 13/1/27 », « 13-01-2027 », « 13.01.2027 » → « 2027-01-13 », ou "" si invalide. */
export function belgianToIso(text: string): string {
  const m = /^\s*(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{2}|\d{4})\s*$/.exec(text);
  if (!m) return "";
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const d = new Date(y, Number(m[2]) - 1, Number(m[1]));
  const out = iso(d);
  return d.getDate() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 ? out : "";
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

export const DateInput = React.forwardRef<HTMLInputElement, DateInputProps>(function DateInput(
  { name, defaultValue, value, onChange, min, max, required, disabled, id, className, ...rest },
  ref,
) {
  const { t } = useT();
  const lang = useLang();
  const controlled = value !== undefined;
  const [inner, setInner] = React.useState(defaultValue ?? "");
  const current = controlled ? value : inner;
  const [text, setText] = React.useState(isoToBelgian(current));
  const [open, setOpen] = React.useState(false);
  const field = React.useRef<HTMLInputElement | null>(null);
  React.useEffect(() => setText(isoToBelgian(current)), [current]);

  const commit = (next: string) => {
    if (!controlled) setInner(next);
    onChange?.(next);
  };
  const check = (raw: string) => {
    const el = field.current;
    if (!el) return;
    const v = belgianToIso(raw);
    el.setCustomValidity(
      raw.trim() && !v
        ? t("Date au format JJ/MM/AAAA")
        : v && min && v < min
          ? t("Date au plus tôt le {date}", { date: isoToBelgian(min) })
          : v && max && v > max
            ? t("Date au plus tard le {date}", { date: isoToBelgian(max) })
            : "",
    );
  };
  const selected = fromIso(current) ?? undefined;
  const locale = lang === "nl" ? nl : lang === "en" ? enGB : fr;

  return (
    <div className={cn("relative w-full", className)}>
      {name && <input type="hidden" name={name} value={current} />}
      <Input
        ref={(el) => {
          field.current = el;
          if (typeof ref === "function") ref(el);
          else if (ref) ref.current = el;
        }}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        lang="fr-BE"
        placeholder={t("JJ/MM/AAAA")}
        className="tabular-nums pr-10"
        value={text}
        required={required}
        disabled={disabled}
        aria-label={rest["aria-label"]}
        onChange={(e) => {
          setText(e.target.value);
          check(e.target.value);
          const v = belgianToIso(e.target.value);
          if (v || !e.target.value.trim()) commit(v);
        }}
        onBlur={(e) => {
          const v = belgianToIso(e.target.value);
          if (v) setText(isoToBelgian(v));
        }}
      />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={disabled}
            className="absolute top-1/2 right-0.5 -translate-y-1/2 text-muted-foreground"
            aria-label={t("Choisir une date")}
          >
            <CalendarIcon aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="end">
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
              const v = iso(d);
              commit(v);
              setText(isoToBelgian(v));
              field.current?.setCustomValidity("");
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
});
