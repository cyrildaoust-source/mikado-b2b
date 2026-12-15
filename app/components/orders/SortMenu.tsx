import { ChevronDownIcon } from "lucide-react";
import { useLocation, useNavigate } from "react-router";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { SORT_PARAM, readSort, sortValue, type Sort } from "../lists/Sort";

const CHOICES: { value: string; label: string; short: string }[] = [
  { value: "date-asc", label: "Date : la plus ancienne d'abord", short: "Date ↑" },
  { value: "date-desc", label: "Date : la plus récente d'abord", short: "Date ↓" },
  { value: "montant-desc", label: "Montant : le plus haut d'abord", short: "Montant ↓" },
  { value: "montant-asc", label: "Montant : le plus bas d'abord", short: "Montant ↑" },
];

/**
 * « Trier par : Date ▾ » (relecture du 14/12/2026, défaut 53) : un menu à
 * choix unique, aligné à droite de la rangée d'onglets. Le tri reste dans
 * l'adresse (?tri=date-asc), comme sur les autres listes.
 */
export function SortMenu({ sort }: { sort: Sort }) {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const current = sortValue(sort);
  const choice = CHOICES.find((c) => c.value === current) ?? CHOICES[0];
  const pick = (value: string) => {
    const p = new URLSearchParams(search);
    p.set(SORT_PARAM, sortValue(readSort(value, sort)));
    navigate(`${pathname}?${p}`, { replace: true, preventScrollReset: true });
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="ml-auto text-muted-foreground">
          Trier par : <span className="text-foreground">{choice.short}</span>
          <ChevronDownIcon aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={current} onValueChange={pick}>
          {CHOICES.map((c) => (
            <DropdownMenuRadioItem key={c.value} value={c.value}>
              {c.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
