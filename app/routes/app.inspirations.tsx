import { useEffect, useId, useRef, useState } from "react";
import { Form, Link, useFetcher, useLoaderData, useNavigate, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { ArrowRight, Bookmark, BookmarkCheck, Check, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import db from "../db.server";
import { pageTitle } from "../domain/brand";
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
import { useToast } from "../components/ui/Toast";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Inspirations")) },
];

export async function loader({ request }: LoaderFunctionArgs) {
  const access = await inspirationAccess(request);
  const params = new URL(request.url).searchParams;
  const section = params.has("projet") ? "projects" : params.has("liste") ? "lists" : "discover";
  const q = params.get("q")?.trim().slice(0, 100) || "";
  const after = params.get("apres")?.slice(0, 600);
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
    section === "discover"
      ? discover(access, q, after).catch(() => ({ scenes: [], next: null, failed: true }))
      : null,
  ]);

  const requested = params.get("projet");
  const project = projects.find((p) => p.id === Number(requested));
  if (requested && !project) throw new Response(null, { status: 404 });

  const list = params.get("liste")?.slice(0, 82) || "";
  const selected = project ? `p:${project.id}` : list;
  const target = params.get("pour") || "";
  const suggested = projects.some((p) => `p:${p.id}` === target) || saved.some((s) => s.collection === target)
    ? target : "";

  return { section, projects, saved, page, project, selected, suggested, q, after };
}

export async function action({ request }: ActionFunctionArgs) {
  try {
    return await changeInspiration(request);
  } catch (error) {
    if (error instanceof Response) throw error;
    return { failure: "retry" };
  }
}

type Photo = { image: string; imageKey: string; alt: string };
type Scene = Photo & { productId: string; id?: number; collection?: string; others?: Photo[] };
type Destination = { label: string; value: string; detail?: string };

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
  const { projects, project, saved, page, selected, suggested, section, q, after } = useLoaderData<typeof loader>();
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
  const savedSet = new Set(saved.map((s) => s.imageKey));
  const visible: Scene[] = page ? page.scenes : saved.filter((s) =>
    selected ? s.collection === selected : personal ? !s.quoteId : !!s.quoteId,
  );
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
            <ChoiceSelect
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
      {page?.failed ? (
        <p role="alert">{t("Chargement impossible.")} <Link to={browse(target, q, after)}>{t("Réessayer")}</Link></p>
      ) : visible.length === 0 ? (
        <div className="scene-empty">
          <Bookmark aria-hidden="true" />
          <p>{page ? t("Aucune image trouvée.") : t("Enregistrez une image pour la retrouver ici. Le devis reste inchangé.")}</p>
          <Link to={explore}>{page ? t("Tout effacer") : t("Découvrir des inspirations")}</Link>
        </div>
      ) : (
        <ul className="scene-gallery">
          {visible.map((item, index) => {
            const savedHere = savedSet.has(item.imageKey);
            return (
              <li key={item.id ?? item.imageKey}>
                <button type="button" className="scene-open" onClick={() => setScene(item)}
                  aria-label={`${savedHere ? t("Image enregistrée") : t("Enregistrer")} · ${item.alt}`}>
                  <img src={sized(item.image, 640)} alt={item.alt}
                    sizes={`(max-width: ${jeton("--rupture-700")}) ${jeton("--taille-46vw")}, (max-width: ${jeton("--rupture-1000")}) ${jeton("--taille-33vw")}, ${jeton("--taille-400")}`}
                    srcSet={widths(item.image, [320, 480, 640, 960])}
                    loading={index < 6 ? "eager" : "lazy"} />
                  <span className="scene-bookmark" data-saved={savedHere}>
                    {savedHere ? <BookmarkCheck aria-hidden="true" /> : <Bookmark aria-hidden="true" />}
                  </span>
                </button>
                {item.collection && !selected && (
                  <Link className="scene-source" to={address(item.collection)}>{titles.get(item.collection)}</Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {page && (page.next || after) && (
        <nav className="scene-paging" aria-label={t("Inspirations")}>
          {after && <Link to={browse(target, q)}>{t("Revenir au début")}</Link>}
          {page.next && <Button variant="secondary" asChild><Link to={browse(target, q, page.next)}>{t("Voir la suite")}</Link></Button>}
        </nav>
      )}
      {scene && (
        <SaveScene scene={scene} initial={scene.collection || target || "l:"} projects={projectOptions}
          lists={listOptions} saved={saved} onClose={() => setScene(null)} />
      )}
    </main>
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
  const photos = [scene, ...(scene.others ?? [])];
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
          <img src={sized(photo.image, 1280)} alt={photo.alt} />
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
                  <ChoiceSelect compact label={t("Projet")} value={projectKey} onChange={setProjectKey} disabled={busy}
                    options={[{ value: "", label: t("Choisir un projet") }, ...projects]} />
                ) : <p>{t("Aucun projet actif. Utilisez une liste personnelle.")}</p>
              ) : (
                <>
                  <ChoiceSelect compact label={t("Liste")} value={listKey} onChange={setListKey} disabled={busy}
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
                : t("Cette liste est privée. Vous pourrez aussi enregistrer l’image dans un projet.")}</p>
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
