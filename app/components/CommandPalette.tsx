import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useFetcher, useNavigate, useSubmit } from "react-router";
import { useT } from "../i18n/react";
import type { SearchResult } from "../routes/app.recherche";

/**
 * Palette ⌘K (Cyril, 14/12/2026) : depuis n'importe quelle page, ⌘K (Ctrl K
 * sur Windows) ou le bouton « Rechercher » du menu ouvre une recherche des
 * pages, des actions, des devis, des clients et des produits. Flèches pour
 * choisir, Entrée pour ouvrir, Échap pour fermer.
 */
export type PaletteEntry = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  run: () => void;
};

export type PalettePage = { label: string; to: string; words?: string };

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

export function CommandPalette({
  pages,
  canQuote,
  collapsed,
  icon,
}: {
  pages: PalettePage[];
  canQuote: boolean;
  collapsed: boolean;
  /** Loupe aux mesures des icônes du menu, fournie par le menu. */
  icon: ReactNode;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [mac, setMac] = useState(true);
  useEffect(() => {
    setMac(/mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent));
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey)
        return;
      e.preventDefault();
      setOpen((o) => !o);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const shortcut = mac ? "⌘K" : "Ctrl K";
  return (
    <>
      <button
        type="button"
        className="nav-search"
        title={`${t("Rechercher")} (${shortcut})`}
        // Replié, le bouton n'a que l'icône : il prend son nom ici. Déplié, son
        // nom est le libellé visible, le raccourci passe par aria-keyshortcuts.
        aria-label={collapsed ? t("Rechercher") : undefined}
        aria-haspopup="dialog"
        aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}
        onClick={() => setOpen(true)}
      >
        {icon}
        {!collapsed && (
          <>
            <span className="nav-label">{t("Rechercher")}</span>
            <kbd className="nav-search-key" aria-hidden="true">
              {shortcut}
            </kbd>
          </>
        )}
      </button>
      {open && (
        <PaletteDialog pages={pages} canQuote={canQuote} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

function PaletteDialog({
  pages,
  canQuote,
  onClose,
}: {
  pages: PalettePage[];
  canQuote: boolean;
  onClose: () => void;
}) {
  const { t } = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const submit = useSubmit();
  const search = useFetcher<SearchResult>();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const base = useId();

  useEffect(() => {
    const dialog = ref.current;
    const focused = document.activeElement;
    const opener = focused instanceof HTMLElement ? focused : null;
    dialog?.showModal();
    input.current?.focus();
    return () => {
      dialog?.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  // Devis, clients et produits : après une courte pause dans la frappe.
  const term = query.trim();
  useEffect(() => {
    if (term.length < 2) return;
    const timer = setTimeout(
      () => search.load(`/app/recherche?q=${encodeURIComponent(term)}`),
      200,
    );
    return () => clearTimeout(timer);
  }, [term]);

  const go = (to: string) => () => {
    onClose();
    navigate(to);
  };
  const entries = useMemo(() => {
    const words = fold(term);
    const match = (...texts: (string | undefined)[]) =>
      !words || words.split(/\s+/).every((w) => texts.some((x) => x && fold(x).includes(w)));
    const out: PaletteEntry[] = [];
    if (canQuote && match(t("Nouveau devis"), "nouveau devis creer projet"))
      out.push({
        id: "new-quote",
        group: t("Actions"),
        label: t("Nouveau devis"),
        run: () => {
          onClose();
          submit(null, { method: "post", action: "/app?index" });
        },
      });
    const seen = new Set<string>();
    for (const p of pages)
      if (!seen.has(p.to) && seen.add(p.to) && match(p.label, p.words))
        out.push({ id: `page-${p.to}`, group: t("Pages"), label: p.label, run: go(p.to) });
    const found = term.length >= 2 ? search.data : undefined;
    for (const q of found?.quotes ?? [])
      out.push({
        id: `quote-${q.id}`,
        group: t("Devis"),
        label: q.title || t("Sans titre"),
        hint: [q.number, q.customer].filter(Boolean).join(" · "),
        run: go(`/app/quotes/${q.id}`),
      });
    for (const name of found?.customers ?? [])
      out.push({
        id: `customer-${name}`,
        group: t("Clients"),
        label: name,
        hint: t("Ses devis"),
        run: go(`/app/devis?q=${encodeURIComponent(name)}`),
      });
    for (const p of found?.products ?? [])
      out.push({
        id: `product-${p.numericId}`,
        group: t("Produits"),
        label: p.title,
        hint: p.vendor,
        run: go(`/app/catalogue/${p.numericId}`),
      });
    if (term.length >= 2)
      out.push({
        id: "catalogue-search",
        group: t("Produits"),
        label: t("Chercher « {q} » dans le catalogue", { q: term }),
        run: go(`/app/catalogue?q=${encodeURIComponent(term)}`),
      });
    return out;
  }, [term, search.data, pages, canQuote]);

  useEffect(() => setActive(0), [term]);
  const current = Math.min(active, Math.max(0, entries.length - 1));
  useEffect(() => {
    list.current
      ?.querySelector(`[data-index="${current}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const groups: [string, { entry: PaletteEntry; index: number }[]][] = [];
  entries.forEach((entry, index) => {
    const last = groups[groups.length - 1];
    if (last && last[0] === entry.group) last[1].push({ entry, index });
    else groups.push([entry.group, [{ entry, index }]]);
  });
  const busy = search.state !== "idle" && term.length >= 2;
  const optionId = (i: number) => `${base}-option-${i}`;

  return (
    <dialog
      ref={ref}
      className="command-palette"
      aria-label={t("Rechercher")}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // Clic sur le voile, hors de la fenêtre : elle se ferme.
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="command-palette-field">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="7" cy="7" r="4.5" />
          <path d="m10.5 10.5 3.5 3.5" />
        </svg>
        <input
          ref={input}
          type="text"
          role="combobox"
          aria-expanded={entries.length > 0}
          aria-controls={`${base}-list`}
          aria-activedescendant={entries.length ? optionId(current) : undefined}
          aria-autocomplete="list"
          placeholder={t("Page, devis, client, produit…")}
          value={query}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (!entries.length) return;
              const d = e.key === "ArrowDown" ? 1 : -1;
              setActive((current + d + entries.length) % entries.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              entries[current]?.run();
            }
          }}
        />
        <kbd aria-hidden="true">Esc</kbd>
      </div>
      <div ref={list} className="command-palette-list" id={`${base}-list`} role="listbox" aria-label={t("Résultats")}>
        {groups.map(([group, items]) => (
          <div key={group} role="group" aria-label={group} className="command-palette-group">
            <p className="command-palette-heading" aria-hidden="true">
              {group}
            </p>
            {items.map(({ entry, index }) => (
              <div
                key={entry.id}
                id={optionId(index)}
                data-index={index}
                role="option"
                aria-selected={index === current}
                className="command-palette-option"
                onPointerMove={() => index !== current && setActive(index)}
                onClick={entry.run}
              >
                <span className="command-palette-label">{entry.label}</span>
                {entry.hint && <span className="command-palette-hint">{entry.hint}</span>}
              </div>
            ))}
          </div>
        ))}
        {!entries.length && !busy && (
          <p className="command-palette-empty" role="status">
            {t("Aucun résultat pour « {q} »", { q: term })}
          </p>
        )}
      </div>
      <p className="visually-hidden" role="status">
        {busy ? t("Recherche en cours") : ""}
      </p>
    </dialog>
  );
}
