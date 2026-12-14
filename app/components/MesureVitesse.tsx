import { SpeedInsights, computeRoute } from "@vercel/speed-insights/react";
import { useLocation, useParams } from "react-router";

export function MesureVitesse() {
  const { pathname } = useLocation();
  const params = useParams();
  return <SpeedInsights route={computeRoute(pathname, params as Record<string, string>)} framework="react-router" />;
}
