import { useId, useState, type ReactNode } from "react";
import { FRANCHISE_NOTICE } from "../../domain/quote";
import { useT } from "../../i18n/react";
import { Button } from "../ui/button";
import type { ManualPreset } from "./manual-presets";

function WorkHint({ preset }: { preset: ManualPreset }) {
  const { t } = useT();

  switch (preset) {
    case "paintOnly":
      return t("La peinture vendue seule relève en principe du taux de 21 %.");
    case "paint":
    case "wallpaper":
    case "installation":
      return t("La peinture des murs et le tapissage peuvent bénéficier de 6 %. Les fournitures facturées par le même entrepreneur avec la pose peuvent suivre ce taux.");
    case "plumbing":
      return t("Certains travaux de plomberie, comme la pose d’un lavabo raccordé, peuvent bénéficier de 6 %.");
    case "joinery":
      return t("Vérifiez si la menuiserie fait partie du bâtiment. Une armoire fixe de salle de bains peut être admissible, un meuble amovible reste en principe à 21 %.");
    case "upholstery":
    case "curtains":
      return t("Le sur-mesure seul ne donne pas droit à 6 %. Les rideaux intérieurs amovibles et la réfection de sièges restent en principe à 21 %.");
    default:
      return t("Le sur-mesure seul ne donne pas droit à 6 %. Les honoraires d’étude et de contrôle de l’architecte restent en principe à 21 %.");
  }
}

// Aide privée. Le modèle ne détermine ni le régime du client ni le taux de la ligne.
export function ManualVat({ rate, preset, franchise, summary, children }: {
  rate: number;
  preset: ManualPreset;
  franchise: boolean;
  summary: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const id = useId();
  const canCheck = !franchise && rate === 21;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        {summary}
        {canCheck ? (
          <Button type="button" size="sm" variant="link" className="h-auto px-0 py-1"
            aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
            {t("TVA {rate} %", { rate })} · {open ? t("Fermer") : t("Vérifier le taux")}
          </Button>
        ) : <span className="champ-aide">{franchise ? t(FRANCHISE_NOTICE) : t("TVA {rate} %", { rate })}</span>}
        {children}
      </div>
      {canCheck && (
        <div id={id} hidden={!open} className={open ? "grid min-w-0 gap-2 rounded-md bg-muted p-3 text-sm wrap-anywhere" : "hidden"}>
          <strong>{t("Belgique · Rénovation d’un logement privé")}</strong>
          <span><WorkHint preset={preset} /></span>
          <span>{t("Pour envisager 6 %, vérifiez notamment ces trois conditions.")}</span>
          <ul className="grid list-disc gap-1 pl-5">
            <li>{t("Au moins dix ans entre l’année de première occupation et celle de la première facture, acompte compris.")}</li>
            <li>{t("Plus de 50 % d’usage privé après travaux et travaux concernant au moins en partie le logement privé.")}</li>
            <li>{t("Travaux fournis et facturés au consommateur final qui utilise le logement.")}</li>
          </ul>
          <span>{t("En sous-traitance, vérifiez séparément si l’autoliquidation s’applique entre professionnels.")}</span>
          <strong>{t("Cette ligne reste à 21 %. Si un autre régime est possible, faites valider la facturation avant d’envoyer le devis.")}</strong>
          <a className="text-primary underline" href="https://fin.belgium.be/fr/particuliers/habitation/construire-renover/renover/renover-taux-de-tva" target="_blank" rel="noopener noreferrer">
            {t("Consulter les conditions du SPF Finances")}
          </a>
        </div>
      )}
    </>
  );
}
