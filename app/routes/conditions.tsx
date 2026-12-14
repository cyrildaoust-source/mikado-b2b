import { redirect } from "react-router";
import { Logo } from "../components/Logo";
import { SALES_TERMS_URL, TERMS_VERSION_LABEL } from "../domain/legal";
import { isStandalone } from "../services/mode.server";
import { isDemo } from "../services/context.server";
import { RETENTION_MONTHS } from "../domain/activity";
import { pageTitle } from "../domain/brand";

/**
 * Conditions d'utilisation de l'outil pro, page publique : elle s'ouvre depuis
 * l'invitation et la connexion, avant tout compte. Le suivi d'usage y est
 * annoncé (Cyril, 02/12/2026). Texte à faire relire avant la mise en ligne.
 */
export const meta = () => [
  { title: pageTitle("Conditions d'utilisation") },
  { name: "robots", content: "noindex, nofollow" },
];

export async function loader() {
  if (!isStandalone() && !isDemo()) throw redirect("/app");
  return null;
}

export default function Conditions() {
  return (
    <main className="auth-page terms-page">
      <article className="auth-card terms-card">
        <p className="auth-brand">
          <Logo />
        </p>
        <h1>Conditions d'utilisation</h1>
        <p className="muted">Outil pro de Mikado Deco · version du {TERMS_VERSION_LABEL}</p>

        <h2>L'outil</h2>
        <p>
          Mikado Deco met l'outil pro à la disposition des architectes et
          architectes d'intérieur avec qui elle travaille : catalogue, devis,
          mood boards et propositions en ligne pour leurs clients. L'accès est
          personnel et ne se partage pas. Il s'ouvre sur invitation de Mikado
          Deco ou après validation de votre inscription. Mikado Deco peut le
          retirer à tout moment ; vos devis sont alors conservés.
        </p>

        <h2>Suivi de l'utilisation</h2>
        <p>
          Pour améliorer l'outil et vous aider quand quelque chose bloque,
          Mikado Deco enregistre la façon dont vous l'utilisez :
        </p>
        <ul>
          <li>vos connexions, et les connexions refusées sur votre compte ;</li>
          <li>
            les pages que vous ouvrez, avec l'heure, et le temps passé dans
            l'outil (un signal par minute tant que l'onglet est affiché) ;
          </li>
          <li>le type d'appareil : ordinateur, tablette ou téléphone ;</li>
          <li>les pages d'erreur que vous rencontrez ;</li>
          <li>
            les étapes de vos devis : création, PDF, lien envoyé, ouverture par
            votre client, acceptation et contresignature.
          </li>
        </ul>
        <p>
          Ni votre adresse IP, ni ce que vous tapez dans une recherche ou un
          formulaire ne sont enregistrés pour ce suivi. Seule l'équipe Mikado
          Deco le consulte ; il n'est ni vendu, ni transmis, ni utilisé pour de
          la publicité. Il est effacé après {RETENTION_MONTHS} mois, et avec
          votre compte si celui-ci est supprimé. Base légale : l'intérêt
          légitime de Mikado Deco à faire fonctionner et à améliorer l'outil
          qu'elle vous fournit.
        </p>
        <p>
          Vous pouvez demander à consulter ces données, à les faire corriger ou
          effacer, ou vous opposer à ce suivi, en écrivant à{" "}
          <a href="mailto:shop@mikadodeco.be">shop@mikadodeco.be</a>. Vous
          pouvez aussi vous adresser à l'Autorité de protection des données
          (autoriteprotectiondonnees.be).
        </p>

        <h2>Les données de vos clients</h2>
        <p>
          Les coordonnées que vous saisissez pour vos clients servent à leurs
          devis et à leurs commandes. Vous les saisissez avec leur accord.
          Les ventes restent soumises aux{" "}
          <a href={SALES_TERMS_URL}>
            conditions générales de vente de Mikado Deco
          </a>
          .
        </p>
        <p>
          Vos clients restent les vôtres. Mikado Deco n'utilise leurs
          coordonnées que pour préparer, livrer et facturer leurs commandes.
          Elle ne les contacte pas pour leur vendre directement, ne leur propose
          pas de prix différents de ceux de votre devis et ne les inscrit à
          aucune lettre d'information. Si l'un d'eux vient au magasin ou écrit à
          Mikado Deco au sujet d'un projet que vous suivez, Mikado Deco vous en
          informe et le renvoie vers vous.
        </p>

        <h2>Contact</h2>
        <p>
          Mikado Deco, rue du Doyenné 75, 1180 Uccle ·{" "}
          <a href="mailto:shop@mikadodeco.be">shop@mikadodeco.be</a> ·{" "}
          <a href="/mentions-legales">Mentions légales</a>
        </p>
        <a className="button" href="/connexion">
          Aller à la connexion
        </a>
      </article>
    </main>
  );
}
