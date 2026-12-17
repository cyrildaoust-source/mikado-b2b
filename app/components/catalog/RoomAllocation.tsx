import { useT } from "../../i18n/react";
import { Checkbox } from "../ui/checkbox";
import type { Dispatch, SetStateAction } from "react";

export function RoomAllocation({ project, options, rooms, setRooms, qty }: {
  project?: string;
  options: { id: string; title: string }[];
  rooms: string[];
  setRooms: Dispatch<SetStateAction<string[]>>;
  qty: number;
}) {
  const { t } = useT();
  return (
    <fieldset className="room-allocation">
      <legend>{project ? <>{t("Projet")} · <strong>{project}</strong></> : t("Pièces")}</legend>
      <div className="room-options">
        <label>
          <Checkbox checked={!rooms.length} onCheckedChange={() => setRooms([])} />
          <span>{t("À répartir")}</span>
        </label>
        {options.map((room) => (
          <label key={room.id}>
            <Checkbox checked={rooms.includes(room.id)}
              onCheckedChange={(checked) => setRooms((ids) => checked
                ? [...ids, room.id] : ids.filter((id) => id !== room.id))} />
            <span>{room.title || t("Produits")}</span>
          </label>
        ))}
      </div>
      <p aria-live="polite">
        {rooms.length ? t("{qty} par pièce · {total} au total", {
          qty, total: qty * rooms.length,
        }) : t("Inclus au devis. Vous pourrez choisir la pièce plus tard.")}
      </p>
    </fieldset>
  );
}
