import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, useTransition, type CSSProperties } from "react";
import {
  Form, Link, isRouteErrorResponse, useFetcher, useLoaderData, useLocation, useNavigate, useNavigationType,
  useRouteLoaderData, type ActionFunctionArgs, type ClientLoaderFunctionArgs, type LoaderFunctionArgs,
} from "react-router";
import { ArrowRight, Bookmark, BookmarkCheck, Check, ChevronLeft, ChevronRight, ImageOff, Search, X } from "lucide-react";
import db from "../db.server";
import { pageTitle } from "../domain/brand";
import { emptyLayout, extendLayout } from "../components/inspiration-layout";
import { newScene } from "../domain/inspiration-identity";
import { langOfMatches, translate } from "../i18n/core";
import { useAideCourte } from "../components/useAideCourte";
import { useT } from "../i18n/react";
import { changeInspiration, discover, inspirationAccess } from "../services/inspiration.server";
import { ChoiceSelect } from "../components/ChoiceSelect";
import { sized, widths } from "../components/catalog/image";
import { NO_QUOTE } from "../domain/add-target";
import { useCatalogueLinks, useQuoteDestination } from "../components/catalog/QuoteDestination";
import { jeton } from "../design/jetons";
import { Modal } from "../components/quote/Modal";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Skeleton } from "../components/ui/skeleton";
import { useToast } from "../components/ui/Toast";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Inspirations")) },
];

type Photo = { sourceKey?: string; image: string; imageKey: string; alt: string; width?: number; height?: number };

type Scene = Photo & { productId: string; id?: number; collection?: string; views?: Photo[] };

type ScenePage = { scenes: Scene[]; next: string | null; failed: boolean };

type Destination = { label: string; value: string; detail?: string };

const unavailable: ScenePage = { scenes: [], next: null, failed: true };

function continuation(q: string, after: string, page: ScenePage) {
  return { section: "discover", projects: [], saved: [], page, project: undefined, selected: "", suggested: "", q, after, compact: false };
}

export async function loader({ request }: LoaderFunctionArgs) {
  const access = await inspirationAccess(request);
  const params = new URL(request.url).searchParams;
  const section = params.has("projet") ? "projects" : params.has("liste") ? "lists" : "discover";
  const q = params.get("q")?.trim().slice(0, 100) || "";
  const after = params.get("apres")?.slice(0, 600);
  const discovery = section === "discover" ? discover(access, q, after).catch(() => unavailable) : null;

  // Les destinations et les signets restent ceux de la page ouverte.
  if (discovery && after && params.get("suite") === "1" && request.headers.get("Sec-Fetch-Dest") !== "document")
    return continuation(q, after, await discovery);

  const [projects, saved, page] = await Promise.all([
    db.quote.findMany({
      where: access.permitted, orderBy: { updatedAt: "desc" },
      select: { id: true, title: true, number: true },
    }),
    db.inspiration.findMany({
      where: access.own,
      select: { id: true, collection: true, quoteId: true, productId: true, image: true, imageKey: true, alt: true },
      orderBy: { createdAt: "desc" },
    }),
    discovery,
  ]);

  const requested = params.get("projet");
  const project = projects.find((p) => p.id === Number(requested));

  if (requested && !project) throw new Response(null, { status: 404 });

  const list = params.get("liste")?.slice(0, 82) || "";
  const selected = project ? `p:${project.id}` : list;
  const target = params.get("pour") || "";

  const suggested = projects.some((p) => `p:${p.id}` === target) || saved.some((s) => s.collection === target)
    ? target : "";

  const compact = request.headers.get("Save-Data") === "on";

  return { section, projects, saved, page, project, selected, suggested, q, after, compact };
}

function preferLightThumbnails() {
  if ("deviceMemory" in navigator && typeof navigator.deviceMemory === "number" && navigator.deviceMemory <= 2) return true;
  const connection = "connection" in navigator && navigator.connection;

  if (!connection || typeof connection !== "object") return false;

  // Certains navigateurs annoncent encore « 4g » à moins de 2 Mbit/s.
  const rate = "downlink" in connection ? Number(connection.downlink) : 0;
  return (rate > 0 && rate <= 2) ||
    ("saveData" in connection && connection.saveData === true) ||
    ("effectiveType" in connection && ["slow-2g", "2g", "3g"].includes(String(connection.effectiveType)));
}

// Une coupure réseau pendant la suite laisse la galerie ouverte et le même curseur disponible.
export async function clientLoader({ request, serverLoader }: ClientLoaderFunctionArgs) {
  const params = new URL(request.url).searchParams;
  const after = params.get("apres");

  if (!after || params.get("suite") !== "1") {
    const data = await serverLoader<typeof loader>();

    return { ...data, compact: data.compact || preferLightThumbnails() };
  }
  const failure = continuation(params.get("q") || "", after, unavailable);

  try {
    const result = await serverLoader<typeof loader>();

    return result?.page ? result : failure;
  } catch (error) {
    if (request.signal.aborted || ((error instanceof Response || isRouteErrorResponse(error)) && error.status < 500)) throw error;

    return failure;
  }
}

export async function action({ request }: ActionFunctionArgs) {
  try {
    return await changeInspiration(request);
  } catch (error) {
    if (error instanceof Response) throw error;

    return { failure: "retry" };
  }
}

const address = (key: string) => key.startsWith("p:")
  ? `/app/inspirations?projet=${key.slice(2)}`
  : `/app/inspirations?liste=${encodeURIComponent(key)}`;

function browse(target: string, search = "", after?: string) {
  const params = new URLSearchParams();

  if (target) params.set("pour", target);

  if (search) params.set("q", search);

  if (after) params.set("apres", after);

  return `/app/inspirations${params.size ? `?${params}` : ""}`;
}

export default function Inspirations() {
  const { t } = useT();
  const { projects, project, saved, page, selected, suggested, section, q } = useLoaderData<typeof loader>();
  const { key, search } = useLocation();
  const user = useRouteLoaderData<typeof import("./app").loader>("routes/app")?.user;
  const entry = JSON.stringify([user?.id, key, search]);
  const searchField = useRef<HTMLInputElement>(null);
  const hint = t("Matière, ambiance, marque…");
  useAideCourte(searchField, [hint, t("Matière, ambiance…"), t("Rechercher…")], section + q);
  const [scene, setScene] = useState<Scene | null>(null);
  const navigate = useNavigate();
  const choose = (v: string) => navigate(v ? address(v) : section === "lists" ? "/app/inspirations?liste" : "/app/inspirations?projet");
  const personal = section === "lists";
  const lists = new Set(["l:", ...saved.filter((s) => !s.quoteId).map((s) => s.collection)]);
  const listOptions = Array.from(lists, (value) => ({ value, label: value.slice(2) || t("Mes idées") }));

  const projectOptions = projects.map((p) => ({
    value: `p:${p.id}`, label: p.title || t("Projet"), detail: p.number || undefined,
  }));

  const destinations = [...listOptions, ...projectOptions];
  const titles = new Map(destinations.map((d) => [d.value, d.label]));
  const target = selected || suggested;
  const explore = browse(target);
  const scope = personal ? listOptions : projectOptions;

  return (
    <main className="workspace inspiration-page">
      <header className="list-header">
        <h1>{t("Inspirations")}</h1>
        {page ? (
          <Form method="get" className="scene-search">
            {target && <input type="hidden" name="pour" value={target} />}
            <Input ref={searchField} type="search" name="q" maxLength={100} key={q} defaultValue={q}
              aria-label={t("Rechercher une inspiration")} placeholder={hint} />
            {q && (
              <Button variant="ghost" size="icon" asChild>
                <Link to={explore} aria-label={t("Tout effacer")}><X aria-hidden="true" /></Link>
              </Button>
            )}
            <Button type="submit" variant="secondary" size="icon" aria-label={t("Rechercher")}>
              <Search aria-hidden="true" />
            </Button>
          </Form>
        ) : (
          <Button asChild>
            <Link to={explore}>{t("Découvrir des inspirations")}<ArrowRight aria-hidden="true" /></Link>
          </Button>
        )}
      </header>
      <nav className="scene-tabs" aria-label={t("Inspirations")}>
        <Link aria-current={page ? "page" : undefined} to={explore}>{t("Découvrir")}</Link>
        <Link aria-current={personal ? "page" : undefined} to="/app/inspirations?liste">{t("Mes listes")}</Link>
        <Link aria-current={section === "projects" ? "page" : undefined} to="/app/inspirations?projet">{t("Par projet")}</Link>
      </nav>
      {!page && (
        <div className="scene-tools">
          <div className="scene-picker">
            <ChoiceSelect nativeWhenShort
              label={personal ? t("Liste") : t("Projet")}
              name="collection" value={selected}
              onChange={(v) => {
                if (v !== selected) choose(v);
              }}
              options={[
                { value: "", label: personal ? t("Toutes les listes") : t("Tous les projets") },
                ...scope,
              ]}
            />
          </div>
          {project && (
            <>
              <Button variant="secondary" asChild><Link to={`/app/quotes/${project.id}`}>{t("Ouvrir le projet")}</Link></Button>
              <Button variant="secondary" asChild><Link to={`/app/quotes/${project.id}/moodboard`}>{t("Ouvrir le mood board")}</Link></Button>
            </>
          )}
        </div>
      )}
      {page && target && (
        <div className="scene-context">
          <Link to={address(target)}>{titles.get(target)}</Link>
          <Link to={browse("", q)}>{t("Parcourir librement")}</Link>
        </div>
      )}
      <Gallery key={entry} entry={entry} target={target} titles={titles} open={setScene} />
      {scene && (
        <SaveScene scene={scene} initial={scene.collection || target || "l:"} projects={projectOptions}
          lists={listOptions} saved={saved} onClose={() => setScene(null)} />
      )}
    </main>
  );
}

type Placement = ReturnType<typeof extendLayout>;
type Batch = { offset: number; scenes: Scene[]; positions?: Placement["positions"] };
type GalleryState = Omit<ScenePage, "scenes"> & Omit<Placement, "positions"> & {
  seen: Set<string>;
  batches: Batch[];
  count: number;
};

// Comme dans le catalogue, rétablir toute la hauteur avant ScrollRestoration au retour d'une fiche.
const recentGalleries = new Map<string, GalleryState>();

// Conserver la galerie courante entière pour le retour de fiche. Les anciennes
// recherches se partagent un budget d'environ vingt lots de cartes.
function rememberGallery(entry: string, gallery: GalleryState) {
  recentGalleries.delete(entry);
  recentGalleries.set(entry, gallery);
  let remaining = 512;
  for (const [key, state] of Array.from(recentGalleries).reverse()) {
    remaining -= state.count;
    if (key !== entry && remaining < 0) recentGalleries.delete(key);
  }
  if (recentGalleries.size > 5) recentGalleries.delete(recentGalleries.keys().next().value!);
}

function appendScenes(current: GalleryState, page: ScenePage): GalleryState {
  if (page.failed || (current.next && page.next === current.next)) return { ...current, failed: true };

  const seen = new Set(current.seen);
  const added = page.scenes.filter((scene) => newScene(seen, scene));
  const { layout, ends, positions } = extendLayout(current.layout, added);
  const batch = { offset: current.count, scenes: added, positions };

  return {
    layout, ends, seen, next: page.next, failed: false,
    count: current.count + added.length,
    batches: added.length ? [...current.batches, batch] : current.batches,
  };
}

// Sur les téléphones à densité triple, viser deux pixels par point dans la grille.
// La visionneuse conserve ses propres sources haute résolution.
const thumbnailSizes = [
  `(max-width: ${jeton("--rupture-300")}) and (min-resolution: 3dppx) calc((${jeton("--taille-100vw")} - ${jeton("--espace-16")}) * 2 / 3)`,
  `(max-width: ${jeton("--rupture-300")}) calc(${jeton("--taille-100vw")} - ${jeton("--espace-16")})`,
  `(max-width: ${jeton("--rupture-520")}) and (min-resolution: 3dppx) calc(${jeton("--taille-46vw")} * 2 / 3)`,
  `(max-width: ${jeton("--rupture-700")}) ${jeton("--taille-46vw")}`,
  `(max-width: ${jeton("--rupture-1000")}) ${jeton("--taille-33vw")}`,
  jeton("--taille-300"),
].join(", ");

const SceneCard = memo(function SceneCard({ item, saved, priority, compact, source, open, position, measure }: {
  item: Scene;
  saved: boolean;
  position?: CSSProperties;
  measure?: (item: Scene, image: HTMLImageElement) => void;
  priority: boolean;
  compact: boolean;
  source?: string;
  open: (scene: Scene) => void;
}) {
  const { t } = useT();
  const [broken, setBroken] = useState(false);
  const retry = broken && !item.id;
  const label = retry ? t("Réessayer") : saved ? t("Image enregistrée") : t("Enregistrer");

  return (
    <li style={position}>
      <button type="button" className="scene-open" onClick={() => retry ? setBroken(false) : open(item)}
        style={position && item.width && item.height ? { aspectRatio: item.width / item.height } : undefined}
        aria-label={`${label} · ${item.alt}`}>
        {broken ? (
          <span className="scene-missing">
            <ImageOff aria-hidden="true" />
            {retry ? t("Réessayer") : t("Cette image n’est plus disponible.")}
          </span>
        ) : (
          <img alt={item.alt} width={item.width} height={item.height}
            decoding="async" loading={priority ? "eager" : "lazy"} {...(priority && { fetchpriority: "high" })}
            sizes={thumbnailSizes}
            srcSet={widths(item.image, compact ? [180, 240] : [180, 240, 320, 400, 480, 640, 960])}
            src={sized(item.image, compact ? 240 : 640)}
            ref={(img) => {
              if (!img?.currentSrc || !img.complete) return;
              if (img.naturalWidth) measure?.(item, img);
              else setBroken(true);
            }}
            onLoad={measure && ((event) => measure(item, event.currentTarget))}
            onError={() => setBroken(true)} />
        )}
        {!broken && (
          <span className="scene-bookmark" data-saved={saved}>
            {saved ? <BookmarkCheck aria-hidden="true" /> : <Bookmark aria-hidden="true" />}
          </span>
        )}
      </button>
      {source && item.collection && (
        <Link className="scene-source" to={address(item.collection)}>{source}</Link>
      )}
    </li>
  );
});

// Les lots déjà affichés gardent leurs éléments React, dans une seule liste en ordre de lecture.
const SceneBatch = memo(function SceneBatch({ batch, open, compact, saved, measure, sources }: {
  batch: Batch;
  open: (scene: Scene) => void;
  compact: boolean;
  saved: Set<string>;
  measure: (item: Scene, image: HTMLImageElement) => void;
  sources?: Map<string, string>;
}) {
  return batch.scenes.map((item, index) => (
    <SceneCard key={item.id ?? item.imageKey} item={item} open={open} compact={compact}
      saved={saved.has(item.imageKey)} priority={batch.offset + index < 4} position={batch.positions?.[index]}
      measure={batch.positions && !(item.width && item.height) ? measure : undefined}
      source={item.collection ? sources?.get(item.collection) : undefined} />
  ));
});

// Deux hauteurs d'écran, avec des bornes pour le paysage et les grands écrans.
function thumbnailLead() {
  return Math.min(1800, Math.max(960, window.innerHeight * 2));
}

function useThumbnailLead(enabled: boolean, count: number, light: boolean) {
  const list = useRef<HTMLUListElement>(null);
  const watched = useRef(0);
  const observer = useRef<IntersectionObserver>();
  const [lead, setLead] = useState(0);

  // Laisser le navigateur décider au repos et sur les connexions économes.
  useEffect(() => {
    if (!enabled || typeof IntersectionObserver !== "function") return;
    const start = () => setLead(thumbnailLead());
    window.addEventListener("scroll", start, { passive: true, once: true });

    return () => window.removeEventListener("scroll", start);
  }, [enabled]);

  useEffect(() => {
    if (!lead || light) return;
    const ahead = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || !(target instanceof HTMLImageElement)) continue;
        ahead.unobserve(target);
        if (!target.complete) target.loading = "eager";
      }
    }, { rootMargin: `0px 0px ${lead}px` });
    observer.current = ahead;

    return () => {
      ahead.disconnect();
      observer.current = undefined;
      watched.current = 0;
    };
  }, [lead, light]);

  useEffect(() => {
    if (!list.current || !observer.current) return;
    const children = list.current.children;
    for (let i = watched.current; i < count; i++) {
      const image = children[i]?.querySelector("img");
      if (image && !image.complete && image.loading === "lazy") observer.current.observe(image);
    }
    watched.current = count;
  }, [lead, count]);

  return { list, lead };
}

function Gallery({ entry, target, titles, open }: {
  entry: string;
  target: string;
  titles: Map<string, string>;
  open: (scene: Scene) => void;
}) {
  const { t } = useT();
  const { page, q, after, selected, saved, section, compact } = useLoaderData<typeof loader>();
  // Garder le même format au fil des lots et des enregistrements, sans recharger la grille.
  const [lightThumbnails] = useState(compact);
  // Une arrivée directe peut ne pas avoir d'en-tête Save-Data. Garder les
  // images déjà reçues du serveur et alléger uniquement les lots suivants.
  const [lightNext] = useState(() => compact || (typeof navigator !== "undefined" && preferLightThumbnails()));
  const navigationType = useNavigationType();

  const [gallery, setGallery] = useState<GalleryState>(() => {
    const restored = navigationType === "POP" && page ? recentGalleries.get(entry) : undefined;
    const empty: GalleryState = {
      layout: emptyLayout(), ends: [], seen: new Set(), count: 0, batches: [], next: null, failed: false,
    };

    return restored ?? (page ? appendScenes(empty, page) : empty);
  });

  const { count, ends, next, failed } = gallery;
  const { list, lead } = useThumbnailLead(!!page, count, lightNext);
  const sentinel = useRef<HTMLLIElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const requested = useRef<{ cursor: string; prime: boolean }>();
  const [prepared, setPrepared] = useState<ScenePage>();
  const focusIndex = useRef<number>();
  const fetcherId = useId();
  // Détacher une suite déjà en réserve pour ne pas la redemander quand
  // l'enregistrement d'une photo actualise les signets.
  const { load, data, state } = useFetcher<typeof loader>({ key: prepared ? fetcherId : fetcherId + next });
  const [appending, startTransition] = useTransition();
  const loading = appending || state !== "idle" || requested.current?.cursor === next;

  useEffect(() => {
    if (!page || !count) return;
    rememberGallery(entry, gallery);
  }, [entry, page, gallery]);

  const append = useCallback((result: ScenePage) => {
    setGallery((current) => current.next === next ? appendScenes(current, result) : current);
  }, [next]);

  const loadMore = useCallback((fromKeyboard = moreButton.current === document.activeElement, prime = false) => {
    if (!next || loading || requested.current) return;
    if (fromKeyboard) focusIndex.current = count;
    if (prepared) {
      setPrepared(undefined);
      append(prepared);
      return;
    }
    requested.current = { cursor: next, prime };
    void load(browse(target, q, next) + "&suite=1");
  }, [load, loading, next, q, target, count, prepared, append]);

  useEffect(() => {
    if (state !== "idle" || !next || !data?.page || requested.current?.cursor !== next || data.after !== next || data.q !== q) return;
    const { prime } = requested.current;
    requested.current = undefined;
    const result = data.page;
    // Garder les données seules tant que la suite reste loin de l'écran.
    // Monter les cartes dès maintenant déclencherait des téléchargements dans Chrome.
    if (prime && !lead && !result.failed && focusIndex.current === undefined) setPrepared(result);
    // Laisser React rendre la main entre les nouvelles cartes pendant le balayage.
    else if (lead && !result.failed && focusIndex.current === undefined) startTransition(() => append(result));
    else append(result);
  }, [data, state, next, q, lead, append]);

  useEffect(() => {
    if (focusIndex.current === undefined || requested.current) return;
    // Un lot ne contenant que des doublons peut être immédiatement suivi du suivant.
    const index = focusIndex.current;
    if (!failed && next && count === index && typeof IntersectionObserver === "function") return;
    focusIndex.current = undefined;
    const button = moreButton.current;
    if (document.activeElement !== document.body && document.activeElement !== button) return;
    const first = list.current?.children[Math.min(index, count - 1)]?.querySelector<HTMLButtonElement>(".scene-open");
    (failed ? button : first ?? button)?.focus();
  }, [gallery]);

  useEffect(() => {
    const element = sentinel.current;

    if (!element || !next || failed || loading || typeof IntersectionObserver !== "function") return;

    // Au premier geste, le lot préparé est déjà à portée. Le monter sans
    // attendre un nouveau cycle de mesure de la fin de la grille.
    if (prepared && lead) {
      loadMore();
      return;
    }

    // Sur téléphone, le premier balayage peut traverser tout le lot avant que
    // le serveur réponde. Préparer la première suite en conservant les images lazy.
    const prime = !prepared && !lead && page?.next === next && !lightNext
      && window.matchMedia(`(max-width: ${jeton("--rupture-520")})`).matches;
    // Même sur un téléphone peu haut, préparer les données du deuxième lot
    // avant le premier geste. Les images restent en attente.
    // Sur débit réduit, anticiper aussi la réponse du serveur après un geste,
    // en laissant le navigateur décider du chargement des vignettes.
    const distance = lead ? (lightNext ? 1600 : lead * 2) : prime ? Math.max(1600, thumbnailLead()) : 0;
    const margin = distance ? `${distance}px` : jeton("--taille-960");
    const observer = new IntersectionObserver(
      (entries) => { if (entries.some((e) => e.isIntersecting)) loadMore(undefined, prime); },
      { rootMargin: `${jeton("--taille-960")} 0px ${margin}` },
    );

    observer.observe(element);

    return () => observer.disconnect();
  }, [loadMore, next, failed, loading, lead, prepared, page?.next, lightNext]);

  const savedSet = useMemo(() => new Set(saved.map((s) => s.imageKey)), [saved]);

  // Une photo sans dimensions Shopify reprend ses proportions dès le décodage.
  const measure = useCallback((item: Scene, image: HTMLImageElement) => {
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height) return;
    setGallery((current) => {
      const start = current.batches.findIndex((batch) => batch.scenes.includes(item));
      if (start < 0) return current;
      let layout = emptyLayout();
      let ends = current.ends;
      const batches = current.batches.map((batch, index) => {
        const scenes = index === start
          ? batch.scenes.map((scene) => scene === item ? { ...item, width, height } : scene)
          : batch.scenes;
        const placement = extendLayout(layout, scenes);
        layout = placement.layout;
        ends = placement.ends;

        return index < start ? batch : { ...batch, scenes, positions: placement.positions };
      });

      return { ...current, batches, layout, ends };
    });
  }, []);

  const collection = page ? [] : saved.filter((s) =>
    selected ? s.collection === selected : section === "lists" ? !s.quoteId : !!s.quoteId,
  );

  const batches = page ? gallery.batches : [{ offset: 0, scenes: collection }];

  if (!count && !collection.length && !next) {
    if (page?.failed)
      return <p role="alert">{t("Chargement impossible.")} <Link to={browse(target, q, after)}>{t("Réessayer")}</Link></p>;

    return (
      <div className="scene-empty">
        <Bookmark aria-hidden="true" />
        <p>{page ? t("Aucune image trouvée.") : t("Enregistrez une image pour la retrouver ici. Le devis reste inchangé.")}</p>
        <Link to={browse(target)}>{page ? t("Tout effacer") : t("Découvrir des inspirations")}</Link>
      </div>
    );
  }

  return (
    <>
      <div className="scene-gallery" aria-busy={loading} data-no-steady="">
        <ul className={page ? "scene-mosaic" : "scene-collection"} ref={list}>
          {batches.map((batch) => (
            <SceneBatch key={batch.offset} batch={batch} open={open} compact={batch.offset ? lightNext : lightThumbnails}
              saved={savedSet} measure={measure} sources={page || selected ? undefined : titles} />
          ))}
          {next && ends.map((style, index) => (
            <li className="scene-marker" aria-hidden="true" key={index}
              style={style} ref={index === 0 ? sentinel : undefined}>
              {loading && <Skeleton className="aspect-square" />}
            </li>
          ))}
        </ul>
      </div>
      {next && (
        <div className="scene-paging" key={next}>
          {failed && !loading && <span role="alert">{t("Chargement impossible.")}</span>}
          <Button ref={moreButton} type="button" variant="secondary" disabled={loading} onClick={(event) => loadMore(event.detail === 0)}>
            <span aria-live="polite">{loading ? t("Chargement…") : failed ? t("Réessayer") : t("Voir la suite")}</span>
          </Button>
        </div>
      )}
    </>
  );
}

function SaveScene({ scene, initial, projects, lists, saved, onClose }: {
  scene: Scene;
  initial: string;
  projects: Destination[];
  lists: Destination[];
  saved: Scene[];
  onClose: () => void;
}) {
  const { t } = useT();
  const toast = useToast();
  const [index, setIndex] = useState(0);
  const [project, setProject] = useState(initial.startsWith("p:"));
  const [projectKey, setProjectKey] = useState(project ? initial : "");
  const [listKey, setListKey] = useState(project ? "l:" : initial);
  const [name, setName] = useState("");
  const formId = useId();
  const [removing, setRemoving] = useState(false);
  const [photos] = useState(() => [scene, ...(scene.views ?? []).filter((p) => p.imageKey !== scene.imageKey)]);
  const photo = photos[index];
  const target = project ? projectKey : listKey;
  const selectedProject = useQuoteDestination();
  const productLink = useCatalogueLinks(project && projectKey ? projectKey.slice(2) : selectedProject ?? NO_QUOTE);
  const collection = target === "new" ? `l:${name.trim()}` : target;
  const destinations = project ? projects : lists;
  const destination = target === "new" ? name.trim() : destinations.find((d) => d.value === target)?.label;
  const same = saved.some((s) => s.imageKey === photo.imageKey && s.collection === collection);
  const editor = useFetcher<typeof action>();
  const busy = editor.state !== "idle";
  const result = editor.data;
  const failed = result && "failure" in result;

  useEffect(() => {
    if (busy || !result || "failure" in result) return;
    toast("removed" in result ? t("Image retirée.") : t("Image enregistrée dans « {name} ».", { name: destination || "" }));
    onClose();
  }, [busy, result]);

  return (
    <Modal title={scene.id ? t("Image enregistrée") : t("Enregistrer une inspiration")}
      className="scene-dialog sm:max-w-(--taille-900)" stable="lg" onClose={onClose}
      footer={
        <footer className="modal-actions scene-actions">
          {removing ? (
            <>
              <Button type="button" disabled={busy} variant="secondary" onClick={() => setRemoving(false)}>{t("Annuler")}</Button>
              <Button type="submit" form={formId} disabled={busy} name="intent" value="remove">{t("Retirer")}</Button>
            </>
          ) : (
            <>
              <Button type="button" className="scene-cancel" variant="secondary" disabled={busy} onClick={onClose}>{t("Annuler")}</Button>
              <Button type="submit" form={formId} disabled={busy || same || !destination} aria-busy={busy || undefined}>
                {same ? <><Check aria-hidden="true" />{t("Déjà enregistrée")}</>
                  : scene.id ? t("Copier ici") : t("Enregistrer")}
              </Button>
              {scene.id && (
                <Button type="submit" form={formId} variant="secondary" name="move" value={scene.id} disabled={busy || !destination || scene.collection === collection}>
                  {t("Déplacer ici")}
                </Button>
              )}
            </>
          )}
        </footer>
      }
    >
      <div className="scene-layout">
        <div className="scene-detail">
          <img alt={photo.alt}
            sizes={`(max-width: ${jeton("--rupture-700")}) ${jeton("--taille-88vw")}, ${jeton("--taille-480")}`}
            srcSet={widths(photo.image, [320, 480, 640, 960, 1280])} src={sized(photo.image, 960)} />
          <div className="scene-photo-actions">
            {photos.length > 1 && (
              <div className="scene-steppers">
                <Button type="button" size="icon" variant="secondary" disabled={busy}
                  aria-label={t("Photo précédente")} onClick={() => setIndex((index + photos.length - 1) % photos.length)}>
                  <ChevronLeft aria-hidden="true" />
                </Button>
                <span aria-live="polite">{index + 1} / {photos.length}</span>
                <Button type="button" size="icon" variant="secondary" disabled={busy}
                  aria-label={t("Photo suivante")} onClick={() => setIndex((index + 1) % photos.length)}>
                  <ChevronRight aria-hidden="true" />
                </Button>
              </div>
            )}
            <Button variant="link" asChild>
              <Link to={productLink(`/app/catalogue/${scene.productId}`)}>{t("Voir le produit")}<ArrowRight aria-hidden="true" /></Link>
            </Button>
          </div>
        </div>
        <editor.Form id={formId} method="post" className="scene-save" preventScrollReset>
          <input type="hidden" name="productId" value={scene.productId} />
          <input type="hidden" name="imageKey" value={photo.imageKey} />
          <input type="hidden" name="target" value={target} />
          {scene.id && <input type="hidden" name="id" value={scene.id} />}
          {removing ? (
            <strong>{t("Retirer cette image de la sélection ?")}</strong>
          ) : (
            <>
              <div className="scene-switch" role="group" aria-label={t("Enregistrer dans")}>
                <Button type="button" variant="ghost" aria-pressed={!project} onClick={() => setProject(false)} disabled={busy}>
                  {t("Liste personnelle")}
                </Button>
                <Button type="button" variant="ghost" aria-pressed={project} onClick={() => setProject(true)} disabled={busy}>
                  {t("Projet")}
                </Button>
              </div>
              {project ? (
                projects.length > 0 ? (
                  <ChoiceSelect nativeWhenShort compact label={t("Projet")} value={projectKey} onChange={setProjectKey} disabled={busy}
                    options={[{ value: "", label: t("Choisir un projet") }, ...projects]} />
                ) : <p>{t("Aucun projet actif. Utilisez une liste personnelle.")}</p>
              ) : (
                <>
                  <ChoiceSelect nativeWhenShort compact label={t("Liste")} value={listKey} onChange={setListKey} disabled={busy}
                    options={[...lists, { value: "new", label: t("Créer une liste") }]} />
                  {target === "new" && (
                    <Input name="name" required maxLength={80} aria-label={t("Nom de la liste")}
                      placeholder={t("Nom de la liste")} value={name}
                      onChange={(e) => setName(e.currentTarget.value)} />
                  )}
                </>
              )}
              <p className="muted">{project
                ? t("L’image sera disponible dans le mood board. Le devis reste inchangé.")
                : t("Cette liste est privée.")}</p>
              {scene.id && (
                <Button type="button" variant="link" disabled={busy} onClick={() => setRemoving(true)}>
                  {t("Retirer de la sélection")}
                </Button>
              )}
            </>
          )}
          {failed && <p role="alert" className="error">{result.failure === "gone"
            ? t("Cette image n’est plus disponible.")
            : t("Impossible de modifier la sélection. Réessayez.")}</p>}
        </editor.Form>
      </div>
    </Modal>
  );
}
