import { Clock3 } from "lucide-react";
import { isCataloguePrice } from "../../domain/pro";
import type { Line } from "../../domain/quote";
import { useT } from "../../i18n/react";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";

type Item = Pick<Line, "name" | "manualPreset">;

export function isManualLine(line: Omit<Line, "parts">) {
  return !line.variantId && !isCataloguePrice(line);
}

// Les lignes libres et les anciennes fiches n’ont pas toujours de modèle.
// La désignation ne sert ici qu’à choisir une illustration décorative.
function drawing({ name, manualPreset }: Item) {
  if (/\b(plafonds?|ceilings?)\b/i.test(name)) return (
    <>
      <path d="M3 4h26l-7 7H10Z" fill="currentColor" fillOpacity=".15" />
      <path d="M3 4v22l7-5V11m19-7v22l-7-5V11M10 21h5m5 0h2M13 8h6M16 8v6m-4 4 2-4h4l2 4z" />
    </>
  );

  if (/\b(cloisons?|arches?|partitions?|scheidingswand|scheidingswanden)\b/i.test(name)) return (
    <>
      <path d="M5 27V5h22v22h-6V15a5 5 0 0 0-10 0v12z" fill="currentColor" fillOpacity=".12" />
      <path d="M8 27V15a8 8 0 0 1 16 0v12M3 27h9m8 0h9" />
    </>
  );

  if (/\b(radiateurs?|radiators?|radiatoren|chauffage|verwarming)\b/i.test(name)) return (
    <>
      <path d="M5 12V8q0-2 2-2h1q2 0 2 2v16q0 2-2 2H7q-2 0-2-2zm5-1h1m0 11h-1M16 11h1m-1 11h1m5-11h1m-1 11h1M5 10H2V7M23 27v2M9 27v2M27 21h2v5" />
      <rect x="10.5" y="6" width="5" height="20" rx="2" />
      <rect x="16" y="6" width="5" height="20" rx="2" />
      <rect x="21.5" y="6" width="5" height="20" rx="2" />
    </>
  );

  if (/\b(tapis|rugs?|carpets?|tapijt|tapijten|vloerkleed)\b/i.test(name)) return (
    <>
      <path d="M6 5h20v22H6z" fill="currentColor" fillOpacity=".12" />
      <path d="M9 8h14v16H9zm7 3 4 5-4 5-4-5zM8 3v2m4-2v2m4-2v2m4-2v2m4-2v2M8 27v2m4-2v2m4-2v2m4-2v2m4-2v2" />
    </>
  );

  if (manualPreset === "paint" || manualPreset === "paintOnly" ||
      /\b(peintures?|paint|painting|verf|schilderwerk)\b/i.test(name)) return (
    <>
      <rect x="4" y="5" width="18" height="8" rx="2" fill="currentColor" fillOpacity=".12" />
      <path d="M8 5v8M22 9h4v8l-11 3v3" />
      <rect x="13" y="22" width="4" height="7" rx="1" />
      <path d="M4 17v9h5M4 20h5" />
    </>
  );

  return <path d="M7 4h12l6 6v18H7zM19 4v7h6m-14 5h10m-10 5h7" />;
}

export function ManualIcon({ line }: { line: Item }) {
  return (
    <span className="manual-icon" aria-hidden="true">
      <svg viewBox="0 0 32 32" stroke="currentColor" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {drawing(line)}
      </svg>
    </span>
  );
}

export function PendingQuoteBadge({ name, onEdit }: { name: string; onEdit?: () => void }) {
  const { t } = useT();

  return (
    <Badge asChild data-tone="info" className="pending-quote">
      <Button variant="secondary" type="button" disabled={!onEdit} onClick={onEdit} title={t("Modifier le produit hors catalogue")}>
        <Clock3 aria-hidden="true" />
        {t("Devis en attente")}<span className="sr-only"> · {name}</span>
      </Button>
    </Badge>
  );
}
