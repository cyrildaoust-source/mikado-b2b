import {
  Form,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { ZodError } from "zod";
import { isStandalone } from "../services/mode.server";
import { isDemo } from "../services/context.server";
import { assertSameOrigin, clientIp } from "../services/auth.server";
import {
  createReferralRequest,
  findReferrer,
  ReferralRefused,
} from "../services/referral.server";
import { firstName } from "../domain/dashboard";
import { listClasses } from "../services/classes.server";
import { pageTitle, APP_NAME } from "../domain/brand";

// Page publique du lien de parrainage : un cabinet invité par une architecte
// demande son accès. Mikado Deco crée l'accès ensuite, à la main.

export const meta = () => [
  { title: pageTitle("Invitation") },
  { name: "robots", content: "noindex, nofollow" },
];

function guard() {
  if (!isStandalone() && !isDemo()) throw redirect("/app");
}

export async function loader({ params }: LoaderFunctionArgs) {
  guard();
  const referrer = await findReferrer(String(params.code));
  if (!referrer) return { valid: false as const };
  // Remises de la grille en vigueur : celle de départ et la plus haute.
  const classes = await listClasses();
  const rates = classes.map((c) => c.discount);
  const start = classes.filter((c) => c.threshold === 0).map((c) => c.discount);
  return {
    valid: true as const,
    name: referrer.name,
    first: firstName(referrer.name) || referrer.name,
    firm: referrer.firm,
    discount: rates.length
      ? {
          from: start.length ? Math.max(...start) : null,
          max: Math.max(...rates),
        }
      : null,
  };
}

export async function action({ request, params }: ActionFunctionArgs) {
  guard();
  assertSameOrigin(request);
  const referrer = await findReferrer(String(params.code));
  if (!referrer) return { error: "Ce lien n'est plus valable." };
  const form = Object.fromEntries(await request.formData());
  // Champ piège : invisible pour une personne, rempli par un robot.
  if (form.website) return { done: "pending" as const };
  try {
    const { outcome } = await createReferralRequest(
      referrer,
      form,
      clientIp(request),
    );
    return {
      done: outcome === "opened" ? ("opened" as const) : ("pending" as const),
    };
  } catch (e) {
    if (e instanceof ZodError)
      return { error: e.issues[0]?.message || "Vérifiez le formulaire." };
    if (e instanceof ReferralRefused) return { error: e.message };
    throw e;
  }
}

const pct = (n: number) => `${String(n).replace(".", ",")} %`;
function perks(discount: { from: number | null; max: number } | null) {
  const price = !discount
    ? "Une remise sur le prix public, qui grandit avec votre volume."
    : discount.from !== null && discount.from < discount.max
      ? `${pct(discount.from)} de remise dès le premier jour, jusqu'à ${pct(discount.max)} quand votre volume grandit. Vos prix pro s'affichent partout dans l'outil.`
      : `Jusqu'à ${pct(discount.max)} de remise sur le prix public, affichée partout dans l'outil.`;
  return [
    {
      title: "Nos marques, sous la main",
      text: "Plus de 50 marques de mobilier, luminaires et objets, avec les photos, les finitions et les modèles 3D.",
    },
    { title: "Vos prix pro", text: price },
    {
      title: "Des devis à votre nom",
      text: "Votre client reçoit une proposition au nom de votre cabinet, la consulte en ligne et l'accepte en un clic. Notre nom n'y apparaît pas.",
    },
  ];
}

const STEPS = [
  "Vous remplissez le formulaire, avec le numéro de TVA de votre cabinet.",
  "Nous le vérifions dans le registre européen, en quelques secondes.",
  "Votre lien arrive par e-mail : vous choisissez votre mot de passe, et c'est parti.",
];

export default function ReferralLanding() {
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  if (!data.valid)
    return (
      <main className="auth-page">
        <div className="auth-card">
          <p className="auth-brand">{APP_NAME}</p>
          <h1>Lien expiré</h1>
          <p className="muted">
            Ce lien d'invitation n'est plus valable. Demandez-en un nouveau à la
            personne qui vous l'a envoyé, ou écrivez à Mikado Deco.
          </p>
        </div>
      </main>
    );
  // « Atelier Lune » invite : pas de prénom à extraire d'un nom de cabinet.
  const host = data.firm && data.firm === data.name ? data.name : data.first;
  return (
    <main className="ref-landing">
      <div className="ref-landing-inner">
        <section className="ref-landing-intro">
          <p className="auth-brand">{APP_NAME}</p>
          <p className="ref-landing-from">
            <span className="ref-avatar" aria-hidden="true">
              {host.slice(0, 1).toUpperCase()}
            </span>
            {host} vous invite
            {data.firm && data.firm !== data.name ? ` · ${data.firm}` : ""}
          </p>
          <h1>Bienvenue chez {APP_NAME}</h1>
          <p className="ref-landing-lead">
            {host} travaille déjà avec nous et pense que ça vous plaira.{" "}
            {APP_NAME}, c'est notre boutique d'Uccle version atelier : vous
            choisissez, vous chiffrez au prix pro, vous envoyez un devis à votre
            nom. La commande et la livraison, c'est pour nous.
          </p>
          <ul className="ref-perks">
            {perks(data.discount).map((p) => (
              <li key={p.title}>
                <strong>{p.title}</strong>
                <span>{p.text}</span>
              </li>
            ))}
          </ul>
          <div className="ref-landing-steps">
            <h2>Comment ça se passe</h2>
            <ol>
              {STEPS.map((t, i) => (
                <li key={i}>
                  <span className="ref-step-n">{i + 1}</span>
                  <span>{t}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>
        <section className="ref-landing-card" aria-labelledby="ref-form-title">
          {result && "done" in result ? (
            <div className="ref-done" role="status">
              <span className="ref-done-mark" aria-hidden="true">
                ✓
              </span>
              {result.done === "opened" ? (
                <>
                  <h2 id="ref-form-title">Votre accès est ouvert !</h2>
                  <p>
                    Le lien pour choisir votre mot de passe vient de partir par
                    e-mail. Pensez à regarder dans les indésirables. À tout de
                    suite sur {APP_NAME}.
                  </p>
                </>
              ) : (
                <>
                  <h2 id="ref-form-title">Merci, c'est bien reçu !</h2>
                  <p>
                    Nous regardons votre demande et revenons vers vous par
                    e-mail avec votre lien d'accès. À très vite sur {APP_NAME}.
                  </p>
                </>
              )}
            </div>
          ) : (
            <Form method="post" className="ref-form">
              <h2 id="ref-form-title">Demander mon accès</h2>
              <p className="muted">
                C'est gratuit et sans engagement. Comptez une minute.
              </p>
              <div className="name-pair">
                <label>
                  Prénom
                  <input
                    name="firstName"
                    autoComplete="given-name"
                    required
                    maxLength={70}
                  />
                </label>
                <label>
                  Nom
                  <input
                    name="lastName"
                    autoComplete="family-name"
                    required
                    maxLength={70}
                  />
                </label>
              </div>
              <label>
                Cabinet
                <input
                  name="firm"
                  autoComplete="organization"
                  required
                  maxLength={150}
                />
              </label>
              <label>
                Numéro de TVA
                <input
                  name="vat"
                  required
                  maxLength={30}
                  placeholder="BE0123456749"
                  aria-describedby="ref-vat-hint"
                />
                <span className="field-hint muted" id="ref-vat-hint">
                  Il ouvre votre accès tout de suite, et vos devis porteront ce
                  numéro.
                </span>
              </label>
              <label>
                E-mail pro
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={250}
                />
              </label>
              <label>
                Téléphone <span className="muted">(facultatif)</span>
                <input
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  maxLength={40}
                />
              </label>
              <label>
                Parlez-nous de vos projets{" "}
                <span className="muted">(facultatif)</span>
                <textarea
                  name="message"
                  rows={3}
                  maxLength={1000}
                  placeholder="Appartements, maisons, bureaux, hôtels…"
                />
              </label>
              <label className="ref-trap" aria-hidden="true">
                Site web
                <input name="website" tabIndex={-1} autoComplete="off" />
              </label>
              {result && "error" in result && (
                <p role="alert" className="error">
                  {result.error}
                </p>
              )}
              <button className="primary" disabled={busy}>
                {busy ? "Envoi…" : "Envoyer ma demande"}
              </button>
            </Form>
          )}
        </section>
      </div>
    </main>
  );
}
