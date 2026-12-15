import type { QuoteState } from "../../domain/quote";
import { distinctNames } from "../../domain/person";
import type { Seller } from "../../domain/seller";
import { safeLogo, sellerLines } from "../../domain/seller";
import { tools } from "../../i18n/react";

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
  title: string;
  number: string;
  /** « Version R2 » ou « Brouillon ». */
  versionLabel: string;
  issuedAt?: string | Date | null;
  seller?: Seller | null;
  photos: string[];
  hero?: string;
  landscape: boolean;
  validity?: boolean;
}) {
  const { t, longDate, shortDate } = tools(s.language ?? "fr");
  const logo = safeLogo(seller?.logo);
  const lines = sellerLines(seller);
  const client = distinctNames([s.client, s.contact]).join(" · ");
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
