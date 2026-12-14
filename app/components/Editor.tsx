import { LANGS, LANG_NAMES, asLang, screenIntl, screenLangNow } from "../i18n/core";
import { SharePanel } from "./quote/SharePanel";
import { FranchiseContext } from "./quote/Margin";
import { liste } from "../lib/liste";
import { clientLeadText } from "../domain/lead-time";
import { useAutoDismiss } from "./useAutoDismiss";
import { useChangement, useEtapes } from "../lib/mouvement";
import { TitreChamp } from "./TitreChamp";
import { DecisionPanel, type Supplier } from "./quote/DecisionPanel";
import { DirectOrderPanel } from "./quote/DirectOrderPanel";
import type {
  CurrentDecision,
  DirectOrderPreview,
  SignPreview,
} from "../services/decision.server";
import type { QuoteFeedbackView } from "../services/feedback.server";
import type { ProjectOrders } from "../services/orders.server";
import { FeedbackPanel } from "./quote/FeedbackPanel";
import {
  QuoteCheckBanner,
  QuoteCheckDialog,
  useQuoteCheck,
} from "./quote/QuoteCheck";
import { ProjectOrdersPanel } from "./orders/OrderControls";
import { DeliveryIssuesPanel } from "./orders/DeliveryIssues";
import type { IssueView } from "../services/delivery-issues.server";
import type { ActiveShare } from "../services/share.server";
import { ProPrice, usePresentation } from "./ProPrice";
import { proBilling, publicMerchandise } from "../domain/pro";
import { NumberField } from "./quote/NumberField";
import { useEffect, useRef, useState } from "react";
import {
  Link,
  useFetcher,
  useNavigation,
  useSubmit,
  useNavigate,
  useRevalidator,
} from "react-router";
import { SaveBar } from "@shopify/app-bridge-react";
import {
  chosen,
  missingEssentials,
  hasDeliveryAddress,
  needsDeliveryAddress,
  applyMikadoPolicy,
  commercialStatus,
  quoteSchema,
  lineSchema,
  quoteSections,
  addRoom,
  moveRoom,
  fillRoom,
  removeLine,
  setChargeMode,
  setQuantity,
  money,
  lineTotal,
  fiscalTotals,
  paymentText,
  type QuoteState,
  clientNames,
  withClientNames,
  optionsOf,
  services,
  makeLot,
  addToLot,
  type Line,
} from "../domain/quote";
import type { getQuote } from "../services/quotes.server";
import { QuoteDocument } from "./QuoteDocument";
import type { Seller } from "../domain/seller";
import { dropOnQuote, type DragSource, type DropTarget } from "../domain/move";
import {
  CATALOGUE_ADD,
  catalogueDrag,
  type CatalogueCard,
  type CatalogueTarget,
} from "./quote/CatalogueBrowser";
import { chooseFinish } from "./catalog/FinishChooser";
import { Modal } from "./quote/Modal";
import { ArchiveDialog } from "./quote/ArchiveDialog";
import { canDeclareLoss, lossLabel } from "../domain/loss";
import { liveOlderLink, offerFingerprint } from "../domain/offer-drift";
import { PresentationsModal } from "./quote/PresentationsModal";
import { Breadcrumb } from "./Breadcrumb";
import { useDraft } from "./quote/useDraft";
import { fetchPdf } from "../lib/pdf-download";
import { DraftConflict, SyncLine } from "./quote/DraftConflict";
import { entriesFor, removeEntry } from "../domain/draft-store";
import { ProductRow } from "./quote/ProductRow";
import { LotRow } from "./quote/LotRow";
import { ProductInfo } from "./quote/ProductInfo";
import { QuoteSummary } from "./quote/QuoteSummary";
import { PaymentTerms } from "./quote/PaymentTerms";
import { quoteDelivery } from "../domain/lead-time";
import { deliveryText } from "./quote/DeliveryEstimate";
import type { QuoteLeads } from "../services/dashboard.server";
import { CustomerCard, AddressFields, ForOrder } from "./quote/CustomerCard";
import { Champ, useVerification } from "./form/Champ";
import { PHONE_EXAMPLE, PHONE_MESSAGE, VAT_EXAMPLE } from "../domain/form-messages";
import { CustomerEmailAutocomplete } from "./quote/CustomerEmailAutocomplete";
import { SHOWROOM_ENABLED } from "../domain/showroom";
import {
  ProductPicker,
  nativeProducts,
  type Customer,
} from "./quote/ProductPicker";
import { useT } from "../i18n/react";

type RecordQuote = Awaited<ReturnType<typeof getQuote>>;
type Target = {
  kind: "products" | "customers";
  group?: string;
  section?: string;
  sectionTitle?: string;
  extra?: boolean;
  /** Option rattachée à ce groupe (produit du devis). */
  parent?: string;
  /** Produits ajoutés à ce lot. */
  lot?: string;
};
/** Brouillon de la fiche client : noms retrouvés, facturation pré-remplie. */
function draftFrom(s: QuoteState): QuoteState {
  return {
    ...s,
    ...clientNames(s),
    billing:
      s.billingSame || !s.billing.address1 ? { ...s.shipping } : s.billing,
  };
}
function fromCustomer(d: QuoteState, c: Customer): QuoteState {
  const [first, ...rest] = c.name.trim().split(/\s+/);
  return {
    ...d,
    firstName: c.address.firstName || (rest.length ? first : ""),
    lastName:
      c.address.lastName || (rest.length ? rest.join(" ") : first || ""),
    company: c.address.company,
    email: c.email,
    customerId: c.id,
    billing: c.address,
    shipping: c.address,
    billingSame: true,
  };
}

/** Étapes de « Créer la version PDF », dans l'ordre où le serveur les fait. */
const PREPARE_STEPS = [
  "Relecture des prix du catalogue…",
  "Enregistrement de la version…",
  "Mise en page du PDF…",
];

export default function Editor({
  q,
  demo,
  embedded = !demo,
  admin = true,
  catalogueTarget = null,
  onCatalogueTarget,
  shop,
  actor,
  result,
  billingMode,
  odooUrl,
  share = null,
  decision = null,
  signPreview = null,
  supplier = null,
  signerName = "",
  canSign = false,
  directOrder = null,
  firmMissing = [],
  feedbacks = [],
  orders = null,
  ordersEditable = false,
  issues = [],
  previewSeller = null,
  leadTimes = { labels: {}, leads: {}, delivery: null },
  canQuote = true,
}: {
  /** Le compte peut créer des devis (le compte Mikado Deco, non). */
  canQuote?: boolean;
  /** Délai par variante Shopify (référence en démo) : libellé, délai lu, livraison estimée. */
  leadTimes?: QuoteLeads;
  /** En-tête de l'aperçu du PDF : l'émetteur du devis, sans le logo en base64. */
  previewSeller?: {
    seller: Omit<Seller, "logo">;
    logoSrc: string | null;
  } | null;
  decision?: CurrentDecision | null;
  /** Coût pro de la sélection finale, montré avant la contresignature. */
  signPreview?: SignPreview | null;
  /** Fournisseur des achats au prix pro : dénomination et numéro. */
  supplier?: Supplier | null;
  feedbacks?: QuoteFeedbackView[];
  orders?: ProjectOrders | null;
  ordersEditable?: boolean;
  /** Problèmes à la livraison signalés sur ce projet (14/12/2026). */
  issues?: IssueView[];
  signerName?: string;
  canSign?: boolean;
  /** Commande directe ouverte : montant que Mikado Deco facturera. */
  directOrder?: DirectOrderPreview | null;
  /** Champs de « Mon bureau » qui manquent au PDF de l'architecte. */
  firmMissing?: string[];
  q: RecordQuote;
  /** Lien en ligne actif du devis, sans son jeton. */
  share?: ActiveShare | null;
  billingMode: "disabled" | "simulation" | "live";
  odooUrl: string | null;
  demo: boolean;
  embedded?: boolean;
  admin?: boolean;
  /** Espace devis : produit dont on cherche une alternative dans le catalogue. */
  catalogueTarget?: CatalogueTarget | null;
  onCatalogueTarget?: (target: CatalogueTarget | null) => void;
  shop: string;
  actor: string | null;
  result?: { ok?: string; error?: string };
}) {
  const { t: tt, tx, parts } = useT();
  // Constat 13 : en mode présentation, ni commande directe ni prix pro.
  const presenting = usePresentation();
  const draft = useDraft(
      q.state,
      actor ? `mikado-draft:${shop}:${actor}:${q.id}` : null,
      q.version,
      String(q.updatedAt),
    ),
    { state: s, dirty, change } = draft;
  // Livraison estimée : recalculée à chaque choix de produit (Cyril, 11/12/2026).
  const delivery = quoteDelivery(s, leadTimes.leads, new Date());
  const undoPause = useAutoDismiss(draft.undoToken, draft.dismissUndo);
  // Constat 59 : saisie récupérée dans ce nouveau devis, la copie locale de
  // l'ancien n'a plus lieu d'être.
  useEffect(() => {
    const from = new URLSearchParams(window.location.search).get("recupere");
    if (!from || !actor || !/^\d+$/.test(from)) return;
    for (const { key } of entriesFor(window.localStorage, `mikado-draft:${shop}:${actor}:${from}`))
      removeEntry(window.localStorage, key);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);
  // Fiche résumée d'un produit du devis, ouverte d'un clic sur le produit.
  const [infoLine, setInfoLine] = useState<Line | null>(null);
  const revalidator = useRevalidator();
  useEffect(() => {
    if (billingMode !== "live" || dirty || !q.billingRequests.length) return;
    const timer = setInterval(() => {
      if (revalidator.state === "idle") revalidator.revalidate();
    }, 60000);
    return () => clearInterval(timer);
  }, [billingMode, dirty, q.billingRequests.length, revalidator]);
  const submit = useSubmit(),
    navigation = useNavigation(),
    navigate = useNavigate();
  const [error, setError] = useState(""),
    [pdfWait, setPdfWait] = useState(""),
    [working, setWorking] = useState(false),
    [picker, setPicker] = useState<Target | null>(null),
    [custom, setCustom] = useState<Target | null>(null),
    [modal, setModal] = useState<
      | "client"
      | "pdf"
      | "leave"
      | "trash"
      | "archive"
      | "policy"
      | "convert"
      | "check"
      | "documents"
      | null
    >(null),
    [policy, setPolicy] = useState<QuoteState | null>(null),
    [newLot, setNewLot] = useState(false),
    [clientDraft, setClientDraft] = useState(s),
    [showHistory, setShowHistory] = useState(false),
    // Page ouverte après « Quitter » : la liste des devis ou le mood board.
    [leaveTo, setLeaveTo] = useState("/app"),
    // Glisser-déposer : produit (avec ses alternatives) ou alternative seule.
    [dragging, setDragging] = useState<DragSource | null>(null),
    [dropAt, setDropAt] = useState<string | null>(null),
    // Outil pro : coordonnées en bandeau replié d'office (Cyril, 06/12/2026) :
    // le devis commence par ses produits ; le bandeau dit « Client à compléter ».
    [coordsOpen, setCoordsOpen] = useState(false);
  // Fiche client : erreurs posées sous les champs (Cyril, 13/12/2026).
  const clientCheck = useVerification();
  // PDF demandé sans client : on ajoute le client, puis l'aperçu revient.
  const [pdfAfterClient, setPdfAfterClient] = useState(false);
  const busy = navigation.state !== "idle" || working,
    // Création de la version PDF : les étapes du serveur, dans l'ordre
    // (relecture des prix, version figée, rendu), au lieu d'une attente muette.
    preparing =
      navigation.state === "submitting" &&
      navigation.formData?.get("intent") === "prepare",
    legacy = s.schemaVersion === 1,
    locked =
      legacy ||
      q.status !== "draft" ||
      ["creating", "uncertain", "complete"].includes(
        q.conversion?.status || "",
      ),
    sections = quoteSections(s, { empty: true });
  const prepareStep = useEtapes(preparing, PREPARE_STEPS, 1800);
  // Vérification du devis (Cyril, 10/12/2026) : prix du catalogue relus à
  // l'ouverture d'un devis modifiable ; le bandeau dit ce qui a changé.
  const checker = useQuoteCheck(q.id, s, !locked);
  const [checkNote, setCheckNote] = useState("");
  useEffect(() => {
    if (!checkNote) return;
    const t = setTimeout(() => setCheckNote(""), 12000);
    return () => clearTimeout(t);
  }, [checkNote]);
  const current = q.revisions.find(
      (r) => r.version === q.version && r.publishedNumber,
    ),
    lastReady = q.revisions.find((r) => r.pdfGeneratedAt),
    ready = Boolean(current?.pdfGeneratedAt),
    fiscal = fiscalTotals(s),
    // Test de la variante (14/12/2026) : client et architecte ne voient pas la même offre.
    olderLink = liveOlderLink({ status: q.status, version: q.version, ready, share }),
    drift = !!decision && decision.offer !== offerFingerprint(s);
  useEffect(() => {
    if (
      result?.ok === "Devis enregistré." ||
      result?.ok?.startsWith("Votre PDF")
    ) {
      draft.saved();
      setModal(null);
    }
  }, [result]);
  // Hors Shopify, chaque modification s'enregistre seule, sans bouton.
  const autosave = useFetcher<{
      ok?: string | false;
      error?: string;
      version?: number;
      retry?: boolean;
      offline?: boolean;
    }>(),
    autoSaving = autosave.state !== "idle",
    autoSent = useRef<QuoteState | null>(null),
    autoFailed = useRef<QuoteState | null>(null),
    auto = !embedded && !locked,
    [retryTick, setRetryTick] = useState(0);
  const statusLabel = dirty
    ? auto
      ? tt("Enregistrement…")
      : tt("Modifications non enregistrées")
    : parts(commercialStatus(q));
  const statusChanged = useChangement(statusLabel) > 0;
  useEffect(() => {
    if (!auto || !dirty || autoSaving || busy || autoFailed.current === s)
      return;
    const t = setTimeout(() => {
      const parsed = quoteSchema.safeParse(s);
      if (!parsed.success) {
        autoFailed.current = s;
        setError(parsed.error.issues.map((e) => e.message).join(" "));
        return;
      }
      autoSent.current = s;
      autosave.submit(
        {
          intent: "save",
          version: draft.baseVersion,
          state: JSON.stringify(parsed.data),
        },
        { method: "post" },
      );
    }, 700);
    return () => clearTimeout(t);
  }, [auto, dirty, autoSaving, busy, s, draft.baseVersion, retryTick]);
  useEffect(() => {
    if (autosave.state !== "idle" || !autosave.data) return;
    if (autosave.data.error && (autosave.data.retry || autosave.data.offline)) {
      // Panne passagère ou réseau coupé : on réessaie seul, la saisie reste.
      autoFailed.current = autoSent.current;
      setError(
        autosave.data.offline
          ? "La connexion a été interrompue. Votre saisie est gardée sur cet appareil et se réenregistre dès que la connexion revient."
          : autosave.data.error,
      );
      const t = setTimeout(() => {
        autoFailed.current = null;
        setRetryTick((n) => n + 1);
      }, 4000);
      return () => clearTimeout(t);
    }
    if (autosave.data.error) {
      autoFailed.current = autoSent.current;
      setError(autosave.data.error);
    } else if (autoSent.current === s) {
      draft.saved();
      setError("");
    } else if (typeof autosave.data.version === "number") {
      // La saisie a continué pendant l'envoi : la suite part de la version enregistrée.
      draft.rebase(autosave.data.version);
      setError("");
    }
  }, [autosave.state, autosave.data]);
  function field<K extends keyof QuoteState>(key: K, value: QuoteState[K]) {
    change({ ...s, [key]: value });
    setError("");
  }
  function patch(id: string, value: Partial<Line> & { selected?: boolean }) {
    if (value.qty !== undefined) {
      change(setQuantity(s, id, value.qty));
      return;
    }
    change({
      ...s,
      groups: s.groups.map((g) => ({
        ...g,
        items: g.items.map((i) => (i.id === id ? { ...i, ...value } : i)),
      })),
      extras: s.extras.map((e) => (e.id === id ? { ...e, ...value } : e)),
    });
  }
  function send(intent: string, extra: Record<string, string> = {}) {
    if (dirty && !["save", "prepare"].includes(intent)) {
      setError(
        auto
          ? "Enregistrement en cours, réessayez dans un instant."
          : "Enregistrez vos modifications avant cette action.",
      );
      return;
    }
    if (["save", "prepare"].includes(intent)) {
      const parsed = quoteSchema.safeParse(s);
      if (!parsed.success) {
        setError(parsed.error.issues.map((e) => e.message).join(" "));
        return;
      }
      submit(
        {
          intent,
          version: draft.baseVersion,
          state: JSON.stringify(parsed.data),
          ...extra,
        },
        { method: "post" },
      );
    } else submit({ intent, version: q.version, ...extra }, { method: "post" });
  }
  function remove(id: string) {
    change((current) => removeLine(current, id), true);
  }
  function add(items: (Line | Customer)[], target: Target, reversible = false) {
    if (target.kind === "customers") {
      // SAFETY: la cible « customers » n'envoie que des clients (Picker en mode clients).
      const c = items[0] as Customer;
      setClientDraft(fromCustomer(draftFrom(s), c));
      setModal("client");
      setPicker(null);
      return;
    }
    // SAFETY: hors cible « customers », le Picker n'envoie que des lignes du catalogue.
    const lines = (items as Line[]).map((i) => ({
      ...i,
      id: crypto.randomUUID(),
    }));
    if (target.lot) {
      const lot = s.groups
        .flatMap((g) => g.items)
        .find((i) => i.id === target.lot);
      if (
        lot?.parts?.some((p) =>
          lines.some((l) => l.variantId && l.variantId === p.variantId),
        )
      ) {
        setError(
          `Ce produit est déjà dans le lot « ${lot.name} ». Changez sa quantité dans le lot.`,
        );
        return;
      }
      change((previous) => addToLot(previous, target.lot!, lines), reversible);
      setPicker(null);
      return;
    }
    // La même variante ne se propose pas deux fois pour un même produit.
    const owner = target.group || target.parent;
    if (owner) {
      const g = s.groups.find((x) => x.id === owner);
      const taken = new Set(
        [...(g?.items || []), ...optionsOf(s, owner)].flatMap((l) =>
          l.variantId ? [l.variantId, l.name] : [l.name],
        ),
      );
      if (
        lines.some(
          (l) => (l.variantId && taken.has(l.variantId)) || taken.has(l.name),
        )
      ) {
        setError(
          `Cette variante est déjà proposée pour « ${g?.items[0].name || "ce produit"} ». Choisissez une autre finition ou un autre produit.`,
        );
        return;
      }
    }
    if (lines.some((i) => !i.taxable)) {
      setError(
        "Un article Shopify est configuré sans taxe. Corrigez sa taxation dans Shopify avant de l’ajouter au devis à 21 %.",
      );
      return;
    }
    change((previous) => {
      if (target.extra)
        return {
          ...previous,
          extras: [
            ...previous.extras,
            ...lines.map((i) => {
              const line: QuoteState["extras"][number] = { ...i, selected: false };
              if (target.parent) line.parent = target.parent;
              return line;
            }),
          ],
        };
      if (target.group)
        return {
          ...previous,
          groups: previous.groups.map((g) =>
            g.id === target.group
              ? {
                  ...g,
                  items: [
                    ...g.items,
                    ...lines.map((i) => ({
                      ...i,
                      qty: g.syncQty ? g.items[0].qty : i.qty,
                    })),
                  ],
                }
              : g,
          ),
        };
      const section =
          sections.find((x) => x.id === target.section) ||
          (target.sectionTitle ? undefined : sections.at(-1)),
        sectionId = target.section || section?.id || crypto.randomUUID(),
        newGroups = lines.map((i) => ({
          id: crypto.randomUUID(),
          sectionId,
          section: target.sectionTitle || section?.title || "Produits",
          selected: i.id,
          syncQty: true,
          items: [i],
        })),
        insertAfter = previous.groups.reduce(
          (last, group, index) =>
            group.sectionId === sectionId ? index : last,
          -1,
        ),
        groups = [...previous.groups];
      if (insertAfter >= 0) groups.splice(insertAfter + 1, 0, ...newGroups);
      else groups.push(...newGroups);
      return fillRoom({ ...previous, groups }, sectionId);
    }, reversible);
    setPicker(null);
  }
  // Catalogue à gauche du devis : une carte glissée ou ajoutée par +.
  async function addCard(card: CatalogueCard, target: Target) {
    if (locked) return;
    setError("");
    let variant = card.id;
    if ((card.variants || 1) > 1) {
      // Plusieurs finitions : on choisit, sans celles déjà proposées pour ce produit.
      const owner = target.lot ? undefined : target.group || target.parent;
      const g = owner ? s.groups.find((x) => x.id === owner) : undefined;
      const chosen = await chooseFinish({
        numericId: card.numericId,
        title: card.title,
        variantId: card.id,
        taken: owner
          ? [...(g?.items || []), ...optionsOf(s, owner)].flatMap((l) =>
              l.variantId ? [l.variantId, l.name] : [l.name],
            )
          : [],
        action: target.lot
          ? "Ajouter au lot"
          : target.extra
            ? "Ajouter en option"
            : target.group
              ? "Proposer en alternative"
              : "Ajouter au devis",
      });
      if (!chosen) return;
      variant = chosen;
    }
    try {
      const url = new URL("/app/catalog", location.origin);
      url.searchParams.set("kind", "line");
      url.searchParams.set("produit", card.numericId);
      url.searchParams.set("variante", variant);
      const r = await fetch(url);
      const d = await r.json();
      if (!r.ok || !d.items?.length) throw Error(d.error || "");
      add(d.items, target, true);
    } catch (e) {
      setError(
        (e instanceof Error && e.message) ||
          "Ce produit n’a pas pu être ajouté. Réessayez.",
      );
    }
  }
  // Ouvre le catalogue pour une alternative ou une option de ce produit,
  // filtré sur sa famille, sans les variantes déjà proposées.
  function aim(g: QuoteState["groups"][number], mode: CatalogueTarget["mode"]) {
    if (!onCatalogueTarget) return;
    const base = g.items[0],
      target: CatalogueTarget = {
        group: g.id,
        name: base.name,
        mode,
        family: g.items.find((i) => i.family)?.family,
        taken: [...g.items, ...optionsOf(s, g.id)].flatMap((l) =>
          l.variantId ? [l.variantId, l.name] : [l.name],
        ),
      };
    onCatalogueTarget(target);
    // Famille et produit d'origine : le bandeau propose ses autres finitions
    // avant les autres produits (Cyril, 08/12/2026).
    if (!base.variantId && !base.sku) return;
    const url = new URL("/app/catalog", location.origin);
    url.searchParams.set("kind", "family");
    if (base.variantId) url.searchParams.set("variante", base.variantId);
    else url.searchParams.set("sku", base.sku);
    fetch(url)
      .then((r) => r.json())
      .then((d: { family?: string; product?: CatalogueTarget["product"] }) => {
        const family = target.family || d.family || undefined;
        const product = d.product || undefined;
        if (family !== target.family || product)
          onCatalogueTarget({ ...target, family, product, refine: true });
      })
      .catch(() => {});
  }
  // Lot : le catalogue ajoute les produits du lot, un par +, jusqu'à « Terminé ».
  function aimLot(lot: Line) {
    if (!onCatalogueTarget) {
      void pick({ kind: "products", lot: lot.id });
      return;
    }
    onCatalogueTarget({
      group: lot.id,
      name: lot.name,
      mode: "lot",
      taken: (lot.parts ?? []).flatMap((l) =>
        l.variantId ? [l.variantId, l.name] : [l.name],
      ),
    });
  }
  // Fait un lot du produit, puis ouvre le catalogue pour le compléter.
  function startLot(item: Line) {
    const id = crypto.randomUUID();
    const next = makeLot(s, item.id, id);
    change(next, true);
    const lot = next.groups.flatMap((g) => g.items).find((i) => i.id === id);
    if (lot) aimLot(lot);
  }
  // Outil pro : « Ajouter un produit » ouvre le catalogue du devis sur la pièce,
  // pas une fenêtre de choix (Cyril, 04/12/2026). Sans pièce : la dernière.
  function aimRoom(
    section?: { id: string; title: string },
    quiet = false,
    rooms = sections.map((x) => ({ id: x.id, title: x.title })),
  ) {
    if (!onCatalogueTarget) return false;
    onCatalogueTarget({
      group: "",
      mode: "room",
      section: section?.id || "",
      name: section?.title || "le devis",
      taken: [],
      quiet,
      rooms,
    });
    return true;
  }
  // Lot visé dans le catalogue : son nom suit le devis (renommé, ou nommé
  // d'après ses produits), sinon le bandeau gardait l'ancien nom.
  const targetLotName =
    catalogueTarget?.mode === "lot"
      ? s.groups
          .flatMap((g) => g.items)
          .find((i) => i.id === catalogueTarget.group)?.name
      : undefined;
  useEffect(() => {
    if (
      catalogueTarget?.mode === "lot" &&
      targetLotName &&
      targetLotName !== catalogueTarget.name
    )
      onCatalogueTarget?.({ ...catalogueTarget, name: targetLotName, quiet: true });
  }, [targetLotName, catalogueTarget, onCatalogueTarget]);
  const addCardRef = useRef(addCard);
  addCardRef.current = addCard;
  useEffect(() => {
    const onAdd = (e: Event) => {
      // SAFETY: CATALOGUE_ADD n'est émis que par CatalogueBrowser, avec une CatalogueCard en détail.
      const card = (e as CustomEvent<CatalogueCard>).detail;
      addCardRef.current(
        card,
        card.group && card.mode === "lot"
          ? { kind: "products", lot: card.group }
          : card.group && card.mode === "option"
            ? { kind: "products", extra: true, parent: card.group }
            : card.group
              ? { kind: "products", group: card.group }
              : card.section
                ? { kind: "products", section: card.section }
                : { kind: "products" },
      );
    };
    window.addEventListener(CATALOGUE_ADD, onAdd);
    return () => window.removeEventListener(CATALOGUE_ADD, onAdd);
  }, []);
  async function pick(target: Target) {
    if (!embedded || target.kind === "customers") {
      setPicker(target);
      return;
    }
    setWorking(true);
    setError("");
    try {
      const items = await nativeProducts();
      if (items) add(items, target);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sélection indisponible.");
    } finally {
      setWorking(false);
    }
  }
  async function download(version: number) {
    setWorking(true);
    setError("");
    try {
      const blob = await fetchPdf(q.id, version, {
          fetch,
          wait: (ms) => new Promise((ok) => setTimeout(ok, ms)),
          onWait: setPdfWait,
        }),
        url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = `${q.number}-${q.revisions.find((r) => r.version === version)?.publishedNumber ? "R" + q.revisions.find((r) => r.version === version)!.publishedNumber : "v" + version}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "PDF indisponible");
    } finally {
      setWorking(false);
      setPdfWait("");
    }
  }
  function move(groupId: string, direction: number) {
    const groups = [...s.groups],
      i = groups.findIndex((g) => g.id === groupId),
      j = i + direction;
    if (j < 0 || j >= groups.length) return;
    [groups[i], groups[j]] = [groups[j], groups[i]];
    change({ ...s, groups });
  }
  // Ref en plus de l'état : le navigateur peut envoyer dragover avant le rendu.
  const dragRef = useRef<DragSource | null>(null);
  function dropProps(key: string, target: DropTarget) {
    if (locked) return {};
    return {
      onDragOver: (e: React.DragEvent) => {
        if (!dragRef.current && !catalogueDrag.current) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = dragRef.current ? "move" : "copy";
        if (dropAt !== key) setDropAt(key);
      },
      onDragLeave: (e: React.DragEvent) => {
        // SAFETY: relatedTarget d'un dragleave est un Node du document ou null, et contains accepte null.
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropAt(null);
      },
      onDrop: (e: React.DragEvent) => {
        const card = catalogueDrag.current;
        if (card && !dragRef.current) {
          e.preventDefault();
          e.stopPropagation();
          catalogueDrag.current = null;
          setDropAt(null);
          // Une pièce visée reste ouverte : on y glisse plusieurs produits.
          if (catalogueTarget && catalogueTarget.mode !== "room")
            onCatalogueTarget?.(null);
          void addCard(
            card,
            target.kind === "group"
              ? { kind: "products", group: target.groupId }
              : target.sectionId
                ? { kind: "products", section: target.sectionId }
                : { kind: "products" },
          );
          return;
        }
        const source = dragRef.current;
        if (!source) return;
        e.preventDefault();
        e.stopPropagation();
        const next = dropOnQuote(s, source, target);
        if (next !== s)
          change((current) => dropOnQuote(current, source, target), true);
        dragRef.current = null;
        setDragging(null);
        setDropAt(null);
      },
    };
  }
  function dragHandle(source: DragSource, name: string) {
    if (locked) return null;
    return (
      <span
        className="drag-handle"
        draggable
        title={tt("Glisser {name} vers une pièce ou sur un autre produit", { name })}
        aria-hidden="true"
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", name);
          const row = e.currentTarget.parentElement;
          if (row) e.dataTransfer.setDragImage(row, 24, 24);
          dragRef.current = source;
          setDragging(source);
        }}
        onDragEnd={() => {
          dragRef.current = null;
          setDragging(null);
          setDropAt(null);
        }}
      />
    );
  }
  function prepare() {
    // Fiche du bureau incomplète : on y va directement, puis retour ici
    // avec le PDF à préparer (Cyril, 03/12/2026).
    if (firmMissing.length && !embedded) {
      navigate(`/app/cabinet?retour=/app/quotes/${q.id}`);
      return;
    }
    const valid = quoteSchema.safeParse(s);
    if (!valid.success) {
      setError(valid.error.issues.map((i) => i.message).join(" "));
      return;
    }
    setModal("pdf");
  }
  // Retour de « Mon bureau » une fois la fiche remplie : le PDF s'ouvre.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("pdf") !== "1") return;
    url.searchParams.delete("pdf");
    window.history.replaceState(
      window.history.state,
      "",
      url.pathname + url.search + url.hash,
    );
    if (!firmMissing.length) prepare();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Les blocs du devis, assemblés différemment selon l'écran : colonne
  // de droite dans l'admin Shopify, espace de travail dans l'outil pro.
  const productsSection = (
    <s-section>
      <div className="section-toolbar">
        <span className="muted">{tt("Prix unitaires HTVA")}</span>
        <div>
          <button onClick={() => setNewLot(true)}>{tt("Ajouter une pièce")}</button>
          <button
            onClick={() =>
              aimRoom(sections.at(-1)) || pick({ kind: "products" })
            }
          >
            {tt("Ajouter des produits")}
          </button>
        </div>
      </div>
      {!sections.length && (
        <div
          className={`empty-state${dropAt === "vide" ? " drop-over" : ""}`}
          {...dropProps("vide", {
            kind: "section",
            sectionId: "",
            title: "",
          })}
        >
          <span className="empty-symbol">◇</span>
          <h3>{tt("Composez votre proposition")}</h3>
          <p>
            {tt("Créez une pièce par espace du projet, ajoutez-y vos produits, puis proposez des alternatives si nécessaire.")}
          </p>
          <button
            className="primary"
            onClick={() => aimRoom() || pick({ kind: "products" })}
          >
            {tt("Choisir des produits")}
          </button>
        </div>
      )}
      {sections.map((section, sectionIndex) => (
        <div
          className={`quote-lot${dropAt === `s:${section.id}` ? " drop-over" : ""}${
            catalogueTarget?.mode === "room" &&
            (catalogueTarget.section || sections.at(-1)?.id) === section.id
              ? " is-target"
              : ""
          }`}
          id={`lot-${section.id}`}
          key={section.id}
          {...dropProps(`s:${section.id}`, {
            kind: "section",
            sectionId: section.id,
            title: section.title,
          })}
        >
          <div className="lot-heading">
            <TitreChamp
              aria-label={tt("Nom de la pièce {title}", { title: section.title })}
              value={section.groups[0]?.section ?? section.title}
              placeholder={tt("Produits")}
              maxLength={150}
              onChange={(value) =>
                section.groups.length === 0
                  ? change({
                      ...s,
                      rooms: s.rooms?.map((r) =>
                        r.id === section.id
                          ? { ...r, title: value }
                          : r,
                      ),
                    })
                  : change({
                      ...s,
                      groups: s.groups.map((g) =>
                        section.groups.some((x) => x.id === g.id)
                          ? {
                              ...g,
                              sectionId: section.id,
                              section: value,
                            }
                          : g,
                      ),
                      rooms: s.rooms?.map((r) =>
                        r.id === section.id ? { ...r, title: value } : r,
                      ),
                    })
              }
            />
            {sections.length > 1 && !locked && (
              <span className="room-move">
                <button
                  type="button"
                  className="text-button"
                  disabled={sectionIndex === 0}
                  aria-label={tt("Monter la pièce {title}", { title: section.title })}
                  title={tt("Monter la pièce, avec ses produits")}
                  onClick={() => change(moveRoom(s, section.id, -1), true)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="text-button"
                  disabled={sectionIndex === sections.length - 1}
                  aria-label={tt("Descendre la pièce {title}", { title: section.title })}
                  title={tt("Descendre la pièce, avec ses produits")}
                  onClick={() => change(moveRoom(s, section.id, 1), true)}
                >
                  ↓
                </button>
              </span>
            )}
            {section.groups.length === 0 && (
              <button
                type="button"
                className="text-button lot-remove"
                onClick={() =>
                  change(
                    {
                      ...s,
                      rooms: s.rooms?.filter((r) => r.id !== section.id),
                    },
                    true,
                  )
                }
              >
                {tt("Retirer la pièce")}
              </button>
            )}
            {section.groups.length > 0 && (
              <span>
                {tx("{v1} HTVA", { v1: money(
                  section.groups.reduce(
                    (n, g) =>
                      n + lineTotal(chosen(g)),
                    0,
                  ),
                ) })}
              </span>
            )}
          </div>
          {section.groups.length > 0 && (
            <div className="line-head" aria-hidden="true">
              <span>{tt("Produit")}</span>
              <span>{tt("Qté")}</span>
              <span>{admin ? tt("Prix HTVA") : tt("Prix public HTVA")}</span>
              <span>{admin ? tt("Remise %") : tt("Remise client %")}</span>
              <span>{tt("Total HTVA")}</span>
            </div>
          )}
          {section.groups.map((g) => (
            <div
              className={`alternative-group${dropAt === `g:${g.id}` ? " drop-over" : ""}${
                catalogueTarget?.group === g.id ? " is-target" : ""
              }${
                dragging?.kind === "group" && dragging.groupId === g.id
                  ? " is-dragging"
                  : ""
              }`}
              key={g.id}
              {...dropProps(`g:${g.id}`, {
                kind: "group",
                groupId: g.id,
              })}
            >
              {g.items.map((i, n) => (
                <div className="drag-row" key={i.id}>
                  {dragHandle(
                    n
                      ? { kind: "line", lineId: i.id }
                      : { kind: "group", groupId: g.id },
                    i.name,
                  )}
                  {i.parts ? (
                    <LotRow
                      priceLocked={!admin}
                      line={i}
                      base={n ? g.items[0] : undefined}
                      selected={g.items.length > 1 && g.selected === i.id}
                      onSelect={
                        g.items.length > 1
                          ? () =>
                              change({
                                ...s,
                                groups: s.groups.map((x) =>
                                  x.id === g.id ? { ...x, selected: i.id } : x,
                                ),
                              })
                          : undefined
                      }
                      onChange={(p) => patch(i.id, p)}
                      onRemove={() => remove(i.id)}
                      onPartQty={(id, qty) => change(setQuantity(s, id, qty))}
                      onRemovePart={(id) => remove(id)}
                      onAddPart={() => aimLot(i)}
                      onPartInfo={(p) => setInfoLine(p)}
                      adding={
                        catalogueTarget?.mode === "lot" &&
                        catalogueTarget.group === i.id
                      }
                    />
                  ) : (
                    <ProductRow
                      priceLocked={!admin}
                      line={i}
                      base={n ? g.items[0] : undefined}
                      selected={g.items.length > 1 && g.selected === i.id}
                      onSelect={
                        g.items.length > 1
                          ? () =>
                              change({
                                ...s,
                                groups: s.groups.map((x) =>
                                  x.id === g.id ? { ...x, selected: i.id } : x,
                                ),
                              })
                          : undefined
                      }
                      onChange={(p) => patch(i.id, p)}
                      onRemove={() => remove(i.id)}
                      onInfo={() => setInfoLine(i)}
                      lead={leadTimes.labels[i.variantId || i.sku] ?? null}
                    />
                  )}
                </div>
              ))}
              {optionsOf(s, g.id).map((e) => (
                <div className="drag-row option-line" key={e.id}>
                  <ProductRow
                    priceLocked={!admin}
                    line={e}
                    selected={e.selected}
                    option={{
                      of: g.items[0].name,
                      onToggle: (selected) => patch(e.id, { selected }),
                    }}
                    onChange={(p) => patch(e.id, p)}
                    onRemove={() => remove(e.id)}
                    onInfo={() => setInfoLine(e)}
                    lead={leadTimes.labels[e.variantId || e.sku] ?? null}
                  />
                </div>
              ))}
              <div className="group-footer">
                {catalogueTarget?.group === g.id ? (
                  <p className="alternative-hint" role="status">
                    {catalogueTarget.mode === "option"
                      ? tt("Choisissez l’option dans le catalogue")
                      : tt("Choisissez l’alternative dans le catalogue")}
                    {catalogueTarget.mode === "option" && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          onCatalogueTarget?.(null);
                          setCustom({
                            kind: "products",
                            extra: true,
                            parent: g.id,
                          });
                        }}
                      >
                        {tt("Saisir une option libre")}
                      </button>
                    )}
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => onCatalogueTarget?.(null)}
                    >
                      {tt("Annuler")}
                    </button>
                  </p>
                ) : (
                  <>
                    <button
                      type="button"
                      className="add-action"
                      aria-label={tt("Proposer une alternative")}
                      onClick={() =>
                        onCatalogueTarget
                          ? aim(g, "alternative")
                          : pick({ kind: "products", group: g.id })
                      }
                    >
                      <span>
                        {tx("{el}alternative", { el: <span className="wide-only">{tt("Proposer une")}{" "} </span> })}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="add-action"
                      aria-label={tt("Ajouter une option")}
                      onClick={() =>
                        onCatalogueTarget
                          ? aim(g, "option")
                          : pick({
                              kind: "products",
                              extra: true,
                              parent: g.id,
                            })
                      }
                    >
                      <span>
                        {tx("{el}option", { el: <span className="wide-only">{tt("Ajouter une")}{" "} </span> })}
                      </span>
                    </button>
                    {!g.items[0].parts && (
                      <button
                        type="button"
                        className="add-action"
                        aria-label={tt("Faire un lot")}
                        title={tt("Vendre ce produit avec d’autres, comme un seul choix")}
                        onClick={() => startLot(g.items[0])}
                      >
                        <span>
                          {tx("{el}lot", { el: <span className="wide-only">{tt("Faire un")}{" "} </span> })}
                        </span>
                      </button>
                    )}
                  </>
                )}
                <details>
                  <summary>{tt("Organiser")}</summary>
                  <div className="group-settings">
                    {g.items.length > 1 && (
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={!g.syncQty}
                          onChange={(e) =>
                            change({
                              ...s,
                              groups: s.groups.map((x) =>
                                x.id === g.id
                                  ? {
                                      ...x,
                                      syncQty: !e.target.checked,
                                      items: e.target.checked
                                        ? x.items
                                        : x.items.map((i) => ({
                                            ...i,
                                            qty: x.items[0].qty,
                                          })),
                                    }
                                  : x,
                              ),
                            })
                          }
                        />
                        {tt("Utiliser des quantités différentes")}
                      </label>
                    )}
                    <label>
                      {tt("Déplacer vers la pièce")}
                      <select
                        value={section.id}
                        onChange={(e) => {
                          const target = sections.find(
                            (x) => x.id === e.target.value,
                          )!;
                          change({
                            ...s,
                            groups: s.groups.map((x) =>
                              x.id === g.id
                                ? {
                                    ...x,
                                    sectionId: target.id,
                                    section: target.title,
                                  }
                                : x,
                            ),
                          });
                        }}
                      >
                        {sections.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="button-row">
                      <button
                        disabled={s.groups[0].id === g.id}
                        onClick={() => move(g.id, -1)}
                      >
                        {tt("Monter")}
                      </button>
                      <button
                        disabled={s.groups.at(-1)!.id === g.id}
                        onClick={() => move(g.id, 1)}
                      >
                        {tt("Descendre")}
                      </button>
                    </div>
                  </div>
                </details>
              </div>
            </div>
          ))}
          <div className="lot-footer">
            <button
              className="add-action"
              onClick={() =>
                aimRoom(section) ||
                pick({ kind: "products", section: section.id })
              }
            >
              {tt("Ajouter un produit")}
            </button>
          </div>
        </div>
      ))}
      <button
        className="add-action"
        onClick={() => setCustom({ kind: "products" })}
      >
        {tt("Ajouter une ligne personnalisée")}
      </button>
    </s-section>
  );
  const optionsSection = (
    <s-section heading={tt("Prestations")}>
      <div className="section-toolbar">
        <p className="muted">
          {tt("Vos prestations, à vos prix : pose, menuiserie, peinture… Seules les prestations cochées entrent dans le total.")}
        </p>
        {/* Prestations saisies librement, à vos prix : plus de
                    catalogue ici (Cyril, 03/12/2026). */}
        <div>
          <button onClick={() => setCustom({ kind: "products", extra: true })}>
            {tt("Ajouter une prestation")}
          </button>
        </div>
      </div>
      {services(s).map((e) => (
        <div
          className={`optional-row ${e.selected ? "" : "not-included"}`}
          key={e.id}
        >
          <div className="card-title">
            <label className="check">
              <input
                type="checkbox"
                aria-label={tt("Inclure {name}", { name: e.name })}
                checked={e.selected}
                onChange={(ev) =>
                  change({
                    ...s,
                    extras: s.extras.map((x) =>
                      x.id === e.id ? { ...x, selected: ev.target.checked } : x,
                    ),
                  })
                }
              />
              <strong>{e.name}</strong>
            </label>
            <span>{e.selected ? tt("Incluse") : tt("Non comprise")}</span>
            <button
              className="icon-button"
              aria-label={tt("Retirer {name}", { name: e.name })}
              onClick={() => remove(e.id)}
            >
              ×
            </button>
          </div>
          <div className="option-fields">
            {!e.variantId && (
              <label>
                {tt("Mode de calcul")}
                <select
                  value={e.chargePercent === null ? "fixed" : "percent"}
                  onChange={(ev) =>
                    change(
                      setChargeMode(
                        s,
                        e.id,
                        ev.target.value === "percent" ? "percent" : "fixed",
                      ),
                    )
                  }
                >
                  <option value="fixed">{tt("Montant fixe")}</option>
                  <option value="percent">{tt("Pourcentage des produits")}</option>
                </select>
              </label>
            )}
            {e.chargePercent === null ? (
              <>
                <label>
                  {tt("Quantité")}
                  <NumberField
                    aria-label={tt("Quantité {name}", { name: e.name })}
                    type="number"
                    min={1}
                    max={10000}
                    value={e.qty}
                    onChange={(ev) =>
                      patch(e.id, { qty: Number(ev.target.value) })
                    }
                  />
                </label>
                <label>
                  {tt("Prix HTVA")}
                  <NumberField
                    aria-label={tt("Prix {name}", { name: e.name })}
                    type="number"
                    min={0}
                    step=".01"
                    value={e.price / 100}
                    onChange={(ev) =>
                      patch(e.id, {
                        price: Math.round(Number(ev.target.value) * 100),
                        priceConfirmed: true,
                      })
                    }
                  />
                </label>
              </>
            ) : (
              <label>
                {tt("Pourcentage")}
                <NumberField
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={e.chargePercent}
                  onChange={(ev) =>
                    patch(e.id, {
                      chargePercent: Number(ev.target.value),
                    })
                  }
                />
              </label>
            )}
            {e.chargePercent === null && (
              <label>
                {tt("Remise %")}
                <NumberField
                  aria-label={tt("Remise {name}", { name: e.name })}
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={e.discount}
                  onChange={(ev) =>
                    patch(e.id, { discount: Number(ev.target.value) })
                  }
                />
              </label>
            )}
            <strong>{tx("{v1} HTVA", { v1: money(lineTotal(e)) })}</strong>
          </div>
          <details>
            <summary>{tt("Description")}</summary>
            {e.variantId ? (
              <p className="preline">
                {e.detail || tt("Aucune description dans Shopify.")}
              </p>
            ) : (
              <label>
                {tt("Description")}
                <textarea
                  value={e.detail}
                  maxLength={4000}
                  onChange={(ev) => patch(e.id, { detail: ev.target.value })}
                />
              </label>
            )}
          </details>
        </div>
      ))}
    </s-section>
  );
  const paymentSection = (
    <s-section heading={tt("Paiement et livraison")}>
      <PaymentTerms
        state={s}
        onChange={change}
        delivery={delivery}
        hint={
          admin
            ? undefined
            : tt("Mikado Deco vous facture toujours 40 % à la commande et 60 % avant livraison. Les conditions ci-dessous valent entre vous et votre client : le même acompte de 40 % est proposé d’office, à changer si vous le souhaitez.")
        }
      />
      <details className="notes-details">
        <summary>{tt("Note visible sur le devis")}</summary>
        <textarea
          aria-label={tt("Note visible sur le devis")}
          value={s.note}
          maxLength={4000}
          onChange={(e) => field("note", e.target.value)}
        />
      </details>
    </s-section>
  );
  const historySection = showHistory && (
    <s-section heading={tt("Historique")} id="historique">
      <div className="timeline">
        {q.revisions
          .filter((r) => r.publishedNumber)
          .map((r) => (
            <div className="timeline-row" key={r.version}>
              <div>
                <strong>{tx("Révision {publishedNumber}", { publishedNumber: r.publishedNumber })}</strong>
                <small>
                  {r.issuedAt
                    ? new Date(r.issuedAt).toLocaleDateString(screenIntl())
                    : ""}
                  {r.sentAt ? tt(" · Envoi déclaré") : ""}
                </small>
              </div>
              {r.pdfGeneratedAt ? (
                <button disabled={busy} onClick={() => download(r.version)}>
                  {tx("PDF R{publishedNumber}", { publishedNumber: r.publishedNumber })}
                </button>
              ) : (
                <button disabled={busy} onClick={() => download(r.version)}>
                  {tt("Préparer le fichier")}
                </button>
              )}
              {!r.sentAt && r.pdfGeneratedAt && (
                <button
                  disabled={busy || dirty}
                  onClick={() => send("sent", { version: String(r.version) })}
                >
                  {tt("Marquer comme envoyé")}
                </button>
              )}
              {!locked && (
                <button
                  disabled={busy || dirty}
                  onClick={() =>
                    send("restore", {
                      sourceVersion: String(r.version),
                    })
                  }
                >
                  {tt("Reprendre cette version")}
                </button>
              )}
            </div>
          ))}
        {!q.revisions.some((r) => r.publishedNumber) && (
          <p className="muted">{tt("Les versions PDF apparaîtront ici.")}</p>
        )}
        {/* Constat 04 : tout le projet en un fichier (PDF, accords, facturation). */}
        {q.revisions.some((r) => r.publishedNumber) && (
          <form method="post" action={`/app/quotes/${q.id}/export`}>
            <button className="text-button" type="submit">
              {tt("Exporter le projet (ZIP)")}
            </button>
          </form>
        )}
        {/* Constat 50 : les choix retenus en tableau, pour le poseur ou le bureau. */}
        {!presenting && (
          <p className="sheet-links">
            {tx("Bordereau des choix retenus (CSV) : {lien} · {lien1}", { lien: <a href={`/app/quotes/${q.id}/bordereau?version=chantier`} download>
              {tt("chantier, sans prix")}
            </a>, lien1: <a href={`/app/quotes/${q.id}/bordereau?version=interne`} download>
              {tt("interne, avec coût")}
            </a> })}
          </p>
        )}
        <details>
          <summary>{tt("Sauvegardes de travail")}</summary>
          {q.revisions.slice(0, 20).map((r) => (
            <button
              key={r.version}
              disabled={busy || dirty || locked}
              onClick={() =>
                send("restore", { sourceVersion: String(r.version) })
              }
            >
              {tx("Reprendre la sauvegarde du {v1}", { v1: new Date(r.createdAt).toLocaleString(screenIntl()) })}
            </button>
          ))}
        </details>
      </div>
    </s-section>
  );
  const clientSection = (
    <s-section>
      <CustomerCard
        state={s}
        admin={admin}
        disabled={locked || busy}
        onEdit={() => {
          setClientDraft(draftFrom(s));
          setModal("client");
        }}
        onSearch={() => {
          if (!locked) pick({ kind: "customers" });
        }}
      />
    </s-section>
  );
  const summarySection = (
    <s-section heading={tt("Récapitulatif")}>
      <QuoteSummary state={s} />
      <p className="muted summary-footnote">
        {ready && !dirty
          ? tt("Version conservée dans l’historique.")
          : tt("Vérifiez l’aperçu avant de créer la version à transmettre.")}
      </p>
    </s-section>
  );
  const shopifySection = admin && (
    <s-section heading={tt("Shopify")}>
      {q.conversion?.status === "uncertain" && (
        <p role="alert" className="error">
          {q.conversion.error ||
            tt("Vérification requise avant toute nouvelle action.")}
        </p>
      )}
      {q.conversion?.draftId ? (
        <>
          <p>{tx("Commande {draftName}", { draftName: q.conversion.draftName })}</p>
          <a
            href={`https://${shop}/admin/draft_orders/${q.conversion.draftId.split("/").at(-1)}`}
            target="_blank"
            rel="noreferrer"
          >
            {tt("Ouvrir dans Shopify")}
          </a>
        </>
      ) : (
        <p className="muted">
          {tt("Quand votre client a choisi, créez la commande provisoire avec les produits retenus.")}
        </p>
      )}
      {["creating", "uncertain"].includes(q.conversion?.status || "") ? (
        <button disabled={busy} onClick={() => send("reconcile")}>
          {tt("Vérifier dans Shopify")}
        </button>
      ) : (
        !q.conversion?.draftId && (
          <button
            disabled={demo || busy || dirty || !ready || locked}
            onClick={() => setModal("convert")}
          >
            {tt("Créer la commande provisoire")}
          </button>
        )
      )}
      {demo && (
        <small className="muted">
          {tt("Disponible après connexion à la boutique.")}
        </small>
      )}
    </s-section>
  );
  const coordinates = (
    <>
      {clientSection}
      <fieldset disabled={busy || locked} className="unframed">
        {paymentSection}
      </fieldset>
    </>
  );
  // Conditions essentielles : ouvre « Client et conditions » sur le premier champ qui manque.
  const completeEssentials = () => {
    // Les conditions s'ouvrent sur le premier champ qui manque (06/12/2026).
    setCoordsOpen(true);
    requestAnimationFrame(() => {
      const band = document.querySelector<HTMLElement>(".coords-band");
      band?.scrollIntoView({ behavior: "smooth", block: "start" });
      const field = [...(band?.querySelectorAll<HTMLInputElement>("input, select") ?? [])].find(
        (e) =>
          (missingEssentials(s)[0] === "la date de livraison souhaitée" &&
            e.closest("label")?.textContent?.startsWith("Livraison souhaitée")) ||
          (missingEssentials(s)[0] === "les modalités de paiement" && e.tagName === "SELECT"),
      );
      field?.focus({ preventScroll: true });
      field?.select?.();
    });
  };
  return (
    <FranchiseContext.Provider value={s.vatFranchise}>
    <main className={embedded ? "workspace" : "workspace quote-editor"}>
      {embedded ? (
        <Link
          to="/app"
          className="back-link"
          onClick={(e) => {
            if (dirty) {
              e.preventDefault();
              setLeaveTo("/app");
              setModal("leave");
            }
          }}
        >
          {tt("← Devis")}
        </Link>
      ) : (
        <Breadcrumb
          items={[
            {
              label: tt("Devis"),
              to: "/app/devis",
              onClick: (e) => {
                if (dirty) {
                  e.preventDefault();
                  setLeaveTo("/app/devis");
                  setModal("leave");
                }
              },
            },
            // Le nom du projet s'affiche en entier juste dessous, en titre :
            // le fil d'Ariane garde le numéro, qu'il ne coupe plus (10/12/2026).
            { label: q.number ?? s.project },
          ]}
        />
      )}
      <header className="quote-header">
        <div>
          <div className="eyebrow">{q.number}</div>
          <h1 className="quote-title">
            <TitreChamp
              aria-label={tt("Nom du projet")}
              value={s.project}
              maxLength={150}
              disabled={busy || locked}
              onChange={(v) => field("project", v)}
            />
          </h1>
          <div className="status-line">
            <s-badge tone={ready && !dirty ? "success" : "info"}>
              {/* Le nouvel état arrive par un bref flou (option 3, 13/12/2026). */}
              <span key={statusLabel} className={statusChanged ? "etat-change" : undefined}>
                {statusLabel}
              </span>
            </s-badge>
            <SyncLine at={draft.lastSync} pending={dirty} failed={Boolean(error) && dirty} />
            {lastReady && lastReady.version !== q.version && (
              <button
                className="text-button"
                disabled={busy}
                onClick={() => download(lastReady.version)}
              >
                {tx("Dernier PDF · R{publishedNumber}", { publishedNumber: lastReady.publishedNumber })}
              </button>
            )}
          </div>
        </div>
        <div className="header-actions">
          {!embedded && q.status !== "deleted" && (
            <Link
              to={`/app/quotes/${q.id}/moodboard`}
              className="button header-project-link"
              onClick={(e) => {
                if (dirty) {
                  e.preventDefault();
                  setLeaveTo(`/app/quotes/${q.id}/moodboard`);
                  setModal("leave");
                }
              }}
            >
              {tt("Mood board")}
            </Link>
          )}
          {/* Carnet du projet : notes, photos et documents (Cyril, 10/12/2026). */}
          {!embedded && q.status !== "deleted" && (
            <Link
              to={`/app/quotes/${q.id}/carnet`}
              className="button header-project-link"
              onClick={(e) => {
                if (dirty) {
                  e.preventDefault();
                  setLeaveTo(`/app/quotes/${q.id}/carnet`);
                  setModal("leave");
                }
              }}
            >
              {tt("Carnet")}
            </Link>
          )}
          {/* Présentations PDF : inspiration, devis commercial, fiche
              fournisseur, depuis la version enregistrée (Cyril, 10/12/2026). */}
          {!embedded && !legacy && q.status !== "deleted" && (
            <button
              className="header-project-link"
              disabled={busy}
              onClick={() => setModal("documents")}
            >
              {tt("Présentations")}
            </button>
          )}
          {q.status === "draft" && ready && !current?.sentAt && (
            <button
              className="header-project-link"
              disabled={busy || dirty}
              onClick={() => send("sent")}
            >
              {tt("Marquer comme envoyé")}
            </button>
          )}
          <details className="action-menu">
            <summary>{tt("Autres actions")}</summary>
            {/* Un choix fait, le menu se referme. */}
            <div
              onClick={(e) => {
                // SAFETY: le clic vient d'un élément du résumé, donc d'un HTMLElement.
                if ((e.target as HTMLElement).closest("button"))
                  // SAFETY: ce div est l'enfant direct du details « Autres actions ».
                  (e.currentTarget.parentElement as HTMLDetailsElement).open =
                    false;
              }}
            >
              {/* Téléphone : Mood board, Carnet, Présentations et « Marquer
                  comme envoyé » passent dans ce menu, pour que les produits
                  du devis se voient au premier écran (audit du 11/12/2026). */}
              {!embedded && q.status !== "deleted" && (
                <div className="menu-phone-only">
                  {(["moodboard", "carnet"] as const).map((k) => (
                    <button
                      key={k}
                      onClick={() => {
                        const to = `/app/quotes/${q.id}/${k}`;
                        if (dirty) {
                          setLeaveTo(to);
                          setModal("leave");
                        } else navigate(to);
                      }}
                    >
                      {k === "moodboard" ? tt("Mood board") : tt("Carnet")}
                    </button>
                  ))}
                  {!legacy && (
                    <button disabled={busy} onClick={() => setModal("documents")}>
                      {tt("Présentations")}
                    </button>
                  )}
                  {q.status === "draft" && ready && !current?.sentAt && (
                    <button disabled={busy || dirty} onClick={() => send("sent")}>
                      {tt("Marquer comme envoyé")}
                    </button>
                  )}
                </div>
              )}
              {/* Visite au showroom avec les produits du devis (11/12/2026). */}
              {SHOWROOM_ENABLED && canQuote && !embedded && q.status !== "deleted" && (
                <Link to={`/app/showroom?devis=${q.id}`} className="action-link">
                  {tt("Visite au showroom")}
                </Link>
              )}
              {/* Le compte Mikado Deco ne crée pas de devis : le bouton menait
                  à une erreur 403 (07/12/2026). */}
              {canQuote && (
                <button
                  disabled={busy || dirty}
                  onClick={() => send("duplicate")}
                >
                  {legacy ? tt("Créer une copie B2B") : tt("Dupliquer le devis")}
                </button>
              )}
              {!locked && (
                <button
                  onClick={() => {
                    checker.refresh();
                    setModal("check");
                  }}
                >
                  {tt("Vérifier le devis")}
                </button>
              )}
              {ready && !locked && (
                <button
                  disabled={busy || dirty}
                  onClick={() => send("refresh-pdf")}
                >
                  {tt("Préparer une nouvelle version PDF")}
                </button>
              )}
              {admin && !demo && !locked && (
                <button disabled={busy || dirty} onClick={() => send("photos")}>
                  {tt("Compléter les photos Shopify")}
                </button>
              )}
              <button
                onClick={() => {
                  setShowHistory(!showHistory);
                  if (!showHistory)
                    requestAnimationFrame(() =>
                      document
                        .getElementById("historique")
                        ?.scrollIntoView({
                          behavior: "smooth",
                          block: "start",
                        }),
                    );
                }}
              >
                {showHistory ? tt("Masquer l’historique") : tt("Afficher l’historique")}
              </button>
              {q.status === "deleted" ? (
                <button
                  disabled={busy || dirty}
                  onClick={() => send("restore-trash")}
                >
                  {tt("Restaurer depuis la corbeille")}
                </button>
              ) : q.status === "archived" ? (
                <button onClick={() => send("unarchive")}>
                  {tt("Restaurer le devis")}
                </button>
              ) : (
                <button
                  disabled={busy || dirty}
                  onClick={() => setModal("archive")}
                >
                  {tt("Archiver")}
                </button>
              )}
              {q.status !== "deleted" &&
                q.status !== "converted" &&
                !["creating", "uncertain", "complete"].includes(
                  q.conversion?.status || "",
                ) && (
                  <button
                    className="danger"
                    disabled={busy || dirty}
                    onClick={() => setModal("trash")}
                  >
                    {tt("Mettre à la corbeille")}
                  </button>
                )}
            </div>
          </details>
          <button
            disabled={busy}
            aria-busy={working || undefined}
            onClick={ready && !dirty ? () => download(q.version) : prepare}
            // PDF prêt : « Créer le lien » devient la seule action bleue de
            // l'écran (audit du 11/12/2026).
            className={
              ready && !dirty && q.status === "draft" ? "pdf-action" : "primary pdf-action"
            }
          >
            {working
              ? pdfWait
                ? tt("Mise en page…")
                : tt("Préparation…")
              : ready && !dirty
                ? tt("Télécharger le PDF")
                : tt("Préparer le PDF")}
          </button>
        </div>
      </header>
      {/* Le résultat d'une action s'affiche sous les boutons qui l'ont lancée,
          plus sous trois cartes (audit du 11/12/2026). */}
      {(error || result?.error) && (
        <p role="alert" className="error">
          {error || result?.error}
        </p>
      )}
      {result?.ok && !dirty && (
        <p role="status" className="success">
          {result.ok}
        </p>
      )}
      {pdfWait && (
        <p role="status" className="notice">
          {pdfWait}
        </p>
      )}
      {q.status === "draft" && ready && !dirty && current?.sentAt && (
        <p className="muted">
          {tt("Envoi déclaré le {v1}.", { v1: new Date(current.sentAt).toLocaleDateString(screenIntl()) })}
        </p>
      )}
      {!locked && (
        <QuoteCheckBanner
          check={checker.check}
          onOpen={() => setModal("check")}
        />
      )}
      {checkNote && (
        <p role="status" className="quote-check-done">
          {checkNote}
        </p>
      )}
      {decision && drift && (
        <div className="notice offer-drift" role="status">
          <strong>
            {tt("Votre client a accepté la R{n}, pas vos modifications", { n: decision.publishedNumber ?? 1 })}
          </strong>
          <p>
            {tt("Les changements faits après l’envoi (finition, quantité, prix) ne lui sont pas parvenus. La commande et la facture suivent la R{n}. Pour les lui proposer, rouvrez le devis et envoyez une nouvelle version.", { n: decision.publishedNumber ?? 1 })}
          </p>
        </div>
      )}
      {decision && (
        <DecisionPanel
          drift={drift}
          decision={decision}
          signPreview={signPreview}
          supplier={supplier}
          signerName={signerName}
          canSign={canSign}
        />
      )}
      {orders && (
        <ProjectOrdersPanel project={orders} editable={ordersEditable} />
      )}
      {(orders || issues.length > 0) && (
        <DeliveryIssuesPanel
          quoteId={q.id}
          issues={issues}
          products={[...new Set((orders?.brands ?? []).flatMap((b) => b.lines.map((l) => l.name)))]}
          team={ordersEditable}
        />
      )}
      {q.status === "draft" && feedbacks.length > 0 && (
        <FeedbackPanel
          feedbacks={feedbacks}
          version={q.version}
          disabled={busy || dirty}
        />
      )}
      {/* Le lien client n'apparaît qu'une fois le PDF prêt : avant, rien
          à faire ici, donc rien à l'écran (Cyril, 02/12/2026). */}
      {/* Test de la variante (14/12/2026) : un lien ouvert sur une révision
          plus ancienne reste acceptable tant que le PDF suivant n'est pas prêt. */}
      {olderLink && share && (
        <div className="notice offer-drift" role="status">
          <strong>
            {tt("Votre client a encore le lien de la R{n}", { n: share.publishedNumber ?? 1 })}
          </strong>
          <p>
            {tt("Il peut toujours l’accepter telle qu’envoyée : vos modifications ne lui sont pas parvenues. Préparez le PDF pour fermer ce lien et lui envoyer la nouvelle version, ou retirez le lien maintenant.")}
          </p>
          <button type="button" disabled={busy || dirty} onClick={() => send("unshare")}>
            {tt("Retirer le lien")}
          </button>
        </div>
      )}
      {q.status === "draft" && ready && !dirty && (
        <SharePanel
          version={q.version}
          publishedNumber={current?.publishedNumber ?? null}
          share={share}
          disabled={busy}
          clientEmail={s.email}
          missing={missingEssentials(s)}
          onComplete={completeEssentials}
        />
      )}
      {/* L'architecte peut aussi commander lui-même, sans signature du
          client (Cyril, 03/12/2026). */}
      {q.status === "draft" &&
        ready &&
        !dirty &&
        directOrder &&
        !presenting && (
          <DirectOrderPanel
            version={q.version}
            preview={directOrder}
            supplier={supplier}
            signerName={signerName}
            disabled={busy}
            deliveryTo={!s.shipping.address1.trim() ? "" : [
              s.shipping.address1,
              s.shipping.address2,
              `${s.shipping.zip} ${s.shipping.city}`.trim(),
            ]
              .flatMap((x) => x.trim() || [])
              .join(", ")}
            leadText={clientLeadText(delivery, screenLangNow())}
          />
        )}
      {demo && (
        <div className="demo-ribbon">
          {tt("Démonstration · catalogue fictif · aucune commande réelle")}
        </div>
      )}
      {draft.recovery && (
        <div className="notice">
          {tt("Une saisie non enregistrée est disponible.")}
          <button onClick={draft.restore}>{tt("Restaurer la saisie")}</button>
          <button onClick={draft.ignore}>{tt("Ignorer la saisie")}</button>
        </div>
      )}
      {/* Constat 59 : saisie locale partie d'une version que le devis a dépassée. */}
      {draft.conflict && (
        <DraftConflict
          entry={draft.conflict}
          saved={s}
          busy={busy}
          onCopy={() =>
            submit(
              { intent: "draft-copy", version: q.version, state: JSON.stringify(draft.conflict!.state) },
              { method: "post" },
            )
          }
          onIgnore={draft.ignore}
        />
      )}
      {draft.storageError && (
        <p className="notice" role="alert">
          {tt("Cet appareil refuse la copie de secours (stockage plein ou navigation privée). Rien n'est perdu tant que l'enregistrement en ligne réussit.")}
        </p>
      )}
      {draft.undo && (
        <div role="status" className="undo-notice" {...undoPause}>
          {tt("Modification appliquée.")}
          <button className="text-button" onClick={draft.undo}>
            {tt("Annuler")}
          </button>
        </div>
      )}
      {(q.status === "deleted" || q.status === "archived") && (
        <div className="notice">
          {q.status === "deleted"
            ? tt("Ce devis est dans la corbeille, en lecture seule. Pour le modifier, restaurez-le depuis « Autres actions ».")
            : tt("Devis archivé, en lecture seule. Pour le modifier, restaurez-le depuis « Autres actions ».")}
          {q.status === "archived" && q.lostReason && (
            <p className="loss-notice">
              {tt("Devis perdu : {reason}", { reason: tt(lossLabel(q.lostReason)) })}
              {q.lostNote ? ` (« ${q.lostNote} »)` : ""}
            </p>
          )}
        </div>
      )}
      {legacy && (
        <div className="notice">
          {tt("Ancien devis conservé en lecture seule. Créez une copie B2B pour le modifier.")}
        </div>
      )}
      {!legacy && s.taxPolicy !== "BE21" && !locked && (
        <div className="notice">
          {tt("Ce devis utilise l’ancien réglage fiscal.")}{" "}
          <button
            onClick={() => {
              try {
                setPolicy(applyMikadoPolicy(s));
                setModal("policy");
              } catch (e) {
                setError(String(e));
              }
            }}
          >
            {tt("Vérifier les prix à 21 %")}
          </button>
        </div>
      )}
      {embedded && !locked && (
        <SaveBar open={dirty}>
          <button
            variant="primary"
            disabled={busy}
            onClick={() => send("save")}
          ></button>
          <button disabled={busy} onClick={draft.discard}></button>
        </SaveBar>
      )}
      {auto && dirty && autoFailed.current === s && (
        <div className="save-strip">
          <span>{tt("Modifications non enregistrées")}</span>
          <div>
            <button disabled={busy} onClick={draft.discard}>
              {tt("Abandonner")}
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => send("save")}
            >
              {tt("Enregistrer")}
            </button>
          </div>
        </div>
      )}
      {/* Le total vit avec les pièces, à sa place, et non plus dans une barre
          flottante qui couvrait les lignes (Cyril, 03/12/2026). */}
      {!embedded && sections.length > 0 && (
        <nav className="lot-summary" aria-label={tt("Sommaire des pièces")}>
          {sections.length > 1 && <strong>{tt("Vos pièces")}</strong>}
          <div>
            {/* Une seule pièce : sa carte répétait le total, seul le total reste. */}
            {sections.length > 1 && sections.map((section, index) => (
              <a key={section.id} href={`#lot-${section.id}`}>
                <span>
                  {index + 1}. {section.title}
                </span>
                <small>
                  {tx("{v1} HTVA", { v1: money(
                    section.groups.reduce(
                      (sum, group) =>
                        sum +
                        lineTotal(
                          group.items.find(
                            (item) => item.id === group.selected,
                          )!,
                        ),
                      0,
                    ),
                  ) })}
                </small>
              </a>
            ))}
            <a className="lot-total" href="#recapitulatif">
              <span>{tt("Total du devis")}</span>
              <strong>{tx("{v1} HTVA", { v1: money(fiscal.net) })}</strong>
              <small>{s.vatFranchise ? tt("TVA non applicable") : tt("{v1} TVAC", { v1: money(fiscal.gross) })}</small>
              <ProPrice
                always
                cents={publicMerchandise(s)}
                compute={(d) => proBilling(s, d).merchandisePro}
                className="lot-total-pro"
                label={tt("Prix pro")}
              />
            </a>
          </div>
          {delivery && (
            <p className="lot-delivery">
              {tx("Livraison estimée : {gras}{v1}{v2}", { gras: <strong>{deliveryText(delivery)}</strong>, v1: delivery.kind === "dates" && delivery.anyEstimated && tt(" (estimation)"), v2: delivery.kind === "dates" && delivery.missing > 0 &&
                (delivery.missing > 1 ? tt(" · {missing} produits sans délai connu", { missing: delivery.missing }) : tt(" · {missing} produit sans délai connu", { missing: delivery.missing })) })}
            </p>
          )}
        </nav>
      )}
      {embedded ? (
        <div className="editor-grid">
          <div className="editor-main">
            <fieldset disabled={busy || locked} className="unframed">
              {productsSection}
              {optionsSection}
              {paymentSection}
            </fieldset>
            {historySection}
          </div>
          <aside className="editor-sidebar">
            {clientSection}
            {summarySection}
            {shopifySection}
            {/* Facturation Odoo : écartée de l'outil pour l'instant (Cyril). */}
          </aside>
        </div>
      ) : (
        <div className="editor-grid">
          <div className="editor-main">
            {/* Constat 19 : sur téléphone, un index pour aller au client, à
                une pièce ou au total sans tout faire défiler. */}
            <nav className="room-index" aria-label={tt("Aller à")}>
              <button
                type="button"
                disabled={locked || busy}
                onClick={() => {
                  setClientDraft(draftFrom(s));
                  setModal("client");
                }}
              >
                {s.client ? tt("Client") : tt("Ajouter le client")}
              </button>
              {sections.map((section) => (
                <a key={section.id} href={`#lot-${section.id}`}>
                  {section.title}
                </a>
              ))}
              <a href="#recapitulatif">{tt("Total")}</a>
            </nav>
            <details
              className="coords-band"
              open={coordsOpen}
              onToggle={(e) => setCoordsOpen(e.currentTarget.open)}
            >
              <summary>
                <span className="coords-title">{tt("Client et conditions")}</span>
                <span className="coords-line">
                  {/* Replié : le client et son adresse, rien d'autre (Cyril, 05/12/2026). */}
                  {[
                    s.client || "Client à compléter",
                    [
                      s.shipping.address1,
                      [s.shipping.zip, s.shipping.city]
                        .filter(Boolean)
                        .join(" "),
                    ]
                      .filter(Boolean)
                      .join(", "),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className="coords-action" aria-hidden="true">
                  {coordsOpen ? tt("Fermer") : tt("Modifier")}
                </span>
              </summary>
              <div className="coords-body">{coordinates}</div>
            </details>
            <fieldset disabled={busy || locked} className="unframed">
              {productsSection}
              {optionsSection}
            </fieldset>
            {historySection}
            <div className="recap" id="recapitulatif">
              {summarySection}
              {shopifySection}
            </div>
          </div>
        </div>
      )}
      {picker && (
        <ProductPicker
          kind={picker.kind}
          onClose={() => setPicker(null)}
          onSelect={(items) => add(items, picker)}
        />
      )}
      {infoLine && (
        <ProductInfo
          line={infoLine}
          admin={admin}
          onClose={() => setInfoLine(null)}
        />
      )}
      {modal === "client" && (
        <Modal
          title={s.client ? tt("Client et adresses") : tt("Ajouter un client au devis")}
          onClose={() => {
            setPdfAfterClient(false);
            setModal(null);
          }}
        >
          <p className="muted">
            {admin
              ? tt("Ces coordonnées sont enregistrées dans le devis. Aucune fiche client Shopify n’est créée automatiquement.")
              : tt("Ces coordonnées restent dans votre devis. Mikado Pro ne les utilise que pour livrer.")}
          </p>
          {admin && (
            <button
              disabled={locked}
              onClick={() => {
                setModal(null);
                pick({ kind: "customers" });
              }}
            >
              {tt("Rechercher un client Shopify")}
            </button>
          )}
          <form
            {...clientCheck.props}
            onSubmit={(e) => {
              // Champs refusés : message sous chacun, rien n'est perdu.
              clientCheck.props.onSubmit(e);
              if (e.defaultPrevented) return;
              e.preventDefault();
              // La livraison se saisit d'abord ; « facturation identique »
              // copie la livraison vers la facturation (Cyril, 03/12/2026) :
              // tout le monde ne veut pas une facture au nom d'une société.
              const d = withClientNames({
                ...clientDraft,
                billing: clientDraft.billingSame
                  ? clientDraft.shipping
                  : clientDraft.billing,
              });
              change({
                ...s,
                firstName: d.firstName,
                lastName: d.lastName,
                company: d.company,
                client: d.client,
                contact: d.contact,
                email: d.email,
                phone: d.phone.trim(),
                customerId: d.customerId,
                customerVat: d.customerVat,
                language: d.language,
                shipping: d.shipping,
                billing: d.billingSame ? d.shipping : d.billing,
                billingSame: d.billingSame,
              });
              setModal(pdfAfterClient ? "pdf" : null);
              setPdfAfterClient(false);
            }}
          >
            <fieldset className="unframed" disabled={locked}>
              {/* Chaque information au moment où elle sert (Cyril,
                  13/12/2026) : le nom suffit pour le devis ; l'adresse de
                  livraison se donne à la commande. */}
              <div className="client-etape">
                <h3>{tt("Pour le devis")}</h3>
                <p>{tt("Seul le nom est obligatoire. Il figure sur le devis et le PDF.")}</p>
              </div>
              <div className="fields">
                <Champ label={tt("Prénom")} facultatif erreur={clientCheck.erreurs.firstName}>
                  <input
                    type="text"
                    name="firstName"
                    autoComplete="given-name"
                    maxLength={150}
                    value={clientDraft.firstName}
                    onChange={(e) => setClientDraft({ ...clientDraft, firstName: e.target.value })}
                  />
                </Champ>
                <Champ label={tt("Nom")} requis erreur={clientCheck.erreurs.lastName}>
                  <input
                    type="text"
                    name="lastName"
                    autoComplete="family-name"
                    required
                    maxLength={150}
                    data-requis={tt("Indiquez le nom du client : il figure sur le devis.")}
                    value={clientDraft.lastName}
                    onChange={(e) => setClientDraft({ ...clientDraft, lastName: e.target.value })}
                  />
                </Champ>
                <Champ
                  label={tt("Société")}
                  facultatif
                  aide={tt("Si votre client commande au nom d'une société.")}
                >
                  <input
                    type="text"
                    name="company"
                    autoComplete="organization"
                    maxLength={150}
                    value={clientDraft.company}
                    onChange={(e) => setClientDraft({ ...clientDraft, company: e.target.value })}
                  />
                </Champ>
                <CustomerEmailAutocomplete
                  value={clientDraft.email}
                  disabled={locked}
                  error={clientCheck.erreurs.email}
                  hint={tt("Exemple : nom@domaine.be. Pour envoyer le lien du devis à votre client.")}
                  onChange={(email) =>
                    setClientDraft({
                      ...clientDraft,
                      email,
                      customerId:
                        email === clientDraft.email
                          ? clientDraft.customerId
                          : null,
                    })
                  }
                  onSelect={(customer) =>
                    setClientDraft(fromCustomer(clientDraft, customer))
                  }
                />
                <Champ
                  label={tt("Numéro de TVA client")}
                  facultatif
                  aide={tt("Si votre client est une entreprise. {VAT_EXAMPLE}.", { VAT_EXAMPLE })}
                >
                  <input
                    type="text"
                    name="customerVat"
                    autoComplete="off"
                    maxLength={100}
                    value={clientDraft.customerVat}
                    onChange={(event) =>
                      setClientDraft({
                        ...clientDraft,
                        customerVat: event.target.value,
                      })
                    }
                  />
                </Champ>
                {/* Langue du client (13/12/2026) : sa page, son PDF et ses e-mails. */}
                <Champ
                  label={tt("Langue du client")}
                  aide={tt("Sa proposition en ligne, le PDF et les e-mails qu'il reçoit sont dans cette langue.")}
                >
                  <select
                    name="language"
                    value={clientDraft.language}
                    onChange={(event) =>
                      setClientDraft({
                        ...clientDraft,
                        language: asLang(event.target.value),
                      })
                    }
                  >
                    {LANGS.map((l) => (
                      <option key={l} value={l}>
                        {LANG_NAMES[l]}
                      </option>
                    ))}
                  </select>
                </Champ>
              </div>
              <ForOrder
                initialOpen={Boolean(
                  clientDraft.shipping.address1.trim() ||
                    clientDraft.phone.trim() ||
                    !clientDraft.billingSame,
                )}
                complete={hasDeliveryAddress(clientDraft.shipping)}
              >
                <Champ
                  label={tt("Téléphone pour la livraison")}
                  facultatif
                  erreur={clientCheck.erreurs.phone}
                  aide={tt("Le client ou la personne sur le chantier, prévenue avant la livraison. {PHONE_EXAMPLE}.", { PHONE_EXAMPLE })}
                >
                  <input
                    type="tel"
                    name="phone"
                    autoComplete="tel"
                    maxLength={40}
                    data-chiffres="8"
                    data-format={PHONE_MESSAGE}
                    value={clientDraft.phone}
                    onChange={(event) =>
                      setClientDraft({ ...clientDraft, phone: event.target.value })
                    }
                  />
                </Champ>
                <h4>{tt("Adresse de livraison")}</h4>
                <AddressFields
                  value={clientDraft.shipping}
                  onChange={(shipping) =>
                    setClientDraft({ ...clientDraft, shipping })
                  }
                />
                <h4>{tt("Adresse de facturation")}</h4>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={clientDraft.billingSame}
                    onChange={(e) =>
                      setClientDraft({
                        ...clientDraft,
                        billingSame: e.target.checked,
                        billing: e.target.checked
                          ? clientDraft.billing
                          : clientDraft.billing.address1
                            ? clientDraft.billing
                            : clientDraft.shipping,
                      })
                    }
                  />
                  {tt("Facturation identique à la livraison")}
                </label>
                {!clientDraft.billingSame && (
                  <AddressFields
                    value={clientDraft.billing}
                    onChange={(billing) =>
                      setClientDraft({ ...clientDraft, billing })
                    }
                  />
                )}
              </ForOrder>
              <footer className="modal-actions">
                <button type="button" onClick={() => setModal(null)}>
                  {tt("Annuler")}
                </button>
                <button className="primary">{tt("Enregistrer le client")}</button>
              </footer>
            </fieldset>
          </form>
        </Modal>
      )}
      {custom && (
        <Modal
          title={
            custom.parent
              ? tt("Ajouter une option")
              : custom.extra
                ? tt("Ajouter une prestation")
                : tt("Ajouter une ligne personnalisée")
          }
          onClose={() => setCustom(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const line = lineSchema.parse({
                id: crypto.randomUUID(),
                name: String(data.get("name")),
                detail: String(data.get("detail")),
                price: Math.round(Number(data.get("price")) * 100),
                qty: 1,
                discount: 0,
                vatRate: 21,
                requiresShipping: data.get("shipping") === "on",
                // Marque hors catalogue (14/12/2026) : Mikado Deco compte les
                // marques qui manquent aux architectes.
                vendor: String(data.get("vendor") ?? "").trim() || undefined,
              });
              add([line], custom);
              setCustom(null);
            }}
          >
            <label>
              {tt("Désignation")}
              <input name="name" required maxLength={250} />
            </label>
            {!custom.extra && (
              <label>
                {tt("Marque (facultatif)")}
                <input name="vendor" maxLength={120} autoComplete="off" />
                <small className="muted">
                  {tt("Un produit hors catalogue ? Sa marque nous dit ce qui vous manque.")}
                </small>
              </label>
            )}
            <label>
              {tt("Prix HTVA")}
              <NumberField
                name="price"
                type="number"
                min={0}
                max={1000000}
                step=".01"
                required
              />
            </label>
            <label>
              {tt("Description")}
              <textarea name="detail" maxLength={4000} />
            </label>
            <label className="check">
              <input
                name="shipping"
                type="checkbox"
                defaultChecked={!custom.extra}
              />
              {tt("Article à livrer")}
            </label>
            <footer className="modal-actions">
              <button type="button" onClick={() => setCustom(null)}>
                {tt("Annuler")}
              </button>
              <button className="primary">
                {custom.parent ? tt("Ajouter l'option") : custom.extra ? tt("Ajouter la prestation") : tt("Ajouter la ligne")}
              </button>
            </footer>
          </form>
        </Modal>
      )}
      {newLot && (
        <Modal title={tt("Ajouter une pièce")} onClose={() => setNewLot(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget),
                title = String(data.get("title")),
                id = crypto.randomUUID();
              setNewLot(false);
              const next = addRoom(s, title, id);
              change(next, true);
              // Le catalogue ajoute désormais dans cette pièce (Cyril, 06/12/2026) :
              // sans cela, « + » visait la dernière pièce affichée.
              aimRoom(
                { id, title },
                true,
                quoteSections(next, { empty: true }).map((x) => ({ id: x.id, title: x.title })),
              );
              // La nouvelle pièce, vide, vient à l'écran ; on y ajoute des produits quand on veut.
              requestAnimationFrame(() =>
                document
                  .getElementById(`lot-${id}`)
                  ?.scrollIntoView({ behavior: "smooth", block: "center" }),
              );
            }}
          >
            <p className="muted">
              {tt("Nommez la pièce (salon, cuisine, chambre…). Vous y ajouterez des produits quand vous voudrez.")}
            </p>
            <label>
              {tt("Nom de la pièce")}
              <input
                name="title"
                required
                maxLength={150}
                placeholder={tt("Ex. Terrasse")}
              />
            </label>
            <footer className="modal-actions">
              <button type="button" onClick={() => setNewLot(false)}>
                {tt("Annuler")}
              </button>
              <button className="primary">{tt("Créer la pièce")}</button>
            </footer>
          </form>
        </Modal>
      )}
      {modal === "documents" && (
        <PresentationsModal
          quoteId={q.id}
          version={q.version}
          versionLabel={
            current?.publishedNumber
              ? `Révision ${current.publishedNumber}`
              : "Version de travail"
          }
          published={Boolean(current?.publishedNumber)}
          dirty={dirty}
          onPrepare={() => {
            setModal(null);
            prepare();
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "pdf" && (
        <Modal title={tt("Préparer le PDF")} wide onClose={() => setModal(null)}>
          <p>
            {tt("Vérifiez le client, les produits retenus et les conditions. Une nouvelle version sera conservée après validation des montants.")}
          </p>
          {(error || result?.error) && (
            <p role="alert" className="error">
              {error || result?.error}
            </p>
          )}
          {!s.client.trim() && (
            <p className="notice">
              {tt("Le PDF porte le nom du client : ajoutez-le d'abord, l'aperçu revient ensuite.")}
            </p>
          )}
          {/* L'adresse se donne à la commande (Cyril, 13/12/2026). */}
          {s.client.trim() && needsDeliveryAddress(s) && (
            <p className="muted">
              {tt("Pas encore d'adresse de livraison : votre client l'indiquera en acceptant en ligne, ou vous la saisirez en commandant.")}
            </p>
          )}
          {/* Audit architecte du 12/12/2026 : dit avant de figer, pas après. */}
          {s.client.trim() && missingEssentials(s).length > 0 && (
            <p className="notice">
              {tx("Il manque {v1} : avec ce PDF, votre client ne pourra donner qu'un accord de principe.", { v1: liste(missingEssentials(s)) })}{" "}
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setModal(null);
                  completeEssentials();
                }}
              >
                {tt("Compléter d'abord")}
              </button>
            </p>
          )}
          <div className="preview-scroll">
            <QuoteDocument
              state={{ ...s, leadText: clientLeadText(delivery, s.language) }}
              number={q.number || String(q.id)}
              version={(current?.publishedNumber || 0) + 1}
              demo={demo}
              seller={previewSeller?.seller}
              logoSrc={previewSeller?.logoSrc ?? undefined}
            />
          </div>
          <footer className="modal-actions">
            <button onClick={() => setModal(null)}>{tt("Revenir au devis")}</button>
            {s.client.trim() ? (
              <button
                className="primary"
                disabled={busy || locked || !fiscal.complete}
                aria-busy={busy || undefined}
                onClick={() => send("prepare")}
              >
                {busy
                  ? prepareStep
                  : ready && !dirty
                    ? tt("Vérifier cette version")
                    : tt("Créer la version PDF")}
              </button>
            ) : (
              <button
                className="primary"
                disabled={busy || locked}
                onClick={() => {
                  setClientDraft(draftFrom(s));
                  setPdfAfterClient(true);
                  setModal("client");
                }}
              >
                {tt("Ajouter le client")}
              </button>
            )}
          </footer>
        </Modal>
      )}
      {modal === "policy" && policy && (
        <Modal
          title={tt("Vérifier le passage à 21 %")}
          onClose={() => setModal(null)}
        >
          <p>
            {tt("Les prix déjà HTVA sont conservés. Les prix source TVAC non confirmés sont divisés par 1,21. Les versions PDF précédentes restent inchangées.")}
          </p>
          <p>
            {tx("Avant : {v1} TVAC · Après : {v2} TVAC", { v1: money(fiscalTotals(s).gross), v2: money(fiscalTotals(policy).gross) })}
          </p>
          <footer className="modal-actions">
            <button onClick={() => setModal(null)}>{tt("Annuler")}</button>
            <button
              className="primary"
              onClick={() => {
                change(policy, true);
                setModal(null);
              }}
            >
              {tt("Appliquer au brouillon")}
            </button>
          </footer>
        </Modal>
      )}
      {modal === "leave" && (
        <Modal
          title={tt("Quitter sans enregistrer ?")}
          onClose={() => setModal(null)}
        >
          <p>
            {tt("Les modifications en cours ne seront pas enregistrées sur le serveur.")}
          </p>
          <footer className="modal-actions">
            <button onClick={() => setModal(null)}>{tt("Continuer le devis")}</button>
            <button
              className="danger"
              onClick={() => {
                draft.discard();
                navigate(leaveTo);
              }}
            >
              {tt("Quitter")}
            </button>
          </footer>
        </Modal>
      )}
      {modal === "trash" && (
        <Modal
          title={tt("Mettre ce devis à la corbeille ?")}
          onClose={() => setModal(null)}
        >
          <p>
            {tt("Le devis disparaîtra de la liste active. Vous pourrez le restaurer depuis la corbeille, avec ses PDF et son historique.")}
          </p>
          <footer className="modal-actions">
            <button onClick={() => setModal(null)}>{tt("Annuler")}</button>
            <button
              className="danger"
              disabled={busy}
              onClick={() => send("trash")}
            >
              {tt("Mettre à la corbeille")}
            </button>
          </footer>
        </Modal>
      )}
      {modal === "check" && (
        <QuoteCheckDialog
          state={s}
          checker={checker}
          locked={locked}
          frozen={ready}
          onClose={() => setModal(null)}
          onApply={(next, summary) => {
            change(next, true);
            setModal(null);
            setCheckNote(
              `${summary} ${ready ? "Préparez le PDF de la nouvelle version pour l’envoyer." : ""}`.trim(),
            );
          }}
          onReplace={
            onCatalogueTarget
              ? (item) => {
                  const g = s.groups.find((x) => x.id === item.groupId);
                  setModal(null);
                  if (g) aim(g, "alternative");
                }
              : undefined
          }
        />
      )}
      {modal === "archive" && (
        <ArchiveDialog
          askReason={canDeclareLoss(q.status)}
          busy={busy}
          onClose={() => setModal(null)}
          onArchive={(extra) => send("archive", extra)}
        />
      )}
      {modal === "convert" && (
        <Modal
          title={tt("Créer la commande provisoire Shopify")}
          onClose={() => setModal(null)}
        >
          <p>
            {tx("{client} · {v1} TVAC. Seuls les produits et options retenus seront transférés. Aucun paiement ne sera déclenché.", { client: s.client, v1: money(fiscal.gross) })}
          </p>
          <footer className="modal-actions">
            <button onClick={() => setModal(null)}>{tt("Annuler")}</button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => {
                send("convert");
                setModal(null);
              }}
            >
              {tt("Créer la commande provisoire")}
            </button>
          </footer>
        </Modal>
      )}
    </main>
    </FranchiseContext.Provider>
  );
}
