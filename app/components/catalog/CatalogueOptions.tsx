import { useT } from "../../i18n/react";
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "../ui/DeferredMenu";

export type Options = {
  kind: "quote" | "room";
  value: string;
  onChange: (id: string) => void;
  choices: { id: string; title: string; detail: string }[];
  clear?: () => void;
};

export function DockOptions({ kind, value, onChange, choices, clear }: Options) {
  const { t } = useT();

  return (
    <DropdownMenuContent side="top" align="start" className={kind === "quote" ? "w-80" : "w-64"}>
      <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
        {choices.map(({ id, title, detail }) => (
          <DropdownMenuRadioItem key={id} value={id}>
            <span className="grid">
              {title}
              <small className="text-muted-foreground">{detail}</small>
            </span>
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      {clear && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={clear}>{t("Ne plus ajouter à ce devis")}</DropdownMenuItem>
        </>
      )}
    </DropdownMenuContent>
  );
}
