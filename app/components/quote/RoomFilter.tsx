import { ChevronDown } from "lucide-react";
import { useT } from "../../i18n/react";
import { Button } from "../ui/button";
import {
  DeferredMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem,
} from "../ui/DeferredMenu";

type Room = { id: string; title: string };

export function RoomFilter({ rooms, current, onChoose }: {
  rooms: Room[];
  current?: Room;
  onChoose: (room?: Room) => void;
}) {
  const { t } = useT();
  const label = (room?: Room) => room ? room.title || t("Produits") : t("Toutes les pièces");
  const title = label(current);

  return (
    <DeferredMenu
      modal={false}
      trigger={
        <Button className="room-current" type="button" variant="ghost"
          data-filtered={!!current} title={title}
          aria-label={`${t("Filtrer par pièce")}, ${title}`}>
          <span className="truncate" data-coupe-admise="Nom complet dans le menu">{title}</span>
          <ChevronDown aria-hidden="true" />
        </Button>
      }
    >
      <DropdownMenuContent align="start" className="w-72" aria-label={t("Filtrer par pièce")}>
        <DropdownMenuRadioGroup value={current?.id ?? ""}
          onValueChange={(id) => onChoose(rooms.find((room) => room.id === id))}>
          <DropdownMenuRadioItem value="">{label()}</DropdownMenuRadioItem>
          {rooms.map((room) => (
            <DropdownMenuRadioItem key={room.id} value={room.id} textValue={label(room)}>
              {label(room)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DeferredMenu>
  );
}
