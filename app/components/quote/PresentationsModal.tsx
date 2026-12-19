import { useEffect, useState } from "react";
import { Modal } from "./Modal";
import { PdfOption, PdfPriceChoice } from "./PdfPriceChoice";
import type { PdfPriceMode } from "../../domain/quote-prices";
import {
  DOCUMENT_KINDS,
  DOCUMENT_MODELS,
  GROUPINGS,
  GROUPING_LABELS,
  IMAGE_LABELS,
  OPTION_LABELS,
  PRICE_LABELS,
  isDocumentKind,
  optionsQuery,
  readOptions,
  type DocumentKind,
  type DocumentOptions,
  type OptionKey,
} from "../../domain/documents";
import { useT } from "../../i18n/react";
import { Checkbox } from "~/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { Button } from "~/components/ui/button";

const STORE = "mikado.presentations";
const BOOLEANS: OptionKey[] = [
  "cover",
  "moodboard",
  "descriptions",
  "references",
  "alternatives",
  "subtotals",
];

function remembered(): Partial<Record<DocumentKind, string>> {
  try {
    return JSON.parse(localStorage.getItem(STORE) || "{}");
  } catch {
    return {};
  }
}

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
  initialKind,
  version,
  versionLabel,
  published,
  priceMode,
  dirty,
  canFreeze = false,
  onPrepare,
  onClose,
}: {
  /** Le brouillon diffère de la dernière version : on peut en figer une. */
  canFreeze?: boolean;
  quoteId: number;
  initialKind: DocumentKind;
  version: number;
  versionLabel: string;
  published: boolean;
  priceMode?: PdfPriceMode;
  dirty: boolean;
  /** Ouvre « Figer la version » de l'éditeur. */
  onPrepare: (kind: DocumentKind, mode?: PdfPriceMode) => void;
  onClose: () => void;
}) {
  const { t, tx } = useT();
  const [kind, setKind] = useState<DocumentKind>(initialKind);
  const [choiceMode, setChoiceMode] = useState<PdfPriceMode>();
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
    }
  };
  const blocked = kind === "commercial" && !published;
  const selectedMode = o.prices !== "none" && priceMode ? choiceMode ?? priceMode : undefined;
  const params = new URLSearchParams(optionsQuery(kind, o));
  // Ce choix est propre à la version et ne rejoint pas les réglages partagés.
  if (selectedMode && selectedMode !== priceMode)
    params.set("pdfPriceMode", selectedMode);
  const query = params.toString();
  const href = `/app/quotes/${quoteId}/documents?modele=${kind}&version=${version}${query ? `&${query}` : ""}`;
  const changed = query !== "";
  const choice = <T extends string>(
    key: "images" | "prices" | "groupBy",
    values: readonly T[],
    labels: Record<T, string>,
  ) => (
    <PdfOption
      name={`${kind}-${key}`}
      label={OPTION_LABELS[key]}
      value={o[key]}
      options={values}
      labels={labels}
      onChange={(value) => set({ [key]: value })}
    />
  );
  return (
    <Modal
      title={t("Options PDF")}
      wide
      stable="xl"
      className="presentation-dialog"
      onClose={onClose}
      footer={(
        <footer className="modal-actions presentation-actions">
          <Button variant="secondary"
            type="button"
            onClick={() => {
              set(DOCUMENT_MODELS[kind].defaults);
              if (kind !== "fournisseur") setChoiceMode(undefined);
            }}
            disabled={!changed}
          >
            {t("Réglages d’origine")}
          </Button>
          {(canFreeze || blocked) && (
            <Button variant={blocked ? "default" : "secondary"} type="button"
              onClick={() => onPrepare(kind, selectedMode && choiceMode)}>
              {t("Figer la version")}
            </Button>
          )}
          {blocked ? (
            <>
              <Button variant="secondary" type="button" disabled>{t("Aperçu")}</Button>
              <Button variant="secondary" type="button" disabled>{t("Télécharger")}</Button>
            </>
          ) : (
            <>
              <Button variant="secondary" asChild>
                <a href={`${href}&apercu=1`} target="_blank" rel="noopener">{t("Aperçu")}</a>
              </Button>
              <Button asChild>
                <a href={href} download>{t("Télécharger")}</a>
              </Button>
            </>
          )}
        </footer>
      )}
    >
      <div className="presentation-body">
        <p className="presentation-intro">
          {t("D’après {v1}.", { v1: versionLabel })}
        </p>
        <RadioGroup
          className="presentation-models"
          name="presentation-model"
          value={kind}
          onValueChange={(value) => {
            if (isDocumentKind(value)) setKind(value);
          }}
          aria-label={t("Modèle")}
        >
          {DOCUMENT_KINDS.map((k) => (
            <label
              key={k}
              className={`presentation-model${k === kind ? " on" : ""}`}
            >
              <RadioGroupItem value={k} />
              <Thumb kind={k} />
              <strong>{DOCUMENT_MODELS[k].title}</strong>
              <small>
                {DOCUMENT_MODELS[k].summary}{" "}
                {DOCUMENT_MODELS[k].landscape ? t("A4 paysage") : t("A4 portrait")}
              </small>
            </label>
          ))}
        </RadioGroup>
        <fieldset className="presentation-options">
          <legend>{tx("Réglages · {title}", { title: model.title })}</legend>
          <div className="presentation-checks">
            {model.options
              .filter((k) => BOOLEANS.includes(k))
              .map((k) => (
                <label key={k}>
                  <Checkbox
                    checked={Boolean(o[k])}
                    disabled={k === "subtotals" && o.prices !== "lines"}
                    onCheckedChange={(checked) => set({ [k]: checked === true })}
                  />
                  {OPTION_LABELS[k]}
                </label>
              ))}
          </div>
          {model.options.includes("images") &&
            choice("images", model.images, IMAGE_LABELS)}
          {model.options.includes("prices") &&
            choice("prices", model.prices, PRICE_LABELS)}
          {selectedMode && (
            <PdfPriceChoice mode={selectedMode} onChange={setChoiceMode} />
          )}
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
        {(blocked || dirty) && (
          <p className="presentation-status warn" role="status">
            {blocked
              ? t("Le devis commercial part d’une version figée.")
              : t("Non enregistré : le PDF reprend le dernier brouillon enregistré.")}
          </p>
        )}
      </div>
    </Modal>
  );
}
