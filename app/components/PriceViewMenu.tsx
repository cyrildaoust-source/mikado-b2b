import { useEffect, useRef, useState } from "react";
import { Button } from "./ui/button";
import { ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { useLocation, useRouteLoaderData, useSubmit } from "react-router";
import type { PriceView } from "../domain/pro";
import { useT } from "../i18n/react";
import { stickyBarBottom } from "../lib/barre";

type AppLoader = typeof import("../routes/app").loader;

export function PriceViewMenu({
  className = "",
  inQuote = false,
  returnTo,
}: {
  className?: string;
  /** Catalogue du devis : les lignes restent en prix public HTVA (constat 17). */
  inQuote?: boolean;
  returnTo?: () => string;
}) {
  const { t } = useT();
  const data = useRouteLoaderData<AppLoader>("routes/app");
  const { pathname, search, key } = useLocation();
  const submit = useSubmit();
  const menu = useRef<HTMLButtonElement>(null);
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [key]);
  useEffect(() => {
    const trigger = menu.current;
    if (!open || !trigger || !panel) return;
    const visible = new Set<Element>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      if (!visible.size) setOpen(false);
    }, { rootMargin: `-${stickyBarBottom()}px 0px 0px` });
    observer.observe(trigger);
    observer.observe(panel);
    const page = trigger.closest("main");
    // Seules les commandes sous la liste perdent leur cible tactile.
    const controls = page?.querySelectorAll<HTMLElement>(
      ".catalogue-shelves > :not([inert]), .catalogue-filters > :not([inert]), .product-values > :not([inert])",
    ) ?? [];
    const cover = () => {
      const box = panel.getBoundingClientRect();
      for (const control of controls) {
        const target = control.querySelector(':scope > [role="checkbox"]') ?? control;
        const rect = target.getBoundingClientRect();
        // Une bande de 24 px suffit pour atteindre une cible (WCAG 2.5.8).
        const visible = Math.max(box.left - rect.left, rect.right - box.right,
          box.top - rect.top, rect.bottom - box.bottom);
        control.inert = visible < 24 && rect.left < box.right && rect.right > box.left &&
          rect.top < box.bottom && rect.bottom > box.top;
      }
    };
    const frame = requestAnimationFrame(cover);
    window.addEventListener("resize", cover);
    window.addEventListener("scroll", cover, true);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", cover);
      window.removeEventListener("scroll", cover, true);
      controls.forEach((element) => { element.inert = false; });
    };
  }, [open, panel]);
  if (!data?.canQuote) return null;
  const pro = data.pro ?? null;
  const view = data.view ?? "htva";
  const current = !pro && view === "pro" ? "htva" : view;
  const choices: { value: PriceView; label: string; hint: string }[] = [
    { value: "htva", label: t("Prix public HTVA"), hint: t("Tarif boutique, hors TVA") },
    ...(pro
      ? [
          {
            value: "pro" as const,
            label: t("Votre prix pro HTVA"),
            hint:
              pro.discount === null
                ? t("Statut à confirmer par Mikado Pro")
                : t("{name} · {discount} % de remise", { name: pro.className ?? "", discount: pro.discount }),
          },
        ]
      : []),
    { value: "tvac", label: t("Prix public TVAC"), hint: t("TVA de 21 % comprise") },
  ];
  const chosen = choices.find((c) => c.value === current) ?? choices[0];
  return (
    <div className={`price-view ${className}`.trim()}>
      <div className="price-view-menu">
        <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
          <DropdownMenuTrigger asChild>
            <Button ref={menu} type="button" variant="ghost" className="shadow-none">
              <span className="sr-only">{t("Prix affichés")}</span>
              <span className="price-view-current">
                <span>{chosen.label}</span>
                {choices.map((choice) => (
                  <span key={choice.value} aria-hidden="true">{choice.label}</span>
                ))}
              </span>
              <ChevronDown aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            asChild
            onCloseAutoFocus={(event) => {
              // Pendant la fermeture, on peut déjà avoir défilé ou repris la saisie.
              const box = menu.current?.getBoundingClientRect();
              if (
                !box ||
                box.bottom <= stickyBarBottom() ||
                box.top >= window.innerHeight ||
                document.activeElement !== document.body
              )
                event.preventDefault();
            }}
          >
            <div ref={setPanel}>
              <DropdownMenuRadioGroup
                value={current}
                onValueChange={(view) =>
                  submit(
                    { view, next: returnTo?.() ?? pathname + search },
                    { method: "post", action: "/app/prix-pro", replace: true, preventScrollReset: true },
                  )
                }
              >
                {choices.map((choice) => (
                  <DropdownMenuRadioItem key={choice.value} value={choice.value}>
                    <span className="grid">
                      {choice.label}
                      <small className="text-muted-foreground">{choice.hint}</small>
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {inQuote && (
        <small className="price-view-note" aria-hidden={current === "htva"}>{t("Le devis reste en prix public HTVA.")}</small>
      )}
    </div>
  );
}
