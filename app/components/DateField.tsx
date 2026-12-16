import { Toggle } from "~/components/ui/toggle";
import { INTL, type Lang } from "../i18n/core";
import { useEffect, useId, useRef, useState } from "react";
import { useT } from "../i18n/react";
import { Button } from "~/components/ui/button";

const WEEKDAYS = ["L", "M", "M", "J", "V", "S", "D"];
const formatMonth = (lang: Lang, d: Date) =>
  new Intl.DateTimeFormat(INTL[lang], { month: "long", year: "numeric" }).format(d);
const formatLongDay = (lang: Lang, d: Date) =>
  new Intl.DateTimeFormat(INTL[lang], {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(d);

const pad = (n: number) => String(n).padStart(2, "0");
export const isoDay = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function parseDay(value: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isoDay(d) === value ? d : null;
}
const addDays = (d: Date, n: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

export function monthGrid(year: number, month: number) {
  const first = new Date(year, month, 1);
  const start = addDays(first, -((first.getDay() + 6) % 7));
  const days: Date[] = [];
  for (let d = start; days.length < 42; d = addDays(d, 1)) {
    if (days.length % 7 === 0 && days.length >= 28 && d.getMonth() !== month) break;
    days.push(d);
  }
  return days;
}

const QUICK = [15, 30, 60];

export function DateField({
  label,
  value,
  onChange,
  min,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
}) {
  const { t, tx, lang } = useT();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const selected = parseDay(value);
  const today = new Date();
  const todayIso = isoDay(today);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => selected ?? today);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      // SAFETY: un mousedown du document a toujours un Node pour cible.
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const pick = (d: Date) => {
    onChange(isoDay(d));
    setOpen(false);
  };
  const shift = (n: number) =>
    setView(new Date(view.getFullYear(), view.getMonth() + n, 1));
  const days = monthGrid(view.getFullYear(), view.getMonth());

  return (
    <div className="date-field" ref={box}>
      <span className="date-field-label" id={`${id}-label`}>
        {label}
      </span>
      <button
        type="button"
        className="date-field-trigger"
        aria-labelledby={`${id}-label ${id}-value`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          if (!open) setView(selected ?? today);
          setOpen(!open);
        }}
      >
        <span id={`${id}-value`}>
          {selected ? formatLongDay(lang, selected) : t("Choisir une date")}
        </span>
        <svg className="icone-16" aria-hidden="true" viewBox="0 0 16 16">
          <rect x="2" y="3" width="12" height="11" rx="2" fill="none" stroke="currentColor" />
          <path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" stroke="currentColor" />
        </svg>
      </button>
      {open && (
        <div className="date-pop" role="dialog" aria-label={label}>
          <div className="date-pop-head">
            <Button variant="secondary" type="button" aria-label={t("Mois précédent")} onClick={() => shift(-1)}>
              ‹
            </Button>
            <strong>{formatMonth(lang, view)}</strong>
            <Button variant="secondary" type="button" aria-label={t("Mois suivant")} onClick={() => shift(1)}>
              ›
            </Button>
          </div>
          <div className="date-grid" role="grid">
            {WEEKDAYS.map((w, i) => (
              <span key={i} className="date-weekday" aria-hidden="true">
                {w}
              </span>
            ))}
            {days.map((d) => {
              const iso = isoDay(d);
              return (
                <Toggle
                  key={iso}
                  className="date-day aspect-square h-auto w-full min-w-0 rounded-full p-0 text-xs tabular-nums pointer-coarse:min-h-0 data-outside:text-muted-foreground shadow-none data-today:font-semibold"
                  data-outside={d.getMonth() !== view.getMonth() || undefined}
                  data-today={iso === todayIso || undefined}
                  pressed={iso === value}
                  aria-label={formatLongDay(lang, d)}
                  disabled={!!min && iso < min}
                  onPressedChange={() => pick(d)}
                >
                  {d.getDate()}
                </Toggle>
              );
            })}
          </div>
          <div className="date-pop-quick">
            {QUICK.map((n) => (
              <Button variant="secondary" type="button" key={n} onClick={() => pick(addDays(today, n))}>
                {tx("{n} jours", { n })}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
