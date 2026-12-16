import { replace, type LoaderFunctionArgs } from "react-router";

/** Anciens favoris et liens envoyés avant le regroupement des échantillons. */
export function loader({ request }: LoaderFunctionArgs) {
  const params = new URL(request.url).searchParams;
  params.set("onglet", "selection");
  return replace("/app/echantillons?" + params);
}
