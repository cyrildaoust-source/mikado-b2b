import { ChevronDownIcon } from "lucide-react";
import { useLocation, useRouteLoaderData, useSubmit } from "react-router";
import type { PriceView, ProPricing } from "../domain/pro";
import { useT } from "../i18n/react";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

type AppData =
  | {
      pro?: ProPricing | null;
      view?: PriceView;
      canQuote?: boolean;
      embedded?: boolean;
      presentation?: boolean;
    }
  | undefined;

/**
 * Prix affichés : HTVA, pro (statut de l'architecte) ou TVAC. Un réglage de
 * l'appareil, sans effet sur les devis ni les PDF. Un menu déroulant posé là
 * où les prix se lisent (catalogue, fiche, sélection, catalogue du devis) :
 * il quitte le menu du compte, où il n'avait pas sa place (Cyril, 07/12/2026).
 * Pas de formulaire : le menu se pose aussi à l'intérieur d'un formulaire
 * (fiche produit), et un formulaire dans un autre n'est pas permis.
 * DropdownMenu de l'outil, choix en radio, navigable aux flèches (relecture 7,
 * défaut 2).
 */
export function PriceViewMenu({ className = "" }: { className?: string }) {
  const { t } = useT();
  const data = useRouteLoaderData("routes/app") as AppData;
  const { pathname, search } = useLocation();
  const submit = useSubmit();
  if (!data || data.embedded || data.presentation || !data.canQuote) return null;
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
  const send = (fields: Record<string, string>, action: string) => {
    submit(
      { ...fields, next: pathname + search },
      { method: "post", action, preventScrollReset: true },
    );
  };
  return (
    <div className={`price-view ${className}`.trim()}>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" className="price-view-trigger h-auto min-h-9 max-w-full whitespace-normal text-left">
            <span className="price-view-kicker">{t("Prix affichés")}</span>
            <span className="price-view-current">{chosen.label}</span>
            <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
            {t("Prix affichés")}
          </DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={current}
            onValueChange={(v) => send({ view: v }, "/app/prix-pro")}
          >
            {choices.map((c) => (
              <DropdownMenuRadioItem key={c.value} value={c.value} className="items-start">
                <span className="grid gap-0.5">
                  <span className="font-medium">{c.label}</span>
                  <span className="text-xs text-muted-foreground">{c.hint}</span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
