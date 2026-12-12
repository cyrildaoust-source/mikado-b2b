import { Fragment } from "react";
import {
  quoteSections,
  clientView,
  lineTotal,
  money,
  costBreakdown,
  fiscalTotals,
  FRANCHISE_NOTICE,
  franchiseView,
  signedMoney,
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
  const s = raw.schemaVersion === 1 ? raw : franchiseView(clientView(raw)),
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
    access = accessLines(s.access),
    roundingAdjustment = net - breakdown.total,
    taxLines = f.taxLines,
    schedule = f.complete ? billingMilestones(s) : [];
  // « Belgique » plutôt que « BE » ; le code reste si le nom est inconnu.
  const countryName = (code: string) => {
    try {
      return (
        new Intl.DisplayNames(["fr"], { type: "region" }).of(code) || code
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
                  ? `Lot de ${i.parts.length} produit${i.parts.length > 1 ? "s" : ""}`
                  : i.sku}
              </small>
            )}
            {!i.variantId && i.detail && (
              <p className="preline line-detail">{i.detail}</p>
            )}
            {layout.descriptions && i.variantId && plainText(i.detail) && (
              <p className="preline line-detail line-description">
                {plainText(i.detail)}
              </p>
            )}
            {!alone && showAll && (
              <>
                <small className="choice-label">
                  {selected
                    ? "Retenu — inclus dans le total"
                    : "Non compris dans le total"}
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
      <td>{i.priceConfirmed ? money(i.price) : "À vérifier"}</td>
      {showDiscount && <td>{i.discount ? `${i.discount} %` : "—"}</td>}
      <td>
        {selected && i.priceConfirmed ? (
          money(lineTotal(i))
        ) : selected ? (
          "À vérifier"
        ) : (
          <>
            <span className="excluded-price">
              {i.priceConfirmed ? money(lineTotal(i)) : "À vérifier"}
            </span>
            <small>indicatif / exclu</small>
          </>
        )}
      </td>
      </>
      )}
    </tr>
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
              alt={`Logo de ${seller?.name}`}
            />
          )}
          <h1>{seller?.name || "Mikado Deco"}</h1>
          <p>Offre d’aménagement professionnel</p>
        </div>
        <div>
          {/* Le numéro ne se coupe pas aux tirets (« MD-2026- / 0002 », audit du 11/12/2026). */}
          <strong style={{ whiteSpace: "nowrap" }}>{number}</strong>
          <br />
          {issuedAt ? `Révision ${version}` : "BROUILLON"}
          <br />
          {issuedAt &&
            `Émis le ${new Date(issuedAt).toLocaleDateString("fr-BE")}`}
        </div>
      </div>
      <div className="doc-addresses">
        <div>
          <h3>CLIENT</h3>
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
            "À compléter"
          )}
        </div>
        <div>
          <h3>FACTURATION</h3>
          <div className="preline">
            {(s.billingSame ? s.shipping : s.billing).address1.trim()
              ? addr(s.billingSame ? s.shipping : s.billing)
              : "Adresse à confirmer"}
          </div>
          {s.phone && <p>Tél. {s.phone}</p>}
          {s.customerVat && <p>N° TVA client : {s.customerVat}</p>}
        </div>
        <div>
          <h3>LIVRAISON</h3>
          <div className="preline">
            {s.shipping.address1.trim()
              ? addr(s.shipping)
              : "Adresse à confirmer"}
          </div>
        </div>
      </div>
      <div className="doc-project">
        <strong>{s.project}</strong>
        <span>
          Valable jusqu’au {s.validity.split("-").reverse().join("/")} à 23 h 59 (heure de Bruxelles)
        </span>
      </div>
      <p className="doc-tax-note">
        {s.vatFranchise
          ? `${FRANCHISE_NOTICE} Seuls les produits et options retenus entrent dans le total.`
          : "Tous les prix sont exprimés hors TVA, sauf le total TVAC et les échéances de paiement. Seuls les produits et options retenus entrent dans le total."}
      </p>
      {sections.length > 1 && subtotals && (
        <nav className="doc-lot-summary" aria-label="Sommaire des pièces">
          <strong>Sommaire des pièces</strong>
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
            <th>POS.</th>
            <th>PRODUIT / DESCRIPTION</th>
            <th>QTÉ</th>
            {linePrices && <th>PRIX UNITAIRE</th>}
            {showDiscount && <th>REMISE</th>}
            {layout.prices !== "total" && <th>MONTANT</th>}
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
                        ? `Alternative à ${g.items[0].name}${linePrices ? ` · Écart ${signedMoney(lineTotal(i) - lineTotal(g.items[0]))}` : ""}${i.qty !== g.items[0].qty ? " · Quantité différente" : ""}`
                        : "Proposition de base",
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
                        `Option de ${g.items[0].name}`,
                      ),
                    )}
                </Fragment>
              ))}
              {subtotals && (
              <tr className="section-total">
                <td colSpan={cols - 1}>Sous-total {section.title}</td>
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
                Prestations
              </td>
            </tr>
          )}
          {prestations.map((e, n) =>
            row(
              e,
              `P${n + 1}`,
              e.selected,
              e.chargePercent === null
                ? "Prestation"
                : `Frais ${e.chargePercent} % sur les produits retenus${!s.hideDiscounts ? " après remises" : ""}`,
            ),
          )}
        </tbody>
      </table>
      <div className="doc-bottom">
        <div>
          <h3>CONDITIONS DE PAIEMENT</h3>
          <p>{s.terms}</p>
          {s.leadText && (
            <>
              <h3>DÉLAI ESTIMÉ</h3>
              <p>{s.leadText}</p>
            </>
          )}
          <h3>LIVRAISON SOUHAITÉE</h3>
          <p>
            {s.delivery}
            <small className="doc-delivery-note">{DELIVERY_WISH_NOTE}</small>
          </p>
          {access.length > 0 && (
            <>
              <h3>ACCÈS</h3>
              <p>{access.join(" · ")}</p>
            </>
          )}
          <h3>REMARQUES</h3>
          <p className="preline">{s.note}</p>
          {/* Les conditions de Mikado Deco ne valent pas pour l'offre d'un cabinet. */}
          {seller?.kind !== "firm" && (
            <>
              <h3>CONDITIONS GÉNÉRALES DE VENTE</h3>
              <p className="doc-legal">
                {SALES_TERMS_NOTICE} Consultez-les sur :{" "}
                <a href={SALES_TERMS_URL}>{SALES_TERMS_URL}</a>
              </p>
            </>
          )}
        </div>
        <div className="docsummary">
          <h3>RÉCAPITULATIF DU PROJET</h3>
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
              <span>Options et prestations retenues</span>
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
              <span>Ajustement d’arrondi fiscal</span>
              <span>{signedMoney(roundingAdjustment)}</span>
            </div>
          )}
          {!s.vatFranchise && (
          <div className="doc-total">
            <strong>Total hors TVA</strong>
            <strong>{money(net)}</strong>
          </div>
          )}
          {s.vatFranchise ? (
            <div>
              <span>TVA</span>
              <span>Non applicable</span>
            </div>
          ) : f.complete ? (
            taxLines.map((l) => (
              <div key={l.rate}>
                <span>TVA {l.rate} %</span>
                <span>{money(l.amount)}</span>
              </div>
            ))
          ) : (
            <div>
              <span>TVA</span>
              <span>À calculer</span>
            </div>
          )}
          {f.complete && taxLines.length > 1 && (
            <div>
              <span>Total TVA</span>
              <span>{money(tax)}</span>
            </div>
          )}
          <div className="doc-total">
            <strong>{s.vatFranchise ? "Total" : "Total TVAC"}</strong>
            <strong>{f.complete ? money(gross) : "À calculer"}</strong>
          </div>
          {f.complete &&
            schedule.map((stage) => (
              <div key={stage.label}>
                <span>{stage.label}{s.vatFranchise ? "" : " TVAC"}</span>
                <strong>{money(stage.amount)}</strong>
              </div>
            ))}
          {demo && (
            <p className="draft-warning">
              Démonstration — sans valeur commerciale.
            </p>
          )}
        </div>
      </div>
      <footer>
        <strong>{seller?.name || "Mikado Deco"}</strong>
        <div className="preline">{sellerLines(seller).address}</div>
        {sellerLines(seller).contact.join(" · ")}
        {seller?.vat && <div>{sellerVatLabel(seller)} : {seller.vat}</div>}
        {seller?.legal?.map((l) => <div key={l}>{l}</div>)}
      </footer>
    </article>
  );
}
