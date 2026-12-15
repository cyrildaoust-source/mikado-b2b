import { useEffect, useState } from "react";
import { Modal } from "./Modal";
import {
  DOCUMENT_KINDS,
  DOCUMENT_MODELS,
  GROUPINGS,
  GROUPING_LABELS,
  IMAGE_LABELS,
  OPTION_LABELS,
  PRICE_LABELS,
  optionsQuery,
  readOptions,
  type DocumentKind,
  type DocumentOptions,
  type OptionKey,
} from "../../domain/documents";
import { useT } from "../../i18n/react";

const STORE = "mikado.presentations";
const BOOLEANS: OptionKey[] = [
  "cover",
  "moodboard",
  "descriptions",
  "references",
  "alternatives",
  "subtotals",
];

/** Réglages gardés sur l'appareil, par modèle. */
function remembered(): Partial<Record<DocumentKind, string>> {
  try {
    return JSON.parse(localStorage.getItem(STORE) || "{}");
  } catch {
    return {};
  }
}

/** Petite maquette de la première page, dessinée en CSS. */
function Thumb({ kind }: { kind: DocumentKind }) {
  return (
    <span className={`presentation-thumb thumb-${kind}`} aria-hidden="true">
      {kind === "inspiration" ? (
        <>
          <i className="t-photo" />
          <i className="t-photo" />
          <i className="t-photo" />
          <b />
        </>
      ) : kind === "commercial" ? (
        <>
          <b />
          <i />
          <i />
          <i />
          <i />
          <u />
        </>
      ) : (
        <>
          <b />
          <em />
          <i />
          <i />
          <em />
          <i />
        </>
      )}
    </span>
  );
}

/**
 * Documents du devis (Cyril, 10/12/2026 ; renommés au constat 7 du
 * 15/12/2026) : choix du modèle, réglages, aperçu dans un nouvel onglet et
 * téléchargement. Le PDF reprend le brouillon enregistré ; le devis
 * commercial part d'une version figée (R1, R2…), qu'on fige d'ici.
 */
export function PresentationsModal({
  quoteId,
  version,
  versionLabel,
  published,
  dirty,
  canFreeze = false,
  onPrepare,
  onClose,
}: {
  /** Le brouillon diffère de la dernière version : on peut en figer une. */
  canFreeze?: boolean;
  quoteId: number;
  version: number;
  versionLabel: string;
  published: boolean;
  dirty: boolean;
  /** Ouvre « Figer la version » de l'éditeur. */
  onPrepare: () => void;
  onClose: () => void;
}) {
  const { t, tx } = useT();
  const [kind, setKind] = useState<DocumentKind>("inspiration");
  const [all, setAll] = useState<Record<DocumentKind, DocumentOptions>>(
    () =>
      // SAFETY: DOCUMENT_KINDS liste toutes les clés de DocumentKind.
      Object.fromEntries(
        DOCUMENT_KINDS.map((k) => [k, DOCUMENT_MODELS[k].defaults]),
      ) as Record<DocumentKind, DocumentOptions>,
  );
  useEffect(() => {
    const saved = remembered();
    setAll(
      // SAFETY: DOCUMENT_KINDS liste toutes les clés de DocumentKind.
      Object.fromEntries(
        DOCUMENT_KINDS.map((k) => [
          k,
          readOptions(k, new URLSearchParams(saved[k] || "")),
        ]),
      ) as Record<DocumentKind, DocumentOptions>,
    );
  }, []);
  const model = DOCUMENT_MODELS[kind];
  const o = all[kind];
  const set = (patch: Partial<DocumentOptions>) => {
    const next = { ...all, [kind]: { ...o, ...patch } };
    setAll(next);
    try {
      localStorage.setItem(
        STORE,
        JSON.stringify(
          Object.fromEntries(
            DOCUMENT_KINDS.map((k) => [k, optionsQuery(k, next[k])]),
          ),
        ),
      );
    } catch {
      /* stockage indisponible : les réglages valent pour cette fenêtre */
    }
  };
  const blocked = kind === "commercial" && !published;
  const query = optionsQuery(kind, o);
  const href = `/app/quotes/${quoteId}/documents?modele=${kind}&version=${version}${query ? `&${query}` : ""}`;
  const changed = query !== "";
  const choice = <T extends string>(
    key: OptionKey,
    values: readonly T[],
    labels: Record<T, string>,
  ) => (
    <div
      className="presentation-option"
      key={key}
      role="radiogroup"
      aria-label={OPTION_LABELS[key]}
    >
      <span>{OPTION_LABELS[key]}</span>
      <div className="segmented">
        {values.map((v) => (
          <label key={v} className={o[key] === v ? "on" : ""}>
            <input
              type="radio"
              name={`${kind}-${key}`}
              checked={o[key] === v}
              // SAFETY: key est une clé de DocumentOptions et v une valeur proposée pour cette clé.
              onChange={() => set({ [key]: v } as Partial<DocumentOptions>)}
            />
            {labels[v]}
          </label>
        ))}
      </div>
    </div>
  );
  return (
    <Modal
      title={t("Documents")}
      wide
      className="presentation-dialog"
      onClose={onClose}
    >
      <div className="presentation-body">
        <p className="presentation-intro">
          {t("D’après {v1}.", { v1: versionLabel })}
        </p>
        <div
          className="presentation-models"
          role="radiogroup"
          aria-label={t("Modèle")}
        >
          {DOCUMENT_KINDS.map((k) => (
            <label
              key={k}
              className={`presentation-model${k === kind ? " on" : ""}`}
            >
              <input
                type="radio"
                name="presentation-model"
                checked={k === kind}
                onChange={() => setKind(k)}
              />
              <Thumb kind={k} />
              <strong>{DOCUMENT_MODELS[k].title}</strong>
              <small>
                {DOCUMENT_MODELS[k].summary}{" "}
                {DOCUMENT_MODELS[k].landscape ? t("A4 paysage") : t("A4 portrait")}
              </small>
            </label>
          ))}
        </div>
        <fieldset className="presentation-options">
          <legend>{tx("Réglages · {title}", { title: model.title })}</legend>
          <div className="presentation-checks">
            {model.options
              .filter((k) => BOOLEANS.includes(k))
              .map((k) => (
                <label key={k} className="checkbox">
                  <input
                    type="checkbox"
                    checked={Boolean(o[k])}
                    disabled={k === "subtotals" && o.prices !== "lines"}
                    onChange={(e) =>
                      // SAFETY: k est une clé booléenne de DocumentOptions.
                      set({ [k]: e.target.checked } as Partial<DocumentOptions>)
                    }
                  />
                  {OPTION_LABELS[k]}
                </label>
              ))}
          </div>
          {model.options.includes("images") &&
            choice("images", model.images, IMAGE_LABELS)}
          {model.options.includes("prices") &&
            choice("prices", model.prices, PRICE_LABELS)}
          {model.options.includes("groupBy") &&
            choice("groupBy", GROUPINGS, GROUPING_LABELS)}
          {kind === "commercial" && (
            <p className="presentation-note">
              {blocked
                ? t("Part d’une version figée : figez le brouillon d’abord.")
                : changed
                  ? t("Montants et conditions de la version figée.")
                  : t("Réglages d’origine : le PDF de la page client.")}
            </p>
          )}
          {kind === "fournisseur" && (
            <p className="presentation-note">
              {t("Sans prix, lots dépliés, sans prestations ni livraison.")}
            </p>
          )}
          {kind === "inspiration" && (
            <p className="presentation-note">
              {t("Produits retenus seulement, planches du mood board.")}
            </p>
          )}
        </fieldset>
      </div>
      <footer className="modal-actions">
        {/* Avis courts dans la barre des boutons : la fenêtre ne grandit
            pas et rien ne passe sous le pli (Cyril, 10/12/2026). */}
        {blocked ? (
          <span className="presentation-status warn">
            {t("Le devis commercial part d’une version figée.")}
          </span>
        ) : dirty ? (
          <span className="presentation-status warn">
            {t("Non enregistré : le PDF reprend le dernier brouillon enregistré.")}
          </span>
        ) : (
          <span className="presentation-status" />
        )}
        <button
          type="button"
          onClick={() => set(DOCUMENT_MODELS[kind].defaults)}
          disabled={!changed}
        >
          {t("Réglages d’origine")}
        </button>
        {blocked ? (
          <>
            <button type="button" disabled>
              {t("Aperçu")}
            </button>
            <button type="button" className="primary" onClick={onPrepare}>
              {t("Figer la version")}
            </button>
          </>
        ) : (
          <>
            {canFreeze && (
              <button type="button" onClick={onPrepare}>
                {t("Figer la version")}
              </button>
            )}
            <a
              className="button"
              href={`${href}&apercu=1`}
              target="_blank"
              rel="noopener"
            >
              {t("Aperçu")}
            </a>
            <a className="button primary" href={href} download>
              {t("Télécharger")}
            </a>
          </>
        )}
      </footer>
    </Modal>
  );
}
