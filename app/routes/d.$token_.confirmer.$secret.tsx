import {
  Form,
  data,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type HeadersFunction,
  type LoaderFunctionArgs,
} from "react-router";
import {
  confirmAcceptance,
  peekConfirmation,
} from "../services/acceptance-confirm.server";
import { publicMessage } from "../services/errors.server";
import { useT } from "../i18n/react";
import { translate, type Lang } from "../i18n/core";

/**
 * Constat 23 : page ouverte depuis le message envoyé au client. L'ouvrir ne
 * confirme rien (les antivirus de messagerie suivent les liens) : l'accord
 * est enregistré par le bouton, puis le client revient sur la proposition.
 */
const PRIVATE = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
};

export const headers: HeadersFunction = () => PRIVATE;

export const meta = ({ data: d }: { data?: { docLang?: Lang } }) => [
  { title: translate(d?.docLang ?? "fr", "Confirmer votre accord") },
  { name: "robots", content: "noindex, nofollow" },
];

export async function loader({ params }: LoaderFunctionArgs) {
  const peek = await peekConfirmation(String(params.token), String(params.secret));
  return data(
    {
      ...peek,
      back: `/d/${String(params.token)}`,
      ...(peek.status === "ready" ? { docLang: peek.lang } : {}),
    },
    { status: peek.status === "ready" ? 200 : peek.status === "invalid" ? 404 : 410, headers: PRIVATE },
  );
}

export async function action({ request, params }: ActionFunctionArgs) {
  const origin = request.headers.get("origin");
  if (origin && origin !== "null" && new URL(origin).host !== new URL(request.url).host)
    return data({ error: "Origine refusée." }, { status: 403, headers: PRIVATE });
  try {
    await confirmAcceptance(String(params.token), String(params.secret), {
      ip:
        request.headers.get("x-real-ip") ||
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        "",
      agent: request.headers.get("user-agent") || "",
    });
  } catch (e) {
    return data(
      { error: publicMessage(e, "d.confirm") },
      { status: 400, headers: PRIVATE },
    );
  }
  return redirect(`/d/${String(params.token)}`, { headers: PRIVATE });
}

const CLOSED: Record<string, string> = {
  invalid: "Ce lien de confirmation n'est pas valable.",
  closed: "Cette proposition n'est plus ouverte : le lien a été remplacé, retiré ou a expiré.",
  used: "Ce lien de confirmation a déjà servi.",
  expired: "Ce lien de confirmation a expiré. Recommencez depuis la proposition : un nouveau lien vous sera envoyé.",
  changed: "La proposition a changé ou a déjà reçu une réponse depuis votre demande.",
};

export default function ConfirmAcceptance() {
  const d = useLoaderData<typeof loader>();
  const { t } = useT();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  if (d.status !== "ready")
    return (
      <main className="confirm-page">
        <h1>{t("Confirmation impossible")}</h1>
        <p>{t(CLOSED[d.status])}</p>
        {d.status !== "invalid" && (
          <p>
            <a href={d.back}>{t("Revenir à la proposition")}</a>
          </p>
        )}
      </main>
    );
  return (
    <main className="confirm-page">
      <h1>{t("Confirmer votre accord")}</h1>
      <p>
        {d.consumer
          ? t("Votre accord sera enregistré sur la proposition de {from}. Les articles fabriqués à votre demande ne peuvent plus être annulés ; pour les autres, le droit de rétractation de 14 jours s'applique.", { from: d.from })
          : t("Votre accord ferme sera enregistré sur la proposition de {from}. La commande ne peut ensuite être ni annulée ni modifiée.", { from: d.from })}
      </p>
      <dl>
        <dt>{t("Référence")}</dt>
        <dd>{d.number}</dd>
        <dt>{t("Accord au nom de")}</dt>
        <dd>{d.name}</dd>
        <dt>{t("Total")}</dt>
        <dd>
          <strong>{d.gross}</strong>
        </dd>
      </dl>
      <Form
        method="post"
        onSubmit={() => {
          // La proposition, rouverte juste après, dessine sa coche une fois.
          try {
            sessionStorage.setItem(`mikado-accord:${d.back}`, "1");
          } catch {}
        }}
      >
        {result?.error && (
          <p role="alert" className="error">
            {t(result.error)}
          </p>
        )}
        <button className="primary" disabled={busy} aria-busy={busy || undefined}>
          {busy ? t("Enregistrement…") : t("Confirmer mon accord")}
        </button>
      </Form>
      <p className="cp-note">
        {t("Vous n'êtes pas à l'origine de cette demande ? Fermez cette page : rien n'est engagé.")}
      </p>
    </main>
  );
}
