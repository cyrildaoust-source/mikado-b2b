import { Fragment } from "react";
import {
  quoteSections,
  clientView,
  lineTotal,
  costBreakdown,
  fiscalTotals,
  FRANCHISE_NOTICE,
  franchiseView,
  inClientLanguage,
  type QuoteState,
  type Line,
  DELIVERY_WISH_NOTE,
  accessLines,
} from "../domain/quote";
import { billingMilestones } from "../domain/billing";
import { LegacyQuoteDocument } from "./LegacyQuoteDocument";
import type { Calculation } from "../services/shopify-api.server";
export { safeImage } from "./LegacyQuoteDocument";
import { safeImage } from "./LegacyQuoteDocument";
import { sized } from "./catalog/image";
import { SALES_TERMS_NOTICE, SALES_TERMS_URL } from "../domain/legal";
import type { Seller } from "../domain/seller";
import { tools } from "../i18n/react";
import type { BillingMilestone } from "../domain/billing";
import { sellerLines, safeLogo, sellerVatLabel } from "../domain/seller";
import {
  DOCUMENT_MODELS,
  plainText,
  showsSubtotals,
  type DocumentOptions,
} from "../domain/documents";
export function QuoteDocument({
  state: raw,
  number,
  version,
  demo = false,
  issuedAt,
  seller,
  logoSrc,
  layout = DOCUMENT_MODELS.commercial.defaults,
}: {
  /** Réglages du devis commercial (présentations PDF) ; par défaut, le PDF figé. */
  layout?: DocumentOptions;
  seller?: Seller;
  /** Adresse du logo quand il n'est pas lu dans la révision (page en ligne). */
  logoSrc?: string;
  state: QuoteState;
  number: string;
  version: number;
  demo?: boolean;
  issuedAt?: string | Date | null;
  calculation?: Calculation | null;
}) {
  // Le devis se lit dans la langue de son client (13/12/2026), à l'écran
  // comme dans le PDF.
  const { t, money, shortDate, lang } = tools(raw.language ?? "fr");
  const signedMoney = (c: number) => (c > 0 ? "+" : "") + money(c);
  const milestone = (m: BillingMilestone) =>
    m.kind === "deposit"
      ? m.percent === 100
        ? t("Paiement intégral à la commande")
        : t("Acompte à la commande · {p} %", { p: m.percent })
      : m.kind === "balance"
        ? t("Solde avant livraison · {p} %", { p: m.percent })
        : m.kind === "before_delivery"
          ? t("Avant livraison · 50 %")
          : t("Après livraison · 20 %");
  const s = raw.schemaVersion === 1 ? raw : inClientLanguage(franchiseView(clientView(raw))),
    linePrices = layout.prices === "lines",
    showDiscount = !s.hideDiscounts && linePrices,
    // Prix par produit : prix unitaire, remise, montant. Total par pièce : une
    // colonne de montant pour les sous-totaux. Total seul : aucune colonne de prix.
    cols = linePrices ? (showDiscount ? 6 : 5) : layout.prices === "rooms" ? 4 : 3,
    subtotals = showsSubtotals(layout),
    roomAmounts = layout.prices !== "total",
    showAll = layout.alternatives;
  if (s.schemaVersion === 1)
    return (
      <LegacyQuoteDocument
        state={s}
        number={number}
        version={version}
        demo={demo}
      />
    );
  const f = fiscalTotals(s),
    // Keep the PDF aligned with the editor and the Odoo milestone plan. Shopify
    // can redistribute a few cents between net and tax when a tax-inclusive
    // variant price is rounded per unit, even though the TVAC total is equal.
    gross = f.gross,
    tax = f.tax,
    net = f.net,
    breakdown = costBreakdown(s),
    access = accessLines(s.access, lang),
    roundingAdjustment = net - breakdown.total,
    taxLines = f.taxLines,
    schedule = f.complete ? billingMilestones(s) : [];
  // « Belgique » plutôt que « BE » ; le code reste si le nom est inconnu.
  const countryName = (code: string) => {
    try {
      return (
        new Intl.DisplayNames([lang], { type: "region" }).of(code) || code
      );
    } catch {
      return code;
    }
  };
  const addr = (a: QuoteState["shipping"]) =>
    [
      a.company,
      [a.firstName, a.lastName].filter(Boolean).join(" "),
      a.address1,
      a.address2,
      [a.zip, a.city].filter(Boolean).join(" "),
      countryName(a.countryCode),
    ]
      .filter(Boolean)
      .join("\n");
  const sections = quoteSections(s),
    // Les options rattachées se lisent sous leur produit ; le reste est une prestation.
    prestations = s.extras.filter(
      (e) => !s.groups.some((g) => g.id === e.parent),
    );
  const note = (i: Line) =>
    !i.variantId ? i.detail || "" : layout.descriptions ? plainText(i.detail) : "";
  // Un produit sans alternative n'a rien à choisir : ni « Retenu » ni
  // « Proposition de base » sous chaque ligne (parcours réel, 07/12/2026).
  const row = (
    i: Line,
    rep: string,
    selected: boolean,
    caption: string,
    alone = false,
  ) =>
    !selected && !showAll ? null : (
    <Fragment key={i.id}>
    <tr className={`${selected ? "retained" : "excluded"}${i.parts?.length ? " lot-head" : ""}`}>
      <td>{rep}</td>
      <td>
        <div className="doc-product">
          {layout.images !== "none" && safeImage(i.image) && (
            <img src={sized(safeImage(i.image), 600)} alt="" />
          )}
          <div>
            <strong>{i.name}</strong>
            {(i.parts?.length || layout.references) && (
              <small>
                {i.parts?.length
                  ? i.parts.length > 1
                    ? t("Lot de {n} produits", { n: i.parts.length })
                    : t("Lot de {n} produit", { n: i.parts.length })
                  : i.sku}
              </small>
            )}
            {!alone && showAll && (
              <>
                <small className="choice-label">
                  {selected
                    ? t("Retenu — inclus dans le total")
                    : t("Non compris dans le total")}
                </small>
                <small>{caption}</small>
              </>
            )}
          </div>
        </div>
      </td>
      <td>{i.qty}</td>
      {layout.prices === "rooms" && <td />}
      {linePrices && (
      <>
      <td>{i.priceConfirmed ? money(i.price) : t("À vérifier")}</td>
      {showDiscount && <td>{i.discount ? `${i.discount} %` : "—"}</td>}
      <td>
        {selected && i.priceConfirmed ? (
          money(lineTotal(i))
        ) : selected ? (
          t("À vérifier")
        ) : (
          <>
            <span className="excluded-price">
              {i.priceConfirmed ? money(lineTotal(i)) : t("À vérifier")}
            </span>
            <small>{t("indicatif / exclu")}</small>
          </>
        )}
      </td>
      </>
      )}
    </tr>
    {/* Note de ligne sous la ligne, sur toute la largeur (audit du 15/12/2026) :
        dans la colonne produit, une longue note étirait la ligne sur des pages. */}
    {note(i) && (
      <tr className={`doc-line-note ${selected ? "retained" : "excluded"}`}>
        <td />
        <td colSpan={cols - 1}>
          <p className={`preline line-detail${i.variantId ? " line-description" : ""}`}>{note(i)}</p>
        </td>
      </tr>
    )}
    {/* Lot : ses produits en sous-lignes grises, sans prix propre. */}
    {i.parts?.map((p) => (!selected && !showAll ? null :
      <tr key={p.id} className={`lot-part-row ${selected ? "retained" : "excluded"}`}>
        <td />
        <td colSpan={cols - 1}>
          {p.qty * i.qty} × {p.name}
          {layout.references && p.sku && <> · {p.sku}</>}
        </td>
      </tr>
    ))}
    </Fragment>
  );
  return (
    <article
      className={`paper b2b-paper${layout.images === "large" ? " doc-images-large" : ""}`}
    >
      <div className="paperheader">
        <div>
          {(logoSrc || safeLogo(seller?.logo)) && (
            <img
              className="doc-logo"
              src={logoSrc || safeLogo(seller?.logo)}
              alt={t("Logo de {from}", { from: seller?.name ?? "" })}
            />
          )}
          <h1>{seller?.name || "Mikado Deco"}</h1>
          <p>{t("Offre d’aménagement professionnel")}</p>
        </div>
        <div>
          {/* Le numéro ne se coupe pas aux tirets (« MD-2026- / 0002 », audit du 11/12/2026). */}
          <strong style={{ whiteSpace: "nowrap" }}>{number}</strong>
          <br />
          {issuedAt ? t("Révision {n}", { n: version }) : t("BROUILLON")}
          <br />
          {issuedAt && t("Émis le {date}", { date: shortDate(issuedAt) })}
        </div>
      </div>
      <div className="doc-addresses">
        <div>
          <h3>{t("CLIENT")}</h3>
          {s.client || s.contact || s.email ? (
            // Le nom n'apparaît qu'une fois quand le client est un
            // particulier (société = nom du contact).
            [s.client, s.contact, s.email]
              .map((v) => (v || "").trim())
              .filter((v, i, all) => v && all.indexOf(v) === i)
              .map((v, i) => (
                <span key={v}>
                  {i > 0 && <br />}
                  {v}
                </span>
              ))
          ) : (
            t("À compléter")
          )}
        </div>
        <div>
          <h3>{t("FACTURATION")}</h3>
          <div className="preline">
            {(s.billingSame ? s.shipping : s.billing).address1.trim()
              ? addr(s.billingSame ? s.shipping : s.billing)
              : t("À indiquer à la commande")}
          </div>
          {s.phone && <p>{t("Tél.")} {s.phone}</p>}
          {s.customerVat && <p>{t("N° TVA client : {vat}", { vat: s.customerVat })}</p>}
        </div>
        <div>
          <h3>{t("LIVRAISON")}</h3>
          <div className="preline">
            {s.shipping.address1.trim()
              ? addr(s.shipping)
              : t("À indiquer à la commande")}
          </div>
        </div>
      </div>
      <div className="doc-project">
        <strong>{s.project}</strong>
        <span>
          {t("Valable jusqu’au {date} à 23 h 59 (heure de Bruxelles)", {
            date: s.validity.split("-").reverse().join("/"),
          })}
        </span>
      </div>
      <p className="doc-tax-note">
        {s.vatFranchise
          ? `${t(FRANCHISE_NOTICE)} ${t("Seuls les produits et options retenus entrent dans le total.")}`
          : t("Prix HTVA, sauf total TVAC et échéances. Seuls les produits et options retenus comptent.")}
      </p>
      {sections.length > 1 && subtotals && (
        <nav className="doc-lot-summary" aria-label={t("Sommaire des pièces")}>
          <strong>{t("Sommaire des pièces")}</strong>
          {sections.map((section, index) => (
            <a key={section.id} href={`#doc-lot-${index + 1}`}>
              <span>
                {index + 1}. {section.title}
              </span>
              <span>
                {money(
                  section.groups.reduce(
                    (sum, group) =>
                      sum +
                      lineTotal(
                        group.items.find((item) => item.id === group.selected)!,
                      ),
                    0,
                  ),
                )}
              </span>
            </a>
          ))}
        </nav>
      )}
      <table>
        <thead>
          <tr>
            <th>{t("POS.")}</th>
            <th>{t("PRODUIT / DESCRIPTION")}</th>
            <th>{t("QTÉ")}</th>
            {linePrices && <th>{t("PRIX UNITAIRE")}</th>}
            {showDiscount && <th>{t("REMISE")}</th>}
            {layout.prices !== "total" && <th>{t("MONTANT")}</th>}
          </tr>
        </thead>
        <tbody>
          {sections.map((section, sectionIndex) => (
            <Fragment key={section.id}>
              <tr className="section-row">
                <td
                  colSpan={cols}
                  className="doc-section"
                  id={`doc-lot-${sectionIndex + 1}`}
                >
                  {sectionIndex + 1}. {section.title}
                </td>
              </tr>
              {section.groups.map((g, index) => (
                <Fragment key={g.id}>
                  {g.items.map((i, n) =>
                    row(
                      i,
                      `${sectionIndex + 1}.${index + 1}${n ? String.fromCharCode(64 + n) : ""}`,
                      g.selected === i.id,
                      n
                        ? `${t("Alternative à {name}", { name: g.items[0].name })}${linePrices ? ` · ${t("Écart {amount}", { amount: signedMoney(lineTotal(i) - lineTotal(g.items[0])) })}` : ""}${i.qty !== g.items[0].qty ? ` · ${t("Quantité différente")}` : ""}`
                        : t("Proposition de base"),
                      g.items.length === 1,
                    ),
                  )}
                  {s.extras
                    .filter((e) => e.parent === g.id)
                    .map((e, k) =>
                      row(
                        e,
                        `${sectionIndex + 1}.${index + 1}+${k + 1}`,
                        e.selected,
                        t("Option de {name}", { name: g.items[0].name }),
                      ),
                    )}
                </Fragment>
              ))}
              {subtotals && (
              <tr className="section-total">
                <td colSpan={cols - 1}>{t("Sous-total {room}", { room: section.title })}</td>
                <td>
                  {money(
                    section.groups.reduce(
                      (sum, g) =>
                        sum +
                        lineTotal(g.items.find((i) => i.id === g.selected)!),
                      0,
                    ),
                  )}
                </td>
              </tr>
              )}
            </Fragment>
          ))}
          {prestations.length > 0 && (
            <tr>
              <td colSpan={cols} className="doc-section">
                {t("Prestations")}
              </td>
            </tr>
          )}
          {prestations.map((e, n) =>
            row(
              e,
              `P${n + 1}`,
              e.selected,
              e.chargePercent === null
                ? t("Prestation")
                : !s.hideDiscounts
                  ? t("Frais {n} % sur les produits retenus après remises", { n: e.chargePercent })
                  : t("Frais {n} % sur les produits retenus", { n: e.chargePercent }),
            ),
          )}
        </tbody>
      </table>
      <div className="doc-bottom">
        <div>
          <h3>{t("CONDITIONS DE PAIEMENT")}</h3>
          <p>{s.terms}</p>
          {s.leadText && (
            <>
              <h3>{t("DÉLAI ESTIMÉ")}</h3>
              <p>{s.leadText}</p>
            </>
          )}
          <h3>{t("LIVRAISON SOUHAITÉE")}</h3>
          <p>
            {s.delivery}
            <small className="doc-delivery-note">{t(DELIVERY_WISH_NOTE)}</small>
          </p>
          {access.length > 0 && (
            <>
              <h3>{t("ACCÈS")}</h3>
              <p>{access.join(" · ")}</p>
            </>
          )}
          <h3>{t("REMARQUES")}</h3>
          <p className="preline">{s.note}</p>
          {/* Les conditions de Mikado Deco ne valent pas pour l'offre d'un cabinet. */}
          {seller?.kind !== "firm" && (
            <>
              <h3>{t("CONDITIONS GÉNÉRALES DE VENTE")}</h3>
              <p className="doc-legal">
                {t(SALES_TERMS_NOTICE)} {t("Consultez-les sur :")}{" "}
                <a href={SALES_TERMS_URL}>{SALES_TERMS_URL}</a>
                {lang !== "fr" && <> {t("(document en français)")}</>}
              </p>
            </>
          )}
        </div>
        <div className="docsummary">
          <h3>{t("RÉCAPITULATIF DU PROJET")}</h3>
          {roomAmounts && sections.map((section) => (
            <div key={section.id}>
              <span>{section.title}</span>
              <span>
                {money(
                  section.groups.reduce(
                    (sum, g) =>
                      sum +
                      lineTotal(g.items.find((i) => i.id === g.selected)!),
                    0,
                  ),
                )}
              </span>
            </div>
          ))}
          {breakdown.options !== 0 && (
            <div>
              <span>{t("Options et prestations retenues")}</span>
              <span>{money(breakdown.options)}</span>
            </div>
          )}
          {breakdown.delivery !== 0 && (
            <div>
              <span>{breakdown.deliveryName}</span>
              <span>{money(breakdown.delivery)}</span>
            </div>
          )}
          {roundingAdjustment !== 0 && (
            <div>
              <span>{t("Ajustement d’arrondi fiscal")}</span>
              <span>{signedMoney(roundingAdjustment)}</span>
            </div>
          )}
          {!s.vatFranchise && (
          <div className="doc-total">
            <strong>{t("Total hors TVA")}</strong>
            <strong>{money(net)}</strong>
          </div>
          )}
          {s.vatFranchise ? (
            <div>
              <span>{t("TVA")}</span>
              <span>{t("Non applicable")}</span>
            </div>
          ) : f.complete ? (
            taxLines.map((l) => (
              <div key={l.rate}>
                <span>{t("TVA {n} %", { n: l.rate })}</span>
                <span>{money(l.amount)}</span>
              </div>
            ))
          ) : (
            <div>
              <span>{t("TVA")}</span>
              <span>{t("À calculer")}</span>
            </div>
          )}
          {f.complete && taxLines.length > 1 && (
            <div>
              <span>{t("Total TVA")}</span>
              <span>{money(tax)}</span>
            </div>
          )}
          <div className="doc-total">
            <strong>{s.vatFranchise ? t("Total") : t("Total TVAC")}</strong>
            <strong>{f.complete ? money(gross) : t("À calculer")}</strong>
          </div>
          {f.complete &&
            schedule.map((stage) => (
              <div key={stage.label}>
                <span>{milestone(stage)}{s.vatFranchise ? "" : ` ${t("TVAC")}`}</span>
                <strong>{money(stage.amount)}</strong>
              </div>
            ))}
          {demo && (
            <p className="draft-warning">
              {t("Démonstration — sans valeur commerciale.")}
            </p>
          )}
        </div>
      </div>
      <footer>
        <strong>{seller?.name || "Mikado Deco"}</strong>
        <div className="preline">{sellerLines(seller).address}</div>
        {sellerLines(seller).contact.join(" · ")}
        {seller?.vat && <div>{t(sellerVatLabel(seller))} : {seller.vat}</div>}
        {seller?.legal?.map((l) => <div key={l}>{l}</div>)}
      </footer>
    </article>
  );
}
