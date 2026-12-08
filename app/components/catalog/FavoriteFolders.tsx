import { useEffect, useState } from "react";
import { Link, useFetcher, useNavigate, useRevalidator } from "react-router";
import { FAVORITES_API, FOLDER_NAME_MAX } from "../../domain/favorites";
import { chooseFinish } from "./FinishChooser";
import { useFavorites } from "./Favorite";

type Card = { id: string; numericId: string; title: string; variants: number };

/**
 * Dossiers de favoris (Cyril, 08/12/2026) : un onglet par dossier au-dessus
 * des favoris, et pour le dossier ouvert l'ajout de tout le dossier au devis
 * ouvert, dans la pièce choisie en bas de page.
 */
export function FavoriteFolders({
  current,
  cards,
  quote,
  hasQuotes,
}: {
  /** Dossier affiché ; 0 : tous les favoris. */
  current: number;
  /** Cartes affichées : nombre de finitions de chaque produit. */
  cards: Card[];
  /** Devis ouvert et pièce où « + » ajoute. */
  quote: { id: number; placement: string; where: string } | null;
  hasQuotes: boolean;
}) {
  const favorites = useFavorites();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const creator = useFetcher<{ ok?: boolean; error?: string; folder?: number }>();
  const editor = useFetcher<{ ok?: boolean; error?: string }>();
  const [mode, setMode] = useState<"" | "new" | "rename" | "delete">("");
  const [adding, setAdding] = useState(false);
  const [result, setResult] = useState<{ text: string; lines: string[]; error?: boolean } | null>(
    null,
  );
  const folder = favorites.folders.find((f) => f.id === current) ?? null;
  useEffect(() => {
    if (creator.state === "idle" && creator.data?.folder) {
      setMode("");
      navigate(`/app/catalogue?favoris=1&dossier=${creator.data.folder}`);
    }
  }, [creator.state, creator.data]);
  useEffect(() => {
    if (editor.state !== "idle" || !editor.data?.ok) return;
    if (mode === "delete") navigate("/app/catalogue?favoris=1", { replace: true });
    setMode("");
  }, [editor.state, editor.data]);
  useEffect(() => {
    setResult(null);
    setMode("");
  }, [current]);
  if (!favorites.enabled) return null;

  const addAll = async () => {
    if (!folder || !quote || adding) return;
    setAdding(true);
    setResult(null);
    const items: string[] = [];
    const n = folder.items.length;
    for (const [i, item] of folder.items.entries()) {
      const card = cards.find((c) => c.numericId === item.productId);
      let variant: string | null = item.variantId;
      if (!variant && card && card.variants <= 1) variant = card.id;
      if (!variant)
        variant = await chooseFinish({
          numericId: item.productId,
          title: card?.title ?? "",
          variantId: card?.id,
          action: `Choisir (${i + 1} sur ${n})`,
        });
      // Fenêtre refermée : ce produit-là n'est pas ajouté, les autres si.
      if (variant) items.push(`${item.productId}|${variant}`);
    }
    if (!items.length) {
      setAdding(false);
      return;
    }
    const body = new FormData();
    body.set("quote", String(quote.id));
    body.set("placement", quote.placement);
    items.forEach((it) => body.append("item", it));
    try {
      const r = await fetch("/app/favoris/devis", { method: "POST", body });
      const d = (await r.json()) as { lines?: string[]; missed?: string[]; error?: string };
      const lines = d.lines ?? [];
      const missed = d.missed?.length
        ? ` ${d.missed.length} produit${d.missed.length > 1 ? "s ne sont" : " n'est"} plus au catalogue.`
        : "";
      setResult(
        d.error
          ? { text: d.error, lines, error: true }
          : {
              text: `${lines.length} produit${lines.length > 1 ? "s" : ""} ajouté${lines.length > 1 ? "s" : ""}${quote.where ? ` ${quote.where}` : ""}.${missed}`,
              lines,
            },
      );
    } catch {
      setResult({ text: "Ajout interrompu. Vérifiez la connexion et réessayez.", lines: [], error: true });
    }
    setAdding(false);
    revalidator.revalidate();
  };
  const undo = async () => {
    if (!result?.lines.length || !quote) return;
    const body = new FormData();
    body.set("intent", "undo");
    body.set("quote", String(quote.id));
    result.lines.forEach((l) => body.append("ligne", l));
    await fetch("/app/favoris/devis", { method: "POST", body }).catch(() => null);
    setResult(null);
    revalidator.revalidate();
  };
  const nameField = (initial: string, submit: (name: string) => void, label: string) => (
    <form
      className="favorite-folder-name"
      onSubmit={(e) => {
        e.preventDefault();
        const name = String(new FormData(e.currentTarget).get("nom") || "").trim();
        if (name) submit(name);
      }}
    >
      <input
        name="nom"
        autoFocus
        defaultValue={initial}
        maxLength={FOLDER_NAME_MAX}
        aria-label={label}
        placeholder="Nom du dossier"
        onKeyDown={(e) => e.key === "Escape" && setMode("")}
      />
      <button type="submit" className="primary">
        {initial ? "Renommer" : "Créer"}
      </button>
      <button type="button" className="text-button" onClick={() => setMode("")}>
        Annuler
      </button>
    </form>
  );
  const error =
    (creator.state === "idle" && creator.data?.error) ||
    (editor.state === "idle" && editor.data?.error) ||
    "";

  return (
    <section className="favorite-folders" aria-label="Dossiers de favoris">
      <nav className="favorite-folder-tabs" aria-label="Dossiers">
        <Link to="/app/catalogue?favoris=1" aria-current={!folder ? "page" : undefined}>
          Tous <span>{favorites.count()}</span>
        </Link>
        {favorites.folders.map((f) => (
          <Link
            key={f.id}
            to={`/app/catalogue?favoris=1&dossier=${f.id}`}
            aria-current={f.id === folder?.id ? "page" : undefined}
          >
            {f.name} <span>{f.items.length}</span>
          </Link>
        ))}
        {mode === "new" ? (
          nameField(
            "",
            (name) =>
              creator.submit(
                { intent: "folder-create", nom: name },
                { method: "post", action: FAVORITES_API },
              ),
            "Nom du nouveau dossier",
          )
        ) : (
          <button type="button" className="favorite-folder-new" onClick={() => setMode("new")}>
            + Nouveau dossier
          </button>
        )}
      </nav>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {folder && (
        <div className="favorite-folder-bar">
          {mode === "rename" ? (
            nameField(
              folder.name,
              (name) =>
                editor.submit(
                  { intent: "folder-rename", dossier: String(folder.id), nom: name },
                  { method: "post", action: FAVORITES_API },
                ),
              "Nouveau nom du dossier",
            )
          ) : mode === "delete" ? (
            <p className="favorite-folder-confirm">
              Supprimer le dossier « {folder.name} » ? Ses produits restent dans vos favoris.
              <button
                type="button"
                onClick={() =>
                  editor.submit(
                    { intent: "folder-delete", dossier: String(folder.id) },
                    { method: "post", action: FAVORITES_API },
                  )
                }
              >
                Supprimer
              </button>
              <button type="button" className="text-button" onClick={() => setMode("")}>
                Annuler
              </button>
            </p>
          ) : (
            <>
              {(adding || result || !folder.items.length || !quote) && (
              <p className="favorite-folder-status" role="status">
                {adding ? (
                  "Ajout au devis…"
                ) : result ? (
                  <>
                    <span className={result.error ? "dock-error" : undefined}>{result.text}</span>
                    {result.lines.length > 0 && (
                      <button type="button" className="text-button" onClick={undo}>
                        Annuler
                      </button>
                    )}
                  </>
                ) : !folder.items.length ? (
                  "Dossier vide : rangez-y un favori depuis son cœur."
                ) : !quote ? (
                  hasQuotes
                    ? "Choisissez un devis dans la barre du bas pour y ajouter tout le dossier."
                    : "Créez un devis pour y ajouter tout le dossier."
                ) : null}
              </p>
              )}
              {quote && folder.items.length > 0 && (
                <button type="button" onClick={addAll} disabled={adding}>
                  Tout ajouter au devis
                </button>
              )}
              <details className="action-menu favorite-folder-menu">
                <summary>Autres actions</summary>
                <div>
                  <button type="button" onClick={() => setMode("rename")}>
                    Renommer le dossier
                  </button>
                  <button type="button" onClick={() => setMode("delete")}>
                    Supprimer le dossier
                  </button>
                </div>
              </details>
            </>
          )}
        </div>
      )}
    </section>
  );
}
