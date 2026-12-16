import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Menu,
  RotateCcw,
  Search,
} from "lucide-react";
import { Logo } from "../Logo";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Kbd } from "../ui/kbd";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "../ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { entries, filterEntries, sections, title } from "./entries";
import { Palette, neutral } from "./layout";

type Props = {
  current: string;
  choose: (id: string) => void;
  draft?: CSSProperties;
  back?: ReactNode;
};

function Directory({ current, choose }: Props) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const hits = filterEntries(query);
  const nav = useRef<HTMLElement>(null);

  useEffect(() => {
    const link = nav.current?.querySelector('[aria-current="page"]');
    link?.scrollIntoView({ block: "nearest" });
  }, [current]);

  return (
    <>
      <div className="relative mx-3 my-3">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          ref={input}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          placeholder="Rechercher…"
          aria-label="Rechercher un composant"
          aria-keyshortcuts="/"
          className="border-transparent bg-muted pl-9 shadow-none"
          onKeyDown={(e) => {
            if (e.key === "Enter" && hits.length) {
              e.preventDefault();
              choose(hits[0].id);
            }
            if (e.key === "Escape" && query) {
              e.preventDefault();
              e.stopPropagation();
              setQuery("");
            }
          }}
        />
        {!query && (
          <Kbd className="absolute top-1/2 right-2 hidden -translate-y-1/2 bg-background md:inline-flex">
            /
          </Kbd>
        )}
      </div>
      <nav
        ref={nav}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-6"
        aria-label="Composants"
      >
        {sections.map((label) => {
          const items = hits.filter((e) => e.section === label);
          if (!items.length) return null;
          return (
            <div key={label} className="grid gap-0.5">
              <div className="px-3 pt-5 pb-2 text-xs font-medium text-muted-foreground">
                {label}
              </div>
              {items.map(({ id, Icon }) => (
                <Button
                  variant="ghost"
                  type="button"
                  size="sm"
                  key={id}
                  className="w-full justify-start gap-2.5 font-normal aria-[current=page]:bg-muted aria-[current=page]:font-medium"
                  aria-current={current === id ? "page" : undefined}
                  onClick={() => choose(id)}
                >
                  <Icon className="size-4 text-muted-foreground" aria-hidden />
                  {title(id)}
                </Button>
              ))}
            </div>
          );
        })}
        {!hits.length && (
          <div className="grid gap-1 px-2 py-4 text-sm">
            <span role="status">Aucun composant</span>
            <Button
              variant="link"
              className="w-fit px-0"
              onClick={() => {
                setQuery("");
                input.current?.focus();
              }}
            >
              Tout afficher
            </Button>
          </div>
        )}
      </nav>
    </>
  );
}

export default function Gallery({ current, choose, draft, back }: Props) {
  const [theme, setTheme] = useState("native");
  const [open, setOpen] = useState(false);
  const [version, reset] = useState(0);
  const rail = useRef<HTMLElement>(null);
  const body = useRef<HTMLElement>(null);
  const index = Math.max(
    entries.findIndex((e) => e.id === current),
    0,
  );
  const { id, Demo, section } = entries[index];
  const jump = (n: number) =>
    choose(entries[(n + entries.length) % entries.length].id);
  const style = theme === "native" ? neutral : (draft ?? {});
  useEffect(() => {
    body.current?.scrollTo(0, 0);
    setOpen(false);
  }, [id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.key !== "/" ||
        document.querySelector(
          '[role="dialog"],[role="alertdialog"],[role="menu"]',
        )
      )
        return;
      if (
        e.target instanceof HTMLElement &&
        e.target.closest("input,textarea,select,[contenteditable]")
      )
        return;
      e.preventDefault();
      const field = rail.current?.querySelector("input");
      if (field?.getClientRects().length) field.select();
      else setOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="grid h-dvh min-w-0 grid-rows-[auto_minmax(0,1fr)] bg-background text-foreground">
      <header
        style={neutral}
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-6 sm:py-3"
      >
        <div className="flex items-center gap-3">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button
                className="md:hidden"
                aria-label="Choisir un composant"
                variant="ghost"
                size="icon"
              >
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="left"
              className="w-72 max-w-full gap-0"
              aria-describedby={undefined}
              style={neutral}
            >
              <SheetTitle className="m-0 flex items-center gap-2 px-4 pt-4 text-sm">
                <Logo /> <span className="text-muted-foreground">/</span>{" "}
                Composants
              </SheetTitle>
              <Directory
                current={id}
                choose={(key) => {
                  setOpen(false);
                  choose(key);
                }}
              />
            </SheetContent>
          </Sheet>
          <span className="hidden sm:flex">
            <Logo />
          </span>
          <span className="hidden text-muted-foreground sm:block" aria-hidden>
            /
          </span>
          <span className="hidden text-sm font-medium sm:block">
            Composants
          </span>
          <span className="hidden text-sm text-muted-foreground sm:block">
            {entries.length}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {back}
          <ToggleGroup
            type="single"
            size="sm"
            aria-label="Thème des exemples"
            className="rounded-lg bg-muted p-1"
            spacing={1}
            value={theme}
            onValueChange={(v) => {
              if (v) setTheme(v);
            }}
          >
            <ToggleGroupItem
              value="native"
              className="px-2 text-xs data-[state=on]:bg-background data-[state=on]:shadow-xs sm:text-sm"
            >
              shadcn/ui
            </ToggleGroupItem>
            <ToggleGroupItem
              value="pro"
              className="px-2 text-xs data-[state=on]:bg-background data-[state=on]:shadow-xs sm:text-sm"
            >
              Mikado Pro
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </header>
      <div className="grid min-h-0 min-w-0 grid-cols-1 md:grid-cols-[var(--taille-240)_minmax(0,1fr)]">
        <aside
          ref={rail}
          style={neutral}
          className="hidden min-h-0 flex-col px-1 md:flex"
        >
          <Directory current={id} choose={choose} />
        </aside>
        <main
          ref={body}
          className="min-w-0 overflow-y-auto"
          aria-label="Catalogue shadcn"
        >
          <div className="mx-auto grid min-w-0 max-w-5xl gap-6 px-4 pt-4 pb-20 md:gap-8 md:px-10 md:pt-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="mb-1 text-sm text-muted-foreground">
                  {section}
                </div>
                <h1
                  className="m-0 flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight sm:text-3xl"
                  aria-live="polite"
                >
                  {title(id)}
                  <a
                    className="inline-flex items-center gap-1 text-muted-foreground"
                    href={"https://ui.shadcn.com/docs/components/" + id}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={"Documentation shadcn de " + title(id)}
                    title="Documentation shadcn"
                  >
                    <ArrowUpRight className="size-5" />
                  </a>
                </h1>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Réinitialiser les exemples"
                  title="Réinitialiser"
                  onClick={() => reset((v) => v + 1)}
                >
                  <RotateCcw />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Composant précédent"
                  title="Précédent"
                  onClick={() => jump(index - 1)}
                >
                  <ChevronLeft />
                </Button>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {index + 1} / {entries.length}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Composant suivant"
                  title="Suivant"
                  onClick={() => jump(index + 1)}
                >
                  <ChevronRight />
                </Button>
              </div>
            </div>
            <Palette.Provider value={style}>
              <div
                data-gallery={id}
                style={style}
                className="grid min-w-0 gap-10 bg-background text-foreground"
              >
                <Demo key={id + version} />
              </div>
            </Palette.Provider>
          </div>
        </main>
      </div>
    </div>
  );
}
