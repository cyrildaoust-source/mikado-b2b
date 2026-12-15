import { SpeedInsights, computeRoute } from "@vercel/speed-insights/react";
import { useLocation, useParams } from "react-router";

export function MesureVitesse() {
  const { pathname } = useLocation();
  const params = useParams();
  // SAFETY: un paramètre de route présent est une chaîne ; un paramètre absent reste undefined et n'est pas cherché dans le chemin.
  return <SpeedInsights route={computeRoute(pathname, params as Record<string, string>)} framework="react-router" />;
}
