import { useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Folder,
  UserRound,
} from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "../ui/accordion";
import { Button } from "../ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../ui/collapsible";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "../ui/command";
import { Kbd, KbdGroup } from "../ui/kbd";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
} from "../ui/pagination";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { Group, Sample } from "./layout";

export function Accordions() {
  const items = ["Salon", "Bureau", "Cuisine"].map((item, i) => (
    <AccordionItem
      key={item}
      value={item}
      disabled={i === 2}
      className="border-0"
    >
      <AccordionTrigger className="bg-transparent px-1 text-foreground">
        {item}
      </AccordionTrigger>
      <AccordionContent>
        {i === 0 ? "2 fauteuils, 1 canapé" : "1 table, 1 chaise"}
      </AccordionContent>
    </AccordionItem>
  ));
  return (
    <Group title="États" wide>
      <Sample name="Choix unique · Replié">
        <Accordion type="single" collapsible className="w-full">
          {items}
        </Accordion>
      </Sample>
      <Sample name="Choix multiples · Déplié">
        <Accordion
          type="multiple"
          defaultValue={["Salon", "Bureau"]}
          className="w-full"
        >
          {items}
        </Accordion>
      </Sample>
      <Sample name="Désactivé">
        <Accordion
          type="single"
          disabled
          defaultValue="Salon"
          className="w-full"
        >
          {items}
        </Accordion>
      </Sample>
    </Group>
  );
}

function More({ start, disabled }: { start: boolean; disabled?: boolean }) {
  const [open, setOpen] = useState(start);
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      disabled={disabled}
      className="grid gap-3"
    >
      <CollapsibleTrigger asChild>
        <Button variant="secondary" disabled={disabled}>
          {open ? "Voir moins" : "Voir plus"}
          <ChevronDown className={open ? "rotate-180" : ""} />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="text-sm">
        Salon · 3 articles
      </CollapsibleContent>
    </Collapsible>
  );
}

export function Collapsibles() {
  return (
    <Group title="États">
      <Sample name="Replié">
        <More start={false} />
      </Sample>
      <Sample name="Déplié">
        <More start />
      </Sample>
      <Sample name="Désactivé">
        <More start={false} disabled />
      </Sample>
    </Group>
  );
}

export function TabSets() {
  return (
    <Group title="États et variantes" wide>
      {(["horizontal", "vertical"] as const).flatMap((orientation) =>
        (["default", "line"] as const).map((variant) => {
          const title =
            (orientation === "horizontal" ? "Horizontal" : "Vertical") +
            " · " +
            (variant === "line" ? "Ligne" : "Standard");
          return (
            <Sample key={title} name={title}>
              <Tabs
                defaultValue={variant === "line" ? "paid" : "all"}
                orientation={orientation}
                className="min-w-0 max-w-full items-start"
              >
                <TabsList
                  aria-label={title}
                  variant={variant}
                  className="max-w-full flex-wrap"
                >
                  <TabsTrigger value="all">Tous</TabsTrigger>
                  <TabsTrigger value="paid">Payés</TabsTrigger>
                  <TabsTrigger value="late" disabled>
                    Retard
                  </TabsTrigger>
                </TabsList>
                <TabsContent className="p-2 text-sm" value="all">
                  8 devis
                </TabsContent>
                <TabsContent className="p-2 text-sm" value="paid">
                  3 devis
                </TabsContent>
                <TabsContent value="late">0 devis</TabsContent>
              </Tabs>
            </Sample>
          );
        }),
      )}
    </Group>
  );
}

function Pages({ initial }: { initial: number }) {
  const [page, setPage] = useState(initial);
  const items =
    page === 1
      ? [1, 2, null, 5]
      : page === 5
        ? [1, null, 4, 5]
        : [1, 2, 3, 4, 5];
  const link = (n: number, kind: "prev" | "next" | "number") => {
    const disabled = n < 1 || n > 5;
    return (
      <PaginationItem key={kind + n}>
        <PaginationLink
          size="icon-sm"
          isActive={kind === "number" && page === n}
          href={disabled ? undefined : "#"}
          role={disabled ? "link" : undefined}
          aria-label={
            kind === "prev"
              ? "Précédente"
              : kind === "next"
                ? "Suivante"
                : "Page " + n
          }
          aria-disabled={disabled || undefined}
          className="aria-disabled:opacity-40"
          onClick={(event) => {
            event.preventDefault();
            if (!disabled) setPage(n);
          }}
        >
          {kind === "prev" ? (
            <ChevronLeft />
          ) : kind === "next" ? (
            <ChevronRight />
          ) : (
            n
          )}
        </PaginationLink>
      </PaginationItem>
    );
  };
  return (
    <Pagination
      aria-label={"Pagination, départ page " + initial}
      className="justify-start"
    >
      <PaginationContent className="m-0 list-none flex-wrap p-0">
        {link(page - 1, "prev")}
        {items.map((n) =>
          n === null ? (
            <PaginationItem key="more">
              <PaginationEllipsis />
            </PaginationItem>
          ) : (
            link(n, "number")
          ),
        )}
        {link(page + 1, "next")}
      </PaginationContent>
    </Pagination>
  );
}

export function Paginations() {
  return (
    <Group title="États" wide>
      <Sample name="Première page" full>
        <Pages initial={1} />
      </Sample>
      <Sample name="Page intermédiaire" full>
        <Pages initial={3} />
      </Sample>
      <Sample name="Dernière page" full>
        <Pages initial={5} />
      </Sample>
    </Group>
  );
}

function PaletteExample({
  initial,
  disabled = false,
}: {
  initial: string;
  disabled?: boolean;
}) {
  const [search, setSearch] = useState(initial);
  const [selection, select] = useState("");
  return (
    <div className="grid min-w-0 w-full gap-2">
      <Command className="h-auto shadow-sm" label="Recherche de projet" loop>
        <CommandInput
          value={search}
          onValueChange={setSearch}
          disabled={disabled}
          placeholder="Rechercher…"
        />
        <CommandList>
          <CommandEmpty>
            <span role="option" aria-selected={false} aria-disabled="true">
              Aucun résultat
            </span>
          </CommandEmpty>
          <CommandGroup heading="Projets">
            {["Villa Uccle", "Loft Tour & Taxis", "Maison Coghen"].map(
              (title, i) => (
                <CommandItem
                  key={title}
                  value={title}
                  disabled={disabled || i === 2}
                  onSelect={select}
                >
                  <Folder />
                  {title}
                  {i === 0 && <CommandShortcut>↵</CommandShortcut>}
                </CommandItem>
              ),
            )}
          </CommandGroup>
          <CommandSeparator aria-hidden />
          <CommandGroup heading="Compte">
            <CommandItem
              value="Mon profil"
              disabled={disabled}
              onSelect={select}
            >
              <UserRound />
              Mon profil
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
      {selection && (
        <span className="text-sm" role="status">
          {selection}
        </span>
      )}
    </div>
  );
}

export function Commands() {
  return (
    <Group title="États" wide>
      <Sample name="Liste et sélection">
        <PaletteExample initial="" />
      </Sample>
      <Sample name="Filtré">
        <PaletteExample initial="loft" />
      </Sample>
      <Sample name="Aucun résultat">
        <PaletteExample initial="zzzz" />
      </Sample>
      <Sample name="Désactivé">
        <PaletteExample initial="" disabled />
      </Sample>
    </Group>
  );
}

export function Keys() {
  return (
    <Group title="Touches">
      <Sample name="Simple">
        <Kbd>Échap</Kbd>
      </Sample>
      <Sample name="Raccourci">
        <KbdGroup>
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </KbdGroup>
      </Sample>
      <Sample name="Navigation">
        <KbdGroup>
          <Kbd>
            <ChevronLeft />
          </Kbd>
          <Kbd>
            <ChevronRight />
          </Kbd>
        </KbdGroup>
      </Sample>
      <Sample name="Combinaison">
        <KbdGroup>
          <Kbd>Ctrl</Kbd>+<Kbd>Maj</Kbd>+<Kbd>P</Kbd>
        </KbdGroup>
      </Sample>
    </Group>
  );
}
