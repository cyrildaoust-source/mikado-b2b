import { screenIntl } from "../i18n/core";
import { categoryOfProduct } from "../domain/categories";
import { tidy } from "../domain/typography";
import { useEffect, useRef, useState } from "react";
import { Breadcrumb } from "../components/Breadcrumb";
import {
  Form,
  Link,
  data,
  useActionData,
  useLoaderData,
  useNavigation,
  useRouteError,
  isRouteErrorResponse,
  useSubmit,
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
import {
  currentQuoteId,
  currentQuotePanel,
  quotePanel,
  rememberQuote,
} from "../services/current-quote.server";
import { readForm } from "../services/form.server";
import { requestModels3d } from "../services/models3d-request.server";
import { presentation } from "../services/pro-price.server";
import db from "../db.server";
import { DEFAULT_LEAD_TIMES } from "../domain/brand-page";
import { leadInfo, leadRequest, type LeadInfo } from "../domain/lead-source";
import { addPicked, readSelection, removePicked } from "../lib/selection";
import { money } from "../domain/format";
import { sized, widths } from "../components/catalog/image";
import { PhotoViewer } from "../components/catalog/PhotoViewer";
import { marquerChargee, photoDeCarte } from "../lib/mouvement";
import { SpecsBlock } from "../components/catalog/Specs";
import { FinishPicker } from "../components/catalog/FinishPicker";
import { PriceCategoriesTable } from "../components/catalog/PriceCategories";
import { Models3dBlock } from "../components/catalog/Models3d";
import { PriceViewMenu } from "../components/PriceViewMenu";
import { CataloguePrice } from "../components/ProPrice";
import { pageTitle } from "../domain/brand";
import { readRoom } from "../lib/room-choice";
import { stockForProduct } from "../services/sample-stock.server";
import { stockFor } from "../domain/sample-stock";
import { useT } from "../i18n/react";

export const meta = ({ data }: { data?: { product?: { title: string } } }) => [
  { title: pageTitle(`${data?.product?.title || "Produit"}`) },
];

export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  // Compte Mikado Deco : fiche en consultation, sans « Ajouter à » ni devis
  // ouvert à côté (Cyril, 13/12/2026).
  const readOnly = catalogReadOnly(c);
  // Constat 06 : une erreur Shopify ou une fiche illisible reste explicite.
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
  const [quotes, panel, brand, samples] = await Promise.all([
    readOnly ? [] : openQuotes(c.shop, ownerScope(c)),
    readOnly ? null : currentQuotePanel(request, c.shop, ownerScope(c)),
    db.brandSetting
      .findUnique({
        where: { vendor: product.vendor },
        select: { leadTime: true, updatedAt: true },
      })
      .catch(() => null),
    stockForProduct(product),
  ]);
  const lead = leadInfo(product, brand, DEFAULT_LEAD_TIMES);
  // Constat 13 : en présentation, la liste « Ajouter à » ne montre que le
  // devis ouvert, jamais les projets des autres clients.
  const shown = presentation(request)
    ? quotes.filter((q) => q.id === panel?.id)
    : quotes;
  const wanted = new URL(request.url).searchParams.get("variante") || "";
  const initial =
    product.productVariants.find((v) => v.id.endsWith(`/${wanted}`))?.id ||
    product.productVariants[0]?.id;
  return {
    product,
    quotes,
    panel,
    initial,
    lead,
    samples,
    demo: c.demo,
    canQuote: canCreateQuotes(c),
    readOnly,
  };
}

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
  if (form.get("intent") === "models3d") {
    if (!c.user || c.demo) return { models3d: { ok: false, error: "mail" as const } };
    return {
      models3d: await requestModels3d({
        user: c.user,
        shop: c.shop,
        product,
        formats: form.getAll("format"),
        note: form.get("note"),
      }),
    };
  }
  if (target === "new" && !canCreateQuotes(c))
    return {
      ok: "",
      error: "Le compte Mikado Deco ne crée pas de devis.",
    };
  if (form.get("intent") === "close")
    return data(
      { ok: "", error: "" },
      { headers: { "Set-Cookie": await rememberQuote(null) } },
    );
  const open = await currentQuoteId(request);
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
      placement: parsePlacement(String(form.get("placement") || "")),
    });
    // On reste sur la fiche : le devis choisi devient le devis ouvert à côté.
    const result = {
      ok: "Ajouté au devis.",
      error: "",
      quote: id,
      line: lineId,
    };
    if (id === open) return result;
    return data(result, { headers: { "Set-Cookie": await rememberQuote(id) } });
  } catch (e) {
    return {
      ok: "",
      error:
        e instanceof Error && e.name !== "ZodError"
          ? e.message
          : "Ajout impossible. Rechargez la page et réessayez.",
    };
  }
}

const sameImage = (a: string, b: string) => a.split("?")[0] === b.split("?")[0];

type Target = {
  quote: string;
  placement: string;
  label: string;
  button: string;
};

export default function Product() {
  const { t: tt, tx } = useT();
  const { product, quotes, panel, initial, lead, samples, demo, canQuote, readOnly } =
    useLoaderData<typeof loader>();
  const [quoteId, setQuoteId] = useState(
    String(panel?.id ?? quotes[0]?.id ?? "new"),
  );
  const [placement, setPlacement] = useState("end");
  // Pièce choisie dans la barre du catalogue : la fiche la propose d'abord.
  useEffect(() => {
    if (!panel) return;
    const id = readRoom(panel.id);
    if (id && panel.sections.some((s) => s.id === id))
      setPlacement(`section:${id}`);
  }, [panel?.id]);
  const inPanel = panel !== null && quoteId === String(panel.id);
  const result = useActionData<typeof action>();
  const nav = useNavigation();
  const busy = nav.state !== "idle";
  const undoing = busy && nav.formData?.get("intent") === "undo";
  const submit = useSubmit();
  // Un clic dans le devis ouvert ajoute tout de suite le produit à cet endroit.
  const [here, setHere] = useState("");
  const [hereAt, setHereAt] = useState("");
  const addHere = (where: string, label: string) => {
    if (!panel || !variant || busy) return;
    setHere(label);
    // Le bouton principal garde sa cible : un second clic n'ajoute pas une
    // deuxième alternative par mégarde.
    setHereAt(where);
    submit(
      {
        variant: variant.id,
        qty: String(qty),
        quote: String(panel.id),
        placement: where,
      },
      { method: "post", preventScrollReset: true },
    );
  };
  const [variantId, setVariantId] = useState(initial);
  const [qty, setQty] = useState(1);
  const variant =
    product.productVariants.find((v) => v.id === variantId) ||
    product.productVariants[0];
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
  // Constat 18 : sur téléphone, un bandeau compact (finition, prix, cible,
  // quantité, ajout) reste en bas tant que le formulaire d'ajout est hors de vue.
  const addForm = useRef<HTMLFormElement>(null);
  const [addVisible, setAddVisible] = useState(true);
  useEffect(() => {
    const el = addForm.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setAddVisible(e.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, [addForm.current]);
  const [shown, setShown] = useState<number | null>(null);
  const photo = images[shown ?? 0];
  const [viewer, setViewer] = useState(false);

  // Un seul choix « Ajouter à » : devis, pièce, alternative, option.
  const targets: { group: string; items: Target[] }[] = [];
  if (panel) {
    for (const section of panel.sections)
      targets.push({
        group: `${panel.title} · ${section.title}`,
        items: [
          {
            quote: String(panel.id),
            placement: `section:${section.id}`,
            label: `Nouveau produit dans ${section.title}`,
            button: `Ajouter dans ${section.title}`,
          },
          ...section.groups.flatMap((g) => [
            {
              quote: String(panel.id),
              placement: `alternative:${g.id}`,
              label: `Alternative à ${g.name}`,
              button: "Ajouter en alternative",
            },
            {
              quote: String(panel.id),
              placement: `option:${g.id}`,
              label: `Option de ${g.name}, hors total`,
              button: "Ajouter en option",
            },
          ]),
        ],
      });
    targets.push({
      group: panel.title,
      items: [
        {
          quote: String(panel.id),
          placement: "end",
          label: panel.sections.length
            ? "À la suite du devis"
            : "Dans le devis",
          button: "Ajouter au devis",
        },
      ],
    });
  }
  const others = quotes.filter((q) => !panel || q.id !== panel.id);
  targets.push({
    group: panel ? "Autres devis" : "Devis",
    items: [
      ...others.map((q) => ({
        quote: String(q.id),
        placement: "end",
        label: `${q.title}${q.customer ? ` · ${q.customer}` : ""} (${q.number})`,
        button: "Ajouter au devis",
      })),
      ...(canQuote
        ? [
            {
              quote: "new",
              placement: "end",
              label: "Nouveau devis",
              button: "Créer un devis avec ce produit",
            },
          ]
        : []),
    ],
  });
  const undo = result && "line" in result && result.line && (
    <button
      type="button"
      className="text-button"
      disabled={busy}
      onClick={() => {
        setHere("");
        submit(
          {
            intent: "undo",
            quote: String(result.quote),
            line: String(result.line),
          },
          { method: "post", preventScrollReset: true },
        );
      }}
    >
      {tt("Annuler")}
    </button>
  );
  const key = (t: { quote: string; placement: string }) =>
    `${t.quote}|${t.placement}`;
  const all = targets.flatMap((g) => g.items);
  // Nombre d'emplacements de chaque devis : le champ « Emplacement » reste
  // en place dès qu'un devis en a plusieurs.
  const placementsPerQuote = new Map<string, number>();
  for (const t of all) placementsPerQuote.set(t.quote, (placementsPerQuote.get(t.quote) ?? 0) + 1);
  const chosen =
    all.find(
      (t) =>
        t.quote === quoteId && t.placement === (inPanel ? placement : "end"),
    ) || all[0];

  return (
    <main className="workspace product-page">
      <Breadcrumb
        items={[
          // Une pièce détachée ramène à son rayon (Cyril, 10/12/2026).
          product.sparePart
            ? { label: "Pièces détachées", to: "/app/catalogue?rayon=pieces" }
            : { label: "Catalogue", to: "/app/catalogue" },
          {
            label: product.vendor,
            to: `/app/catalogue?${product.sparePart ? "rayon=pieces&" : ""}marque=${encodeURIComponent(product.vendor)}`,
          },
          ...(product.productType
            ? [
                {
                  label: categoryOfProduct(product),
                  to: `/app/catalogue?${product.sparePart ? "rayon=pieces&" : ""}marque=${encodeURIComponent(product.vendor)}&famille=${encodeURIComponent(categoryOfProduct(product))}`,
                },
              ]
            : []),
          { label: product.title },
        ]}
      />
      {demo && <p className="demo-ribbon">{tt("Démonstration · catalogue fictif")}</p>}
      <div className={panel ? "product-layout with-quote" : "product-layout"}>
        <section className="product-gallery" aria-label={tt("Photos")}>
          <div className="product-photo">
            {photo ? (
              <button
                type="button"
                className="product-photo-open"
                onClick={() => setViewer(true)}
                aria-label={tt("Agrandir la photo de {title}", { title: product.title })}
                // Arrivée depuis le catalogue : la photo de la carte, à la
                // taille qu'elle a chargée (donc en cache), tient la place
                // pendant que la grande arrive.
                style={{ backgroundImage: `url("${photoDeCarte(photo.url) ?? sized(photo.url, 600)}")` }}
              >
                <img
                  ref={marquerChargee}
                  src={sized(photo.url, 1200)}
                  srcSet={widths(photo.url, [700, 1200])}
                  sizes="(max-width: 820px) 100vw, 700px"
                  alt={photo.alt}
                />
                <span className="product-photo-zoom" aria-hidden="true">
                  <svg viewBox="0 0 16 16" width="14" height="14">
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
            <span className="product-vendor">
              {product.vendor}
              {product.productType ? ` · ${product.productType}` : ""}
            </span>
            <h1>{tidy(product.title)}</h1>
          </div>
          {variant && (
            <div className="product-price-row">
              <p className="product-price">
                <CataloguePrice cents={variant.price} className="inline" />
              </p>
              <PriceViewMenu />
            </div>
          )}
          <LeadLine
            lead={lead as LeadInfo}
            title={product.title}
            sku={variant?.sku ?? ""}
          />
          {!!product.hiddenVariants && (
            <p className="notice">
              {(product.hiddenVariants > 1 ? tt("{hiddenVariants} finitions masquées, données incomplètes.", { hiddenVariants: product.hiddenVariants }) : tt("{hiddenVariants} finition masquée, données incomplètes.", { hiddenVariants: product.hiddenVariants }))}
              <a href={priceRequest(product.numericId, product.title)}>
                {tt("Demander un prix")}
              </a>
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
          {variant && !readOnly && (
            <SelectionToggle
              picked={{
                variantId: variant.id,
                productId: product.numericId,
                vendor: product.vendor,
                title: product.title,
                finish: variant.title === "Default Title" ? "" : variant.title,
                sku: variant.sku,
                price: variant.price,
                image: variant.image || product.images[0]?.url || "",
                dimensions:
                  product.specs
                    .find((g) => g.title === "Dimensions")
                    ?.specs.map((x) => `${x.label} ${x.value}`)
                    .join(" · ") ?? "",
                lead:
                  lead.kind === "product"
                    ? lead.text
                    : lead.kind === "brand"
                      ? `${lead.text} (estimation de la marque)`
                      : "À confirmer",
                addedAt: new Date().toISOString(),
              }}
            />
          )}
          {chosen && (
            <Form
              method="post"
              id="product-add"
              ref={addForm}
              className="product-add"
              onSubmit={() => setHere("")}
            >
              <input type="hidden" name="variant" value={variant?.id} />
              <input type="hidden" name="quote" value={chosen.quote} />
              <input type="hidden" name="placement" value={chosen.placement} />
              {/* Deux choix (audit architecte du 12/12/2026) : d'abord le
                  devis, puis l'emplacement dans ce devis s'il y en a plusieurs. */}
              <label>
                {tt("Ajouter à")}
                <select
                  value={chosen.quote}
                  onChange={(e) => {
                    setQuoteId(e.target.value);
                    setPlacement("end");
                  }}
                >
                  {all
                    .filter(
                      (t, i) => all.findIndex((u) => u.quote === t.quote) === i,
                    )
                    .map((t) => (
                      <option key={t.quote} value={t.quote}>
                        {panel && t.quote === String(panel.id)
                          ? tt("{title} (devis ouvert)", { title: panel.title })
                          : t.label}
                      </option>
                    ))}
                </select>
              </label>
              {/* Le champ reste en place d'un devis à l'autre, grisé quand le
                  devis choisi n'a qu'un emplacement : changer de devis ne fait
                  plus sauter le bouton « Ajouter » (Cyril, 14/12/2026). */}
              {[...placementsPerQuote.values()].some((n) => n > 1) && (
                <label>
                  {tt("Emplacement")}
                  <select
                    disabled={(placementsPerQuote.get(chosen.quote) ?? 0) < 2}
                    aria-describedby={
                      (placementsPerQuote.get(chosen.quote) ?? 0) < 2 ? "emplacement-unique" : undefined
                    }
                    value={key(chosen)}
                    onChange={(e) => {
                      const [q, pl] = e.target.value.split("|");
                      setQuoteId(q);
                      setPlacement(pl);
                    }}
                  >
                    {/* Devis sans autre emplacement : le champ grisé dit où
                        ira le produit, pas le nom du devis déjà choisi au-dessus. */}
                    {(placementsPerQuote.get(chosen.quote) ?? 0) < 2 ? (
                      <option value={key(chosen)}>{tt("À la fin du devis")}</option>
                    ) : targets
                      .map((g) => ({
                        ...g,
                        items: g.items.filter((t) => t.quote === chosen.quote),
                      }))
                      .filter((g) => g.items.length)
                      .map((g) => (
                        <optgroup
                          key={g.group}
                          label={
                            panel && g.group.startsWith(`${panel.title} · `)
                              ? g.group.slice(panel.title.length + 3)
                              : tt("Devis")
                          }
                        >
                          {g.items.map((t) => (
                            <option key={key(t)} value={key(t)}>
                              {t.label}
                            </option>
                          ))}
                        </optgroup>
                      ))
                    }
                  </select>
                </label>
              )}
              {/* Description du choix grisé, hors du libellé : elle ne
                  s'ajoute pas au nom du champ. */}
              {[...placementsPerQuote.values()].some((n) => n > 1) &&
                (placementsPerQuote.get(chosen.quote) ?? 0) < 2 && (
                  <span id="emplacement-unique" className="visually-hidden">
                    {tt("Pas d'autre emplacement dans ce devis")}
                  </span>
                )}
              <div className="product-add-row">
                <div className="stepper" role="group" aria-label={tt("Quantité")}>
                  <button
                    type="button"
                    aria-label={tt("Moins")}
                    onClick={() => setQty(Math.max(1, qty - 1))}
                  >
                    −
                  </button>
                  <input
                    name="qty"
                    type="number"
                    inputMode="numeric"
                    aria-label={tt("Quantité")}
                    min={1}
                    max={10000}
                    value={qty}
                    onChange={(e) =>
                      setQty(
                        Math.min(
                          10000,
                          Math.max(1, Number(e.target.value) || 1),
                        ),
                      )
                    }
                    required
                  />
                  <button
                    type="button"
                    aria-label={tt("Plus")}
                    onClick={() => setQty(Math.min(10000, qty + 1))}
                  >
                    +
                  </button>
                </div>
                <button className="primary product-add-go" title={chosen.button} disabled={busy || !variant}>
                  {chosen.button}
                </button>
              </div>
              {result?.ok && !here && (
                <p role="status" className="success">
                  {result.ok}
                  {undo}
                  {"quote" in result && result.quote && (
                    <Link to={`/app/quotes/${result.quote}`}>
                      {tt("Ouvrir le devis")}
                    </Link>
                  )}
                </p>
              )}
              {result?.error && (
                <p role="alert" className="error">
                  {result.error}
                </p>
              )}
            </Form>
          )}
          {chosen && variant && !addVisible && (
            <div className="product-sticky" role="region" aria-label={tt("Ajout rapide")}>
              <div className="product-sticky-what">
                <strong>
                  {variant.title === "Default Title" ? product.title : variant.title}
                </strong>
                {result?.ok && !here && !busy ? (
                  <span role="status" className="success-text">
                    {result.ok}
                  </span>
                ) : (
                  <span>
                    <CataloguePrice cents={variant.price} className="inline" />
                    <span className="product-sticky-where"> · {chosen.label}</span>
                  </span>
                )}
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
              <button className="primary" form="product-add" disabled={busy}>
                {tt("Ajouter")}
              </button>
            </div>
          )}
          {product.models3d && (
            <Models3dBlock models={product.models3d} title={product.title} productId={product.numericId} />
          )}
          {product.description && (
            <div className="product-description">
              {product.description.split(/\n+/).map((para, i) => (
                <p key={i}>{para}</p>
              ))}
            </div>
          )}
          {variant?.sku && (
            <p className="product-ref">{tx("Référence {sku}", { sku: variant.sku })}</p>
          )}
        </section>
        {product.specs.length > 0 && <SpecsBlock groups={product.specs} />}
        {panel && (
          <aside className="quote-panel" aria-label={tt("Devis ouvert")}>
            <header>
              <small>{tt("Devis ouvert")}</small>
              <strong>{tidy(panel.title)}</strong>
              <span className="quote-panel-total">
                {tx("Total {v1} HTVA", { v1: money(panel.total) })}
              </span>
            </header>
            <div className="quote-panel-scroll">
            {here && (busy || result?.ok || result?.error) && (
              <p
                role={result?.error && !busy ? "alert" : "status"}
                className={result?.error && !busy ? "error" : "success"}
              >
                {busy
                  ? undoing
                    ? tt("Annulation…")
                    : tt("Ajout en cours…")
                  : result?.error || here}
                {!busy && !result?.error && undo}
              </p>
            )}
            {panel.sections.length === 0 && (
              <p className="muted">{tt("Ce devis est encore vide.")}</p>
            )}
            {panel.sections.map((section) => (
              <section key={section.id}>
                <div className="quote-panel-room">
                  <h3>{section.title}</h3>
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy || !variant}
                    aria-label={tt("Ajouter ici, dans {title}", { title: section.title })}
                    onClick={() =>
                      addHere(
                        `section:${section.id}`,
                        `Ajouté dans ${section.title}.`,
                      )
                    }
                  >
                    {tt("+ Ajouter ici")}
                  </button>
                </div>
                <ul>
                  {section.groups.map((g) => (
                    <li
                      key={g.id}
                      className={
                        inPanel &&
                        [placement, hereAt].some(
                          (w) =>
                            w === `alternative:${g.id}` ||
                            w === `option:${g.id}`,
                        )
                          ? "active"
                          : ""
                      }
                    >
                      {g.image ? (
                        <img src={sized(g.image, 96)} alt="" loading="lazy" />
                      ) : (
                        <span className="thumb" />
                      )}
                      <span>
                        {tidy(g.name)}
                        {(g.alternatives > 0 || g.options > 0) && (
                          <small>
                            {[
                              g.alternatives > 0 &&
                                `${g.alternatives} alternative${g.alternatives > 1 ? "s" : ""}`,
                              g.options > 0 &&
                                `${g.options} option${g.options > 1 ? "s" : ""}`,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                        )}
                      </span>
                      <span className="quote-panel-actions">
                        <button
                          type="button"
                          className="text-button"
                          disabled={busy || !variant}
                          aria-label={tt("Ajouter en alternative à {name}", { name: g.name })}
                          onClick={() =>
                            addHere(
                              `alternative:${g.id}`,
                              `Ajouté en alternative à ${g.name}.`,
                            )
                          }
                        >
                          {tt("+ alternative")}
                        </button>
                        <button
                          type="button"
                          className="text-button"
                          disabled={busy || !variant}
                          aria-label={tt("Ajouter en option de {name}", { name: g.name })}
                          onClick={() =>
                            addHere(
                              `option:${g.id}`,
                              `Ajouté en option de ${g.name}, hors total.`,
                            )
                          }
                        >
                          {tt("+ option")}
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {panel.options > 0 && (
              <p className="muted">
                {(panel.options > 1 ? tx("{options} prestations", { options: panel.options }) : tx("{options} prestation", { options: panel.options }))}
              </p>
            )}
            </div>
            <footer>
              <Link to={`/app/quotes/${panel.id}`}>{tt("Ouvrir le devis")}</Link>
              <Form method="post">
                {/* Même libellé que dans la barre du catalogue : l'action
                    détache le devis, elle ne replie pas seulement le volet. */}
                <button name="intent" value="close" className="text-button">
                  {tt("Ne plus ajouter à ce devis")}
                </button>
              </Form>
            </footer>
          </aside>
        )}
      </div>
      {viewer && images.length > 0 && (
        <PhotoViewer
          images={images}
          index={shown ?? 0}
          onIndex={setShown}
          onClose={() => setViewer(false)}
          title={product.title}
        />
      )}
    </main>
  );
}

/** Demande de prix préremplie : la référence de la fiche, rien d'autre. */
/** Constat 49 : ajouter la finition choisie à la sélection (comparer, échantillons). */
function SelectionToggle({
  picked,
}: {
  picked: Parameters<typeof addPicked>[0];
}) {
  const { t, tx } = useT();
  const [inside, setInside] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const sync = () =>
      setInside(readSelection().some((p) => p.variantId === picked.variantId));
    sync();
    window.addEventListener("mikado-selection", sync);
    return () => window.removeEventListener("mikado-selection", sync);
  }, [picked.variantId]);
  return (
    <p className="product-selection">
      {inside ? (
        <>
          {tx("Dans votre sélection · {lien} ·", { lien: <Link to="/app/selection">{t("Voir ma sélection")}</Link> })}{" "}
          <button
            type="button"
            className="text-button"
            onClick={() => removePicked(picked.variantId)}
          >
            {t("Retirer")}
          </button>
        </>
      ) : (
        <button
          type="button"
          className="text-button"
          onClick={() =>
            setError(
              addPicked({ ...picked, addedAt: new Date().toISOString() })
                ? ""
                : "Sélection pleine (30) ou navigateur en navigation privée : rien n'a été gardé.",
            )
          }
        >
          {t("Ajouter à ma sélection")}
        </button>
      )}
      {!inside && (
        <small className="muted field-hint selection-hint">
          {t("Pour comparer ou demander un échantillon.")}
        </small>
      )}
      {error && <span className="error"> {error}</span>}
    </p>
  );
}

const dayFr = (iso: string) =>
  new Date(iso).toLocaleDateString(screenIntl(), { timeZone: "Europe/Brussels" });

/** Constat 11 : le délai et d'où il vient ; sinon « À confirmer », avec une demande. */
function LeadLine({
  lead,
  title,
  sku,
}: {
  lead: LeadInfo;
  title: string;
  sku: string;
}) {
  const { t, tx } = useT();
  if (lead.kind === "product")
    return <p className="product-lead">{lead.text}</p>;
  if (lead.kind === "brand")
    return (
      <p className="product-lead">
        {tx("Délai habituel {vendor} : {text}{el}", { vendor: lead.vendor, text: lead.text, el: <small className="muted">
          {" "}{tx("· estimation de la marque{v1}. {lien}", { v1: lead.setOn
            ? t(", notée le {v1}", { v1: dayFr(lead.setOn) })
            : t(", valeur par défaut de l'outil"), lien: <a href={leadRequest(title, sku, 1)}>{t("Demander un délai ferme")}</a> })}
        </small> })}
      </p>
    );
  return (
    <p className="product-lead">
      {tx("Délai : à confirmer. {lien}", { lien: <a href={leadRequest(title, sku, 1)}>{t("Demander un délai ferme")}</a> })}
    </p>
  );
}

const priceRequest = (id: string, title = "") =>
  `mailto:shop@mikadodeco.be?subject=${encodeURIComponent(
    `Demande de prix · ${title || `fiche ${id}`}`,
  )}&body=${encodeURIComponent(
    `Bonjour,\n\nPouvez-vous me donner le prix et les finitions disponibles pour ${title || "ce produit"} (fiche ${id}) ?\n\nMerci.`,
  )}`;

/**
 * Constat 06 : une fiche qui ne s'ouvre pas le dit, garde la recherche à un
 * clic et propose une demande de prix sur cette référence.
 */
export function ErrorBoundary() {
  const { t } = useT();
  const error = useRouteError();
  // Réponse d'authentification Shopify (HTML) : traitée par la page parente.
  if (
    isRouteErrorResponse(error) &&
    typeof error.data === "string" &&
    error.data.includes("<")
  )
    throw error;
  const id =
    typeof window === "undefined"
      ? ""
      : location.pathname.split("/").pop() || "";
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const detail =
    isRouteErrorResponse(error) && typeof error.data === "string"
      ? error.data
      : "Cette fiche n'a pas pu s'afficher.";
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
          <button
            type="button"
            className="button primary"
            onClick={() => history.back()}
          >
            {t("Revenir à la recherche")}
          </button>
          <a className="button" href={priceRequest(id)}>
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
