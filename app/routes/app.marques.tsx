import { ArrowRight, FolderOpen, Plus, Wrench } from "lucide-react";
import { DirectorySearch } from "../components/catalog/DirectorySearch";
import { useCatalogueLinks } from "../components/catalog/QuoteDestination";
import { brandHref, brandQuotesHref } from "../domain/relations";
import { BrandLink } from "../components/catalog/BrandLink";
import { brandScene, listedBrands } from "../domain/brand-directory";
import { showSparePartsNav } from "../domain/spare-parts";
import { Disclosure } from "../components/Disclosure";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Link,
  useFetcher,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import db from "../db.server";
import { context, requireAdmin } from "../services/context.server";
import { allVendors, brandCounts, brandRules, type BrandCount } from "../services/catalog.server";
import { brandDemandView } from "../services/brand-demand.server";
import { RequestDialog, Modal } from "../components/ui/LazyDialogs";
import { readForm } from "../services/form.server";
import { saveBrandLogo } from "../services/brand-logo.server";
import { brandData } from "../services/brand-data.server";
import { pageTitle } from "../domain/brand";
import {
  BRAND_LIBRARY_DEFAULTS,
  DEFAULT_MEDIABOXES,
  brandPage,
  overrideValue,
  readBrandForm,
  type BrandPage,
} from "../domain/brand-page";
import { ACCESS_LABEL, ACCESS_NOTE } from "../domain/model-links";
import { closest, matches } from "../domain/search-fold";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { publicMessage } from "../services/errors.server";
import { Switch } from "~/components/ui/switch";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { NativeSelect } from "~/components/ui/native-select";
import { Textarea } from "~/components/ui/textarea";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Marques")) },
];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  const admin = !c.user || c.user.role === "admin";
  const showParts = showSparePartsNav(c.user);
  // Réglages des marques (base) et liste des marques (Shopify) : lus ensemble.
  const [rows, listed, { usualLeadTimes }] = await Promise.all([
    brandRules(),
    allVendors(c.admin).catch(() => null),
    brandData(),
  ]);
  const settings = new Map(rows.map((r) => [r.vendor, r]));
  const names = listedBrands(listed ?? [], rows, admin);
  const counts = await brandCounts(
    c.admin,
    names.filter((v) => settings.get(v)?.visible !== false),
    rows,
  ).catch((): Record<string, BrandCount> => ({}));
  // Écarter uniquement les marques qui n'ont que des pièces de rechange.
  const visibleNames = showParts ? names : names.filter((v) => !counts[v]?.parts || counts[v].count > 0);
  return {
    admin,
    unavailable: listed === null,
    demand: admin && listed ? await brandDemandView(c.shop, names).catch(() => []) : [],
    brands: visibleNames.map((vendor) => {
      const row = settings.get(vendor);
      return {
        ...brandPage(vendor, row, usualLeadTimes[vendor]),
        scene: brandScene(vendor),
        count: counts[vendor]?.count ?? 0,
        parts: showParts ? counts[vendor]?.parts ?? 0 : 0,
        logo: admin && row?.logoMime
          ? `/app/marques/logo?marque=${encodeURIComponent(vendor)}&v=${row.updatedAt?.getTime() ?? 0}`
          : null,
        edit: admin
          ? {
              leadTime: overrideValue(row?.leadTime, usualLeadTimes[vendor]),
              mediabox: overrideValue(row?.mediabox, DEFAULT_MEDIABOXES.get(vendor)),
              library3d: overrideValue(row?.library3d, BRAND_LIBRARY_DEFAULTS(vendor).url),
              library3dAccess: overrideValue(row?.library3dAccess, BRAND_LIBRARY_DEFAULTS(vendor).access),
              library3dFormats: overrideValue(row?.library3dFormats, BRAND_LIBRARY_DEFAULTS(vendor).formats),
              note: row?.note ?? "",
            }
          : null,
      };
    }),
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  const form = await readForm(request);
  requireAdmin(c);
  const vendor = String(form.get("vendor") || "").slice(0, 255);
  if (!vendor) return { error: "Marque manquante." };
  const intent = form.get("intent");
  if (intent === "logo" || intent === "logo-remove") {
    const file = form.get("logo");
    if (intent === "logo" && (!(file instanceof File) || !file.size))
      return { error: "Choisissez un fichier." };
    try {
      // SAFETY: pour l'intention logo, file vient d'être vérifié comme fichier.
      await saveBrandLogo(vendor, intent === "logo" ? (file as File) : null);
    } catch (e) {
      return { error: publicMessage(e, "brand.logo") };
    }
    return { ok: intent === "logo" ? `${vendor} : logo enregistré.` : `${vendor} : logo retiré.` };
  }
  if (intent === "edit") {
    const read = readBrandForm(
      vendor,
      (n) => String(form.get(n) || ""),
      (n) => form.getAll(n).map(String),
      (await brandData()).usualLeadTimes[vendor],
    );
    if ("error" in read) return { error: read.error };
    await db.brandSetting.upsert({
      where: { vendor },
      create: { vendor, visible: true, ...read.data },
      update: read.data,
    });
    return { ok: `${vendor} : fiche enregistrée.` };
  }
  const visible = form.get("visible") === "on";
  await db.brandSetting.upsert({
    where: { vendor },
    create: { vendor, visible },
    update: { visible },
  });
  return { ok: `${vendor} : réglage enregistré.` };
}

type Brand = ReturnType<typeof useLoaderData<typeof loader>>["brands"][number];

export default function Brands() {
  const { brands, admin, demand, unavailable } = useLoaderData<typeof loader>();
  const { t, tx } = useT();
  const [q, setQ] = useState("");
  const [hiddenOnly, setHiddenOnly] = useState(false);
  const hidden = admin ? brands.filter((b) => !b.visible).length : 0;
  if (!hidden && hiddenOnly) setHiddenOnly(false);
  const masked = hidden > 0 && hiddenOnly;
  const shown = useMemo(
    () => brands.filter((b) => (!masked || !b.visible) && matches(b.vendor, q)),
    [brands, q, masked],
  );
  const suggestion = shown.length || masked ? null : closest(brands.map((b) => b.vendor), q);
  const parts = admin ? [] : shown.filter((b) => b.parts);
  const keepQuote = useCatalogueLinks();
  const [requesting, setRequesting] = useState(false);
  return (
    <main className="workspace mk-directory">
      <header className="list-header mk-heading">
        <div className="mr-auto flex items-baseline gap-3">
          <h1>{t("Marques")}</h1>
          {!unavailable && <span role="status" className="text-sm text-muted-foreground tabular-nums">
            {q || masked ? `${shown.length} / ${brands.length}` : brands.length}
            <span className="sr-only"> {t("marques")}</span>
          </span>}
        </div>
        <DirectorySearch value={q} change={setQ} label={t("Chercher une marque")} />
        {!admin && (
          <Button variant="ghost" type="button" id="demander" className="mk-action" onClick={() => setRequesting(true)}>
            <Plus size={17} />{t("Demander une marque")}
          </Button>
        )}
      </header>
      {unavailable && (
        <p role="alert" className="mb-5 flex flex-wrap items-center gap-3">
          {t("La liste des marques est momentanément indisponible.")}
          <Button type="button" variant="outline" onClick={() => window.location.reload()}>{t("Réessayer")}</Button>
        </p>
      )}
      {hidden > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" aria-pressed={masked} onClick={() => setHiddenOnly(!masked)}>
            {masked ? t("Toutes les marques") : t("Masquées · {n}", { n: hidden })}
          </Button>
          <span className="text-sm text-muted-foreground">{t("Les marques masquées restent visibles ici pour l’équipe.")}</span>
        </div>
      )}
      {shown.length === 0 && !unavailable && (
        <p className="muted">
          {t("Aucune marque ne correspond à « {q} ».", { q })}
          {suggestion && (
            <>
              {" "}
              {tx("Vouliez-vous dire {marque} ?", {
                marque: (
                  <Button variant="link" type="button" onClick={() => setQ(suggestion)}>
                    {suggestion}
                  </Button>
                ),
              })}
            </>
          )}
        </p>
      )}
      {shown.length > 0 && (
        <ul className="mk-collection">
          {shown.map((b) => (
            <BrandCard key={b.vendor} brand={b} admin={admin} />
          ))}
        </ul>
      )}
      {parts.length > 0 && (
        <section className="mk-parts" aria-labelledby="parts-title">
          <h2 id="parts-title">{t("Pièces détachées")}</h2>
          <div>
            {parts.map((b) => (
              <Link key={b.vendor} to={keepQuote(brandHref(b.vendor, { pieces: true }))}>
                <Wrench size={22} />
                <span>{b.vendor}<small>{b.parts > 1 ? t("{n} pièces", { n: b.parts }) : t("{n} pièce", { n: b.parts })}</small></span>
                <ArrowRight size={18} />
              </Link>
            ))}
          </div>
        </section>
      )}
      {requesting && <RequestDialog kind="marque" kinds={["marque"]} brand={shown.length ? "" : q.trim()} onClose={() => setRequesting(false)} />}
      {admin && <BrandDemand rows={demand} />}
      {/* Constat 15 : l'explication du délai reste à un clic, repliée. */}
      <Disclosure className="brands-foot" title={t("Comment lire le délai habituel ?")}>
        <p className="muted">
          {t("Délai indicatif de la marque jusqu'à notre showroom, pièce en stock chez elle. Nous le confirmons sur chaque devis.")}
        </p>
      </Disclosure>
    </main>
  );
}

const ext = { target: "_blank", rel: "noreferrer noopener" } as const;

type DemandRow = ReturnType<typeof useLoaderData<typeof loader>>["demand"][number];

function BrandDemand({ rows }: { rows: DemandRow[] }) {
  const missing = rows.filter((r) => !r.inCatalogue);
  const present = rows.filter((r) => r.inCatalogue && (r.quoted || r.requested || r.cited));

  const mentions = (list: DemandRow[]) => (
    <ul className="record-list brand-mentions">
      {list.map((r) => (
        <li key={r.brand}>
          <div>
            {r.inCatalogue ? <BrandLink vendor={r.brand} /> : r.brand}
            {r.notes.map((n) => (
              <small key={n}>« {n} »</small>
            ))}
          </div>
          <div className="dash-num"><span className="record-caption">Demandée</span>{r.requested || "—"}</div>
          <div className="dash-num"><span className="record-caption">Citée</span>{r.cited || "—"}</div>
          <div className="dash-num"><span className="record-caption">Devisée</span>
            {r.quoted ? <Link to={brandQuotesHref(r.brand)}>{r.quoted}</Link> : "—"}
            {r.quotedOff > 0 && r.inCatalogue && <small>dont {r.quotedOff} hors catalogue</small>}
          </div>
          <div className="dash-num"><span className="record-caption">Commandée</span>{r.ordered || "—"}</div>
        </li>
      ))}
    </ul>
  );
  return (
    <section className="list-card brand-demand" aria-labelledby="brand-demand-title">
      <h2 id="brand-demand-title">Marques demandées par les architectes</h2>
      <p className="muted">
        Demandée : « Une marque vous manque ? ». Citée : marques prescrites de
        « Ma pratique ». Devisée : présente dans un devis, ligne libre comprise.
        Commandée : retenue dans un devis accepté ou commandé. Nombre de
        personnes pour les deux premières colonnes, de projets pour les deux
        dernières. Comptes Mikado Studio exclus.
      </p>
      <h3>Absentes du catalogue</h3>
      {missing.length ? mentions(missing) : <p className="dash-empty">Aucune pour l'instant.</p>}
      <Disclosure title={<>Au catalogue ({present.length})</>}>
        {present.length ? mentions(present) : <p className="dash-empty">Rien encore.</p>}
      </Disclosure>
    </section>
  );
}

function BrandCard({ brand: b, admin }: { brand: Brand; admin: boolean }) {
  const { t } = useT();
  const keepQuote = useCatalogueLinks();
  const catalogueHref = keepQuote(brandHref(b.vendor, { pieces: !!b.parts && !b.count }));
  const [resources, setResources] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const scene = useRef<HTMLImageElement>(null);
  // Un échec avant l’hydratation échappe à onError.
  useEffect(() => {
    const img = scene.current;
    if (img?.complete && !img.naturalWidth && img.currentSrc) setUnavailable(true);
  }, [b.scene]);
  const count = b.count;
  return (
    <li className="brand-card">
      <h2 className="mk-brand-title">
        <Link to={catalogueHref}>
          {b.scene && !unavailable && (
            <img ref={scene} className="mk-brand-scene" src={b.scene} alt="" width={720} height={432}
              loading="lazy" decoding="async" onError={() => setUnavailable(true)} />
          )}
          <span>{b.vendor}<ArrowRight size={17} aria-hidden /></span>
        </Link>
      </h2>
      <div className="mk-brand-meta">
        {count > 0 && <span>{count > 1 ? t("{n} produits", { n: count }) : t("{n} produit", { n: count })}</span>}
        {!count && b.parts > 0 && <span>{t("Pièces détachées")}</span>}
        {(b.mediabox || b.catalogues.length > 0 || b.library || b.productFiles) && (
          <Button variant="ghost" type="button" aria-haspopup="dialog" onClick={() => setResources(true)}>
            <FolderOpen size={16} /><span className="max-sm:sr-only">{t("Ressources")}</span>
            <span className="sr-only"> {b.vendor}</span>
          </Button>
        )}
      </div>
      {(b.leadTime || b.note) && (
        <div>
          {b.leadTime && <p className="brand-lead">{t("Délai habituel : {v1}", { v1: b.leadTime })}</p>}
          {b.note && <p className="brand-note-text">{b.note}</p>}
        </div>
      )}
      {resources && (
        <Modal title={t("Ressources") + " · " + b.vendor} onClose={() => setResources(false)}>
          <BrandLinks brand={b} catalogueHref={catalogueHref} />
        </Modal>
      )}
      {admin && <BrandAdmin brand={b} />}
    </li>
  );
}

function BrandLinks({ brand: b, catalogueHref }: { brand: BrandPage; catalogueHref: string }) {
  const { t } = useT();
  const lib = b.library;
  const items: ReactNode[] = [];
  for (const c of b.catalogues)
    items.push(
      <a key={c.url} className="brand-link" href={c.url} {...ext}>
        <Icon name="book" />
        {c.label}
      </a>,
    );
  if (b.mediabox)
    items.push(
      <a key="media" className="brand-link" href={b.mediabox} {...ext}>
        <Icon name="photo" />
        Mediabox
      </a>,
    );
  if (b.productFiles)
    items.push(
      <Link
        key="files"
        to={catalogueHref}
        className="brand-link"
        title={t("Les fichiers 3D se téléchargent sur chaque fiche produit de la marque")}
      >
        <Icon name="cube" />
        {t("Fichiers 3D sur les fiches produit")}
      </Link>,
    );
  if (lib && lib.access !== "dealer_login")
    items.push(
      <a
        key="lib"
        className="brand-link"
        href={lib.url}
        title={`${lib.formats.length ? lib.formats.join(", ") + ". " : ""}${t(ACCESS_NOTE[lib.access])}`}
        {...ext}
      >
        <Icon name="cube" />
        {t("Bibliothèque 3D")}
      </a>,
    );
  // Constat 26 : sans ressource, rien plutôt que « Non indiquées ».
  if (!items.length && !(lib && lib.access === "dealer_login")) return null;
  return (
    <>
      {items.length > 0 && <div className="brand-links">{items}</div>}
      {lib && lib.access === "dealer_login" && (
        <p className="brand-hint">
          {t("Fichiers 3D réservés aux revendeurs : demandez-nous le modèle, nous vous l'envoyons.")}
        </p>
      )}
      {lib && lib.access === "free_account" && (
        <p className="brand-hint">{t("La bibliothèque 3D demande un compte gratuit.")}</p>
      )}
    </>
  );
}

function Icon({ name }: { name: "book" | "photo" | "cube" }) {
  return (
    <svg className="brand-icon" viewBox="0 0 16 16" aria-hidden="true">
      {name === "book" && <path d="M2.5 3c2-.8 3.8-.8 5.5.5 1.7-1.3 3.5-1.3 5.5-.5v9.5c-2-.8-3.8-.8-5.5.5-1.7-1.3-3.5-1.3-5.5-.5zM8 3.5V13" />}
      {name === "photo" && (
        <>
          <rect x="2" y="3" width="12" height="10" rx="1.5" />
          <path d="m2.5 11 3.5-3.5 3 3 2-2 2.5 2.5" />
          <circle cx="10.5" cy="6" r="1" />
        </>
      )}
      {name === "cube" && <path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5zM2.5 5 8 8.2 13.5 5M8 8.2v6" />}
    </svg>
  );
}

function BrandAdmin({ brand: b }: { brand: Brand }) {
  const { t } = useT();
  const toggle = useFetcher<typeof action>();
  const edit = useFetcher<typeof action>();
  const logo = useFetcher<typeof action>();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(Math.max(1, b.catalogues.length));
  const pending = toggle.formData ? toggle.formData.get("visible") === "on" : undefined;
  const on = pending ?? b.visible;
  const e = b.edit!;
  const editResult = edit.data;
  const editBusy = edit.state !== "idle";
  const logoResult = logo.data;
  const logoBusy = logo.state !== "idle";
  return (
    <div className="brand-admin">
      <div className="brand-form">
        <label className="switch">
          <Switch
            checked={on}
            aria-label={`${b.vendor} visible pour les architectes`}
            onCheckedChange={(visible) =>
              toggle.submit({ vendor: b.vendor, visible: visible ? "on" : "" }, { method: "post" })
            }
          />
          <span>{on ? "Visible" : "Masquée"}</span>
        </label>
      </div>
      <Button type="button" variant="secondary" className="brand-edit-open" aria-label={`Modifier ${b.vendor}`} onClick={() => setOpen(true)}>
        Modifier
      </Button>
      {toggle.data && "error" in toggle.data && toggle.data.error && <span role="alert" className="error">{t(toggle.data.error)}</span>}
      {open && (
      <Modal
        title={b.vendor}
        onClose={() => setOpen(false)}
        className="brand-edit-dialog sm:max-w-3xl"
        stable="xl"
        footer={
          <footer className="modal-actions brand-edit-actions">
            <span role="status" className={!editBusy && editResult && "error" in editResult ? "error" : "muted"}>
              {editBusy ? "Enregistrement…"
                : editResult ? ("error" in editResult ? editResult.error : "Enregistré")
                : "Un champ vidé n'apparaît plus. Délais et liens déjà remplis viennent des relevés de l'importateur."}
            </span>
            <Button type="submit" form={formId} disabled={editBusy}>Enregistrer</Button>
          </footer>
        }
      >
        <Disclosure title={t("Logo")}>
          <section className="brand-logo-edit" aria-label="Logo">
            <div className="brand-cover brand-logo-preview">
              {b.logo && <img className="brand-logo" src={b.logo} alt="" />}
            </div>
            <div className="brand-logo-side">
              <logo.Form method="post" encType="multipart/form-data" className="brand-logo-actions">
                <input type="hidden" name="vendor" value={b.vendor} />
                <label className={`button${logoBusy ? " is-busy" : ""}`}>
                  {logoBusy ? "Envoi…" : b.logo ? "Remplacer le logo" : "Choisir un logo"}
                  <input
                    type="file"
                    name="logo"
                    className="visually-hidden"
                    accept="image/svg+xml,image/png,image/jpeg,image/webp"
                    disabled={logoBusy}
                    onChange={(ev) => {
                      const form = ev.currentTarget.form;
                      if (!form || !ev.currentTarget.files?.length) return;
                      const data = new FormData(form);
                      data.set("intent", "logo");
                      logo.submit(data, { method: "post", encType: "multipart/form-data" });
                    }}
                  />
                </label>
                {b.logo && (
                  <Button variant="link"
                    type="submit"
                    name="intent"
                    value="logo-remove"
                    disabled={logoBusy}
                  >
                    {t("Retirer le logo")}
                  </Button>
                )}
              </logo.Form>
              <p className={logoResult && "error" in logoResult ? "error brand-logo-hint" : "muted brand-logo-hint"} role="status">
                {logoResult && "error" in logoResult
                  ? logoResult.error
                  : t("SVG, PNG, JPEG ou WebP, 1 Mo au plus. Le logo reste réservé à l’administration.")}
              </p>
            </div>
          </section>
        </Disclosure>
        <edit.Form id={formId} method="post" className="brand-edit-form"
          onChange={() => { if (!editBusy && editResult) edit.reset(); }}>
          <input type="hidden" name="vendor" value={b.vendor} />
          <input type="hidden" name="intent" value="edit" />
          <label>
            Délai habituel
            <Input name="leadTime" defaultValue={e.leadTime} placeholder="ex. 3-4 semaines" maxLength={60} />
          </label>
          <label>
            Mediabox (photos, fiches techniques)
            <Input name="mediabox" type="url" defaultValue={e.mediabox} placeholder="https://…" />
          </label>
          <fieldset aria-labelledby={formId + "-catalogues"}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span id={formId + "-catalogues"}>Catalogues</span>
              <Button type="button" variant="secondary" disabled={rows >= 12}
                onClick={(event) => {
                  const form = event.currentTarget.form;
                  setRows(rows + 1);
                  requestAnimationFrame(() => form?.querySelectorAll<HTMLInputElement>('[name="catalogueLabel"]')[rows]?.focus());
                }}>
                Ajouter un catalogue
              </Button>
            </div>
            {Array.from({ length: rows }, (_, i) => (
              <div className="brand-edit-pair" key={i}>
                <Input
                  name="catalogueLabel"
                  defaultValue={b.catalogues[i]?.label || ""}
                  placeholder="Nom, ex. Collection 2026"
                  aria-label={`Nom du catalogue ${i + 1}`}
                  maxLength={80}
                />
                <Input
                  name="catalogueUrl"
                  type="url"
                  defaultValue={b.catalogues[i]?.url || ""}
                  placeholder="https://… (PDF ou page)"
                  aria-label={`Lien du catalogue ${i + 1}`}
                />
              </div>
            ))}
          </fieldset>
          <fieldset>
            <legend>Bibliothèque 3D de la marque</legend>
            <Input
              name="library3d"
              type="url"
              defaultValue={e.library3d}
              placeholder="https://…"
              aria-label="Lien de la bibliothèque 3D"
            />
            <div className="brand-edit-pair">
              <NativeSelect name="library3dAccess" defaultValue={e.library3dAccess} aria-label="Accès">
                {Object.entries(ACCESS_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </NativeSelect>
              <Input
                name="library3dFormats"
                defaultValue={e.library3dFormats}
                placeholder="Formats : DWG, SKP, RFA"
                aria-label="Formats"
                maxLength={120}
              />
            </div>
          </fieldset>
          <label>
            Mot de Mikado (facultatif)
            <Textarea
              name="note"
              defaultValue={e.note}
              rows={2}
              maxLength={280}
              placeholder="ex. Échantillons de tissus disponibles au showroom."
            />
          </label>
        </edit.Form>
      </Modal>
      )}
    </div>
  );
}
