import { InfoTip } from "~/components/ui/info-tip";
import { EmptyState } from "~/components/ui/empty";
import { SearchX } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { TableHead } from "~/components/ui/table";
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
import { formatLeadTime } from "../domain/dashboard";
import { closest, matches } from "../domain/search-fold";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { NativeSelect } from "~/components/ui/native-select";
import { SearchField } from "~/components/ui/search-field";
import { Label } from "~/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { ArrowUpRightIcon, ChevronDownIcon, PlusIcon } from "lucide-react";
import { Switch } from "~/components/ui/switch";
import { Badge } from "~/components/ui/badge";
import { ConfirmAction } from "~/components/ui/ConfirmAction";
import { useUndoAfter } from "~/components/ui/undo";
import type { UndoAction } from "~/lib/undo";
import { cn } from "~/lib/utils";
import { toast } from "sonner";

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
    <main id="contenu" className="workspace brands-page">
      <header className="list-header">
        <div>
          <h1>Marques</h1>
        </div>
      </header>
      {/* Recherche sous le titre, comme Devis et À facturer (constat 57). */}
      <SearchField
        wrapperClassName="mb-4"
        aria-label="Rechercher une marque"
        placeholder="Rechercher une marque"
        value={q}
        onChange={(e) => setQ(e.currentTarget.value)}
      />
      {shown.length === 0 ? (
        <EmptyState
          role="status"
          icon={<SearchX />}
          title={<>Aucune marque ne correspond à « {q} »</>}
          description={
            suggestion && (
              <>
                Vouliez-vous dire{" "}
                <Button variant="link" type="button" className="h-auto p-0" onClick={() => setQ(suggestion)}>
                  {suggestion}
                </Button>{" "}
                ?
              </>
            )
          }
          action={
            <Button variant="outline" type="button" onClick={() => setQ("")}>
              Effacer la recherche
            </Button>
          }
        />
      ) : (
        <ul className="brands-grid min-[701px]:auto-rows-fr">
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
          <span>
            Pour quel produit ou quel projet ?<span className="font-normal text-muted-foreground"> · facultatif</span>
          </span>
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

/** Marges des en-têtes de « Marques demandées » : celles des cellules (12 px, 0 aux bords). */
const DEMAND_HEAD = "px-3 first:pl-0 last:pr-0";

type DemandRow = ReturnType<typeof useLoaderData<typeof loader>>["demand"][number];

/**
 * Marques demandées (Mikado Deco, 14/12/2026) : chaque marque comptée une fois
 * par projet, demandée, citée, devisée et commandée. Les marques absentes du
 * catalogue d'abord.
 */
function BrandDemand({ rows }: { rows: DemandRow[] }) {
  const missing = rows.filter((r) => !r.inCatalogue);
  const present = rows.filter((r) => r.inCatalogue && (r.quoted || r.requested || r.cited));
  // Une colonne entièrement vide (« — » partout) n'est pas montrée
  // (relecture 5, défaut 20) ; Marque et Devisée restent.
  const has = (k: "requested" | "cited" | "ordered") => rows.some((r) => r[k] > 0);
  const show = { requested: has("requested"), cited: has("cited"), ordered: has("ordered") };
  // En-têtes alignés à droite comme leurs chiffres.
  const NUM = `dash-num text-right ${DEMAND_HEAD}`;
  const table = (list: DemandRow[]) => (
    <table className="dash-table brand-demand-table">
      <thead>
        <tr>
          {/* Mêmes marges que les cellules : en-têtes et valeurs au même x
              (relecture 4, défaut 8). */}
          <TableHead className={DEMAND_HEAD}>Marque</TableHead>
          {show.requested && (
            <TableHead className={NUM} title="« Une marque vous manque ? », en nombre de personnes">
              Demandée
            </TableHead>
          )}
          {show.cited && (
            <TableHead className={NUM} title="Marques prescrites de « Ma pratique », en nombre de personnes">
              Citée
            </TableHead>
          )}
          <TableHead className={NUM}>
            <span className="inline-flex items-center gap-1">
              <InfoTip label="Devisée : explication">
                Présente dans un devis, en nombre de projets. « En ligne libre » : saisie à la main, sans produit du catalogue
              </InfoTip>
              Devisée
            </span>
          </TableHead>
          {show.ordered && (
            <TableHead className={NUM} title="Retenue dans un devis accepté ou commandé, en nombre de projets">
              Commandée
            </TableHead>
          )}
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
            {show.requested && <td data-label="Demandée" className="dash-num">{r.requested || "—"}</td>}
            {show.cited && <td data-label="Citée" className="dash-num">{r.cited || "—"}</td>}
            <td data-label="Devisée" className="dash-num">
              {r.quoted || "—"}
              {/* Défaut 18 : « hors catalogue » pour une marque du catalogue ne se
                  comprenait pas. Ce sont des lignes saisies à la main. */}
              {/* Seulement si la précision diffère du total (relecture 6, défaut 15). */}
              {r.quotedOff > 0 && r.quotedOff < r.quoted && r.inCatalogue && (
                <small title="Projets où la marque figure sur une ligne saisie à la main, sans produit du catalogue">
                  dont {r.quotedOff} en ligne libre
                </small>
              )}
            </td>
            {show.ordered && <td data-label="Commandée" className="dash-num">{r.ordered || "—"}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <section className="list-card brand-demand" aria-labelledby="brand-demand-title">
      <h2 id="brand-demand-title">Marques demandées par les architectes</h2>
      {missing.length > 0 && (
        <>
          <h3>Absentes du catalogue</h3>
          {table(missing)}
        </>
      )}
      {present.length > 0 && (
        // Liste repliée derrière un bouton qui dit ce qu'il ouvre (défaut 33).
        <Collapsible defaultOpen={missing.length === 0}>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="group -ml-2.5 text-muted-foreground">
              {present.length > 1
                ? `${present.length} marques du catalogue`
                : `${present.length} marque du catalogue`}
              <ChevronDownIcon
                aria-hidden="true"
                className="transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none"
              />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>{table(present)}</CollapsibleContent>
        </Collapsible>
      )}
    </section>
  );
}

/**
 * Tuile de marque (relecture 3, défaut 18) : une seule carte qui contient
 * tout, logo ou initiale de 40 px, nom, nombre de pièces, délai, liens et,
 * pour Mikado Deco, la visibilité. Les cartes d'une rangée ont la même
 * hauteur (auto-rows-fr) et les réglages restent collés en bas.
 */
function BrandCard({ brand: b, admin }: { brand: Brand; admin: boolean }) {
  const catalogueHref = `/app/catalogue?marque=${encodeURIComponent(b.vendor)}`;
  const count = b.count;
  return (
    <li
      className={cn(
        "flex h-full min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground",
        !b.visible && "bg-muted/40",
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <Link
          to={catalogueHref}
          tabIndex={-1}
          aria-hidden="true"
          className={cn("shrink-0", !b.visible && "opacity-50")}
        >
          <BrandMark vendor={b.vendor} logo={b.logo} />
        </Link>
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-base leading-snug font-medium break-words">
            <Link to={catalogueHref} className="text-inherit no-underline hover:text-primary">
              {b.vendor}
            </Link>
          </h2>
          {count > 0 && (
            <p className="m-0 text-sm text-muted-foreground tabular-nums">
              {count} pièce{count > 1 ? "s" : ""}
            </p>
          )}
        </div>
        {!b.visible && (
          <Badge variant="secondary" className="shrink-0">
            Masquée
          </Badge>
        )}
      </div>
      {/* Délai vide : rien (constat 55). */}
      {b.leadTime && (
        <p className="m-0 flex items-baseline gap-2 text-sm">
          <span
            className="text-muted-foreground"
            title="Délai indicatif de la marque jusqu'à notre showroom, quand la pièce est en stock chez elle. Nous le confirmons sur chaque devis."
          >
            Délai
          </span>
          <strong className="font-medium">{formatLeadTime(b.leadTime)}</strong>
        </p>
      )}
      <BrandLinks brand={b} catalogueHref={catalogueHref} />
      {b.note && <p className="brand-note-text">{b.note}</p>}
      {admin && <BrandAdmin brand={b} />}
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
        <ExternalMark />
      </a>,
    );
  if (b.mediabox)
    items.push(
      <a key="media" className="brand-link" href={b.mediabox} {...ext}>
        <Icon name="photo" />
        Mediabox
        <ExternalMark />
      </a>,
    );
  if (b.productFiles)
    items.push(
      // Une information, pas un lien : les fichiers sont sur chaque fiche
      // produit. Le lien menait au catalogue de la marque, comme le nom
      // au-dessus, et semblait ne mener à rien (Cyril, 07/12/2026).
      <span
        key="files"
        className="brand-link is-info"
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
        <ExternalMark />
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

/**
 * Pastille qui ouvre un site de la marque : la flèche ↗ la distingue d'une
 * pastille d'information, grise et sans action (relecture 8, défaut 12).
 */
function ExternalMark() {
  return <ArrowUpRightIcon aria-hidden="true" className="brand-ext size-3.5 opacity-70" />;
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
function BrandMark({
  vendor,
  logo,
  size = "md",
}: {
  vendor: string;
  logo: string | null;
  /** md : 40 px (tuile) ; lg : 64 px (fenêtre « Modifier »). */
  size?: "md" | "lg";
}) {
  const initial = (vendor.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase();
  const box = size === "lg" ? "size-16 text-xl" : "size-10 text-base";
  return logo ? (
    <img
      className={cn(box, "block rounded-full border border-border bg-background object-contain p-1")}
      src={logo}
      alt=""
      loading="lazy"
    />
  ) : (
    <span
      className={cn(box, "flex items-center justify-center rounded-full bg-muted font-medium text-muted-foreground")}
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
  // Envoi en cours : l'interrupteur montre déjà le nouvel état. L'annulation
  // part d'ailleurs (UndoHost) ; la page relue remet alors b.visible.
  const pending = toggle.formData ? toggle.formData.get("visible") === "on" : undefined;
  const on = pending ?? b.visible;
  const e = b.edit!;
  const editResult = edit.data;
  const logoResult = logo.data;
  const logoBusy = logo.state !== "idle";
  const id = (n: string) => `brand-${n}-${b.vendor.replace(/\W+/g, "-")}`;
  // Fiche enregistrée : la fenêtre se ferme et un toast le dit.
  useEffect(() => {
    if (edit.state === "idle" && editResult && "ok" in editResult && editResult.ok) {
      setOpen(false);
      toast.success(editResult.ok);
    }
  }, [edit.state, editResult]);
  // Visibilité (relecture 3, défaut 7) : la bascule touche tous les
  // architectes ; elle s'applique tout de suite et le toast « Annuler »
  // (Cmd+Z) la défait, le nom de la marque en gras.
  useUndoAfter(toggle, (sent): UndoAction => {
    const shown = sent.get("visible") === "on";
    return {
      label: shown
        ? `${b.vendor} visible pour les architectes`
        : `${b.vendor} masquée pour les architectes`,
      subject: b.vendor,
      action: "/app/marques",
      data: shown ? { vendor: b.vendor } : { vendor: b.vendor, visible: "on" },
    };
  });
  return (
    <div className="mt-auto flex items-center gap-4 border-t border-border pt-3">
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="flex items-center gap-2">
            <Switch
              id={id("visible")}
              className="min-h-0 justify-start p-0"
              checked={on}
              aria-label={`${b.vendor} visible pour les architectes`}
              onCheckedChange={(next) =>
                toggle.submit(
                  next ? { vendor: b.vendor, visible: "on" } : { vendor: b.vendor },
                  { method: "post", action: "/app/marques" },
                )
              }
            />
            <Label htmlFor={id("visible")} className="font-normal">
              {on ? "Visible" : "Masquée"}
            </Label>
          </div>
        </TooltipTrigger>
        <TooltipContent>Pour les architectes. Shopify ne change pas</TooltipContent>
      </Tooltip>
      <Button variant="outline" size="sm" type="button" className="ml-auto" onClick={() => setOpen(true)}>
        Modifier
      </Button>
      {open && (
      // Défaut 34 : une fenêtre à la taille de ses 7 champs (576 px), le
      // logo en 64 px à côté de son bouton, des titres de section marqués.
      <Modal title={b.vendor} onClose={() => setOpen(false)} className="sm:max-w-xl">
        <section className="flex items-center gap-4 border-b border-border pb-4" aria-label="Logo">
          <BrandMark vendor={b.vendor} logo={b.logo} size="lg" />
          <div className="grid min-w-0 gap-1.5 justify-items-start">
            <logo.Form method="post" encType="multipart/form-data" className="flex flex-wrap items-center gap-3">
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
                // Le logo se voit chez tous les architectes et ne se récupère
                // pas : une confirmation avant de le retirer.
                <ConfirmAction
                  variant="link"
                  name="intent"
                  value="logo-remove"
                  disabled={logoBusy}
                  tone="danger"
                  title={`Retirer le logo de ${b.vendor} ?`}
                  description="Les architectes verront l'initiale de la marque à la place. Le fichier n'est pas gardé."
                  confirmLabel="Retirer le logo"
                >
                  Retirer le logo
                </ConfirmAction>
              )}
            </logo.Form>
            <p className={logoResult && "error" in logoResult ? "error m-0 text-sm" : "m-0 text-sm text-muted-foreground"} role="status">
              {logoResult && "error" in logoResult
                ? logoResult.error
                : "SVG, PNG, JPEG ou WebP, 1 Mo au plus"}
            </p>
          </div>
        </section>
        {/* Formulaire : chaque champ a son libellé visible, 6 px au-dessus du
            champ ; les exemples restent en gris dans le champ (défaut 25). */}
        <edit.Form method="post" className="brand-edit-form">
          <input type="hidden" name="vendor" value={b.vendor} />
          <input type="hidden" name="intent" value="edit" />
          <div className="brand-edit-field">
            <Label htmlFor={id("lead")}>Délai habituel</Label>
            <Input id={id("lead")} name="leadTime" defaultValue={e.leadTime} placeholder="ex. 3–4 semaines" maxLength={60} />
          </div>
          <div className="brand-edit-field">
            <Label htmlFor={id("media")}>Mediabox</Label>
            <Input id={id("media")} name="mediabox" type="url" defaultValue={e.mediabox} placeholder="https://…" />
          </div>
          <fieldset>
            <legend className="brand-edit-legend">Catalogues</legend>
            <div className="brand-edit-pair" aria-hidden="true">
              <span className="text-sm text-muted-foreground">Nom</span>
              <span className="text-sm text-muted-foreground">Lien (PDF ou page)</span>
            </div>
            {Array.from({ length: rows }, (_, i) => (
              <div className="brand-edit-pair" key={i}>
                <Input
                  name="catalogueLabel"
                  defaultValue={b.catalogues[i]?.label || ""}
                  placeholder="ex. Collection 2026"
                  aria-label={`Nom du catalogue ${i + 1}`}
                  maxLength={80}
                />
                <Input
                  name="catalogueUrl"
                  type="url"
                  defaultValue={b.catalogues[i]?.url || ""}
                  placeholder="https://…"
                  aria-label={`Lien du catalogue ${i + 1}`}
                />
              </div>
            ))}
            {rows < 12 && (
              // Même motif que « Ajouter une personne » : bouton contour avec +
              // (relecture 8, défaut 17).
              <Button variant="outline" size="sm" type="button" className="brand-add justify-self-start" onClick={() => setRows(rows + 1)}>
                <PlusIcon aria-hidden="true" />
                Ajouter un catalogue
              </Button>
            )}
          </fieldset>
          <fieldset>
            <legend className="brand-edit-legend">Bibliothèque 3D</legend>
            <div className="brand-edit-field">
              <Label htmlFor={id("lib")}>Lien</Label>
              <Input id={id("lib")} name="library3d" type="url" defaultValue={e.library3d} placeholder="https://…" />
            </div>
            <div className="brand-edit-pair">
              <div className="brand-edit-field">
                <Label htmlFor={id("access")}>Accès</Label>
                <NativeSelect id={id("access")} name="library3dAccess" defaultValue={e.library3dAccess}>
                  {Object.entries(ACCESS_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="brand-edit-field">
                <Label htmlFor={id("formats")}>Formats</Label>
                <Input
                  id={id("formats")}
                  name="library3dFormats"
                  defaultValue={e.library3dFormats}
                  placeholder="ex. DWG, SKP, RFA"
                  maxLength={120}
                />
              </div>
            </div>
          </fieldset>
          <div className="brand-edit-field brand-edit-wide">
            <Label htmlFor={id("note")}>
              Mot de Mikado<span className="font-normal text-muted-foreground"> · facultatif</span>
            </Label>
            <Textarea
              id={id("note")}
              name="note"
              defaultValue={e.note}
              rows={2}
              maxLength={280}
              placeholder="ex. Échantillons de tissus au showroom"
            />
          </div>
          <div className="modal-actions brand-edit-wide">
            {editResult && "error" in editResult && (
              <span role="alert" className="error">
                {editResult.error}
              </span>
            )}
            <Button variant="outline" type="button" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" disabled={edit.state !== "idle"}>
              {edit.state !== "idle" ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </div>
        </edit.Form>
      </Modal>
      )}
    </div>
  );
}
