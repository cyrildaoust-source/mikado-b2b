import { Button } from "../ui/button";
import type { BoardItem } from "../../domain/moodboard";
import { Input } from "../ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { useT } from "../../i18n/react";

export default function MaterialCaption({
  item,
  updateItem,
  open,
  onOpenChange,
}: {
  item: Extract<BoardItem, { kind: "material" }>;
  updateItem: (id: string, patch: Partial<BoardItem>) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t: tt } = useT();

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button type="button" variant="secondary" className="px-1.5">
          {tt("Légende")}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        className="mbe-caption grid max-h-(--radix-popover-content-available-height) gap-2 overflow-y-auto"
        aria-label={tt("Légende")}
      >
        <label className="mbe-field">
          <span>{tt("Nom")}</span>
          <Input
            type="text"
            placeholder={tt("Ex. Hallingdal 65")}
            maxLength={120}
            value={item.name}
            onChange={(e) => updateItem(item.id, { name: e.target.value })}
          />
        </label>
        <label className="mbe-field">
          <span>{tt("Éditeur")}</span>
          <Input
            type="text"
            placeholder={tt("Ex. Kvadrat")}
            maxLength={120}
            value={item.maker}
            onChange={(e) => updateItem(item.id, { maker: e.target.value })}
          />
        </label>
        <label className="mbe-field">
          <span>{tt("Référence")}</span>
          <Input
            type="text"
            placeholder={tt("Ex. 130")}
            maxLength={120}
            value={item.reference}
            onChange={(e) => updateItem(item.id, { reference: e.target.value })}
          />
        </label>
      </PopoverContent>
    </Popover>
  );
}
