import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { Link, useFetcher, useNavigate } from "react-router";
import { TITLE_MAX, displayTitle, updatedLabel } from "../../domain/carnet";
import type { NotebookCard } from "../../services/carnets.server";
import { PageArt } from "./PageArt";
import { useT } from "../../i18n/react";
import { z } from "zod";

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
          <CarnetCard n={n} at={at} showProject={showProject} me={me} />
        </li>
      ))}
    </ul>
  );
}

/** Délai d'attente d'un second clic sur le nom avant d'ouvrir le carnet. */
/** Titre que la carte vient d'envoyer au serveur ("" s'il manque). */
const sentTitle = z.object({ title: z.string().catch("") }).catch({ title: "" });

const DOUBLE_MS = 280;
/** Appui long sur le nom, au doigt ou au stylet. */
const LONG_MS = 500;

/**
 * Une carte. Renommer comme dans le Finder (Cyril, 13/12/2026) : double-clic
 * sur le nom, Entrée enregistre, Échap annule, un clic ailleurs enregistre.
 * Au doigt : double tape ou appui long sur le nom. Au clavier : F2 sur la carte.
 * Un clic sur l'aperçu ouvre le carnet tout de suite ; un clic sur le nom
 * l'ouvre après un court délai, le temps de voir venir un second clic.
 */
function CarnetCard({ n, at, showProject, me }: { n: NotebookCard; at: Date; showProject: boolean; me: number | null }) {
  const { t } = useT();
  const href = `/app/carnets/${n.id}`;
  const navigate = useNavigate();
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const link = useRef<HTMLAnchorElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const openTimer = useRef<number>();
  const pressTimer = useRef<number>();
  const press = useRef<{ x: number; y: number; fired: boolean } | null>(null);
  const done = useRef(false);

  // Titre affiché : celui qui part au serveur, puis celui du chargeur.
  const pending =
    fetcher.state !== "idle" && fetcher.json ? sentTitle.parse(fetcher.json).title : null;
  const failed = fetcher.state === "idle" && fetcher.data?.error;
  const title = displayTitle(pending ?? n.title, n.createdAt);

  useEffect(
    () => () => {
      window.clearTimeout(openTimer.current);
      window.clearTimeout(pressTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!editing) return;
    input.current?.focus();
    input.current?.select();
  }, [editing]);

  const start = () => {
    window.clearTimeout(openTimer.current);
    openTimer.current = undefined;
    done.current = false;
    setDraft(title);
    setEditing(true);
  };

  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    const value = draft.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX);
    setEditing(false);
    if (save && value !== title)
      fetcher.submit(
        { intent: "rename", title: value },
        { method: "post", action: `${href}/api`, encType: "application/json" },
      );
    // Le focus revient sur la carte, comme dans le Finder.
    requestAnimationFrame(() => link.current?.focus());
  };

  const onTitleClick = (e: MouseEvent) => {
    // Cmd-clic, Ctrl-clic, Maj-clic : comportement normal du lien.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (press.current?.fired) {
      press.current = null;
      return;
    }
    if (openTimer.current !== undefined) return start();
    openTimer.current = window.setTimeout(() => {
      openTimer.current = undefined;
      navigate(href);
    }, DOUBLE_MS);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse") return;
    press.current = { x: e.clientX, y: e.clientY, fired: false };
    window.clearTimeout(pressTimer.current);
    pressTimer.current = window.setTimeout(() => {
      if (!press.current) return;
      press.current.fired = true;
      start();
    }, LONG_MS);
  };
  const onPointerMove = (e: PointerEvent) => {
    const p = press.current;
    if (p && !p.fired && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) cancelPress();
  };
  const cancelPress = () => {
    window.clearTimeout(pressTimer.current);
    if (press.current && !press.current.fired) press.current = null;
  };

  const onCardKey = (e: KeyboardEvent) => {
    if (e.key === "F2") {
      e.preventDefault();
      start();
    }
  };

  const onInputKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      finish(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    }
  };

  const body = (
    <>
      <span className="cn-card-cover" aria-hidden="true">
        <PageArt content={n.cover} fileUrl={fileUrl(n.id)} thumb />
      </span>
      <span className="cn-card-body">
        {editing ? (
          <input
            ref={input}
            className="cn-card-rename"
            value={draft}
            maxLength={TITLE_MAX}
            aria-label={t("Nom du carnet")}
            enterKeyHint="done"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onInputKey}
            onBlur={() => finish(true)}
          />
        ) : (
          <strong
            className="cn-card-title"
            data-coupe-admise="nom entier dans le carnet"
            title={`${title}\n${t("Double-cliquer pour renommer")}`}
            onClick={onTitleClick}
            onDoubleClick={(e) => e.preventDefault()}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={cancelPress}
            onPointerCancel={cancelPress}
            onContextMenu={(e) => press.current?.fired && e.preventDefault()}
          >
            {title}
          </strong>
        )}
        {failed && (
          <span className="cn-card-error" role="alert">
            {t("Nom non enregistré.")}
          </span>
        )}
        {showProject && (
          <span className={`cn-card-project${n.quote ? "" : " none"}`}>
            {n.quote ? projectLabel(n.quote) : t("Sans projet")}
          </span>
        )}
        <span className="cn-card-meta">
          {n.pageCount > 1 ? t("{pageCount} pages · ", { pageCount: n.pageCount }) : ""}
          {updatedLabel(n.updatedAt, at)}
          {me !== null && n.ownerId !== null && n.ownerId !== me && n.author ? ` · ${n.author}` : ""}
        </span>
      </span>
    </>
  );

  // Pendant la saisie, la carte n'est plus un lien : un champ ne peut pas vivre dans un <a>.
  if (editing) return <div className="cn-card is-renaming">{body}</div>;
  return (
    <Link ref={link} to={href} className="cn-card" onKeyDown={onCardKey} aria-keyshortcuts="F2">
      {body}
    </Link>
  );
}
