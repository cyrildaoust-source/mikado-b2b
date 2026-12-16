import type { ReactElement } from "react";
import { useT } from "../../i18n/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";

export { PriceViewMenu } from "../PriceViewMenu";

export type Options = {
  kind: "quote" | "room";
  value: string;
  onChange: (id: string) => void;
  choices: { id: string; title: string; detail: string }[];
  clear?: () => void;
};

export function DockOptions({ button, kind, value, onChange, choices, clear }: Options & { button: ReactElement }) {
  const { t } = useT();

  return (
    <DropdownMenu defaultOpen modal={false}>
      <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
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
    </DropdownMenu>
  );
}
