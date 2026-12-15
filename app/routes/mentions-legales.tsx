import { useLoaderData } from "react-router";
import { Logo } from "../components/Logo";
import { pageTitle, APP_NAME } from "../domain/brand";
import { SALES_TERMS_URL } from "../domain/legal";
import { companyIdentity } from "../services/company.server";

/**
 * Mentions légales, page publique sans session (audit, constat 02) : qui
 * édite l'outil et fournit les commandes, comment le joindre.
 */
export const meta = () => [
  { title: pageTitle("Mentions légales") },
  { name: "robots", content: "noindex, nofollow" },
];

export const loader = () => companyIdentity();

export default function Mentions() {
  const c = useLoaderData<typeof loader>();
  return (
    <main className="auth-page terms-page">
      <article className="auth-card terms-card">
        <p className="auth-brand">
          <Logo />
        </p>
        <h1>Mentions légales</h1>

        <h2>Éditeur et fournisseur</h2>
        <p>
          {APP_NAME} est édité par {c.legalName}, sous l'enseigne {c.tradeName}.
          <br />
          Siège : {c.address}
          <br />
          Numéro d'entreprise (BCE) : {c.companyNumber}
          {c.vat && (
            <>
              <br />
              TVA : {c.vat}
            </>
          )}
        </p>
        <p>
          C'est {c.legalName} qui vous facture les commandes passées au prix
          pro et qui vous livre.
        </p>

        <h2>Contact</h2>
        <p>
          <a href={`mailto:${c.email}`}>{c.email}</a>
          {c.phone && (
            <>
              <br />
              <a href={`tel:${c.phone.replace(/\s/g, "")}`}>{c.phone}</a>
            </>
          )}
        </p>

        <h2>Hébergement</h2>
        <p>{c.host}</p>

        <h2>Textes applicables</h2>
        <p>
          <a href="/conditions">Conditions d'utilisation de l'outil</a>
          <br />
          <a href={SALES_TERMS_URL} target="_blank" rel="noreferrer">
            Conditions générales de vente
          </a>
        </p>
      </article>
    </main>
  );
}
