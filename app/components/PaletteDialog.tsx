import { useEffect, useState } from "react";
import { useFetcher, useNavigate, useSubmit } from "react-router";
import { XIcon } from "lucide-react";
import { fold } from "../domain/search-fold";
import { useT } from "../i18n/react";
import type { SearchResult } from "../routes/app.recherche";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "./ui/command";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "./ui/dialog";
import { Kbd } from "./ui/kbd";
import type { Sources } from "./CommandPalette";
import type { MutableRefObject } from "react";

export default function PaletteDialog({ pages, canQuote, shortcut, close, opener }: Sources & {
  shortcut: string;
  close: () => void;
  opener: MutableRefObject<HTMLElement | null>;
}) {
  const { t } = useT();
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        overlayClassName="command-scrim bg-(--command-scrim)"
        className="top-[min(var(--espace-32),var(--espace-12dvh))] translate-y-0 gap-0 overflow-hidden rounded-xl border-0 p-0 shadow-xl sm:max-w-153"
        onEscapeKeyDown={(e) => e.stopPropagation()}
        onCloseAutoFocus={(event) => {
          const previous = opener.current;
          opener.current = null;

          if (!previous?.isConnected || previous === document.body) return;
          event.preventDefault();
          previous.focus({ preventScroll: true });
        }}
      >
        <DialogTitle className="sr-only">{t("Rechercher")}</DialogTitle>
        <PaletteSearch pages={pages} canQuote={canQuote} shortcut={shortcut} close={close} />
      </DialogContent>
    </Dialog>
  );
}

function PaletteSearch({
  shortcut,
  ...props
}: Sources & { shortcut: string; close: () => void }) {
  const { t } = useT();
  const [query, setQuery] = useState("");
  const term = query.trim();

  return (
    <Command
      shouldFilter={false}
      vimBindings={false}
      label={t("Rechercher")}
      loop
      className="h-auto max-h-(--taille-76dvh) min-w-0"
    >
      <div className="flex shrink-0 items-center border-b border-border">
        <CommandInput
          placeholder={t("Page, devis, client, produit…")}
          value={query}
          onValueChange={setQuery}
          maxLength={100}
        />
        <DialogClose
          aria-label={t("Fermer")}
          className="flex size-11 shrink-0 items-center justify-center bg-transparent p-0 text-muted-foreground sm:pointer-fine:hidden"
        >
          <XIcon className="size-4" aria-hidden="true" />
        </DialogClose>
      </div>
      <Results key={term} term={term} {...props} />
      <div className="hidden shrink-0 items-center h-11 gap-4 border-t border-border px-4 text-xs text-muted-foreground sm:pointer-fine:flex">
        <Shortcut keys="↑↓" label={t("Choisir")} />
        <Shortcut keys="↵" label={t("Ouvrir{el}", { el: "" })} />
        <Shortcut keys={shortcut} label={t("Fermer")} />
      </div>
    </Command>
  );
}

function Shortcut({ keys, label }: { keys: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <Kbd className="min-w-6 px-1.5">{keys}</Kbd>
      {label.toLocaleLowerCase()}
    </span>
  );
}

function Results({ term, pages, canQuote, close }: Sources & { term: string; close: () => void }) {
  const { t } = useT();
  const navigate = useNavigate();
  const submit = useSubmit();
  const { load, data: found } = useFetcher<SearchResult>();
  const remote = term.length >= 2;

  useEffect(() => {
    if (!remote) return;
    const timer = setTimeout(() => void load(`/app/recherche?q=${encodeURIComponent(term)}`), 200);

    return () => clearTimeout(timer);
  }, [term, remote, load]);

  const words = fold(term).split(" ");

  const match = (text: string) => {
    const value = fold(text);

    return words.every((word) => value.includes(word));
  };

  const create = canQuote && match(`${t("Nouveau devis")} nouveau devis creer projet`);
  const seen = new Set<string>();

  const links = pages.filter(({ label, words, to }) => {
    if (seen.has(to) || !match(`${label} ${words ?? ""}`)) return false;
    seen.add(to);

    return true;
  });

  const busy = remote && !found;
  const quotes = found?.quotes ?? [];
  const customers = found?.customers ?? [];
  const products = found?.products ?? [];
  const catalogue = products.length > 0 || (remote && !busy && !quotes.length && !customers.length);

  const go = (to: string) => () => {
    close();
    void navigate(to);
  };

  return (
    <CommandList label={t("Résultats")} aria-busy={busy} className="min-h-0 max-h-(--taille-560) overscroll-contain p-1.75">
      {create && (
        <CommandGroup heading={t("Actions")}>
          <CommandItem
            value="new-quote"
            onSelect={() => {
              close();
              void submit(null, { method: "post", action: "/app?index" });
            }}
          >
            {t("Nouveau devis")}
          </CommandItem>
        </CommandGroup>
      )}
      {links.length > 0 && (
        <CommandGroup heading={t("Pages")}>
          {links.map(({ to, label }) => (
            <CommandItem key={to} value={`page-${to}`} onSelect={go(to)}>
              {label}
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {quotes.length > 0 && (
        <CommandGroup heading={t("Devis")}>
          {quotes.map((q) => (
            <CommandItem key={q.id} value={`quote-${q.id}`} onSelect={go(`/app/quotes/${q.id}`)}>
              <ResultText
                label={q.title || t("Sans titre")}
                hint={[q.number, q.customer, q.owner].filter(Boolean).join(" · ")}
              />
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {customers.length > 0 && (
        <CommandGroup heading={t("Clients")}>
          {customers.map((name) => (
            <CommandItem key={name} value={`customer-${name}`} onSelect={go(`/app/devis?q=${encodeURIComponent(name)}`)}>
              <ResultText label={name} hint={t("Ses devis")} />
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {catalogue && (
        <CommandGroup heading={t("Produits")}>
          {products.map((p) => (
            <CommandItem key={p.numericId} value={`product-${p.numericId}`} onSelect={go(`/app/catalogue/${p.numericId}`)}>
              <ResultText label={p.title} hint={p.vendor} />
            </CommandItem>
          ))}
          <CommandItem value="catalogue-search" onSelect={go(`/app/catalogue?q=${encodeURIComponent(term)}`)}>
            {t("Chercher « {q} » dans le catalogue", { q: term })}
          </CommandItem>
        </CommandGroup>
      )}
      {(busy || (!remote && !create && !links.length)) && (
        <div role="status" className="break-words px-2 py-4 text-center text-sm text-muted-foreground">
          {busy ? t("Recherche en cours") : t("Aucun résultat pour « {q} »", { q: term })}
        </div>
      )}
    </CommandList>
  );
}

function ResultText({ label, hint }: { label: string; hint: string }) {
  return (
    <span className="min-w-0">
      <span className="block truncate" title={label}>{label}</span>
      {hint && <span className="block truncate text-xs text-muted-foreground" title={hint}>{hint}</span>}
    </span>
  );
}
