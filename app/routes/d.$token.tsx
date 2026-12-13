import {
  data,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type ClientActionFunctionArgs,
  type HeadersFunction,
  type LoaderFunctionArgs,
} from "react-router";
import { OrderAddressError } from "../domain/order-address";
import { ClientProposal } from "../components/ClientProposal";
import { keepFormOnNetworkError } from "../lib/offline";
import { resolveShare } from "../services/share.server";
import { countsAsOpening } from "../services/share-views.server";
import { decisionForShare } from "../services/decision.server";
import { confirmTarget, requestAcceptance } from "../services/acceptance-confirm.server";
import { useMemo } from "react";
import { ZodError } from "zod";
import { clientQuote, fromClientQuote } from "../domain/client-quote";
import { clientView } from "../domain/quote";
import { feedbackForShare, sendFeedback } from "../services/feedback.server";
import { shareDelivery } from "../services/lead-times.server";
import { publicMessage } from "../services/errors.server";
import { useT } from "../i18n/react";
import { translate, type Lang } from "../i18n/core";

/**
 * Proposition en ligne, ouverte par le lien secret que l'architecte envoie à
 * son client. Pas de compte : le jeton suffit. La page montre la révision figée
 * au nom du cabinet ; la décision du client viendra avec la page client.
 */
const PRIVATE = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
};

export const headers: HeadersFunction = () => PRIVATE;

// Aperçu du lien dans WhatsApp, Messages ou un e-mail (13/12/2026) : le
// vendeur et le numéro, jamais un prix ni le nom du client. Les robots
// d'aperçu ne comptent pas comme ouverture (constat 22).
export const meta = ({
  data: d,
}: {
  data?: {
    title?: string;
    status?: string;
    seller?: { name?: string | null } | null;
    docLang?: Lang;
  };
}) => {
  const lang = d?.docLang ?? "fr";
  const title =
    d?.status === "open" && d?.title
      ? d.title
      : translate(lang, d?.title || "Proposition indisponible");
  const from = d?.seller?.name || "Mikado Deco";
  const description =
    d?.status === "open"
      ? translate(lang, "Proposition de {from}, à consulter et accepter en ligne.", { from })
      : translate(lang, "Cette proposition n'est plus disponible.");
  return [
    { title },
    { name: "robots", content: "noindex, nofollow" },
    { name: "description", content: description },
    { property: "og:type", content: "website" },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
  ];
};

export async function loader({ request, params }: LoaderFunctionArgs) {
  // Constat 22 : aperçus de lien, préchargements et comptes connectés ne
  // comptent pas comme ouverture (share-views.server.ts).
  const share = await resolveShare(
    String(params.token),
    await countsAsOpening(request),
  );
  if (share.status !== "open")
    return data(
      {
        status: share.status,
        from: "seller" in share ? share.seller?.name || null : null,
        // Audit du 12/12 : un lien remplacé par une nouvelle révision le dit.
        replaced: "replaced" in share ? share.replaced : null,
        title:
          "replaced" in share && share.replaced
            ? "Proposition remplacée"
            : "Proposition indisponible",
      },
      { status: share.status === "unknown" ? 404 : 410, headers: PRIVATE },
    );
  // Décision, retours du client et délais : trois lectures indépendantes,
  // lancées ensemble pour que la proposition s'ouvre plus vite.
  const [decision, feedback, delivery] = await Promise.all([
    decisionForShare(share.shareId),
    feedbackForShare(share.shareId),
    // Livraison estimée : délai le plus long des produits retenus (11/12/2026).
    shareDelivery(JSON.stringify(share.state)),
  ]);
  return data(
    {
      status: "open" as const,
      // Langue choisie par le bureau pour son client (13/12/2026).
      docLang: share.state.language,
      title: `${share.number} · ${share.seller?.name || translate(share.state.language, "Proposition")}`,
      number: share.number,
      publishedNumber: share.publishedNumber,
      issuedAt: share.issuedAt?.toISOString() ?? null,
      expiresAt: share.expiresAt.toISOString(),
      seller: share.seller,
      // Liste blanche : jamais la révision interne complète. Remises masquées
      // par l'architecte : retirées ici, pas seulement dans le navigateur.
      quote: clientQuote(clientView(share.state)),
      pdfHref: `/d/${String(params.token)}/pdf`,
      decision,
      feedback,
      // Constat 23 : adresse masquée où partira le lien de confirmation.
      confirmTo: confirmTarget(share.state.email),
      delivery,
    },
    { headers: PRIVATE },
  );
}

/** Coupure réseau pendant l'envoi : la proposition et la saisie restent. */
export const clientAction = (args: ClientActionFunctionArgs) =>
  keepFormOnNetworkError<Awaited<ReturnType<typeof action>>>(args);

export async function action({ request, params }: ActionFunctionArgs) {
  // Acceptation envoyée depuis cette page seulement, pas depuis un autre site.
  const origin = request.headers.get("origin");
  if (origin && origin !== "null" && new URL(origin).host !== new URL(request.url).host)
    return data({ ok: false as const, error: "Origine refusée." }, { status: 403, headers: PRIVATE });
  const form = Object.fromEntries(await request.formData());
  if (form.intent === "feedback")
    try {
      await sendFeedback(String(params.token), form);
      return data({ ok: true as const, feedback: true }, { headers: PRIVATE });
    } catch (e) {
      const error =
        e instanceof ZodError
          ? e.issues[0]?.message || "Vérifiez le formulaire."
          : publicMessage(e, "d.feedback");
      return data(
        { ok: false as const, error, feedback: true },
        { status: 400, headers: PRIVATE },
      );
    }
  try {
    // Constat 23 : l'accord n'est enregistré qu'au clic sur le lien envoyé au client.
    const pending = await requestAcceptance(String(params.token), form, {
      ip:
        request.headers.get("x-real-ip") ||
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        "",
      agent: request.headers.get("user-agent") || "",
    });
    return data({ ok: true as const, pending }, { headers: PRIVATE });
  } catch (e) {
    // Adresse de livraison donnée avec l'accord : l'erreur va sous son champ.
    if (e instanceof OrderAddressError)
      return data(
        { ok: false as const, error: e.message, field: e.field },
        { status: 400, headers: PRIVATE },
      );
    const error =
      e instanceof ZodError
        ? e.issues[0]?.message || "Vérifiez le formulaire."
        : publicMessage(e, "d.accept");
    return data({ ok: false as const, error }, { status: 400, headers: PRIVATE });
  }
}

/** Réponse à l'envoi des remarques (et non à l'acceptation). */
const isFeedback = (r: object) =>
  "feedback" in r || ("intent" in r && r.intent === "feedback");

export default function SharedQuote() {
  const d = useLoaderData<typeof loader>();
  const { t } = useT();
  const result = useActionData<typeof clientAction>();
  const quote = d.status === "open" ? d.quote : null;
  const state = useMemo(() => (quote ? fromClientQuote(quote) : null), [quote]);
  if (d.status !== "open" && d.replaced)
    return (
      <main className="shared-closed">
        <div className="error-card">
          <h1>{t("Cette proposition a été remplacée")}</h1>
          <p>
            {d.replaced.current
              ? d.replaced.shown
                ? t("Une version plus récente (R{current}) a été préparée à la place de la R{shown} que montrait ce lien.", { current: d.replaced.current, shown: d.replaced.shown })
                : t("Une version plus récente (R{current}) a été préparée.", { current: d.replaced.current })
              : t("Un nouveau lien a été créé pour cette proposition.")}{" "}
            {t("Ce lien ne permet plus de l'accepter.")}{" "}
            {d.from
              ? t("{from} vous envoie le nouveau lien ; s'il ne vous est pas parvenu, demandez-le-lui.", { from: d.from })
              : t("Demandez le nouveau lien à la personne qui vous a envoyé celui-ci.")}
          </p>
        </div>
      </main>
    );
  if (d.status !== "open")
    return (
      <main className="shared-closed">
        <div className="error-card">
        <h1>{t("Proposition indisponible")}</h1>
        <p>
          {d.status === "expired"
            ? t("Ce lien a dépassé sa date de validité.")
            : d.status === "closed"
              ? t("Ce lien a été remplacé ou retiré.")
              : t("Ce lien n'existe pas ou n'est plus valable.")}{" "}
          {d.from
            ? t("Demandez un nouveau lien à {from}.", { from: d.from })
            : t("Demandez un nouveau lien à la personne qui vous l'a envoyé.")}
        </p>
        </div>
      </main>
    );
  return (
    <main className="shared-quote">
      <ClientProposal
        state={state!}
        seller={d.seller}
        number={d.number}
        publishedNumber={d.publishedNumber}
        issuedAt={d.issuedAt}
        expiresAt={d.expiresAt}
        pdfHref={d.pdfHref}
        decision={d.decision}
        missing={d.quote.missing}
        needsAddress={d.quote.needsAddress}
        errorField={
          result && !result.ok && "field" in result ? String(result.field) : undefined
        }
        feedback={d.feedback}
        confirmTo={d.confirmTo}
        estimate={d.delivery}
        pending={result && result.ok && "pending" in result ? result.pending : null}
        error={result && !result.ok && !isFeedback(result) ? result.error : undefined}
        feedbackError={result && !result.ok && isFeedback(result) ? result.error : undefined}
      />
    </main>
  );
}
