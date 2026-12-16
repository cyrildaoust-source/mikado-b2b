import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "../i18n/react";
import { Button } from "./ui/button";
import { Kbd } from "./ui/kbd";

const loadDialog = () => import("./PaletteDialog");
const PaletteDialog = lazy(loadDialog);

export type PalettePage = { label: string; to: string; words?: string };

export type Sources = {
  pages: PalettePage[];
  quote?: string | null;
  canQuote: boolean;
};

export function useCommandPalette({
  enabled,
  quote,
  mobile,
  pages,
  canQuote,
  collapsed,
  icon,
}: Sources & { enabled: boolean; mobile: boolean; collapsed: boolean; icon: ReactNode }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [mac, setMac] = useState(true);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    setMac(/mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent));
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.isComposing)
        return;
      e.preventDefault();

      if (e.repeat) return;

      if (!open && document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
      setOpen(!open);
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [open, enabled]);
  const shortcut = mac ? "⌘K" : "Ctrl K";
  const label = `${t("Rechercher")} (${shortcut})`;

  return {
    trigger: (
      <Button
        type="button"
        variant="ghost"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(event) => {
          opener.current = event.currentTarget;
          setOpen(true);
        }}
        className={mobile ? "nav-search justify-start bg-muted text-muted-foreground" : "nav-search"}
        title={label}
        onFocus={() => void loadDialog()}
        onPointerEnter={() => void loadDialog()}
        aria-label={mobile || collapsed ? t("Rechercher") : `${t("Rechercher")} ${shortcut}`}
        aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}
      >
        {icon}
        {!collapsed && (
          <>
            <span className="nav-label">{t("Rechercher")}</span>{" "}
            {!mobile && <Kbd className="nav-search-key min-w-(--taille-44)" aria-hidden="true">{shortcut}</Kbd>}
          </>
        )}
      </Button>
    ),
    dialog: open && (
      <Suspense fallback={<span className="sr-only" role="status">{t("Chargement…")}</span>}>
        <PaletteDialog quote={quote} pages={pages} canQuote={canQuote} shortcut={shortcut} close={() => setOpen(false)} opener={opener} />
      </Suspense>
    ),
  };
}
