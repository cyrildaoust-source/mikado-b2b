import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { useRouteLoaderData } from "react-router";
import { ChevronDown } from "lucide-react";
import { Button } from "../ui/button";
import type { PriceView } from "../../domain/pro";
import { useT } from "../../i18n/react";

type AppLoader = typeof import("../../routes/app").loader;

export function usePriceChoices() {
  const { t } = useT();
  const data = useRouteLoaderData<AppLoader>("routes/app");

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

  return { current, choices };
}

export function PriceViewContainer({ className = "", children, note }: {
  className?: string;
  children: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className={`price-view ${className}`.trim()}>
      <div className="price-view-menu">{children}</div>
      {note}
    </div>
  );
}

type Props = ComponentPropsWithoutRef<typeof Button> & {
  prices: NonNullable<ReturnType<typeof usePriceChoices>>;
  inQuote?: boolean;
};

export const PriceViewButton = forwardRef<HTMLButtonElement, Props>(function PriceViewButton(
  { prices: { current, choices }, inQuote, ...props }, ref,
) {
  const { t } = useT();
  const chosen = choices.find((c) => c.value === current) ?? choices[0];

  return (
    <Button
      ref={ref}
      {...props}
      type="button"
      variant="ghost"
      className="shadow-none aria-busy:relative aria-busy:before:absolute aria-busy:before:right-3 aria-busy:before:mr-0 aria-busy:[&>svg]:invisible"
    >
      <span className="sr-only">{t("Prix affichés")}</span>
      {inQuote && (
        <span className="price-view-short" aria-hidden="true">
          <span aria-hidden={current === "pro"}>{t("Prix public")}</span>
          <span aria-hidden={current !== "pro"}>{t("Prix pro")}</span>
        </span>
      )}
      <span className={inQuote ? "price-view-current sr-only" : "price-view-current"}>
        <span>{chosen.label}</span>
        {choices.map((choice) => (
          <span key={choice.value} aria-hidden="true">{choice.label}</span>
        ))}
      </span>
      <ChevronDown aria-hidden="true" />
    </Button>
  );
});
