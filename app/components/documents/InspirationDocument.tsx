import {
  costBreakdown,
  fiscalTotals,
  lineTotal,
  type QuoteState,
} from "../../domain/quote";
import { plural } from "../../i18n/core";
import { tools } from "../../i18n/react";
import {
  documentImage,
  plainText,
  retainedRooms,
  type DocumentOptions,
} from "../../domain/documents";
import { sized } from "../../domain/moodboard";

/** Planche du mood board déjà rendue en image, rattachée à sa pièce. */
export type BoardImage = { room: string; src: string };

const two = (n: number) => String(n).padStart(2, "0");

/**
 * Présentation inspiration (A4 paysage) : une partie par pièce avec ses planches
 * du mood board et les produits retenus en grandes photos, puis le budget. Les
 * produits non retenus et les alternatives n'y figurent pas.
 */
export function InspirationDocument({
  state: s,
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
  // La présentation se lit dans la langue du client du devis (13/12/2026).
  const { t, money } = tools(s.language ?? "fr");
  const signedMoney = (c: number) => (c > 0 ? "+" : "") + money(c);
  const rooms = retainedRooms(s).filter((r) => r.products.length);
  const f = fiscalTotals(s);
  const breakdown = costBreakdown(s);
  const services = s.extras.filter(
    (e) => e.selected && !e.deliveryFee && !s.groups.some((g) => g.id === e.parent),
  );
  const rounding = f.net - breakdown.total;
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
                  <strong>{money(room.total)}</strong>
                  <small>{t("HTVA")}</small>
                </p>
              )}
            </header>
            {pages.map((b, n) => (
              <figure className="deck-board" key={n}>
                <img src={b.src} alt={`Mood board ${room.title}${pages.length > 1 ? ` ${n + 1}` : ""}`} />
              </figure>
            ))}
            <div className={`deck-products${pages.length ? " deck-after-board" : ""}`}>
              {room.products.map(({ line, produit, finition, options }) => {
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
                          <strong>
                            {line.priceConfirmed
                              ? money(lineTotal(line) + options.reduce((a, e) => a + lineTotal(e), 0))
                              : t("À confirmer")}
                          </strong>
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
        <section className="deck-room deck-budget">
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
                      <td>{money(r.total)}</td>
                    </tr>
                  ))}
                {roomBudget &&
                  services.map((e) => (
                    <tr key={e.id}>
                      <th>{e.name}</th>
                      <td>{t("Prestation")}</td>
                      <td>{money(lineTotal(e))}</td>
                    </tr>
                  ))}
                {roomBudget && breakdown.delivery !== 0 && (
                  <tr>
                    <th>{breakdown.deliveryName}</th>
                    <td />
                    <td>{money(breakdown.delivery)}</td>
                  </tr>
                )}
                {roomBudget && rounding !== 0 && (
                  <tr>
                    <th>{t("Ajustement d’arrondi fiscal")}</th>
                    <td />
                    <td>{signedMoney(rounding)}</td>
                  </tr>
                )}
              </tbody>
            </table>
            <div className="deck-budget-total">
              <p>
                <span>{t("Total HTVA")}</span>
                <strong>{money(f.net)}</strong>
              </p>
              {f.complete && (
                <>
                  <p className="muted">
                    <span>{t("TVA")}</span>
                    <span>{money(f.tax)}</span>
                  </p>
                  <p className="deck-budget-gross">
                    <span>{t("Total TVAC")}</span>
                    <strong>{money(f.gross)}</strong>
                  </p>
                </>
              )}
              <small>
                {t(
                  "Budget établi d’après le devis {number} ({version}). Seul le devis commercial signé fait foi pour les montants, les finitions et les conditions.",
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
