import { Count } from "~/components/ui/count";
import { TableHead } from "~/components/ui/table";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLoaderData, useRevalidator, type LoaderFunctionArgs } from "react-router";
import { useConfirm } from "../components/ui/ConfirmAction";
import { context, requireAdmin } from "../services/context.server";
import { listLibrary } from "../services/library.server";
import {
  LIBRARY_MAX_BYTES,
  LIBRARY_MAX_SIDE,
  LIBRARY_PAGE,
  fromLibraryRow,
  groupLibrary,
  libraryHead,
  kvadratColour,
  matchLibrary,
  parseKvadratProduct,
  parseSwatchName,
  type LibraryEntry,
  type LibraryRow,
} from "../domain/library";

import { listZip, mimeOf, readZipEntry, zipImages } from "../domain/zip";
import { pageTitle } from "../domain/brand";
import { Button } from "~/components/ui/button";
import { EmptyState, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "~/components/ui/empty";
import { SearchXIcon, SwatchBookIcon } from "lucide-react";
import { SearchField } from "~/components/ui/search-field";
import { Modal } from "../components/quote/Modal";
import { Input } from "~/components/ui/input";

export const meta = () => [{ title: pageTitle("Matières") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  // La bibliothèque compte des milliers de coloris et la page en montre 120
  // par éditeur : elle ne reçoit que ce début et les comptes. Le reste se lit
  // à la demande (recherche, « Afficher plus », « Tout retirer »).
  const all = await listLibrary();
  return { ...libraryHead(all, LIBRARY_PAGE), count: all.length };
}

type Pending = { key: string; file: File; preview: string; collection: string; colour: string; error?: string };

const API = "/app/matieres/api";

/** Photo ramenée à 1 200 px de côté au plus, en JPEG, avant l'envoi. */
async function shrink(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, LIBRARY_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < LIBRARY_MAX_BYTES * 0.8 && ["image/jpeg", "image/webp"].includes(file.type))
    return file;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.86));
  if (!blob) throw Error("Photo illisible.");
  return new File([blob], file.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" });
}

/** Message d'erreur lisible : une coupure réseau ne s'affiche pas en anglais. */
function errorText(e: unknown, fallback: string) {
  if (e instanceof TypeError) return "Connexion interrompue. Vérifiez votre réseau, puis réessayez.";
  return e instanceof Error && e.message ? e.message : fallback;
}
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

async function post(body: FormData) {
  const r = await fetch(API, { method: "POST", body });
  const json = await r.json().catch(() => ({}));
  if (!r.ok || json.error) throw Error(json.error || "Action impossible.");
  return json;
}

export default function Materials() {
  const { head, totals, count } = useLoaderData<typeof loader>();
  // Bibliothèque entière : lue une fois qu'on en a besoin, puis relue après
  // chaque ajout, retrait ou correction (le chargeur renvoie un nouveau début).
  const [all, setAll] = useState<LibraryEntry[] | null>(null);
  const wanted = useRef(false);
  const loadAll = useCallback(async () => {
    wanted.current = true;
    const r = await fetch(`/app/matieres/liste?frais=${Date.now()}`, { credentials: "same-origin" });
    if (!r.ok) throw Error("Bibliothèque indisponible.");
    const list = ((await r.json()) as LibraryRow[]).map(fromLibraryRow);
    setAll(list);
    return list;
  }, []);
  const needAll = () => {
    if (!wanted.current) void loadAll().catch(() => (wanted.current = false));
  };
  useEffect(() => {
    if (wanted.current) void loadAll().catch(() => {});
  }, [head, loadAll]);
  const library = all ?? head;
  // Nombre réel d'un éditeur, même quand la page n'a que son début.
  const totalOf = (g: { maker: string; items: LibraryEntry[] }) =>
    all || query.trim() ? g.items.length : (totals[g.maker] ?? g.items.length);
  const revalidator = useRevalidator();
  const [ask, confirmDialog] = useConfirm();
  const [maker, setMaker] = useState("Kvadrat");
  const [pending, setPending] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [query, setQuery] = useState("");
  // Des milliers de coloris : 120 par éditeur à la fois.
  const [shown, setShown] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [kvadrat, setKvadrat] = useState("");
  const [loading, setLoading] = useState(false);
  const [dropping, setDropping] = useState(false);
  // Import Kvadrat et ajout de photos : des boutons qui ouvrent une fenêtre,
  // la bibliothèque d'abord (relecture du 14/12/2026, constat 58).
  const [panel, setPanel] = useState<"kvadrat" | "photos" | null>(null);

  // Un message de réussite s'efface tout seul ; une erreur reste affichée.
  useEffect(() => {
    if (message?.tone !== "ok") return;
    const t = setTimeout(() => setMessage(null), 8000);
    return () => clearTimeout(t);
  }, [message]);

  useEffect(() => () => pending.forEach((p) => URL.revokeObjectURL(p.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const makers = useMemo(() => Object.keys(totals), [totals]);
  const groups = groupLibrary(query.trim() ? library.filter((m) => matchLibrary(m, query)) : library);

  function choose(input: File[]) {
    let files = input;
    for (const z of files.filter((f) => /\.zip$/i.test(f.name))) {
      const p = parseKvadratProduct(kvadrat);
      z.arrayBuffer()
        .then((b) => openZip(b, p?.number || "", p?.collection || ""))
        .catch((e) => setMessage({ tone: "error", text: errorText(e, "Archive illisible.") }));
    }
    files = files.filter((f) => !/\.zip$/i.test(f.name));
    if (!files.length) return;
    const images = files.filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type));
    setPending((cur) => [
      ...cur,
      ...images.map((file, i) => ({
        key: `${Date.now()}-${i}-${file.name}`,
        file,
        preview: URL.createObjectURL(file),
        ...parseSwatchName(file.name),
      })),
    ]);
    if (images.length < files.length)
      setMessage({ tone: "error", text: "Certains fichiers ne sont pas des photos JPEG, PNG ou WebP : ils sont ignorés." });
  }

  /** Photos d'un pack zip : collection saisie (ou lue dans le nom), coloris lu dans le nom. */
  async function openZip(buf: ArrayBuffer, product: string, collection: string) {
    const images = zipImages(listZip(buf)).slice(0, 300);
    if (!images.length) throw Error("L'archive ne contient aucune photo JPEG, PNG ou WebP.");
    const items: Pending[] = [];
    for (const [i, e] of images.entries()) {
      const name = e.name.split("/").pop() || e.name;
      const file = new File([await readZipEntry(buf, e)], name, { type: mimeOf(name) });
      const parsed = parseSwatchName(name);
      items.push({
        key: `${Date.now()}-z${i}-${name}`,
        file,
        preview: URL.createObjectURL(file),
        collection: collection || parsed.collection,
        colour: product ? kvadratColour(e.name, product) : parsed.colour,
      });
    }
    setPending((cur) => [...cur, ...items]);
    return items.length;
  }

  async function loadKvadrat() {
    const p = parseKvadratProduct(kvadrat);
    if (!p) {
      setMessage({ tone: "error", text: "Collez l'adresse de la fiche Kvadrat ou son numéro de produit (ex. 1000)." });
      return;
    }
    setLoading(true);
    setMessage(null);
    try {
      const r = await fetch(`/app/matieres/kvadrat/${p.number}`);
      if (!r.ok) throw Error((await r.text()) || "Pack d'images indisponible.");
      const n = await openZip(await r.arrayBuffer(), p.number, p.collection);
      setMaker("Kvadrat");
      setPanel("photos");
      setMessage({
        tone: "ok",
        text: `${plural(n, "photo chargée", "photos chargées")}. Vérifiez la collection et le coloris, retirez les photos d'ambiance, puis ajoutez.`,
      });
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e, "Pack d'images indisponible.") });
    } finally {
      setLoading(false);
    }
  }

  async function send() {
    setBusy(true);
    setMessage(null);
    setProgress(0);
    let done = 0;
    const failed: Pending[] = [];
    for (const p of pending) {
      try {
        const body = new FormData();
        body.set("intent", "add");
        body.set("maker", maker);
        body.set("collection", p.collection);
        body.set("colour", p.colour);
        body.set("file", await shrink(p.file));
        await post(body);
        URL.revokeObjectURL(p.preview);
        done++;
      } catch (e) {
        failed.push({ ...p, error: errorText(e, "Envoi impossible.") });
      }
      setProgress(done + failed.length);
    }
    setPending(failed);
    setBusy(false);
    if (!failed.length) setPanel(null);
    setMessage(
      failed.length
        ? {
            tone: "error",
            text: `${plural(done, "matière ajoutée", "matières ajoutées")}, ${failed.length} en erreur : voir la liste.`,
          }
        : { tone: "ok", text: `${plural(done, "matière ajoutée", "matières ajoutées")} à la bibliothèque ${maker}.` },
    );
    revalidator.revalidate();
  }

  async function remove(ids: string[], label: string, all = false) {
    const ok = await ask({
      title: `Retirer ${label} de la bibliothèque ?`,
      description: all
        ? "Elles disparaissent aussi des mood boards."
        : "Elle disparaît aussi des mood boards.",
      confirmLabel: "Retirer",
      tone: "danger",
    });
    if (!ok) return;
    const body = new FormData();
    body.set("intent", "delete");
    ids.forEach((id) => body.append("id", id));
    try {
      await post(body);
      setMessage({
        tone: "ok",
        text: all
          ? `${label[0].toUpperCase()}${label.slice(1)} sont retirées de la bibliothèque.`
          : `${label} : matière retirée de la bibliothèque.`,
      });
      revalidator.revalidate();
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e, "Retrait impossible.") });
    }
  }

  async function save(m: LibraryEntry, form: HTMLFormElement) {
    const body = new FormData(form);
    body.set("intent", "update");
    body.set("id", m.id);
    try {
      await post(body);
      setEditing(null);
      revalidator.revalidate();
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e, "Enregistrement impossible.") });
    }
  }

  return (
    <main id="contenu" className="workspace library-page">
      {confirmDialog}
      <header className="list-header">
        <div>
          <h1>Matières</h1>
        </div>
        {/* Bibliothèque vide : les deux actions vivent dans l'état vide seul
            (relecture du 15/12/2026, défaut 28). */}
        {library.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" type="button" onClick={() => setPanel("kvadrat")}>
              Importer depuis Kvadrat
            </Button>
            <Button type="button" onClick={() => setPanel("photos")}>
              Ajouter des photos
            </Button>
          </div>
        )}
      </header>

      {message && (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={`mood-message ${message.tone === "error" ? "error" : "success"}`}
        >
          <span>{message.text}</span>
          {message.tone === "error" && (
            <Button variant="link" type="button" onClick={() => setMessage(null)}>
              Fermer
            </Button>
          )}
        </p>
      )}

      <section className="list-card" aria-labelledby="library-list-title">
        <div className="library-list-head">
          <h2 id="library-list-title">
            Bibliothèque{count > 0 && <Count>{count}</Count>}
          </h2>
          {library.length > 0 && (
            <SearchField
              wrapperClassName="sm:w-80"
              aria-label="Rechercher une matière"
              placeholder="Rechercher : Hallingdal 130"
              value={query}
              onFocus={needAll}
              onChange={(e) => {
                needAll();
                setQuery(e.target.value);
              }}
            />
          )}
        </div>
        {library.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SwatchBookIcon />
              </EmptyMedia>
              <EmptyTitle>Aucune matière</EmptyTitle>
              <EmptyDescription>Les tissus et finitions des mood boards</EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="flex-row flex-wrap justify-center">
              <Button variant="outline" type="button" onClick={() => setPanel("kvadrat")}>
                Importer depuis Kvadrat
              </Button>
              <Button type="button" onClick={() => setPanel("photos")}>
                Ajouter des photos
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          groups.length === 0 && !all ? (
            // La bibliothèque entière arrive : pas encore de « aucune matière ».
            <p className="muted" role="status">Recherche…</p>
          ) : groups.length === 0 ? (
            <EmptyState
              role="status"
              icon={<SearchXIcon />}
              title={<>Aucune matière ne correspond à « {query.trim()} »</>}
              action={
                <Button variant="outline" type="button" onClick={() => setQuery("")}>
                  Effacer la recherche
                </Button>
              }
            />
          ) : groups.map((g) => (
            <div key={g.maker} className="library-maker">
              <div className="library-list-head">
                <h3>
                  {g.maker}<Count>{totalOf(g)}</Count>
                </h3>
                {!query.trim() && (
                  <Button variant="link"
                    type="button"
                    onClick={() =>
                      // Toutes les matières de l'éditeur, pas seulement celles affichées.
                      void (all ? Promise.resolve(all) : loadAll())
                        .then((list) =>
                          remove(
                            list.filter((m) => m.maker === g.maker).map((m) => m.id),
                            `toutes les matières ${g.maker}`,
                            true,
                          ),
                        )
                        .catch((e) => setMessage({ tone: "error", text: errorText(e, "Retrait impossible.") }))
                    }
                  >
                    Tout retirer
                  </Button>
                )}
              </div>
              <ul className="library-grid">
                {g.items.slice(0, shown[g.maker] || LIBRARY_PAGE).map((m) => (
                  <li key={m.id}>
                    <img src={`/app/matieres/image/${m.id}?w=240`} alt="" loading="lazy" />
                    {editing === m.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void save(m, e.currentTarget);
                        }}
                        onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                      >
                        <Input name="maker" aria-label="Éditeur" placeholder="Éditeur" defaultValue={m.maker} />
                        <Input
                          name="collection"
                          aria-label="Collection"
                          placeholder="Collection"
                          defaultValue={m.collection}
                          autoFocus
                        />
                        <Input name="colour" aria-label="Coloris" placeholder="Coloris" defaultValue={m.colour} />
                        <div>
                          <Button variant="link">Enregistrer la matière</Button>
                          <Button variant="link" type="button" onClick={() => setEditing(null)}>
                            Annuler
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <strong>{m.collection}</strong>
                        <span className="muted">{m.colour || "—"}</span>
                        <div>
                          <Button variant="link"
                            type="button"
                            aria-label={`Modifier ${[m.collection, m.colour].filter(Boolean).join(" ")}`}
                            onClick={() => setEditing(m.id)}
                          >
                            Modifier
                          </Button>
                          <Button variant="link"
                            type="button"
                            aria-label={`Retirer ${[m.collection, m.colour].filter(Boolean).join(" ")}`}
                            onClick={() => void remove([m.id], [m.collection, m.colour].filter(Boolean).join(" "))}
                          >
                            Retirer
                          </Button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {totalOf(g) > (shown[g.maker] || LIBRARY_PAGE) && (
                <Button variant="link"
                  type="button"
                  onClick={() => {
                    needAll();
                    setShown((s) => ({ ...s, [g.maker]: (s[g.maker] || LIBRARY_PAGE) + LIBRARY_PAGE }));
                  }}
                >
                  Afficher plus ({totalOf(g) - (shown[g.maker] || LIBRARY_PAGE)} restants)
                </Button>
              )}
            </div>
          ))
        )}
      </section>
      {panel === "kvadrat" && (
      <Modal title="Importer depuis Kvadrat" onClose={() => setPanel(null)}>
        <p className="text-sm text-muted-foreground">
          Les photos de la fiche arrivent dans une liste à vérifier avant l'envoi
        </p>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void loadKvadrat();
          }}
        >
          <label className="grid min-w-0 flex-1 gap-2 text-sm font-medium">
            <span>Fiche Kvadrat</span>
            <Input
              value={kvadrat}
              placeholder="URL ou n° kvadrat.dk"
              title="L'outil charge les images basse résolution de la fiche, puis montre la liste avant tout envoi."
              onChange={(e) => setKvadrat(e.target.value)}
            />
          </label>
          <Button disabled={loading || busy || !kvadrat.trim()}>
            {loading ? "Chargement…" : "Charger les photos"}
          </Button>
        </form>
      </Modal>
      )}

      {panel === "photos" && (
      <Modal title="Ajouter des photos" onClose={() => !busy && setPanel(null)} wide={pending.length > 0}>
      <div
        className={`library-import grid gap-4 rounded-lg border border-dashed border-border p-4${dropping ? " drop-over" : ""}`}
        // Des fichiers déposés ici rejoignent la liste, au lieu d'ouvrir la photo à la place de la page.
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = busy ? "none" : "copy";
          setDropping(!busy);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDropping(false);
          if (!busy) choose([...e.dataTransfer.files]);
        }}
      >
        <p className="text-sm text-muted-foreground">
          Photos, dossier ou zip. Nom de fichier : « Collection - Coloris.jpg ». Même
          collection et coloris : la photo est remplacée
        </p>
        <div className="library-import-row">
          <label className="library-field">
            <span>Éditeur</span>
            <Input list="library-makers" value={maker} onChange={(e) => setMaker(e.target.value)} />
            <datalist id="library-makers">
              {makers.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
          <label className="button library-pick">
            Choisir des photos
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,.zip,application/zip"
              multiple
              className="visually-hidden"
              disabled={busy}
              onChange={(e) => {
                choose([...(e.target.files || [])]);
                e.target.value = "";
              }}
            />
          </label>
          <label className="button library-pick">
            Choisir un dossier
            <input
              type="file"
              multiple
              className="visually-hidden"
              disabled={busy}
              // @ts-expect-error attribut non standard, reconnu par Chrome, Safari et Firefox
              webkitdirectory=""
              onChange={(e) => {
                choose([...(e.target.files || [])]);
                e.target.value = "";
              }}
            />
          </label>
        </div>

        {pending.length > 0 && (
          <>
            <table className="library-table">
              <thead>
                <tr>
                  <TableHead>
                    <span className="visually-hidden">Photo</span>
                  </TableHead>
                  <TableHead>Collection</TableHead>
                  <TableHead>Coloris</TableHead>
                  <TableHead>
                    <span className="visually-hidden">Retirer</span>
                  </TableHead>
                </tr>
              </thead>
              <tbody>
                {pending.map((p) => (
                  <tr key={p.key}>
                    <td>
                      <img className="library-thumb" src={p.preview} alt="" />
                    </td>
                    <td>
                      <Input
                        aria-label={`Collection de ${p.file.name}`}
                        placeholder="Collection"
                        value={p.collection}
                        onChange={(e) =>
                          setPending((cur) => cur.map((x) => (x.key === p.key ? { ...x, collection: e.target.value } : x)))
                        }
                      />
                      {p.error && <small className="library-error">{p.error}</small>}
                    </td>
                    <td>
                      <Input
                        aria-label={`Coloris de ${p.file.name}`}
                        placeholder="Coloris"
                        value={p.colour}
                        onChange={(e) =>
                          setPending((cur) => cur.map((x) => (x.key === p.key ? { ...x, colour: e.target.value } : x)))
                        }
                      />
                    </td>
                    <td>
                      <Button variant="link"
                        type="button"
                        disabled={busy}
                        aria-label={`Retirer ${p.file.name} de la liste`}
                        onClick={() => {
                          URL.revokeObjectURL(p.preview);
                          setPending((cur) => cur.filter((x) => x.key !== p.key));
                        }}
                      >
                        Retirer
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="library-import-row">
              <Button type="button" disabled={busy || !maker.trim()} onClick={() => void send()}>
                {busy
                  ? `Envoi ${progress} / ${pending.length}…`
                  : `Ajouter ${pending.length} matière${pending.length > 1 ? "s" : ""} à ${maker || "…"}`}
              </Button>
              <Button variant="outline"
                type="button"
                disabled={busy}
                onClick={() => {
                  pending.forEach((p) => URL.revokeObjectURL(p.preview));
                  setPending([]);
                }}
              >
                Tout annuler
              </Button>
            </div>
          </>
        )}
      </div>
      </Modal>
      )}

    </main>
  );
}
