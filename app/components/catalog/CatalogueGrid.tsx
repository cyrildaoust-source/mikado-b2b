import { catalogueTitle } from "../../domain/dimensions";
import { tidy } from "../../domain/typography";
import { forwardRef, type ComponentPropsWithoutRef } from "react";
import { cn } from "../../lib/utils";
import { useT } from "../../i18n/react";
import { Skeleton } from "../ui/skeleton";

export const CatalogueGrid = forwardRef<HTMLUListElement, ComponentPropsWithoutRef<"ul">>(
  function CatalogueGrid({ className, ...props }, ref) {
    return <ul ref={ref} {...props} className={cn("catalogue-grid", className)} />;
  },
);

export function CatalogueSkeleton({ count = 6 }: { count?: number }) {
  const { t } = useT();
  return (
    <>
      <span className="sr-only" role="status">{t("Chargement…")}</span>
      <CatalogueGrid aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <li key={i} className="min-w-0 gap-2">
            <Skeleton className="aspect-square w-full" />
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-3 w-2/3" />
          </li>
        ))}
      </CatalogueGrid>
    </>
  );
}

export function CatalogueTitle({ title }: { title: string }) {
  const { name, size } = catalogueTitle(title);
  return (
    <strong title={title}>
      {tidy(name)}
      {size && <small> {tidy(size.replace(/\s*×\s*/g, "×"))}</small>}
    </strong>
  );
}
