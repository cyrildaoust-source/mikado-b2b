import { screenLangNow, translateLead } from "../../i18n/core";
import { useEffect, useState, type ReactNode } from "react";
import { Modal } from "./Modal";
import { money, type Line } from "../../domain/quote";
import { publicUnitPrice } from "../../domain/pro";
import type { SpecGroup } from "../../domain/specs";
import { safeImage } from "../QuoteDocument";
import { sized } from "../catalog/image";
import { useT } from "../../i18n/react";
import { BrandLink } from "../catalog/BrandLink";
import { Link } from "react-router";
import { categoryHref } from "../../domain/relations";

type Info = {
  numericId: string;
  variantNumericId: string;
  title: string;
  vendor: string;
  family: string;
  category?: string;
  image: string;
  finish: string;
  sku: string;
  description: string;
  specs: SpecGroup[];
  adminUrl: string;
};

/**
 * Fiche résumée d'un produit du devis (Cyril, 05/12/2026) : un clic sur le
 * produit ouvre sa photo, sa marque, sa finition, son prix et ses
 * caractéristiques, avec un lien vers la fiche complète. Remplace
 * « Détails du produit », qui ne montrait que la description.
 */
export function ProductInfo({
  line,
  admin,
  onClose,
  price,
  action,
  lead,
}: {
  /** Délai habituel de la marque : montré ici, pas dans la liste du volet. */
  lead?: string | null;
  /** Une ligne du devis, ou une carte du catalogue réduite à ces champs. */
  line: Pick<Line, "variantId" | "sku" | "image" | "name" | "detail"> & Partial<Line>;
  /** Compte Mikado Deco : lien vers Shopify, il n'a pas le catalogue pro. */
  admin: boolean;
  onClose: () => void;
  /** Prix déjà mis en forme (carte du catalogue) ; sinon celui de la ligne. */
  price?: ReactNode;
  /** Action principale de la fenêtre (« Ajouter au devis ») : le lien vers
   *  la fiche complète passe alors en lien discret. */
  action?: ReactNode;
}) {
  const { t } = useT();
  const [info, setInfo] = useState<Info | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "none" | "error">(
    line.variantId || line.sku ? "loading" : "none",
  );
  useEffect(() => {
    if (!line.variantId && !line.sku) return;
    const url = new URL("/app/catalog", location.origin);
    url.searchParams.set("kind", "info");
    if (line.variantId) url.searchParams.set("variante", line.variantId);
    if (line.sku) url.searchParams.set("sku", line.sku);
    let live = true;
    fetch(url)
      .then((r) => r.json())
      .then((d: { product?: Info | null; error?: string }) => {
        if (!live) return;
        if (d.error) setState("error");
        else if (d.product) {
          setInfo(d.product);
          setState("ready");
        } else setState("none");
      })
      .catch(() => live && setState("error"));
    return () => {
      live = false;
    };
  }, [line.variantId, line.sku]);
  const image = safeImage(info?.image || line.image);
  const dims = info?.specs.find((g) => /^dimension/i.test(g.title));
  const others = (info?.specs || []).filter(
    (g) => g !== dims && g.specs.length > 0 && !g.specs.every((s) => s.url),
  );
  const href = info
    ? admin
      ? info.adminUrl
      : `/app/catalogue/${info.numericId}${info.variantNumericId ? `?variante=${info.variantNumericId}` : ""}`
    : "";
  return (
    <Modal title={info?.title || line.name} onClose={onClose}>
      <div className="product-summary">
        <div className="product-summary-photo">
          {image ? (
            <img src={sized(image, 600)} alt="" />
          ) : (
            <span aria-hidden="true">◇</span>
          )}
        </div>
        <div className="product-summary-body">
          {info?.vendor && (
            <p className="product-summary-vendor">
              <BrandLink vendor={info.vendor} />
            </p>
          )}
          {/* Le titre de la fenêtre porte déjà le nom : on ne le répète que
              s'il diffère (ligne renommée, finition dans le nom). */}
          {line.name !== (info?.title || line.name) && (
            <p className="product-summary-name">{line.name}</p>
          )}
          <dl>
            {info?.finish && (
              <div>
                <dt>{t("Finition")}</dt>
                <dd>{info.finish}</dd>
              </div>
            )}
            {(info?.sku || line.sku) && (
              <div>
                <dt>{t("Référence")}</dt>
                <dd>{info?.sku || line.sku}</dd>
              </div>
            )}
            {info?.family && (
              <div>
                <dt>{t("Famille")}</dt>
                <dd>
                  {info.vendor && info.category ? (
                    <Link to={categoryHref(info.vendor, info.category)}>{info.family}</Link>
                  ) : (
                    info.family
                  )}
                </dd>
              </div>
            )}
            <div>
              <dt>{price ? t("Prix") : t("Prix public HTVA")}</dt>
              <dd>{price ?? money(publicUnitPrice(/* SAFETY: la ligne affichée a les champs de prix de Line (catalogue ou devis). */ line as Line))}</dd>
            </div>
            {lead && (
              <div>
                <dt>{t("Délai")}</dt>
                <dd>{translateLead(screenLangNow(), lead)}</dd>
              </div>
            )}
          </dl>
          {state === "loading" && <p className="muted">{t("Chargement de la fiche…")}</p>}
          {state === "error" && (
            <p className="muted">{t("Fiche non chargée. Réessayez.")}</p>
          )}
          {state === "none" && !line.variantId && (
            <p className="muted">{t("Ligne manuelle, sans fiche.")}</p>
          )}
          {state === "none" && line.variantId && (
            <p className="muted">{t("Ce produit n’est plus au catalogue.")}</p>
          )}
          {action}
          {href && (
            <a
              className={action ? "product-summary-more" : "button primary product-summary-link"}
              href={href}
              target="_blank"
              rel="noopener"
            >
              {admin ? t("Ouvrir dans Shopify") : action ? t("Voir la fiche complète") : t("Ouvrir la fiche produit")}
            </a>
          )}
        </div>
        {dims && dims.specs.length > 0 && (
          <section className="product-summary-specs">
            <h3>{t("Dimensions")}</h3>
            <dl>
              {dims.specs.map((s) => (
                <div key={`${s.label}-${s.value}`}>
                  <dt>{s.label}</dt>
                  <dd>{s.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        {others.map((g) => (
          <section className="product-summary-specs" key={g.title}>
            <h3>{g.title}</h3>
            <dl>
              {g.specs.map((s) => (
                <div key={`${s.label}-${s.value}`}>
                  <dt>{s.label}</dt>
                  <dd>{s.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        {(info?.description || line.detail).trim() && (
          <details className="product-summary-description">
            <summary>{t("Description")}</summary>
            <p className="preline">{info?.description || line.detail}</p>
          </details>
        )}
      </div>
    </Modal>
  );
}
