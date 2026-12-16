import { useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { useT } from "../i18n/react";
import { LIBELLES } from "../i18n/libelles";
import { useSwipeToClose } from "./gestures";
import { Logo } from "./Logo";
import { Button } from "./ui/button";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "./ui/sheet";

export function NavigationSheet({ open, setOpen, trigger, children }: {
  open: boolean;
  setOpen: (open: boolean) => void;
  trigger: ReactNode;
  children: ReactNode;
}) {
  const { t } = useT();
  const menuButton = useRef<HTMLButtonElement>(null);
  const drawer = useSwipeToClose({
    panel: () => document.querySelector<HTMLElement>('[data-slot="sheet-content"][data-navigation]'),
    scrim: () => document.querySelector<HTMLElement>('[data-slot="sheet-overlay"]'),
    onClose: () => setOpen(false),
  });
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger ref={menuButton} asChild>{trigger}</SheetTrigger>
      <SheetContent
        side="left"
        data-navigation=""
        aria-describedby={undefined}
        className="w-80 max-w-[calc(100%-var(--espace-32))] touch-pan-y gap-0 border-0 sm:max-w-80"
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          // Le bouton est dans la barre fixe. Le recentrer remonte la page.
          event.preventDefault();
          menuButton.current?.focus({ preventScroll: true });
        }}
        {...drawer}
      >
        <SheetHeader className="flex-row items-center justify-between py-3 pr-3 pl-6">
          <SheetTitle className="m-0"><Logo /></SheetTitle>
          <SheetClose asChild>
            <Button variant="ghost" size="icon" className="pointer-coarse:size-11" aria-label={t(LIBELLES.fermer)}>
              <X aria-hidden="true" />
            </Button>
          </SheetClose>
        </SheetHeader>
        <nav aria-label={t("Navigation principale")} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-6">
          {children}
        </nav>
      </SheetContent>
    </Sheet>
  );
}
