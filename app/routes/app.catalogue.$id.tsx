import { showSparePartsNav } from "../domain/spare-parts";
import { coverVariant, productGallery } from "../domain/product-photos";
import { z } from "zod";
import { ChoiceLists, ProductChoices, useProductChoices } from "../components/catalog/ProductChoices";
import { catalogueTitle } from "../domain/dimensions";
import { productQuotesHref, tagHref, tagLabel } from "../domain/relations";
import { linkedQuoteCount } from "../services/quotes.server";
import { Toggle } from "~/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { rawText, type FormValue } from "../domain/form-value";
import { screenDay } from "../i18n/core";
import { categoryOfProduct } from "../domain/categories";
import { tidy } from "../domain/typography";
import { useEffect, useRef, useState } from "react";
import { Breadcrumb } from "../components/Breadcrumb";
import {
  Link,
  data,
  redirect,
  useActionData,
  useLoaderData,
  useRouteLoaderData,
  useLocation,
  useParams,
  useRouteError,
  isRouteErrorResponse,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import {
  canCreateQuotes,
  catalogReadOnly,
  canAccessSamples, context,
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
import { currentQuotePanel, quotePanel, quoteParam } from "../services/current-quote.server";
import { readForm } from "../services/form.server";
import { publicMessage } from "../services/errors.server";
import db from "../db.server";
import { brandData } from "../services/brand-data.server";
import { leadInfo, type LeadInfo } from "../domain/lead-source";
import { catalogueLinks, NO_QUOTE, placementFromForm } from "../domain/add-target";
import { sized, widths } from "../components/catalog/image";
import { photoDeCarte } from "../lib/photo-catalogue";
import { ProductDetails, designerOf } from "../components/catalog/Specs";
import { brandHref, categoryHref, designerHref } from "../domain/relations";
import { FinishPicker } from "../components/catalog/FinishPicker";
import { PriceCategoriesTable } from "../components/catalog/PriceCategories";
import { Models3dBlock } from "../components/catalog/Models3d";
import { PriceViewMenu } from "../components/PriceViewMenu";
import { CataloguePrice } from "../components/ProPrice";
import { pageTitle } from "../domain/brand";
import { AddToQuote, type AddResult } from "../components/catalog/AddToQuote";
import { useSampleBasket } from "../components/samples/useSampleBasket";
import type { RequestKind } from "../domain/requests";
import { stockForProduct } from "../services/sample-stock.server";
import { stockByVariant } from "../domain/sample-stock";
import { useT } from "../i18n/react";
import type { SampleItemInput } from "../domain/samples";
import { jeton } from "../design/jetons";
import { Button } from "~/components/ui/button";
import { deferredDialog, PhotoViewer, RequestDialog } from "../components/ui/LazyDialogs";

const SampleBasketPanel = deferredDialog(() => import("../components/samples/SampleBasket").then((m) => m.SampleBasketPanel));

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

  const [quotes, target, brand, samples, { usualLeadTimes }, related] = await Promise.all([
    readOnly ? [] : openQuotes(c.shop, ownerScope(c)),
    readOnly ? null : currentQuotePanel(request, c.shop, ownerScope(c)),
    db.brandSetting
      .findUnique({
        where: { vendor: product.vendor },
        select: { leadTime: true, updatedAt: true },
      })
      .catch(() => null),
    canAccessSamples(c) ? stockForProduct(product) : [],
    brandData(),
    linkedQuoteCount(c.shop, ownerScope(c), { product }),
  ]);
  const lead = leadInfo(product, brand, usualLeadTimes);
  // Pièces et produits des devis récents : le panneau d'ajout les propose
  // sans recharger la page quand on change de devis.
  const others = await Promise.all(
    quotes
      .filter((q) => q.id !== target?.id)
      .slice(0, 7)
      .map((q) => quotePanel(c.shop, q.id, ownerScope(c)).catch(() => null)),
  );
  const panels = [target, ...others].flatMap((p) =>
    !p
      ? []
      : {
      id: p.id,
      title: p.title,
      sections: p.sections.map((x) => ({
        id: x.id,
        title: x.title,
        groups: x.groups.map((g) => ({ id: g.id, name: g.name })),
      })),
    },
  );
  // Les échantillons de la marque et de Kvadrat peuvent représenter des
  // milliers de lignes. La fiche n'a besoin que des variantes disponibles.
  const stock = stockByVariant(samples, product, product.productVariants);
  const wanted = new URL(request.url).searchParams.get("variante") || "";
  const initial =
    product.productVariants.find((v) => v.id.endsWith(`/${wanted}`))?.id ||
    coverVariant(product.image, product.productVariants)?.id ||
    product.productVariants[0]?.id;
  return {
    product,
    photoSizes: `(max-width: ${jeton("--rupture-820")}) ${jeton("--taille-100vw")}, ${jeton("--taille-700")}`,
    related,
    category: product.productType ? categoryOfProduct(product) : "",
    quotes,
    catalogueTarget: target ? String(target.id) : quoteParam(request) !== null ? NO_QUOTE : null,
    panels,
    initial,
    lead,
    sampleVariants: product.productVariants.flatMap((v, i) => stock[i].length ? [v.id] : []),
    demo: c.demo,
    canQuote: canCreateQuotes(c),
    canSample: canAccessSamples(c) && canCreateQuotes(c) && !!c.user && c.user.id > 0,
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
    target = String(form.get("quote") ?? "new");
  // Avant l’hydratation, « Ajouter » doit aussi laisser le choix de la finition et de la pièce.
  if (form.has("retour") && (c.user?.role === "architect" || target === NO_QUOTE)) {
    const search = new URLSearchParams({ devis: target, ajout: "1", variante: String(form.get("variant")).split("/").pop() || "" });
    throw redirect(`/app/catalogue/${product.numericId}?${search}#product-add`);
  }
  if (!target || target === NO_QUOTE) return { ok: "", error: "Choisissez un devis." };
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
        otherLines: z.array(z.string().uuid()).max(100).parse(form.getAll("otherLine")),
      });
      return { ok: "Ajout annulé.", error: "" };
    }
    const { id, lineId, lines } = await addToQuote({
      shop: c.shop,
      admin: c.admin,
      owner: ownerScope(c),
      ownerId: c.user?.id || null,
      product,
      variantId: String(form.get("variant")),
      qty: Number(form.get("qty")),
      quoteId: target === "new" ? "new" : Number(target),
      placement: parsePlacement(placementFromForm(form)),
      rooms: form.get("room") === "project" || form.get("distribute") === "1"
        ? z.array(z.string().min(1).max(100)).max(100).parse(form.getAll("roomId")) : undefined,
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
      lines,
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

// En cas d'échec réseau, conserver la photo déjà visible sur la carte.
function photoChargee(image: HTMLImageElement | null) {
  if (!image?.complete) return;
  image.toggleAttribute("data-charge", image.naturalWidth > 0);
  image.style.display = image.naturalWidth ? "" : "none";
}

export default function Product() {
  const { t: tt, tx } = useT();

  const { product, photoSizes, related, category, quotes, panels, catalogueTarget, initial, lead, sampleVariants, demo, canQuote, canSample, readOnly } =
    useLoaderData<typeof loader>();
  // Envoi sans JavaScript : la page revient avec le résultat.
  const result: AddResult | undefined = useActionData<typeof action>();
  // Pages liées : marque, catégorie et designer (domain/relations.ts).
  const user = useRouteLoaderData<typeof import("./app").loader>("routes/app")?.user;
  const rayon = { pieces: product.sparePart && showSparePartsNav(user) };
  const choices = useProductChoices();
  const { name, size } = catalogueTitle(product.title);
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
  const images = productGallery(product, variant);
  // Constat 18 : sur téléphone, un bandeau compact (finition, prix, quantité,
  // ajout) reste en bas tant que le panneau d'ajout est hors de vue.
  const addBox = useRef<HTMLDivElement>(null);
  const [addVisible, setAddVisible] = useState(true);
  useEffect(() => {
    const el = addBox.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setAddVisible(e.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, [addBox.current]);
  const [shown, setShown] = useState<number | null>(null);
  // Une navigation depuis la palette ou le panier peut rouvrir la même
  // adresse après un changement de finition fait sur la fiche.
  const { key } = useLocation();
  useEffect(() => {
    setVariantId(initial);
    setShown(null);
    setQty(1);
  }, [key, initial]);
  const photo = images[shown ?? 0];
  const preview = photo && (photoDeCarte(photo.url) ?? sized(photo.url, images.length > 1 ? 160 : 600));
  const [viewer, setViewer] = useState<HTMLButtonElement>();
  const [loaded, setLoaded] = useState<{ url: string; src: string }>();
  const [asking, setAsking] = useState<RequestKind | null>(null);
  const canAdd = !readOnly && (panels.length > 0 || quotes.length > 0 || canQuote);

  return (
    <main className="workspace">
      <Breadcrumb
        items={[
          rayon.pieces
            ? { label: tt("Pièces détachées"), to: keepQuote("/app/catalogue?rayon=pieces") }
            : { label: tt("Catalogue"), to: keepQuote("/app/catalogue") },
          { label: product.vendor, to: brand },
          ...(category && (!product.sparePart || rayon.pieces)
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
                  if (image?.currentSrc) setLoaded({ url: photo.url, src: image.currentSrc });
                  setViewer(e.currentTarget);
                }}
                aria-label={tt("Agrandir la photo de {title}", { title: product.title })}
                style={{ backgroundImage: `url("${preview}")` }}
              >
                <img
                  key={photo.url}
                  ref={photoChargee}
                  onLoad={(e) => {
                    photoChargee(e.currentTarget);
                    if (viewer) setLoaded({ url: photo.url, src: e.currentTarget.currentSrc });
                  }}
                  onError={(e) => photoChargee(e.currentTarget)}
                  src={sized(photo.url, 1200)}
                  srcSet={widths(photo.url, [700, 1200])}
                  sizes={photoSizes}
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
                <small>{tt("Photo à venir")}</small>
              </span>
            )}
          </div>
          {!variant?.image && photo && coverVariant(photo.url, product.productVariants) && (
            <p className="fiche-texte">{tt("Photo d’une autre finition")}</p>
          )}
          {images.length > 1 && (
            <ToggleGroup
              type="single"
              className="product-thumbs w-full"
              spacing={2}
              value={String(shown ?? 0)}
              aria-label={tt("Photos de {title}", { title: product.title })}
              onValueChange={(next) => { if (next) setShown(Number(next)); }}
            >
              {images.map((img, i) => (
                <ToggleGroupItem
                  key={img.url}
                  value={String(i)}
                  className="size-16 p-1 data-[state=off]:opacity-70 hover:opacity-100"
                  aria-label={tt("Photo {v1}", { v1: i + 1 })}
                >
                  <img src={sized(img.url, 160)} alt="" loading="lazy" />
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
        </section>
        <section className="product-info">
          <div className="product-titles">
            {/* Champs relationnels (Cyril, 14/12/2026) : la marque, la
                catégorie et le designer ouvrent leur page, en plus du fil
                d'Ariane. */}
            <p className="product-relations">
              <Link to={brand} className="product-relation-brand">{product.vendor}</Link>
              {category && (
                <Link to={family}>{category}</Link>
              )}
              {designer && (
                <Link to={keepQuote(designerHref(designer, product.vendor, rayon))}>{tt("par {designer}", { designer })}</Link>
              )}
            </p>
            <h1>{tidy(name)}</h1>
            {size && <p>{tidy(size)}</p>}
            {choices.enabled && <div className="detail-selection">
              <ProductChoices detail choices={choices} id={product.numericId} title={product.title} />
              <ChoiceLists detail choices={choices} target={catalogueTarget} />
            </div>}
            {!!(product.publicTags?.length || related) && (
              <div className="related-paths">
                {product.publicTags?.map((tag) => (
                  <Link key={tag} className="catalogue-tag" to={keepQuote(tagHref(tag, rayon))}>{tagLabel(tag)}</Link>
                ))}
                {related > 0 && (
                  <Link className="related-quotes" to={productQuotesHref(product.numericId)}>{tt("Devis liés")} · {related}</Link>
                )}
              </div>
            )}
          </div>
          {variant && (
            <div className="product-price-row">
              <p className="product-price">
                <CataloguePrice cents={variant.price} className="inline" reserveViews />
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
                <Button variant="link" type="button" onClick={() => setAsking("prix")}>
                  {tt("Demander un prix")}
                </Button>
              )}
            </p>
          )}
          <FinishPicker
            key={`options-${product.numericId}`}
            options={product.options}
            variants={product.productVariants}
            value={variant?.id || ""}
            onChange={(id) => {
              setVariantId(id);
              setShown(null);
            }}
          />
          {variant && sampleVariants.includes(variant.id) && (
            <p className="stock-badge">
              {tx("Échantillon au magasin d'Uccle. {lien}", { lien: <Link to={keepQuote("/app/echantillons?onglet=magasin")}>{tt("Voir la liste")}</Link> })}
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
                  target={catalogueTarget === NO_QUOTE ? null : catalogueTarget}
                  panels={panels}
                  quotes={quotes}
                  variantId={variant.id}
                  qty={qty}
                  onQty={setQty}
                  canCreate={canQuote}
                  disabled={!variant}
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
                    image: images[0]?.url || "",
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
                  <CataloguePrice cents={variant.price} className="inline" />
                </span>
              </div>
              <div className="stepper" role="group" aria-label={tt("Quantité")}>
                <Button variant="secondary" type="button" aria-label={tt("Moins")} onClick={() => setQty(Math.max(1, qty - 1))}>
                  −
                </Button>
                <output aria-live="polite">{qty}</output>
                <Button variant="secondary" type="button" aria-label={tt("Plus")} onClick={() => setQty(Math.min(10000, qty + 1))}>
                  +
                </Button>
              </div>
              <Button type="button" aria-controls="product-add" onClick={() => {
                const panel = addBox.current?.querySelector("details.product-add");
                if (!(panel instanceof HTMLDetailsElement)) return;
                panel.open = true;
                panel.scrollIntoView({ block: "center" });
                requestAnimationFrame(() => {
                  if (panel.open) panel.querySelector<HTMLElement>('[data-field="quote"], select[name="quote"]')?.focus({ preventScroll: true });
                });
              }}>
                {tt("Ajouter")}
              </Button>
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
            key={product.numericId}
            drawings={product.dimensionDrawings}
            spareParts={product.spareParts}
            variant={variant}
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
          trigger={viewer}
          images={images}
          index={shown ?? 0}
          preview={loaded && loaded.url === photo?.url ? loaded.src : preview}
          onIndex={setShown}
          onClose={() => setViewer(undefined)}
          title={product.title}
        />
      )}
      {asking && (
        <RequestDialog
          kind={asking}
          kinds={[asking]}
          product={{ id: product.numericId, title: variant && variant.title !== "Default Title" ? `${product.title} · ${variant.title}` : product.title }}
          quotes={quotes.map((q) => ({ id: q.id, title: q.title }))}
          quote={catalogueTarget && catalogueTarget !== NO_QUOTE ? catalogueTarget : ""}
          onClose={() => setAsking(null)}
        />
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
      <Toggle
        className="product-sample h-auto min-h-control whitespace-normal"
        pressed={inside}
        disabled={basket.items === null}
        onPressedChange={() => {
          if (!inside) basket.add(item);
          setOpen(true);
        }}
      >
        {inside ? t("Dans vos échantillons") : t("Échantillon")}
        {count > 0 && <span className="product-sample-count text-foreground">{count}</span>}
      </Toggle>
      {open && <SampleBasketPanel basket={basket} onClose={() => setOpen(false)} />}
    </>
  );
}


/** Constat 11 : le délai et d'où il vient ; sinon « À confirmer », avec une demande. */
function LeadLine({ lead, onAsk }: { lead: LeadInfo; onAsk?: () => void }) {
  const { t, tx, lang } = useT();
  const ask = onAsk && (
    <Button variant="link" type="button" onClick={onAsk}>
      {t("Demander un délai ferme")}
    </Button>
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

/**
 * Constat 06 : une fiche qui ne s'ouvre pas le dit, garde la recherche à un
 * clic et propose une demande de prix sur cette référence.
 */
export function ErrorBoundary() {
  const { t } = useT();
  const error = useRouteError();
  const { id = "" } = useParams();
  // Réponse d'authentification Shopify (HTML) : traitée par la page parente.
  const message = isRouteErrorResponse(error) && typeof error.data === "string" ? error.data : null;
  if (message?.includes("<")) throw error;
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const detail = message ?? "Cette fiche n'a pas pu s'afficher.";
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
            : t("{detail} Les autres fiches restent accessibles.", { detail })}
        </p>
        <div className="error-actions">
          <Button
            type="button"
            onClick={() => history.back()}
          >
            {t("Revenir à la recherche")}
          </Button>
          <a className="button" href={`/app/demandes?type=prix&produit=${encodeURIComponent(id)}`}>
            {t("Demander un prix")}
          </a>
          <a className="button" href="/app/catalogue">
            {t("Ouvrir le catalogue")}
          </a>
        </div>
      </div>
    </main>
  );
}
