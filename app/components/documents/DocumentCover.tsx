import type { QuoteState } from "../../domain/quote";
import type { Seller } from "../../domain/seller";
import { safeLogo, sellerLines } from "../../domain/seller";
import { tools } from "../../i18n/react";

/**
 * Page de couverture d'une présentation PDF, rendue à part et sans marges : la
 * photo va jusqu'au bord. Portrait (devis commercial) ou paysage (inspiration).
 */
export function DocumentCover({
  state: s,
  title,
  number,
  versionLabel,
  issuedAt,
  seller,
  photos,
  hero,
  landscape,
  validity = false,
}: {
  state: QuoteState;
  /** Nom du document : « Présentation inspiration », « Devis commercial ». */
  title: string;
  number: string;
  /** « Révision 2 » ou « Version de travail ». */
  versionLabel: string;
  issuedAt?: string | Date | null;
  seller?: Seller | null;
  photos: string[];
  /** Première planche du mood board : la photo de couverture de la présentation. */
  hero?: string;
  landscape: boolean;
  /** Date de validité de l'offre, pour le devis commercial. */
  validity?: boolean;
}) {
  // La présentation se lit dans la langue du client du devis (13/12/2026).
  const { t, longDate, shortDate } = tools(s.language ?? "fr");
  const logo = safeLogo(seller?.logo);
  const lines = sellerLines(seller);
  const client = [s.client, s.contact]
    .map((v) => (v || "").trim())
    .filter((v, i, all) => v && all.indexOf(v) === i)
    .join(" · ");
  const place = [s.shipping.zip, s.shipping.city].filter(Boolean).join(" ");
  const date = longDate(issuedAt || new Date());
  return (
    <section className={`cover ${landscape ? "cover-landscape" : "cover-portrait"}`}>
      <div className={`cover-photos cover-photos-${hero ? "hero" : Math.min(photos.length, 3)}`}>
        {hero ? (
          <img src={hero} alt="" />
        ) : photos.length ? (
          photos.slice(0, 3).map((src, i) => <img key={i} src={src} alt="" />)
        ) : (
          <div className="cover-blank" />
        )}
      </div>
      <div className="cover-text">
        <div className="cover-brand">
          {logo ? (
            <img className="cover-logo" src={logo} alt={t("Logo de {name}", { name: seller?.name || "" })} />
          ) : (
            <strong>{seller?.name || "Mikado Deco"}</strong>
          )}
        </div>
        <div className="cover-title">
          <h1>{s.project || t("Projet")}</h1>
          <p className="cover-place">{title}</p>
          {place && <p className="cover-place">{place}</p>}
        </div>
        <dl className="cover-meta">
          {client && (
            <div>
              <dt>{t("Pour")}</dt>
              <dd>{client}</dd>
            </div>
          )}
          <div>
            <dt>{t("Référence")}</dt>
            <dd>
              {number} · {versionLabel}
            </dd>
          </div>
          <div>
            <dt>{t("Date")}</dt>
            <dd>{date}</dd>
          </div>
          {validity && s.validity && (
            <div>
              <dt>{t("Valable jusqu’au")}</dt>
              <dd>{shortDate(`${s.validity}T12:00:00`)}</dd>
            </div>
          )}
        </dl>
        <footer className="cover-seller">
          <strong>{seller?.name || "Mikado Deco"}</strong>
          <span>{[lines.address.replace(/\s*\n\s*/g, ", "), ...lines.contact].filter(Boolean).join(" · ")}</span>
        </footer>
      </div>
    </section>
  );
}
