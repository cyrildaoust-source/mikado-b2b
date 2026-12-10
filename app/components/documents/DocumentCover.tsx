import type { QuoteState } from "../../domain/quote";
import type { Seller } from "../../domain/seller";
import { safeLogo, sellerLines } from "../../domain/seller";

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
  const logo = safeLogo(seller?.logo);
  const lines = sellerLines(seller);
  const client = [s.client, s.contact]
    .map((v) => (v || "").trim())
    .filter((v, i, all) => v && all.indexOf(v) === i)
    .join(" · ");
  const place = [s.shipping.zip, s.shipping.city].filter(Boolean).join(" ");
  const date = new Date(issuedAt || Date.now()).toLocaleDateString("fr-BE", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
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
            <img className="cover-logo" src={logo} alt={`Logo de ${seller?.name || ""}`} />
          ) : (
            <strong>{seller?.name || "Mikado Deco"}</strong>
          )}
        </div>
        <div className="cover-title">
          <p className="eyebrow">{title}</p>
          <h1>{s.project || "Projet"}</h1>
          {place && <p className="cover-place">{place}</p>}
        </div>
        <dl className="cover-meta">
          {client && (
            <div>
              <dt>Pour</dt>
              <dd>{client}</dd>
            </div>
          )}
          <div>
            <dt>Référence</dt>
            <dd>
              {number} · {versionLabel}
            </dd>
          </div>
          <div>
            <dt>Date</dt>
            <dd>{date}</dd>
          </div>
          {validity && s.validity && (
            <div>
              <dt>Valable jusqu’au</dt>
              <dd>{s.validity.split("-").reverse().join("/")}</dd>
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
