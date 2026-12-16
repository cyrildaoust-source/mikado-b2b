import type { RefObject } from "react";
import { useT } from "../../i18n/react";
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "../ui/DeferredMenu";

export type Options = {
  kind: "quote" | "room" | "sort";
  value: string;
  onChange: (id: string) => void;
  choices: { id: string; title: string; detail?: string }[];
  clear?: () => void;
};

export function DockOptions({ kind, value, onChange, choices, clear, barBottom, trigger }: Options & {
  barBottom: number;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useT();

  return (
    <DropdownMenuContent
      side={kind === "sort" ? "bottom" : "top"}
      collisionPadding={{ top: barBottom + 8, right: 8, bottom: 8, left: 8 }}
      onCloseAutoFocus={(event) => {
        // La barre du devis reste visible en défilant. Le focus automatique de
        // Radix remonterait la page, même si la saisie a déjà repris ailleurs.
        if (!trigger.current) return;
        event.preventDefault();
        if (document.activeElement === document.body) trigger.current.focus({ preventScroll: true });
      }}
      align={kind === "sort" ? "end" : "start"}
      className={kind === "quote" ? "w-80" : kind === "sort" ? "w-72" : "w-64"}
      onPointerDownOutside={(event) => {
        if (event.detail.originalEvent.pointerType !== "touch") return;
        // Radix ferme le menu dès pointerdown. Sans cela, le clic simulé du
        // même appui peut ouvrir la fiche qui vient de réapparaître dessous.
        const dismiss = (touch: TouchEvent) => {
          if (touch.cancelable && touch.touches.length === 1) touch.preventDefault();
        };
        document.addEventListener("touchstart", dismiss, { capture: true, passive: false, once: true });
        window.setTimeout(() => document.removeEventListener("touchstart", dismiss, true), 0);
      }}
    >
      <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
        {choices.map(({ id, title, detail }) => (
          <DropdownMenuRadioItem key={id} value={id}>
            <span className="grid">
              {title}
              {detail && <small className="text-muted-foreground">{detail}</small>}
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
