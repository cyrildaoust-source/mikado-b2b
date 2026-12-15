import { MoreHorizontal } from "lucide-react";
import { useT } from "../../i18n/react";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";

/**
 * Actions d'une ligne du devis dans un menu « … » (relecture du 14/12/2026,
 * défaut 28) : cinq liens gris clair restaient affichés sous chaque produit
 * et passaient pour désactivés. Chaque entrée garde son libellé complet.
 * Une entrée absente des props n'est pas affichée.
 */
export function LineMenu({
  name,
  onInfo,
  onAlternative,
  onOption,
  onLot,
  ownQuantities,
  rooms,
  onUp,
  onDown,
  onRemove,
}: {
  name: string;
  onInfo?: () => void;
  onAlternative?: () => void;
  onOption?: () => void;
  onLot?: () => void;
  /** Alternatives à quantités propres (case à cocher). */
  ownQuantities?: { checked: boolean; onChange: (checked: boolean) => void };
  /** Déplacer le produit vers une autre pièce. */
  rooms?: { current: string; list: { id: string; title: string }[]; onMove: (id: string) => void };
  /** Monter ou descendre le produit ; null : déjà en haut ou en bas. */
  onUp?: (() => void) | null;
  onDown?: (() => void) | null;
  onRemove: () => void;
}) {
  const { t } = useT();
  const add = Boolean(onAlternative || onOption || onLot);
  const organise = Boolean(ownQuantities || (rooms && rooms.list.length > 1) || onUp !== undefined || onDown !== undefined);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="line-menu-trigger"
          aria-label={t("Actions pour {name}", { name })}
          title={t("Actions")}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        {onInfo && <DropdownMenuItem onSelect={onInfo}>{t("Voir la fiche")}</DropdownMenuItem>}
        {onInfo && add && <DropdownMenuSeparator />}
        {onAlternative && (
          <DropdownMenuItem onSelect={onAlternative}>{t("Proposer une alternative")}</DropdownMenuItem>
        )}
        {onOption && <DropdownMenuItem onSelect={onOption}>{t("Ajouter une option")}</DropdownMenuItem>}
        {onLot && <DropdownMenuItem onSelect={onLot}>{t("Faire un lot")}</DropdownMenuItem>}
        {organise && (onInfo || add) && <DropdownMenuSeparator />}
        {ownQuantities && (
          <DropdownMenuCheckboxItem
            checked={ownQuantities.checked}
            onCheckedChange={(v) => ownQuantities.onChange(v === true)}
          >
            {t("Utiliser des quantités différentes")}
          </DropdownMenuCheckboxItem>
        )}
        {rooms && rooms.list.length > 1 && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{t("Déplacer vers la pièce")}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-w-80">
              <DropdownMenuRadioGroup value={rooms.current} onValueChange={rooms.onMove}>
                {rooms.list.map((r) => (
                  <DropdownMenuRadioItem key={r.id} value={r.id}>
                    <span className="min-w-0 break-words">{r.title}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {onUp !== undefined && (
          <DropdownMenuItem disabled={!onUp} onSelect={() => onUp?.()}>
            {t("Monter")}
          </DropdownMenuItem>
        )}
        {onDown !== undefined && (
          <DropdownMenuItem disabled={!onDown} onSelect={() => onDown?.()}>
            {t("Descendre")}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={onRemove}>
          {t("Retirer")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
