import { accessLines, DELIVERY_WISH_NOTE, type QuoteState } from "../../domain/quote";
import type { Seller } from "../../domain/seller";
import { safeLogo, sellerLines } from "../../domain/seller";
import {
  documentImage,
  plainText,
  supplierGroups,
  type DocumentOptions,
} from "../../domain/documents";
import { sized } from "../../domain/moodboard";
import { plural, type Lang } from "../../i18n/core";
import { tools } from "../../i18n/react";

/**
 * Fiche de commande fournisseur (A4 portrait) : les articles retenus, lots
 * dépliés, avec références, finitions, quantités et dimensions. Aucun prix,
 * aucune coordonnée du client final hors adresse de livraison.
 */
export function SupplierDocument({
  state: s,
  options: o,
  number,
  versionLabel,
  issuedAt,
  seller,
  lang = "fr",
}: {
  state: QuoteState;
  options: DocumentOptions;
  number: string;
  versionLabel: string;
  issuedAt?: string | Date | null;
  seller?: Seller | null;
  /** Langue du bureau qui commande : la fiche part chez son fournisseur, pas chez le client. */
  lang?: Lang;
}) {
  const { t, shortDate } = tools(lang);
  const count = (n: number, one: string, many: string) => t(plural(n, one, many), { n });
  const groups = supplierGroups(s, o.groupBy);
  const articles = groups.reduce((a, g) => a + g.rows.length, 0);
  const units = groups.reduce((a, g) => a + g.units, 0);
  const brands = new Set(groups.flatMap((g) => g.rows.map((r) => r.marque || "—"))).size;
  const access = accessLines(s.access, lang);
  const logo = safeLogo(seller?.logo);
  const lines = sellerLines(seller);
  const a = s.shipping;
  const delivery = a.address1.trim()
    ? [a.company, [a.firstName, a.lastName].filter(Boolean).join(" "), a.address1, a.address2, [a.zip, a.city].filter(Boolean).join(" ")]
        .filter(Boolean)
        .join("\n") + (s.phone ? `\n${t("Tél. {phone}", { phone: s.phone })}` : "")
    : t("Adresse à confirmer");
  const byBrand = o.groupBy === "brand";
  const images = o.images !== "none";
  let pos = 0;
  return (
    <article className="sheet">
      <header className="sheet-head">
        <div>
          {logo ? <img className="sheet-logo" src={logo} alt={t("Logo de {name}", { name: seller?.name || "" })} /> : <strong className="sheet-seller">{seller?.name || "Mikado Deco"}</strong>}
          <h1>{t("Fiche de commande fournisseur")}</h1>
          <p className="sheet-project">{s.project || t("Projet")}</p>
        </div>
        <dl>
          <div><dt>{lang === "fr" ? "Devis" : t("Devis commercial")}</dt><dd>{number}</dd></div>
          <div><dt>{t("Version")}</dt><dd>{versionLabel}</dd></div>
          <div><dt>{t("Date")}</dt><dd>{shortDate(issuedAt || new Date())}</dd></div>
        </dl>
      </header>
      <div className="sheet-info">
        <div>
          <h3>{t("Livraison")}</h3>
          <p className="preline">{delivery}</p>
        </div>
        <div>
          <h3>{t("Livraison souhaitée")}</h3>
          <p>{s.delivery ? t(s.delivery) : t("À convenir")}</p>
          <small>{t(DELIVERY_WISH_NOTE)}</small>
          {access.length > 0 && (
            <>
              <h3>{t("Accès")}</h3>
              <p>{access.join(" · ")}</p>
            </>
          )}
        </div>
        <div>
          <h3>{t("Contact")}</h3>
          <p>
            <strong>{seller?.name || "Mikado Deco"}</strong>
            <br />
            {lines.contact.join(" · ")}
          </p>
        </div>
      </div>
      <p className="sheet-count">
        {count(articles, "{n} article", "{n} articles")} ·{" "}
        {count(units, "{n} pièce à commander", "{n} pièces à commander")}
        {byBrand ? ` · ${count(brands, "{n} marque", "{n} marques")}` : ""}
      </p>
      {groups.map((g) => (
        <section className="sheet-group" key={g.title}>
          <h2>
            <span>{t(g.title)}</span>
            <small>
              {count(g.rows.length, "{n} article", "{n} articles")} · {count(g.units, "{n} pièce", "{n} pièces")}
            </small>
          </h2>
          <table>
            <thead>
              <tr>
                <th className="c-pos">{t("Pos.")}</th>
                {images && <th className="c-img" />}
                <th>{t("Article et configuration")}</th>
                <th className="c-ref">{t("Référence")}</th>
                <th className="c-where">{t(byBrand ? "Pièce" : "Marque")}</th>
                <th className="c-qty">{t("Qté")}</th>
                <th className="c-check">{t("Reçu")}</th>
              </tr>
            </thead>
            <tbody>
              {g.rows.map((r, i) => {
                pos += 1;
                const src = documentImage(r.image);
                const description = o.descriptions ? plainText(r.detail, 220) : "";
                // Dimensions déjà lues dans la désignation : pas deux fois.
                const dims = r.dimensions && !`${r.produit} ${r.finition}`.replace(/x/g, "×").includes(r.dimensions.replace(/x/g, "×")) ? r.dimensions : "";
                return (
                  <tr key={i}>
                    <td className="c-pos">{pos}</td>
                    {images && <td className="c-img">{src ? <img src={sized(src, 200)} alt="" /> : null}</td>}
                    <td>
                      <strong>{r.produit}</strong>
                      {r.finition && <span className="sheet-finish">{r.finition}</span>}
                      {(r.lot || r.option || dims) && (
                        <small>
                          {[r.lot && t("Élément du lot « {lot} »", { lot: r.lot }), r.option && t("Option"), dims].filter(Boolean).join(" · ")}
                        </small>
                      )}
                      {description && <small className="sheet-description">{description}</small>}
                    </td>
                    <td className="c-ref">{r.reference || "—"}</td>
                    <td className="c-where">{(byBrand ? r.piece : r.marque) || "—"}</td>
                    <td className="c-qty">{r.quantite}</td>
                    <td className="c-check"><span className="box" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ))}
      {!groups.length && <p className="sheet-empty">{t("Aucun produit retenu dans cette version du devis.")}</p>}
      <section className="sheet-notes">
        <h3>{t("Remarques et confirmation du fournisseur")}</h3>
        <div className="sheet-lines">
          <span />
          <span />
          <span />
        </div>
        <p>
          {t(
            "Document sans prix, établi d’après le devis {number} ({version}). Merci de confirmer les références, les finitions et le délai de livraison avant de lancer la commande.",
            { number, version: versionLabel.toLowerCase() },
          )}
        </p>
      </section>
    </article>
  );
}
