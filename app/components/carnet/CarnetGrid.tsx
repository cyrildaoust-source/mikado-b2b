import { Link } from "react-router";
import { displayTitle, updatedLabel } from "../../domain/carnet";
import type { NotebookCard } from "../../services/carnets.server";
import { PageArt } from "./PageArt";

export const fileUrl = (notebook: string) => (file: string) => `/app/carnets/${notebook}/fichier/${file}`;

export function projectLabel(q: { number: string | null; title: string } | null) {
  if (!q) return "";
  return [q.number, q.title].filter(Boolean).join(" · ");
}

/** Cartes des carnets : l'aperçu de la première page, le titre, le projet. */
export function CarnetGrid({
  notebooks,
  now,
  showProject = true,
  me,
}: {
  notebooks: NotebookCard[];
  now: string;
  showProject?: boolean;
  /** Compte connecté : l'auteur s'affiche quand c'est quelqu'un d'autre. */
  me: number | null;
}) {
  const at = new Date(now);
  return (
    <ul className="cn-grid">
      {notebooks.map((n) => (
        <li key={n.id}>
          <Link to={`/app/carnets/${n.id}`} className="cn-card">
            <span className="cn-card-cover" aria-hidden="true">
              <PageArt content={n.cover} fileUrl={fileUrl(n.id)} thumb />
            </span>
            <span className="cn-card-body">
              <strong className="cn-card-title">{displayTitle(n.title, n.createdAt)}</strong>
              {showProject && (
                <span className={`cn-card-project${n.quote ? "" : " none"}`}>
                  {n.quote ? projectLabel(n.quote) : "Sans projet"}
                </span>
              )}
              <span className="cn-card-meta">
                {n.pageCount > 1 ? `${n.pageCount} pages · ` : ""}
                {updatedLabel(n.updatedAt, at)}
                {me !== null && n.ownerId !== null && n.ownerId !== me && n.author ? ` · ${n.author}` : ""}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
