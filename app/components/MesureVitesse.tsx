import { SpeedInsights, computeRoute } from "@vercel/speed-insights/react";
import { useLocation, useParams } from "react-router";

/**
 * Vercel Speed Insights (Cyril, 14/12/2026) : la vitesse ressentie par les
 * vraies personnes (affichage, réaction aux clics), page par page, dans le
 * tableau de bord Vercel du projet. Les adresses y sont regroupées par
 * modèle (« /app/quotes/[id] ») : aucun numéro de devis ni lien client.
 * Seulement sur Vercel, où le script est servi.
 */
export function MesureVitesse() {
  const { pathname } = useLocation();
  const params = useParams();
  // SAFETY: un paramètre de route présent est une chaîne ; un paramètre absent reste undefined et n'est pas cherché dans le chemin.
  return <SpeedInsights route={computeRoute(pathname, params as Record<string, string>)} framework="react-router" />;
}
