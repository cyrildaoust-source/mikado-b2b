import { useMemo, useState, type ReactNode } from "react";
import {
  Link,
  useFetcher,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import db from "../db.server";
import { context, requireAdmin } from "../services/context.server";
import { allVendors, brandCovers, brandRules, visibleVendors } from "../services/catalog.server";
import { cached } from "../services/read-cache.server";
import { brandDemandView, requestBrand } from "../services/brand-demand.server";
import { readForm } from "../services/form.server";
import { saveBrandLogo } from "../services/brand-logo.server";
import { Modal } from "../components/quote/Modal";
import { pageTitle } from "../domain/brand";
import {
  ACCESS_LABEL,
  BRAND_LIBRARY_DEFAULTS,
  DEFAULT_LEAD_TIMES,
  DEFAULT_MEDIABOXES,
  brandPage,
  readBrandForm,
  type BrandPage,
  type BrandRow,
} from "../domain/brand-page";
import { ACCESS_NOTE } from "../domain/models3d";
import { closest, matches } from "../domain/search-fold";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { NativeSelect } from "~/components/ui/native-select";

export const meta = () => [{ title: pageTitle("Marques") }];

// Page « Marques » (Cyril, 03/12/2026) : les architectes y trouvent catalogues,
// mediabox, bibliothèque 3D et délai habituel de chaque marque ; Cyril règle sur
// la même page ce qui est montré, marque par marque.
export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  const admin = !c.user || c.user.role === "admin";
  // Réglages des marques (base) et liste des marques (Shopify) : lus ensemble.
  const [ruleRows, listed] = await Promise.all([
    brandRules(),
    (admin
      ? c.admin
        ? cached("samples:vendors", 3600000, () => allVendors(c.admin))
        : allVendors(c.admin)
      : visibleVendors(c.admin)
    ).catch(() => [] as string[]),
  ]);
  const rows = ruleRows as (BrandRow & { logoMime?: string | null; updatedAt?: Date })[];
  const vendors = admin
    ? [...new Set([...listed, ...rows.map((r) => r.vendor)])]
    : listed;
  const names = vendors
    .filter((v) => v && v !== "Mikado Deco")
    .sort((a, b) => a.localeCompare(b, "fr"));
  const covers = await brandCovers(
    c.admin,
    names.filter((v) => rows.find((r) => r.vendor === v)?.visible !== false),
  ).catch(() => ({}) as Awaited<ReturnType<typeof brandCovers>>);
  return {
    admin,
    // Marques demandées par les architectes (14/12/2026), pour Mikado Deco.
    demand: admin ? await brandDemandView(c.shop, names).catch(() => []) : [],
    brands: names.map((vendor) => {
      const row = rows.find((r) => r.vendor === vendor);
      return {
        ...brandPage(vendor, row),
        count: covers[vendor]?.count ?? 0,
        // Logo posé par Mikado Deco ; sans logo, la carte montre le nom en capitales.
        logo: row?.logoMime
          ? `/app/marques/logo?marque=${encodeURIComponent(vendor)}&v=${row.updatedAt?.getTime() ?? 0}`
          : null,
        // Formulaire de Cyril : valeurs actuelles et valeurs relevées par défaut.
        edit: admin
          ? {
              leadTime: row?.leadTime ?? DEFAULT_LEAD_TIMES[vendor] ?? "",
              mediabox: row?.mediabox ?? DEFAULT_MEDIABOXES[vendor] ?? "",
              library3d: row?.library3d ?? BRAND_LIBRARY_DEFAULTS(vendor).url,
              library3dAccess: row?.library3dAccess ?? BRAND_LIBRARY_DEFAULTS(vendor).access,
              library3dFormats: row?.library3dFormats ?? BRAND_LIBRARY_DEFAULTS(vendor).formats,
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
  // « Une marque vous manque ? » : ouverte aux architectes (14/12/2026).
  if (form.get("intent") === "request-brand") {
    if (!c.user || c.user.role === "admin")
      return { error: "Seul un compte architecte demande une marque." };
    try {
      const r = await requestBrand(c.shop, c.user.id, form.get("brand"), form.get("note"));
      return {
        requested: r.brand,
        ok: r.again
          ? `${r.brand} : déjà demandée, merci. Nous vous tenons au courant.`
          : `${r.brand} : demande enregistrée. Nous vous tenons au courant.`,
      };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Demande refusée." };
    }
  }
  requireAdmin(c);
  const vendor = String(form.get("vendor") || "").slice(0, 255);
  if (!vendor) return { error: "Marque manquante." };
  const intent = form.get("intent");
  if (intent === "logo" || intent === "logo-remove") {
    const file = form.get("logo");
    if (intent === "logo" && (!(file instanceof File) || !file.size))
      return { error: "Choisissez un fichier." };
    try {
      await saveBrandLogo(vendor, intent === "logo" ? (file as File) : null);
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Logo refusé." };
    }
    return { ok: intent === "logo" ? `${vendor} : logo enregistré.` : `${vendor} : logo retiré.` };
  }
  if (intent === "edit") {
    const read = readBrandForm(
      vendor,
      (n) => String(form.get(n) || ""),
      (n) => form.getAll(n).map(String),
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
  const { brands, admin, demand } = useLoaderData<typeof loader>();
  const [q, setQ] = useState("");
  const shown = useMemo(
    () => brands.filter((b) => matches(b.vendor, q)),
    [brands, q],
  );
  const suggestion = shown.length ? null : closest(brands.map((b) => b.vendor), q);
  return (
    <main className="workspace brands-page">
      <header className="list-header">
        <div>
          <h1>Marques</h1>
          {admin && <p>Masquer une marque la cache aux architectes, pas sur Shopify</p>}
        </div>
      </header>
      {/* Recherche sous le titre, comme Devis et À facturer (constat 57). */}
      <div className="mb-4 max-w-sm">
        <Input
          type="search"
          aria-label="Rechercher une marque"
          placeholder="Rechercher une marque"
          value={q}
          onChange={(e) => setQ(e.currentTarget.value)}
        />
      </div>
      {shown.length === 0 ? (
        <p className="muted">
          Aucune marque ne correspond à « {q} ».
          {suggestion && (
            <>
              {" "}
              Vouliez-vous dire{" "}
              <Button variant="link" type="button" onClick={() => setQ(suggestion)}>
                {suggestion}
              </Button>{" "}
              ?
            </>
          )}
        </p>
      ) : (
        <ul className="brands-grid auto-rows-fr">
          {shown.map((b) => (
            <BrandCard key={b.vendor} brand={b} admin={admin} />
          ))}
        </ul>
      )}
      {!admin && <BrandRequestForm initial={shown.length === 0 ? q : ""} />}
      {admin && demand.some((r) => !r.inCatalogue || r.quoted || r.requested || r.cited) && <BrandDemand rows={demand} />}
    </main>
  );
}

const ext = { target: "_blank", rel: "noreferrer noopener" } as const;

/**
 * « Une marque vous manque ? » (14/12/2026) : l'architecte dit quelle marque
 * il prescrit et ne trouve pas. Mikado Deco la voit dans « Marques demandées ».
 */
function BrandRequestForm({ initial }: { initial: string }) {
  const f = useFetcher<typeof action>();
  const [brand, setBrand] = useState(initial);
  const [seen, setSeen] = useState(initial);
  // La recherche sans résultat préremplit le champ.
  if (initial !== seen) {
    setSeen(initial);
    if (initial) setBrand(initial);
  }
  const data = f.data as { ok?: string; error?: string } | undefined;
  return (
    <section className="list-card brand-request" id="demander" aria-labelledby="brand-request-title">
      <h2 id="brand-request-title">Une marque vous manque ?</h2>
      <p className="muted">
        Dites-nous quelle marque vous prescrivez et ne trouvez pas ici. Nous
        comptons les demandes pour choisir les prochaines marques du catalogue.
      </p>
      <f.Form
        method="post"
        className="brand-request-form"
        onSubmit={() => setTimeout(() => setBrand(""), 0)}
      >
        <input type="hidden" name="intent" value="request-brand" />
        <label>
          Marque
          <Input
            name="brand"
            required
            maxLength={80}
            value={brand}
            onChange={(e) => setBrand(e.currentTarget.value)}
            placeholder="Par exemple : Bolia"
            autoComplete="off"
          />
        </label>
        <label>
          Pour quel produit ou quel projet ? (facultatif)
          <Input name="note" maxLength={300} autoComplete="off" />
        </label>
        <Button disabled={f.state !== "idle"}>
          Demander cette marque
        </Button>
      </f.Form>
      {data?.ok && (
        <p className="success" role="status">
          {data.ok}
        </p>
      )}
      {data?.error && (
        <p className="error" role="alert">
          {data.error}
        </p>
      )}
    </section>
  );
}

type DemandRow = ReturnType<typeof useLoaderData<typeof loader>>["demand"][number];

/**
 * Marques demandées (Mikado Deco, 14/12/2026) : chaque marque comptée une fois
 * par projet, demandée, citée, devisée et commandée. Les marques absentes du
 * catalogue d'abord.
 */
function BrandDemand({ rows }: { rows: DemandRow[] }) {
  const missing = rows.filter((r) => !r.inCatalogue);
  const present = rows.filter((r) => r.inCatalogue && (r.quoted || r.requested || r.cited));
  const table = (list: DemandRow[]) => (
    <table className="dash-table brand-demand-table">
      <thead>
        <tr>
          <th>Marque</th>
          <th className="dash-num" title="« Une marque vous manque ? », en nombre de personnes">
            Demandée
          </th>
          <th className="dash-num" title="Marques prescrites de « Ma pratique », en nombre de personnes">
            Citée
          </th>
          <th className="dash-num" title="Présente dans un devis, ligne libre comprise, en nombre de projets">
            Devisée
          </th>
          <th className="dash-num" title="Retenue dans un devis accepté ou commandé, en nombre de projets">
            Commandée
          </th>
        </tr>
      </thead>
      <tbody>
        {list.map((r) => (
          <tr key={r.brand}>
            <td data-label="Marque">
              {r.brand}
              {r.notes.map((n) => (
                <small key={n}>« {n} »</small>
              ))}
            </td>
            <td data-label="Demandée" className="dash-num">{r.requested || "—"}</td>
            <td data-label="Citée" className="dash-num">{r.cited || "—"}</td>
            <td data-label="Devisée" className="dash-num">
              {r.quoted || "—"}
              {r.quotedOff > 0 && r.inCatalogue && <small>dont {r.quotedOff} hors catalogue</small>}
            </td>
            <td data-label="Commandée" className="dash-num">{r.ordered || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <section className="list-card brand-demand" aria-labelledby="brand-demand-title">
      <h2 id="brand-demand-title" title="Demandées dans « Une marque vous manque ? », citées dans « Ma pratique », devisées ou commandées. Comptes Mikado Studio exclus.">
        Marques demandées par les architectes
      </h2>
      {missing.length > 0 && (
        <>
          <h3>Absentes du catalogue</h3>
          {table(missing)}
        </>
      )}
      <details>
        <summary>
          {present.length > 1
            ? `${present.length} marques du catalogue demandées, citées ou devisées`
            : `${present.length} marque du catalogue demandée, citée ou devisée`}
        </summary>
        {present.length ? table(present) : <p className="dash-empty">Rien encore.</p>}
      </details>
    </section>
  );
}

function BrandCard({ brand: b, admin }: { brand: Brand; admin: boolean }) {
  const catalogueHref = `/app/catalogue?marque=${encodeURIComponent(b.vendor)}`;
  const count = b.count;
  return (
    <li className={`brand-card${b.visible ? "" : " is-hidden"}`}>
      <Link to={catalogueHref} className="brand-cover" tabIndex={-1} aria-hidden="true">
        <BrandMark vendor={b.vendor} logo={b.logo} />
      </Link>
      <div className="brand-body">
        <div className="brand-title">
          <h2>
            <Link to={catalogueHref}>{b.vendor}</Link>
          </h2>
          {!b.visible && <span className="brand-badge">Masquée</span>}
          {b.visible && count > 0 && (
            <span className="brand-count">
              {count} pièce{count > 1 ? "s" : ""}
            </span>
          )}
        </div>
        {/* Délai vide : rien (constat 55). Les cartes d'une rangée gardent la
            même hauteur par la grille (auto-rows-fr) et le pied collé en bas. */}
        {b.leadTime && (
          <p className="brand-lead">
            <span className="brand-label" title="Délai indicatif de la marque jusqu'à notre showroom, quand la pièce est en stock chez elle. Nous le confirmons sur chaque devis.">
              Délai
            </span>
            <strong>{b.leadTime}</strong>
          </p>
        )}
        <BrandLinks brand={b} catalogueHref={catalogueHref} />
        {b.note && <p className="brand-note-text">{b.note}</p>}
        {admin && <BrandAdmin brand={b} />}
      </div>
    </li>
  );
}

function BrandLinks({ brand: b, catalogueHref }: { brand: BrandPage; catalogueHref: string }) {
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
      // Une information, pas un lien : les fichiers sont sur chaque fiche
      // produit. Le lien menait au catalogue de la marque, comme le nom
      // au-dessus, et semblait ne mener à rien (Cyril, 07/12/2026).
      <span
        key="files"
        className="brand-link"
        title="Les fichiers 3D se téléchargent sur chaque fiche produit de la marque"
      >
        <Icon name="cube" />
        3D sur les fiches
      </span>,
    );
  if (lib && lib.access !== "dealer_login")
    items.push(
      <a
        key="lib"
        className="brand-link"
        href={lib.url}
        title={`${lib.formats.length ? lib.formats.join(", ") + ". " : ""}${ACCESS_NOTE[lib.access]}`}
        {...ext}
      >
        <Icon name="cube" />
        Bibliothèque 3D
      </a>,
    );
  if (!items.length && !(lib && lib.access === "dealer_login"))
    return null;
  return (
    <>
      {items.length > 0 && <div className="brand-links">{items}</div>}
      {lib && lib.access === "dealer_login" && (
        <p className="brand-hint">
          Fichiers 3D réservés aux revendeurs : demandez-nous le modèle, nous vous
          l'envoyons.
        </p>
      )}
      {lib && lib.access === "free_account" && (
        <p className="brand-hint">La bibliothèque 3D demande un compte gratuit.</p>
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

/**
 * Logo de la marque, ou son initiale sur fond neutre tant qu'aucun logo n'est
 * posé : le nom ne s'écrit qu'une fois, sous la vignette (constat 54).
 */
function BrandMark({ vendor, logo }: { vendor: string; logo: string | null }) {
  const initial = (vendor.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase();
  return logo ? (
    <img className="brand-logo" src={logo} alt="" loading="lazy" />
  ) : (
    <span
      className="flex size-14 items-center justify-center rounded-full bg-muted text-xl font-medium text-muted-foreground"
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}

/** Réglages de Cyril : visibilité en un clic, fiche de la marque dans une fenêtre. */
function BrandAdmin({ brand: b }: { brand: Brand }) {
  const toggle = useFetcher<typeof action>();
  const edit = useFetcher<typeof action>();
  const logo = useFetcher<typeof action>();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(Math.max(1, b.catalogues.length));
  const pending = toggle.formData ? toggle.formData.get("visible") === "on" : undefined;
  const on = pending ?? b.visible;
  const e = b.edit!;
  const editResult = edit.data;
  const logoResult = logo.data;
  const logoBusy = logo.state !== "idle";
  return (
    <div className="brand-admin">
      <toggle.Form method="post" className="brand-form">
        <input type="hidden" name="vendor" value={b.vendor} />
        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            name="visible"
            checked={on}
            aria-label={`${b.vendor} visible pour les architectes`}
            onChange={(ev) => toggle.submit(ev.currentTarget.form)}
          />
          <span>{on ? "Visible" : "Masquée"}</span>
        </label>
      </toggle.Form>
      <button type="button" className="brand-edit-open" onClick={() => setOpen(true)}>
        Modifier
      </button>
      {open && (
      <Modal title={b.vendor} onClose={() => setOpen(false)} wide>
        <section className="brand-logo-edit" aria-label="Logo">
          <div className="brand-cover brand-logo-preview">
            <BrandMark vendor={b.vendor} logo={b.logo} />
          </div>
          <div className="brand-logo-side">
            <logo.Form method="post" encType="multipart/form-data" className="brand-logo-actions">
              <input type="hidden" name="vendor" value={b.vendor} />
              <label className={`button brand-logo-pick${logoBusy ? " is-busy" : ""}`}>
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
                  Retirer le logo
                </Button>
              )}
            </logo.Form>
            <p className={logoResult && "error" in logoResult ? "error brand-logo-hint" : "muted brand-logo-hint"} role="status">
              {logoResult && "error" in logoResult
                ? logoResult.error
                : "SVG, PNG, JPEG ou WebP, 1 Mo au plus. Sans logo, la carte montre le nom de la marque."}
            </p>
          </div>
        </section>
        <edit.Form method="post" className="brand-edit-form">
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
          <fieldset>
            <legend>Catalogues</legend>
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
            {rows < 12 && (
              <button type="button" className="brand-add" onClick={() => setRows(rows + 1)}>
                Ajouter un catalogue
              </button>
            )}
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
          <p className="muted brand-edit-help">
            Un champ vidé n'apparaît plus. Délais et liens déjà remplis viennent des
            relevés de l'importateur.
          </p>
          <div className="brand-edit-actions">
            <Button type="submit" disabled={edit.state !== "idle"}>
              {edit.state !== "idle" ? "Enregistrement…" : "Enregistrer"}
            </Button>
            <span role="status" className={editResult && "error" in editResult ? "error" : "muted"}>
              {editResult ? ("error" in editResult ? editResult.error : "Enregistré") : ""}
            </span>
          </div>
        </edit.Form>
      </Modal>
      )}
    </div>
  );
}
