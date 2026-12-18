import {
  clientView,
  costBreakdown,
  extraKind,
  fiscalTotals,
  FRANCHISE_NOTICE,
  franchiseView,
  type Line,
  type QuoteState,
} from "../../domain/quote";
import { displayLineTotal } from "../../domain/quote-prices";
import { plural } from "../../i18n/core";
import { tools } from "../../i18n/react";
import {
  documentImage,
  plainText,
  retainedRooms,
  type DocumentOptions,
} from "../../domain/documents";
import { sized } from "../../domain/moodboard";

export type BoardImage = { room: string; src: string };

const two = (n: number) => String(n).padStart(2, "0");

export function InspirationDocument({
  state,
  options: o,
  boards,
  number,
  versionLabel,
}: {
  state: QuoteState;
  options: DocumentOptions;
  boards: BoardImage[];
  number: string;
  versionLabel: string;
}) {
  const s = franchiseView(clientView(state));
  const { t, money } = tools(s.language ?? "fr");
  const mode = s.vatFranchise ? "htva" : s.pdfPriceMode ?? "htva";
  const tvac = mode === "tvac";
  const amountOf = (line: Line) => displayLineTotal(line, mode);
  const rooms = retainedRooms(s, amountOf).filter((r) => r.products.length);
  const f = fiscalTotals(s);
  const unconfirmed = tvac && !f.complete;
  const taxLabel = s.vatFranchise || unconfirmed ? "" : tvac ? t("TVAC") : t("HTVA");
  const budget = (amount: number) => unconfirmed ? t("À confirmer") : money(amount);
  const price = (amount: number) => taxLabel ? `${budget(amount)} ${taxLabel}` : budget(amount);
  const breakdown = costBreakdown(s, amountOf);

  const services = s.extras.filter(
    (e) => e.selected && extraKind(s, e) === "service",
  );

  const rounding = (tvac ? f.gross : f.net) - breakdown.total;
  const roomBudget = o.prices === "lines" || o.prices === "rooms";
  const width = o.images === "large" ? 1100 : 640;

  return (
    <article className={`deck images-${o.images}`}>
      {rooms.map((room, index) => {
        const pages = o.moodboard ? boards.filter((b) => b.room === room.id) : [];

        return (
          <section className="deck-room" key={room.id}>
            <header className="deck-room-head">
              <span className="deck-room-index">{two(index + 1)}</span>
              <h2>{room.title}</h2>
              {roomBudget && (
                <p className="deck-room-budget">
                  <small>{t("Budget de la pièce")}</small>
                  <strong>{budget(room.total)}</strong>
                  {taxLabel && <small>{taxLabel}</small>}
                </p>
              )}
            </header>
            {pages.map((b, n) => (
              <figure className="deck-board" key={n}>
                <img src={b.src} alt={`Mood board ${room.title}${pages.length > 1 ? ` ${n + 1}` : ""}`} />
              </figure>
            ))}
            <div className={`deck-products${pages.length ? " deck-after-board" : ""}`}>
              {room.products.map(({ line, produit, finition, options, total }) => {
                const src = documentImage(line.image || line.parts?.find((p) => p.image)?.image);
                const description = o.descriptions && line.variantId ? plainText(line.detail, o.images === "large" ? 260 : 150) : "";

                return (
                  <div className="deck-product" key={line.id}>
                    {o.images !== "none" && (
                      <div className="deck-product-photo">
                        {src ? <img src={sized(src, width)} alt="" /> : <span>{t("Photo à venir")}</span>}
                      </div>
                    )}
                    <div className="deck-product-text">
                      {line.vendor && <p className="deck-product-brand">{line.vendor}</p>}
                      <h3>{produit}</h3>
                      {finition && <p className="deck-product-finish">{finition}</p>}
                      {line.parts?.length ? (
                        <p className="deck-product-parts">
                          {line.parts.map((p) => `${p.qty * line.qty} × ${p.name}`).join(" · ")}
                        </p>
                      ) : null}
                      {!line.variantId && !line.parts?.length && line.detail && (
                        <p className="deck-product-description">{plainText(line.detail, 200)}</p>
                      )}
                      {description && <p className="deck-product-description">{description}</p>}
                      {options.map((e) => (
                        <p className="deck-product-option" key={e.id}>
                          + {e.qty > 1 ? `${e.qty} × ` : ""}
                          {e.name}
                        </p>
                      ))}
                      {o.references && line.sku && !line.parts?.length && (
                        <p className="deck-product-ref">{t("Réf. {sku}", { sku: line.sku })}</p>
                      )}
                      <p className="deck-product-foot">
                        <span>{t("Quantité {n}", { n: line.qty })}</span>
                        {o.prices === "lines" && (
                          <strong>{line.priceConfirmed ? price(total) : t("À confirmer")}</strong>
                        )}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      {o.prices !== "none" && (
        <section className="deck-room">
          <header className="deck-room-head">
            <span className="deck-room-index">{two(rooms.length + 1)}</span>
            <h2>{t("Budget du projet")}</h2>
          </header>
          <div className="deck-budget-grid">
            <table className="deck-budget-table">
              <tbody>
                {roomBudget &&
                  rooms.map((r) => (
                    <tr key={r.id}>
                      <th>{r.title}</th>
                      <td>{t(plural(r.products.length, "{n} produit", "{n} produits"), { n: r.products.length })}</td>
                      <td>{price(r.total)}</td>
                    </tr>
                  ))}
                {roomBudget &&
                  services.map((e) => (
                    <tr key={e.id}>
                      <th>{e.name}</th>
                      <td>{t("Prestation")}</td>
                      <td>{price(amountOf(e))}</td>
                    </tr>
                  ))}
                {roomBudget && breakdown.delivery !== 0 && (
                  <tr>
                    <th>{breakdown.deliveryName}</th>
                    <td />
                    <td>{price(breakdown.delivery)}</td>
                  </tr>
                )}
                {roomBudget && !unconfirmed && rounding !== 0 && (
                  <tr>
                    <th>{t("Ajustement d’arrondi fiscal")}</th>
                    <td />
                    <td>{rounding > 0 ? "+" : ""}{price(rounding)}</td>
                  </tr>
                )}
              </tbody>
            </table>
            <div className="deck-budget-total">
              {!s.vatFranchise && !tvac && (
                <>
                  <p>
                    <span>{t("Total HTVA")}</span>
                    <strong>{money(f.net)}</strong>
                  </p>
                  {f.complete && (
                    <p className="muted">
                      <span>{t("TVA")}</span>
                      <span>{money(f.tax)}</span>
                    </p>
                  )}
                </>
              )}
              <p className="deck-budget-gross">
                <span>{s.vatFranchise ? t("Total") : t("Total TVAC")}</span>
                <strong>{f.complete ? money(f.gross) : t("À confirmer")}</strong>
              </p>
              {tvac && f.complete && (
                <p className="muted">
                  <span>{t("Dont TVA")}</span>
                  <span>{money(f.tax)}</span>
                </p>
              )}
              {s.vatFranchise && <small>{t(FRANCHISE_NOTICE)}</small>}
              <small>
                {t(
                  "Budget d’après le devis {number} ({version}). Seul le devis signé fait foi.",
                  { number, version: versionLabel.toLowerCase() },
                )}
              </small>
            </div>
          </div>
        </section>
      )}
    </article>
  );
}
