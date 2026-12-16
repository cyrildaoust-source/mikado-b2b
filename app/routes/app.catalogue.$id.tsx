import { rawText, type FormValue } from "../domain/form-value";
import { screenDay } from "../i18n/core";
import { categoryOfProduct } from "../domain/categories";
import { tidy } from "../domain/typography";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Breadcrumb } from "../components/Breadcrumb";
import {
  Link,
  data,
  redirect,
  useActionData,
  useLoaderData,
  useLocation,
  useNavigate,
  useNavigationType,
  useParams,
  useRouteError,
  useRouteLoaderData,
  isRouteErrorResponse,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import {
  canCreateQuotes,
  catalogReadOnly,
  context,
  ownerScope,
} from "../services/context.server";
import {
  CatalogDataError,
  getCatalogProduct,
} from "../services/catalog.server";
import {
  addToQuote,
  openQuotes,
  parsePlacement,
  undoAdd,
} from "../services/catalog-quote.server";
import { additionPanel, currentQuotePanel, quotePanel, quoteParam } from "../services/current-quote.server";
import { readForm } from "../services/form.server";
import { publicMessage } from "../services/errors.server";
import db from "../db.server";
import { brandData } from "../services/brand-data.server";
import { leadInfo, type LeadInfo } from "../domain/lead-source";
import { catalogueLinks, NO_QUOTE, placementFromForm, QUOTE_PARAM, quoteChoices } from "../domain/add-target";
import { sized, widths } from "../components/catalog/image";
import { PhotoViewer } from "../components/catalog/PhotoViewer";
import { photoDeCarte } from "../lib/mouvement";
import { ProductDetails, designerOf } from "../components/catalog/Specs";
import { brandHref, categoryHref, designerHref } from "../domain/relations";
import { FinishPicker } from "../components/catalog/FinishPicker";
import { PriceCategoriesTable } from "../components/catalog/PriceCategories";
import { Models3dBlock } from "../components/catalog/Models3d";
import { PriceViewMenu } from "../components/PriceViewMenu";
import { CataloguePrice, usePriceView, useProPricing } from "../components/ProPrice";
import { money } from "../domain/format";
import { productSubtotal } from "../domain/pro";
import { pageTitle } from "../domain/brand";
import { AddToQuote, type AddResult } from "../components/catalog/AddToQuote";
import { SampleBasketPanel, useSampleBasket } from "../components/samples/SampleBasket";
import type { RequestKind } from "../domain/requests";
import { stockForProduct } from "../services/sample-stock.server";
import { stockFor } from "../domain/sample-stock";
import { useT } from "../i18n/react";
import type { SampleItemInput } from "../domain/samples";
import { jeton } from "../design/jetons";

const RequestDialog = lazy(() =>
  import("../components/requests/RequestDialog").then((m) => ({ default: m.RequestDialog })),
);

export const meta = ({ data }: { data?: { product?: { title: string } } }) => [
  { title: pageTitle(`${data?.product?.title || "Produit"}`) },
];

export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const readOnly = catalogReadOnly(c);
  const product = await getCatalogProduct(c.admin, String(params.id), { cached: true }).catch(
    (e) => {
      console.error(`[catalogue] fiche ${params.id} :`, e);
      throw data(
        e instanceof CatalogDataError
          ? "Les données de cette fiche sont incomplètes dans Shopify. Mikado Pro a été prévenu par le journal."
          : "Shopify n'a pas répondu pour cette fiche.",
        { status: e instanceof CatalogDataError ? 502 : 503 },
      );
    },
  );
  if (!product) throw new Response("Produit introuvable", { status: 404 });
  const [quotes, target, brand, samples, { usualLeadTimes }] = await Promise.all([
    readOnly ? [] : openQuotes(c.shop, ownerScope(c)),
    readOnly ? null : currentQuotePanel(request, c.shop, ownerScope(c)),
    db.brandSetting
      .findUnique({
        where: { vendor: product.vendor },
        select: { leadTime: true, updatedAt: true },
      })
      .catch(() => null),
    stockForProduct(product),
    brandData(),
  ]);
  const lead = leadInfo(product, brand, usualLeadTimes);
  // Seul le premier devis est ouvert à ce stade. Les autres pièces sont
  // chargées au choix d'un devis, y compris au-delà des huit plus récents.
  const first = target ?? (quotes[0] ? await quotePanel(c.shop, quotes[0].id, ownerScope(c)) : null);
  const wanted = new URL(request.url).searchParams.get("variante") || "";
  const initial =
    product.productVariants.find((v) => v.id.endsWith(`/${wanted}`))?.id ||
    product.productVariants[0]?.id;
  return {
    product,
    category: product.productType ? categoryOfProduct(product) : "",
    quotes: quoteChoices(quotes, target),
    catalogueTarget: target ? String(target.id) : quoteParam(request) === NO_QUOTE ? NO_QUOTE : null,
    panel: additionPanel(first),
    initial,
    lead,
    samples,
    demo: c.demo,
    canQuote: canCreateQuotes(c),
    canSample: canCreateQuotes(c) && !!c.user && c.user.id > 0,
    readOnly,
  };
}

/** Retour du bouton + du catalogue envoyé sans JavaScript : vers le catalogue seulement. */
const backTo = (raw: FormValue) => {
  const s = rawText(raw) ?? "";
  return /^\/app\/catalogue(\?|$)/.test(s) ? s : null;
};

export async function action({ request, params }: ActionFunctionArgs) {
  const c = await context(request);
  if (catalogReadOnly(c))
    return { ok: "", error: "Le compte Mikado Deco consulte le catalogue sans devis." };
  let product;
  try {
    product = await getCatalogProduct(c.admin, String(params.id), {
      specs: false,
    });
  } catch {
    return { error: "Shopify n'a pas répondu. Réessayez dans un instant." };
  }
  if (!product) return { error: "Ce produit n'est plus au catalogue." };
  const form = await readForm(request),
    target = String(form.get("quote") || "new");
  if (target === "new" && !canCreateQuotes(c))
    return {
      ok: "",
      error: "Le compte Mikado Deco ne crée pas de devis.",
    };
  try {
    if (form.get("intent") === "undo") {
      await undoAdd({
        shop: c.shop,
        owner: ownerScope(c),
        quoteId: Number(form.get("quote")),
        lineId: String(form.get("line")).slice(0, 100),
      });
      return { ok: "Ajout annulé.", error: "" };
    }
    const { id, lineId } = await addToQuote({
      shop: c.shop,
      admin: c.admin,
      owner: ownerScope(c),
      ownerId: c.user?.id || null,
      product,
      variantId: String(form.get("variant")),
      qty: Number(form.get("qty")),
      quoteId: target === "new" ? "new" : Number(target),
      placement: parsePlacement(placementFromForm(form)),
    });
    // Bouton + du catalogue sans JavaScript : retour à la grille.
    const back = backTo(form.get("retour"));
    if (back) throw redirect(back);
    const q = await db.quote.findUnique({ where: { id }, select: { title: true } });
    return {
      ok: "Ajouté au devis.",
      error: "",
      quote: id,
      quoteTitle: q?.title ?? "",
      line: lineId,
    };
  } catch (e) {
    if (e instanceof Response) throw e;
    return {
      ok: "",
      error:
        e instanceof Error && e.name === "ZodError"
          ? "Ajout impossible. Rechargez la page et réessayez."
          : publicMessage(e, "catalogue", "Ajout impossible. Rechargez la page et réessayez."),
    };
  }
}

const sameImage = (a: string, b: string) => a.split("?")[0] === b.split("?")[0];

// En cas d'échec réseau, conserver la photo déjà visible sur la carte.
function photoChargee(image: HTMLImageElement | null) {
  if (!image?.complete) return;
  image.toggleAttribute("data-charge", image.naturalWidth > 0);
  image.style.display = image.naturalWidth ? "" : "none";
}

export default function Product() {
  const { t: tt, tx } = useT();
  const { product, category, quotes, panel, catalogueTarget, initial, lead, samples, demo, canQuote, canSample, readOnly } =
    useLoaderData<typeof loader>();
  // Envoi sans JavaScript : la page revient avec le résultat.
  const result: AddResult | undefined = useActionData<typeof action>();
  // Pages liées : marque, catégorie et designer (domain/relations.ts).
  const rayon = { pieces: product.sparePart };
  const designer = designerOf(product.specs);
  const [variantId, setVariantId] = useState(initial);
  const [qty, setQty] = useState(1);
  const variant =
    product.productVariants.find((v) => v.id === variantId) ||
    product.productVariants[0];
  // Le premier devis proposé pour un ajout n’est pas forcément le devis cible.
  const keepQuote = catalogueLinks(catalogueTarget);
  const brand = keepQuote(brandHref(product.vendor, rayon));
  const family = keepQuote(categoryHref(product.vendor, category, rayon));
  // Photo de la variante d'abord, puis les photos d'ambiance du produit.
  const base = product.images.length
    ? product.images
    : product.image
      ? [{ url: product.image, alt: product.imageAlt }]
      : [];
  const own = variant?.image
    ? [{ url: variant.image, alt: product.title }]
    : [];
  const images = [
    ...own,
    ...base.filter((i) => !own.some((o) => sameImage(o.url, i.url))),
  ];
  // Constat 18 : sur téléphone, un bandeau compact (finition, prix, quantité,
  // ajout) reste en bas tant que le panneau d'ajout est hors de vue.
  const addBox = useRef<HTMLDivElement>(null);
  const [addVisible, setAddVisible] = useState(true);
  const [addStatus, setAddStatus] = useState({ blocked: false, product: true });
  const view = usePriceView();
  const pro = useProPricing();
  const unitGross = variant && productSubtotal(variant, 1, "tvac", null)?.cents;
  const unitPrice = (reserveViews = false) => unitGross === undefined
    ? tt("Prix à confirmer")
    : <CataloguePrice cents={variant.price} unitGross={unitGross} className="inline" reserveViews={reserveViews} />;
  // Une alternative peut hériter de la quantité du groupe. Une option est hors total.
  const subtotal = variant && qty > 1 && addStatus.product
    ? productSubtotal(variant, qty, view, pro)
    : null;
  const subtotalRow = subtotal && (
    <div className="product-subtotal" role="status">
      <span>{tt("Pour {n} articles, hors livraison", { n: qty })}</span>
      <strong>{money(subtotal.cents)} {tt(subtotal.kind)}</strong>
    </div>
  );
  useEffect(() => {
    const el = addBox.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setAddVisible(e.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, [addBox.current]);
  const [shown, setShown] = useState<number | null>(null);
  const photo = images[shown ?? 0];
  const preview = photo && (photoDeCarte(photo.url) ?? sized(photo.url, 600));
  const [viewer, setViewer] = useState<{ url: string; src: string; trigger: HTMLButtonElement }>();
  const [asking, setAsking] = useState<RequestKind | null>(null);
  const canAdd = !readOnly && (quotes.length > 0 || canQuote);

  return (
    <main className="workspace">
      <Breadcrumb
        items={[
          product.sparePart
            ? { label: "Pièces détachées", to: keepQuote("/app/catalogue?rayon=pieces") }
            : { label: "Catalogue", to: keepQuote("/app/catalogue") },
          { label: product.vendor, to: brand },
          ...(category
            ? [{ label: category, to: family }]
            : []),
          { label: product.title },
        ]}
      />
      {demo && <p className="demo-ribbon">{tt("Démonstration · catalogue fictif")}</p>}
      <div className="product-layout">
        <section className="product-gallery" aria-label={tt("Photos")}>
          <div className="product-photo">
            {photo ? (
              <button
                type="button"
                className="product-photo-open"
                data-no-steady=""
                onClick={(e) => {
                  const image = e.currentTarget.querySelector<HTMLImageElement>("img[data-charge]");
                  setViewer({ url: photo.url, src: image?.currentSrc || preview, trigger: e.currentTarget });
                }}
                aria-label={tt("Agrandir la photo de {title}", { title: product.title })}
                style={{ backgroundImage: `url("${preview}")` }}
              >
                <img
                  key={photo.url}
                  ref={photoChargee}
                  onLoad={(e) => photoChargee(e.currentTarget)}
                  onError={(e) => photoChargee(e.currentTarget)}
                  src={sized(photo.url, 1200)}
                  srcSet={widths(photo.url, [700, 1200])}
                  sizes={`(max-width: ${jeton("--rupture-820")}) ${jeton("--taille-100vw")}, ${jeton("--taille-700")}`}
                  alt={photo.alt}
                />
                <span className="product-photo-zoom" aria-hidden="true">
                  <svg className="icone-14" viewBox="0 0 16 16">
                    <path
                      d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  {tt("Agrandir")}
                </span>
              </button>
            ) : (
              <span className="catalogue-nophoto">
                {product.vendor}
                <small>{tt("Photo à venir")}</small>
              </span>
            )}
          </div>
          {images.length > 1 && (
            <div className="product-thumbs">
              {images.map((img, i) => (
                <button
                  key={img.url}
                  type="button"
                  className={photo?.url === img.url ? "active" : ""}
                  aria-pressed={photo?.url === img.url}
                  onClick={() => setShown(i)}
                  aria-label={tt("Photo {v1}", { v1: i + 1 })}
                >
                  <img src={sized(img.url, 160)} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          )}
        </section>
        <section className="product-info">
          <div className="product-titles">
            {/* Champs relationnels (Cyril, 14/12/2026) : la marque, la
                catégorie et le designer ouvrent leur page, en plus du fil
                d'Ariane. */}
            <p className="product-relations">
              <Link to={brand} className="product-relation-brand">
                {product.vendor}
              </Link>
              {category && (
                <Link to={family}>{category}</Link>
              )}
              {designer && (
                <Link to={keepQuote(designerHref(designer))}>{tt("par {designer}", { designer })}</Link>
              )}
            </p>
            <h1>{tidy(product.title)}</h1>
          </div>
          {variant && (
            <div className="product-price-row">
              <p className="product-price">
                {unitPrice(true)}
              </p>
              <PriceViewMenu />
            </div>
          )}
          <LeadLine
            // SAFETY: le loader renvoie un LeadInfo, aplati en JSON sans perte.
            lead={lead as LeadInfo}
            onAsk={readOnly ? undefined : () => setAsking("delai")} />
          {!!product.hiddenVariants && (
            <p className="notice">
              {(product.hiddenVariants > 1 ? tt("{hiddenVariants} finitions masquées, données incomplètes.", { hiddenVariants: product.hiddenVariants }) : tt("{hiddenVariants} finition masquée, données incomplètes.", { hiddenVariants: product.hiddenVariants }))}
              {!readOnly && (
                <button type="button" className="text-button" onClick={() => setAsking("prix")}>
                  {tt("Demander un prix")}
                </button>
              )}
            </p>
          )}
          <FinishPicker
            options={product.options}
            variants={product.productVariants}
            value={variant?.id || ""}
            onChange={(id) => {
              setVariantId(id);
              setShown(null);
            }}
          />
          {variant && stockFor(samples, product, variant.options).length > 0 && (
            <p className="stock-badge">
              {tx("Échantillon au magasin d'Uccle. {lien}", { lien: <Link to="/app/echantillons/magasin">{tt("Voir la liste")}</Link> })}
            </p>
          )}
          {product.priceCategories && (
            <PriceCategoriesTable
              categories={product.priceCategories}
              finish={variant?.title ?? ""}
            />
          )}
          {(canAdd || (variant && canSample)) && (
            <div className="product-actions" ref={addBox}>
              {canAdd && variant && (
                <AddToQuote
                  initialPanel={panel}
                  quotes={quotes}
                  variantId={variant.id}
                  qty={qty}
                  onQty={setQty}
                  canCreate={canQuote}
                  subtotal={subtotalRow}
                  onStatus={setAddStatus}
                />
              )}
              {variant && canSample && (
                <SampleButton
                  item={{
                    variantId: variant.id,
                    productId: product.numericId,
                    vendor: product.vendor,
                    title: product.title,
                    finish: variant.title === "Default Title" ? "" : variant.title,
                    sku: variant.sku,
                    image: variant.image || product.images[0]?.url || "",
                  }}
                />
              )}
            </div>
          )}
          {result?.ok && (
            <p role="status" className="success">
              {tt(result.ok)}
              {result.quote && <Link to={`/app/quotes/${result.quote}`}>{tt("Ouvrir le devis")}</Link>}
            </p>
          )}
          {result?.error && (
            <p role="alert" className="error">
              {tt(result.error)}
            </p>
          )}
          {canAdd && variant && !addVisible && (
            <div className="product-sticky" role="region" aria-label={tt("Ajout rapide")}>
              <div className="product-sticky-what">
                <strong>
                  {variant.title === "Default Title" ? product.title : variant.title}
                </strong>
                <span>
                  {unitPrice()}
                </span>
              </div>
              <div className="stepper" role="group" aria-label={tt("Quantité")}>
                <button type="button" aria-label={tt("Moins")} onClick={() => setQty(Math.max(1, qty - 1))}>
                  −
                </button>
                <output aria-live="polite">{qty}</output>
                <button type="button" aria-label={tt("Plus")} onClick={() => setQty(Math.min(10000, qty + 1))}>
                  +
                </button>
              </div>
              <button className="primary" form="product-add" disabled={addStatus.blocked}>
                {tt("Ajouter")}
              </button>
              {subtotalRow}
            </div>
          )}
          {product.models3d && (
            <Models3dBlock
              models={product.models3d}
              title={product.title}
              productId={product.numericId}
              onRequest={readOnly ? undefined : () => setAsking("models3d")}
            />
          )}
          <ProductDetails
            groups={product.specs}
            keepQuote={keepQuote}
            description={product.description}
            vendor={product.vendor}
          />
          {variant?.sku && (
            <p className="product-ref">{tx("Référence {sku}", { sku: variant.sku })}</p>
          )}
        </section>
      </div>
      {viewer && images.length > 0 && (
        <PhotoViewer
          trigger={viewer.trigger}
          images={images}
          index={shown ?? 0}
          preview={viewer.url === photo?.url ? viewer.src : undefined}
          onIndex={setShown}
          onClose={() => setViewer(undefined)}
          title={product.title}
        />
      )}
      {asking && (
        <Suspense fallback={null}>
          <RequestDialog
            kind={asking}
            kinds={[asking]}
            product={{ id: product.numericId, title: variant && variant.title !== "Default Title" ? `${product.title} · ${variant.title}` : product.title }}
            quotes={quotes.map((q) => ({ id: q.id, title: q.title }))}
            quote={panel ? String(panel.id) : ""}
            onClose={() => setAsking(null)}
          />
        </Suspense>
      )}
    </main>
  );
}

/**
 * « Échantillon » (audit architecte, constat 11) : un clic met la finition
 * dans le panier d'échantillons, gardé en base ; le panneau latéral s'ouvre.
 */
function SampleButton({ item }: { item: SampleItemInput }) {
  const { t } = useT();
  const basket = useSampleBasket();
  const [open, setOpen] = useState(false);
  const inside = basket.items?.some((i) => i.variantId === item.variantId) ?? false;
  const count = basket.items?.length ?? 0;
  return (
    <>
      <button
        type="button"
        className="product-sample"
        aria-pressed={inside}
        disabled={basket.items === null}
        onClick={() => {
          if (!inside) basket.add(item);
          setOpen(true);
        }}
      >
        {inside ? t("Dans vos échantillons") : t("Échantillon")}
        {count > 0 && <span className="product-sample-count">{count}</span>}
      </button>
      {open && <SampleBasketPanel basket={basket} onClose={() => setOpen(false)} />}
    </>
  );
}


/** Constat 11 : le délai et d'où il vient ; sinon « À confirmer », avec une demande. */
function LeadLine({ lead, onAsk }: { lead: LeadInfo; onAsk?: () => void }) {
  const { t, tx, lang } = useT();
  const ask = onAsk && (
    <button type="button" className="text-button" onClick={onAsk}>
      {t("Demander un délai ferme")}
    </button>
  );
  if (lead.kind === "product")
    return <p className="product-lead">{lead.text}</p>;
  if (lead.kind === "brand")
    return (
      <p className="product-lead" title={lead.setOn ? t("Estimation de la marque, notée le {v1}", { v1: screenDay(lang, lead.setOn) }) : undefined}>
        {tx("Délai : {text} (estimation) {lien}", { text: lead.text, lien: ask ?? "" })}
      </p>
    );
  return (
    <p className="product-lead">
      {tx("Délai : à confirmer. {lien}", { lien: ask ?? "" })}
    </p>
  );
}

export function ErrorBoundary() {
  const { t } = useT();
  const error = useRouteError();
  const app = useRouteLoaderData<typeof import("./app").loader>("routes/app");
  const { id } = useParams();
  const { search, state } = useLocation();
  const navigate = useNavigate();
  const navigation = useNavigationType();
  const status = isRouteErrorResponse(error) ? error.status : 500;

  // La page parente traite les refus d’accès et l’authentification Shopify.
  if (status === 401 || status === 403 || (isRouteErrorResponse(error) && rawText(error.data)?.includes("<")))
    throw error;

  const quote = new URLSearchParams(search).get(QUOTE_PARAM);
  const validQuote = quote && /^[1-9]\d*$/.test(quote) && Number.isSafeInteger(Number(quote));
  const target = app?.canQuote && (quote === NO_QUOTE || validQuote) ? quote : null;
  const canAsk = app?.canQuote && app.user && app.user.role !== "admin" && app.user.id > 0;
  const product = id && /^\d{1,20}$/.test(id) ? `&produit=${id}` : "";
  const detail = status === 502
    ? t("Les données de cette fiche sont incomplètes dans Shopify.")
    : status === 503
      ? t("Shopify n'a pas répondu. Réessayez dans un instant.")
      : t("Rechargez la page, ou prévenez Mikado Pro.");

  return (
    <main className="workspace error-page">
      <div className="error-card">
        <p className="error-code">
          {status === 404 ? t("Erreur 404") : t("Fiche indisponible")}
        </p>
        <h1>
          {status === 404
            ? t("Produit introuvable")
            : t("Cette fiche ne s'ouvre pas")}
        </h1>
        <p>
          {status === 404
            ? t("Produit retiré, ou lien incomplet.")
            : t("{detail} Les autres fiches restent accessibles.", { detail })}{" "}
          {navigation === "PUSH" && state === "catalogue" && (
            <button type="button" className="text-button" onClick={() => navigate(-1)}>
              {t("Revenir à la recherche")}
            </button>
          )}
        </p>
        <form method="get" action="/app/catalogue" role="search">
          {target && <input type="hidden" name={QUOTE_PARAM} value={target} />}
          <label>
            {t("Rechercher un produit")}
            <input type="search" name="q" maxLength={150} placeholder={t("Produit, designer…")} />
          </label>
          <div className="error-actions">
            <button type="submit" className="button primary">{t("Rechercher")}</button>
            {canAsk && (
              <a className="button" href={`/app/demandes?type=prix${product}`}>
                {t("Demander un prix")}
              </a>
            )}
            <a className="button" href={catalogueLinks(target)("/app/catalogue")}>
              {t("Ouvrir le catalogue")}
            </a>
          </div>
        </form>
      </div>
    </main>
  );
}
