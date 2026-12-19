import { RoomFilter } from "./quote/RoomFilter";
import { RoomCover, RoomEntry } from "./quote/RoomCover";
import { setRoomCover } from "../domain/room-cover";
import { StatusBadge } from "~/components/StatusBadge";
import { ChevronDown, ChevronUp, Eye, Images, LayoutGrid, List, Package, Pencil } from "lucide-react";
import { shownError } from "../lib/browser-error";
import { KeyedError } from "../lib/keyed-error";
import { ShareStatus } from "./quote/ShareStatus";
import {
  ArchiveDialog,
  ClientConditionsDialog,
  CustomerDialog,
  FirmFields,
  PrepareDialog,
  PresentationsModal,
  ProductInfo,
  ProductPicker,
  QuoteCheckDialog,
  ManualLineDialog,
  ShareDialog,
  UnshareConfirm,
} from "./quote/QuoteDialogs";
import { deferredDialog, Modal } from "./ui/LazyDialogs";
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, TooltipButton } from "./ui/DeferredMenu";
import { RowMenu } from "./ui/RowMenu";
import { useToast } from "./ui/Toast";
import { INTL } from "../i18n/core";
import { FranchiseContext } from "./quote/Margin";
import type { DocumentKind } from "../domain/documents";
import { defaultPdfPriceMode, type PdfPriceMode } from "../domain/quote-prices";
import { clientLeadText, quoteDelivery } from "../domain/lead-time";
import { followRooms } from "./quote/roomMotion";
import { reveal, useChangement, useEtapes } from "../lib/mouvement";
import { TitreChamp } from "./TitreChamp";
import type { Supplier } from "./quote/DecisionPanel";
import { DirectOrderPanel } from "./quote/DirectOrderPanel";
import type {
  CurrentDecision,
  DirectOrderPreview,
  SignPreview,
} from "../services/decision.server";
import type { QuoteFeedbackView } from "../services/feedback.server";
import type { ProjectOrders } from "../services/orders.server";
import { QuoteCheckBanner, useQuoteCheck } from "./quote/QuoteCheck";
import type { IssueView } from "../services/delivery-issues.server";
import type { ActiveShare } from "../services/share.server";
import { DecimalField, NumberField } from "./quote/NumberField";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useDragPreview } from "./quote/useDragPreview";
import {
  Link,
  useBlocker,
  useFetcher,
  useNavigation,
  useSubmit,
  useNavigate,
} from "react-router";
import {
  chosen,
  hasPendingQuote,
  missingEssentials,
  applyMikadoPolicy,
  commercialStatus,
  quoteSchema,
  quoteLineSchema,
  quoteSections,
  addRoom,
  moveRoom,
  fillRoom,
  removeLine,
  restoreLine,
  setChargeMode,
  setQuantity,
  lineTotal,
  fiscalTotals,
  type QuoteState,
  optionsOf,
  services,
  makeLot,
  addToLot,
  type Line,
} from "../domain/quote";
import { LineSurface, ManualUnitPrices } from "./quote/ManualPrices";
import type { ManualEntry } from "./quote/ManualLineDialog";
import type { getQuote } from "../services/quotes.server";
import type { Seller } from "../domain/seller";
import { canAttach, dropOnQuote, reclassifyLine, type DragSource, type DropTarget } from "../domain/move";
import {
  CATALOGUE_ADD,
  catalogueDrag,
  type CatalogueCard,
  type CatalogueTarget,
} from "./quote/catalogue-drag";
import { NEW_ROOM, UNASSIGNED_ROOM } from "../domain/add-target";
import { distributeProducts } from "../domain/room-products";
import { chooseFinish } from "./catalog/FinishChooser";
import { canDeclareLoss, lossLabel } from "../domain/loss";
import { liveOlderLink, offerFingerprint } from "../domain/offer-drift";
import { Breadcrumb } from "./Breadcrumb";
import { useDraft } from "./quote/useDraft";
import { fetchPdf } from "../lib/pdf-download";
import { DraftConflict, SyncLine } from "./quote/DraftConflict";
import { entriesFor, removeEntry } from "../domain/draft-store";
import { ProductRow } from "./quote/ProductRow";
import { ProductGallery } from "./quote/ProductGallery";
import { ChoiceSelect } from "./ChoiceSelect";
import { LotRow } from "./quote/LotRow";
import { Financier, QuoteSummary } from "./quote/QuoteSummary";
import { LIBELLES } from "../i18n/libelles";
import { quoteIssues, type QuoteIssue } from "../domain/quote";
import {
  feedbackMarkFields,
  pendingFeedbackMark,
  undoFeedbackChoices,
  withFeedbackChoices,
  type FeedbackMark,
} from "../domain/feedback";
import { deliveryText } from "./quote/DeliveryEstimate";
import type { QuoteLeads } from "../services/dashboard.server";
import { SHOWROOM_ENABLED } from "../domain/showroom-enabled";
import type { Customer } from "./quote/ProductPicker";
import { useT } from "../i18n/react";
import { Disclosure } from "./Disclosure";
import {
  conversionPending,
  quoteEditable,
} from "../domain/quote-status";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { VariantRadioGroup } from "./ui/variant-radio-group";
import { NativeSelect } from "~/components/ui/native-select";
import { Textarea } from "~/components/ui/textarea";
import { Input } from "~/components/ui/input";

type RecordQuote = Awaited<ReturnType<typeof getQuote>>;
const DecisionPanel = lazy(() => import("./quote/DecisionPanel").then((m) => ({ default: m.DecisionPanel })));
const FeedbackPanel = lazy(() => import("./quote/FeedbackPanel").then((m) => ({ default: m.FeedbackPanel })));
const ProjectOrdersPanel = lazy(() => import("./orders/OrderControls").then((m) => ({ default: m.ProjectOrdersPanel })));
const DeliveryIssuesPanel = lazy(() => import("./orders/DeliveryIssues").then((m) => ({ default: m.DeliveryIssuesPanel })));
const ClientPreview = deferredDialog(() => import("./quote/ClientPreview").then((m) => m.ClientPreview));
/** « Annuler » un ajout : retire les lignes ajoutées, rien d'autre. */
const withoutLines = (lines: Line[]) => (current: QuoteState) =>
  lines.reduce((x, l) => removeLine(x, l.id), current);
type Target = {
  rooms?: string[];
  chooseRooms?: boolean;
  quantity?: number;
  kind: "products" | "customers";
  group?: string;
  section?: string;
  sectionTitle?: string;
  extra?: boolean;
  parent?: string;
  lot?: string;
};
/** Étapes de « Figer la version », dans l'ordre où le serveur les fait. */
const PREPARE_STEPS = [
  "Relecture des prix du catalogue…",
  "Enregistrement de la version…",
  "Mise en page du PDF…",
];

function takePdfRequest() {
  const url = new URL(window.location.href);
  if (url.searchParams.get("pdf") !== "1") return false;
  url.searchParams.delete("pdf");
  window.history.replaceState(
    window.history.state,
    "",
    url.pathname + url.search + url.hash,
  );
  return true;
}

const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export default function Editor({
  q,
  initial,
  demo,
  admin = true,
  roomId,
  catalogueTarget = null,
  onCatalogueTarget,
  onRoomsChange,
  shop,
  actor,
  result,
  handled,
  share = null,
  decision = null,
  signPreview = null,
  supplier = null,
  signerName = "",
  canSign = false,
  directOrder = null,
  firmMissing = [],
  firmFields = [],
  firmAddress = null,
  feedbacks = [],
  orders = null,
  ordersEditable = false,
  issues = [],
  previewSeller = null,
  leadTimes = { labels: {}, leads: {}, delivery: null },
  canQuote = true,
}: {
  canQuote?: boolean;
  leadTimes?: QuoteLeads;
  previewSeller?: {
    seller: Omit<Seller, "logo">;
    logoSrc: string | null;
  } | null;
  decision?: CurrentDecision | null;
  signPreview?: SignPreview | null;
  supplier?: Supplier | null;
  feedbacks?: QuoteFeedbackView[];
  orders?: ProjectOrders | null;
  ordersEditable?: boolean;
  issues?: IssueView[];
  signerName?: string;
  canSign?: boolean;
  directOrder?: DirectOrderPreview | null;
  firmMissing?: string[];
  /** Les mêmes, par nom de champ, quand l'architecte peut les remplir ici. */
  firmFields?: string[];
  firmAddress?: { street: string; box: string; postalCode: string; city: string; country: string } | null;
  q: RecordQuote;
  initial: QuoteState;
  share?: ActiveShare | null;
  demo: boolean;
  admin?: boolean;
  roomId?: string;
  catalogueTarget?: CatalogueTarget | null;
  onCatalogueTarget?: (target: CatalogueTarget | null) => void;
  onRoomsChange?: (rooms: { id: string; title: string }[]) => void;
  shop: string;
  actor: string | null;
  result?: {
    ok?: string;
    error?: string;
    field?: string;
    frozen?: boolean;
    frozenVersion?: number;
    firm?: boolean;
    undo?: Record<string, string | number | undefined>;
    /** Variables du message, traduit à l'écran. */
    vars?: Record<string, string | number>;
    /** Retour à la fenêtre d'origine après avoir figé la version. */
    share?: boolean;
    documentKind?: DocumentKind;
  };
  /**
   * Résultats déjà traités, gardés par la page : une version figée remonte
   * l'éditeur, qui ne doit pas rouvrir « Partager » ni répéter un message.
   */
  handled: WeakSet<object>;
}) {
  const { t: tt, tx, parts, lang, money } = useT();
  const draft = useDraft(
      initial,
      actor ? `mikado-draft:${shop}:${actor}:${q.id}` : null,
      q.version,
      String(q.updatedAt),
    ),
    { state: s, dirty, change } = draft;
  const delivery = quoteDelivery(s, leadTimes.leads, new Date());
  // Constat 59 : saisie récupérée dans ce nouveau devis, la copie locale de
  // l'ancien n'a plus lieu d'être.
  useEffect(() => {
    const from = new URLSearchParams(window.location.search).get("recupere");
    if (!from || !actor || !/^\d+$/.test(from)) return;
    for (const { key } of entriesFor(window.localStorage, `mikado-draft:${shop}:${actor}:${from}`))
      removeEntry(window.localStorage, key);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);
  const [infoLine, setInfoLine] = useState<Line | null>(null);
  const submit = useSubmit(),
    navigation = useNavigation(),
    navigate = useNavigate();
  // Même protection pour le menu, le fil d'Ariane et le bouton Retour.
  // Une action sur le devis et ses ancres restent accessibles.
  const leave = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (leave.state === "blocked" && !dirty) leave.proceed();
  }, [leave, dirty]);
  const [error, setError] = useState(""),
    [pdfWait, setPdfWait] = useState(""),
    [working, setWorking] = useState(false),
    [picker, setPicker] = useState<Target | null>(null),
    [manual, setManual] = useState<ManualEntry | null>(null),
    [waitingManual, setWaitingManual] = useState(false),
    [modal, setModal] = useState<
      | "client"
      | "pdf"
      | "archive"
      | "policy"
      | "convert"
      | "check"
      | "documents"
      | "client-preview"
      | "share"
      | "versions"
      | "firm"
      | "unshare"
      | "refresh"
      | null
    >(null),
    [policy, setPolicy] = useState<QuoteState | null>(null),
    [newLot, setNewLot] = useState<boolean | { groupId: string }>(false),
    [customer, setCustomer] = useState<Customer | null>(null),
    [zipBusy, setZipBusy] = useState(false),
    [dragging, setDragging] = useState<DragSource | null>(null),
    [dropAt, setDropAt] = useState<string | null>(null),
    [conditions, setConditions] = useState<"overview" | "payment" | "delivery" | null>(null);
  // Le catalogue s’ouvre en JavaScript. Avant l’hydratation, un premier clic
  // sur le bouton rendu par le serveur serait perdu sur une connexion lente.
  const [interactive, setInteractive] = useState(false);
  useEffect(() => setInteractive(true), []);
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  // Une confirmation périmée ne doit pas masquer le message de conflit
  // ni permettre une seconde tentative sur un état différent.
  useEffect(() => {
    setModal((current) => current === "archive" ? null : current);
  }, [q.updatedAt.getTime()]);
  const closeManual = useCallback(() => setManual(null), []);
  const toast = useToast();
  const sections = useMemo(() => quoteSections(s, { empty: true }), [s]);
  const collapsibleRooms = sections.filter((section) => section.groups.length > 0);
  const [folded, setFolded] = useState(() => new Set(collapsibleRooms.map((room) => room.id)));
  const unfold = (id: string) =>
    setFolded((f) => {
      if (!f.has(id)) return f;
      const next = new Set(f);
      next.delete(id);
      return next;
    });

  function toggleRoom(id: string, pointer: boolean) {
    const opening = folded.has(id);
    if (opening) unfold(id);
    else setFolded((current) => new Set(current).add(id));
    requestAnimationFrame(() => {
      const button = document.getElementById(`lot-${id}`)?.querySelector<HTMLButtonElement>("[data-room-toggle]");

      if (!button || button.ariaExpanded !== String(opening)) return;

      // En repliant depuis le milieu d'une longue liste, garder le bouton à portée.
      if (!opening && summary.current && button.getBoundingClientRect().top < summary.current.getBoundingClientRect().bottom) {
        button.closest(".quote-lot")?.scrollIntoView({ block: "start" });
      }

      if (document.activeElement === document.body) button.focus({ preventScroll: true });
      if (pointer) reveal(opening ? document.getElementById(`lot-lignes-${id}`) : button, opening ? "open" : "close");
    });
  }
  function shiftRoom(index: number, direction: -1 | 1, pointer: boolean) {
    const room = sections[index];
    const adjacent = sections[index + direction];
    if (!room || !adjacent) return;
    if (pointer) followRooms(room.id, adjacent.id);
    undoable(tt("Modification appliquée."), moveRoom(s, room.id, direction));
  }
  // Produit dont on règle la place (pièce, ordre, quantités) : fenêtre « Déplacer ».
  const [moving, setMoving] = useState<string | null>(null);
  const [attach, setAttach] = useState<{ source: string; target: string } | null>(null);
  const [pdfAfterClient, setPdfAfterClient] = useState(false);
  const [documentKind, setDocumentKind] = useState<DocumentKind>("commercial");
  const [afterPrepare, setAfterPrepare] = useState<{
    next?: "share" | DocumentKind;
    mode?: PdfPriceMode;
  }>({});
  function openDocuments(kind: DocumentKind) {
    setDocumentKind(kind);
    setModal("documents");
  }
  const busy = navigation.state !== "idle" || working,
    pendingIntent = navigation.formData?.get("intent"),
    preparing =
      navigation.state === "submitting" &&
      (pendingIntent === "prepare" || pendingIntent === "refresh-pdf"),
    legacy = s.schemaVersion === 1,
    locked = legacy || !quoteEditable(q);
  // La vignette choisit la destination des ajouts. Seul le filtre du sommaire masque les autres pièces.
  const [localRoom, setLocalRoom] = useState<string>();
  const focusedRoom = sections.find((section) => section.id === (onCatalogueTarget ? roomId : localRoom));
  const hasRooms = sections.length > 0;
  const [isolate, setIsolate] = useState(false);
  const isolated = isolate && !locked && focusedRoom;
  const expanded = collapsibleRooms.every((section) => !folded.has(section.id));
  const [pictures, setPictures] = useState(false);
  const showPictures = hasRooms && !locked && pictures;
  const summary = useRef<HTMLElement>(null);
  const galleryRequested = useRef(false);
  const focusView = useRef(false);
  const backToList = useRef<HTMLButtonElement>(null);
  const productsTitle = useRef<HTMLHeadingElement>(null);

  function switchView(gallery: boolean) {
    focusView.current = true;
    setPictures(gallery);
  }

  // Le bouton de retour existe seulement après le rendu de la galerie.
  useClientLayoutEffect(() => {
    if (!focusView.current) return;
    focusView.current = false;
    const target = showPictures ? backToList.current : productsTitle.current;
    target?.focus({ preventScroll: true });
    productsTitle.current?.closest(".section-toolbar")?.scrollIntoView({ block: "start" });
  }, [showPictures]);

  // Le montant total passe sur une seconde ligne quand le catalogue s'élargit.
  useClientLayoutEffect(() => {
    const bar = summary.current;
    const editor = bar?.parentElement;

    if (!bar || !editor) return;

    const measure = () => editor.style.setProperty("--room-summary-height", `${bar.offsetHeight}px`);
    const observer = new ResizeObserver(measure);

    measure();
    observer.observe(bar);

    return () => {
      observer.disconnect();
      editor.style.removeProperty("--room-summary-height");
    };
  }, [hasRooms]);

  function editProduct(id: string) {
    setPictures(false);
    const section = sections.find((r) => r.groups.some((g) => g.items.some((l) => l.id === id)));
    if (section) unfold(section.id);
    requestAnimationFrame(() => {
      const row = document.getElementById(`edit-product-${id}`);
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "center" });
    });
  }
  function focusRoom(section: { id: string; title: string }, only = false, keyboardSource?: HTMLButtonElement) {
    unfold(section.id);
    if (!locked) {
      setIsolate(only);
      aimRoom(section, true);
    }
    requestAnimationFrame(() => {
      // Une autre commande a pu prendre le focus avant le rendu de la pièce.
      if (keyboardSource && document.activeElement !== keyboardSource) return;
      const row = document.getElementById(`lot-${section.id}`);
      if (keyboardSource) row?.querySelector<HTMLElement>(".lot-heading")?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "start" });
    });
  }
  function showProject() {
    setIsolate(false);
    aimRoom(undefined, true);
    requestAnimationFrame(() => document.getElementById("project-rooms")?.scrollIntoView({ block: "start" }));
  }
  // La liste « Ajouter dans » doit déjà contenir la nouvelle pièce au premier rendu.
  useClientLayoutEffect(() => {
    onRoomsChange?.(sections.map(({ id, title }) => ({ id, title })));
  }, [sections, onRoomsChange]);
  const prepareStep = useEtapes(preparing, PREPARE_STEPS, 1800);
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
    // Numéro de la prochaine version figée (R1, R2…).
    nextNumber = Math.max(0, ...q.revisions.map((r) => r.publishedNumber ?? 0)) + 1,
    ready = Boolean(current?.pdfGeneratedAt),
    fiscal = fiscalTotals(s),
    liveLink = share && !share.expired && !share.replaced ? share : null,
    olderLink = liveOlderLink({ status: q.status, version: q.version, ready, share }),
    drift = !!decision && decision.offer !== offerFingerprint(s);
  useEffect(() => {
    // L’action peut se terminer avant que le chargeur ne renvoie la version figée.
    // Seul l’éditeur de cette version doit rouvrir le modèle ou le partage.
    if (!result || handled.has(result)) return;
    if (result.frozen && current?.version !== result.frozenVersion) return;
    handled.add(result);
    if (result?.ok === "Devis enregistré." || result?.frozen) {
      draft.saved();
      setModal(null);
      feedbackMark.current = pendingFeedbackMark(feedbackMark.current, feedbackSent.current, true);
    }
    if (result.frozen && result.share) setModal("share");
    if (result.frozen && result.documentKind) openDocuments(result.documentKind);
    // Geste réversible (constat 1) : un message avec « Annuler » qui le défait.
    if (result.ok && result.undo) {
      const undo = Object.fromEntries(
        Object.entries(result.undo).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])),
      );
      toast(tt(result.ok, result.vars), () => submit(undo, { method: "post" }));
    }
  }, [result, current?.version]);
  const autosave = useFetcher<{
      ok?: string | false;
      error?: string;
      version?: number;
      retry?: boolean;
      offline?: boolean;
    }>(),
    autoSaving = autosave.state !== "idle",
    // Retour du client repris : marqué par l'enregistrement qui porte ses choix.
    feedbackMark = useRef<FeedbackMark | null>(null),
    feedbackSent = useRef<FeedbackMark | null>(null),
    autoSent = useRef<{
      revision: number;
      version: number;
      body: string;
      pending: boolean;
      previous: typeof autosave.data;
    } | null>(null),
    unconfirmed = useRef(false),
    auto = !locked,
    [autoFailed, setAutoFailed] = useState<{ state: QuoteState; retry?: boolean } | null>(null);
  const retrySave = () => {
    setAutoFailed(null);
    setError("");
  };
  const discard = () => {
    unconfirmed.current = false;
    retrySave();
    draft.discard();
  };
  const failed = dirty && !autoSaving && autoFailed?.state === s;
  useEffect(() => {
    if (!failed || !autoFailed?.retry) return;
    if (!navigator.onLine) {
      window.addEventListener("online", retrySave, { once: true });
      return () => window.removeEventListener("online", retrySave);
    }
    const t = setTimeout(retrySave, 4000);
    return () => clearTimeout(t);
  }, [failed, autoFailed]);
  const statusLabel = dirty
    ? auto && !failed
      ? tt("Enregistrement…")
      : tt("Modifications non enregistrées")
    : parts(commercialStatus(q));
  const statusChanged = useChangement(statusLabel) > 0;
  const offlineNotice = () => tt("La connexion a été interrompue. Votre saisie est gardée sur cet appareil et se réenregistre dès que la connexion revient.");
  useEffect(() => {
    if (!auto || !dirty || autoSaving || busy || failed)
      return;
    const t = setTimeout(() => {
      // Le routeur peut encore afficher « idle » après submit. Ne jamais
      // remplacer l'envoi en vol ni expédier un rendu déjà dépassé.
      if (autoSent.current?.pending || draft.mark !== draft.revision()) return;
      const parsed = quoteSchema.safeParse(s);
      if (!parsed.success) {
        setAutoFailed({ state: s });
        reject(quoteIssues(s, parsed.error.issues));
        return;
      }
      setLineErrors({});
      // Dès la première saisie, le routeur peut devoir découvrir la route
      // avant le POST. Une panne à ce stade échapperait à l'action cliente.
      if (!navigator.onLine) {
        setAutoFailed({ state: s, retry: true });
        setError(offlineNotice());
        return;
      }
      // Si la réponse a été coupée, confirmer d'abord cet envoi exact.
      // Les corrections faites entre-temps partiront ensuite de sa version.
      const replay = unconfirmed.current ? autoSent.current : null;
      autoSent.current = {
        revision: replay?.revision ?? draft.mark,
        version: replay?.version ?? draft.baseVersion(),
        body: replay?.body ?? JSON.stringify(parsed.data),
        pending: true,
        previous: autosave.data,
      };
      if (!replay) feedbackSent.current = feedbackMark.current;
      autosave.submit(
        {
          intent: "save",
          version: autoSent.current.version,
          state: autoSent.current.body,
          ...(replay ? { retry: "1" } : {}),
          ...feedbackMarkFields(feedbackSent.current),
        },
        { method: "post", flushSync: true },
      );
    }, 700);
    return () => clearTimeout(t);
  }, [auto, dirty, autoSaving, busy, s, failed, autosave.data]);
  useClientLayoutEffect(() => {
    const sent = autoSent.current;
    if (!sent?.pending || autosave.state !== "idle" || !autosave.data || autosave.data === sent.previous) return;
    sent.pending = false;
    if (autosave.data.error && (autosave.data.retry || autosave.data.offline)) {
      setAutoFailed({ state: s, retry: true });
      if (autosave.data.offline) unconfirmed.current = true;
      setError(autosave.data.offline ? offlineNotice() : tt(autosave.data.error));
      return;
    }
    unconfirmed.current = false;
    if (autosave.data.error) {
      setAutoFailed({ state: s });
      setError(tt(autosave.data.error));
      return;
    }
    feedbackMark.current = pendingFeedbackMark(feedbackMark.current, feedbackSent.current, true);
    if (sent.revision === draft.revision()) {
      draft.saved(autosave.data.version);
      setError("");
    } else if (autosave.data.version !== undefined) {
      // La saisie a continué pendant l'envoi : la suite part de la version enregistrée.
      draft.rebase(autosave.data.version);
      setError("");
    }
  }, [autosave.state, autosave.data]);
  // Constat 14 : l'erreur d'une ligne se dit sous la ligne, en français ; le
  // bandeau d'erreur nomme la ligne, la pièce repliée qui la contient s'ouvre.
  function reject(issues: QuoteIssue[]) {
    const byLine: Record<string, string> = {};
    for (const i of issues) if (i.lineId && !byLine[i.lineId]) byLine[i.lineId] = i.message;

    if (hasRooms && Object.keys(byLine).length) {
      setPictures(false);
      if (focusedRoom) aimRoom(undefined, true);
    }

    for (const section of sections) {
      if (section.groups.some((g) =>
        [...g.items, ...optionsOf(s, g.id)].some((line) => byLine[line.id]),
      )) unfold(section.id);
    }

    setLineErrors(byLine);
    const general = issues.flatMap((i) => (i.lineId ? [] : [tt(i.message)]));
    const names = [...s.groups.flatMap((g) => g.items), ...s.extras].flatMap((l) => (byLine[l.id] ? [l.name] : []));
    if (names.length)
      general.push(tt("Ligne à corriger : {names}.", { names: names.join(", ") }));
    setError(general.join(" "));
  }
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
          ? tt("Enregistrement en cours, réessayez dans un instant.")
          : tt("Enregistrez vos modifications avant cette action."),
      );
      return;
    }
    if (["save", "prepare"].includes(intent)) {
      const parsed = quoteSchema.safeParse(s);
      if (!parsed.success) {
        reject(quoteIssues(s, parsed.error.issues));
        return;
      }
      feedbackSent.current = feedbackMark.current;
      submit(
        {
          intent,
          version: draft.baseVersion(),
          state: JSON.stringify(parsed.data),
          ...feedbackMarkFields(feedbackMark.current),
          ...extra,
        },
        { method: "post" },
      );
    } else {
      const stamp: Record<string, number> =
        intent === "archive" || intent === "unarchive" ? { updatedAt: q.updatedAt.getTime() } : {};
      submit({ intent, version: q.version, ...stamp, ...extra }, { method: "post" });
    }
  }
  // Geste réversible (constat 1) : un message avec « Annuler » qui défait ce
  // geste seul. Sans inverse propre, « Annuler » rend l'état d'avant tant que
  // rien n'a changé depuis (relecture du 15/12/2026).
  function undoable(
    message: string,
    next: QuoteState | ((current: QuoteState) => QuoteState),
    inverse?: (current: QuoteState) => QuoteState,
    after?: () => void,
  ) {
    const before = s;
    change(next);
    const mark = draft.revision();
    toast(message, () => {
      if (inverse) change(inverse);
      else if (draft.revision() === mark) change(before);
      else return toast(tt("Le devis a changé depuis : ce geste ne s’annule plus."));
      after?.();
    });
  }
  // Constat 32 : les choix du client se posent sur le brouillon actuel ; le
  // retour est marqué « repris » par l'enregistrement qui les contient.
  function applyFeedback(fb: QuoteFeedbackView) {
    const before = s,
      applied = withFeedbackChoices(s, fb.choices);
    feedbackMark.current = { feedback: fb.id, applied: true };
    undoable(
      tt("Choix de {name} repris dans le devis.", { name: fb.name }),
      applied,
      (current) => undoFeedbackChoices(current, before, applied),
      () => {
        feedbackMark.current = { feedback: fb.id, applied: false };
      },
    );
  }
  // Constat 5 : « Supprimer » part tout de suite ; « Annuler » remet la ligne.
  function remove(id: string, name: string) {
    const before = s;
    undoable(
      tt("« {name} » retiré du devis.", { name }),
      (current) => removeLine(current, id),
      (current) => restoreLine(current, before, id),
    );
  }
  function pickCustomer(c: Customer) {
    setCustomer(c);
    setModal("client");
    setPicker(null);
  }
  function add(items: Line[], target: Target, reversible = false) {
    if ((target.section && !sections.some((x) => x.id === target.section)) ||
        target.rooms?.some((id) => !sections.some((x) => x.id === id))) {
      setError(tt("Cette pièce a été retirée. Choisissez une autre pièce avant d’ajouter le produit."));
      return;
    }
    const lines = items.map((i) => ({
      ...i,
      id: crypto.randomUUID(),
    }));
    const lotId = target.lot;
    if (lotId) {
      const lot = s.groups
        .flatMap((g) => g.items)
        .find((i) => i.id === lotId);
      if (
        lot?.parts?.some((p) =>
          lines.some((l) => l.variantId && l.variantId === p.variantId),
        )
      ) {
        setError(
          tt("Ce produit est déjà dans le lot « {name} ». Changez sa quantité dans le lot.", { name: lot.name }),
        );
        return;
      }
      const next = (previous: QuoteState) => addToLot(previous, target.lot!, lines);
      const group = s.groups.find((g) => g.items.some((i) => i.id === lotId));

      if (group) unfold(group.sectionId);

      if (reversible) undoable(tt("Modification appliquée."), next, withoutLines(lines));
      else change(next);
      setPicker(null);
      return;
    }
    const owner = target.group || target.parent;
    if (owner) {
      const g = s.groups.find((x) => x.id === owner);
      if (!g || g.items[0].pendingQuote) {
        setError(tt("Renseignez le prix des lignes en attente avant de continuer."));
        return;
      }
      if (target.group && g.items.length + lines.length > 20 || target.parent && s.extras.length + lines.length > 100) {
        setError(tt("Le nombre maximal de variantes ou d’options est atteint."));
        return;
      }
      const taken = new Set(
        [...g.items, ...optionsOf(s, owner)].map((l) => l.variantId || l.manualRef || l.name),
      );
      if (
        lines.some(
          (l) => taken.has(l.variantId || l.manualRef || l.name),
        )
      ) {
        setError(
          tt("Cette variante est déjà proposée pour « {name} ». Choisissez une autre finition ou un autre produit.", { name: g.items[0].name }),
        );
        return;
      }
    }
    if (lines.some((i) => !i.taxable)) {
      setError(
        tt("Un article Shopify est configuré sans taxe. Corrigez sa taxation dans Shopify avant de l’ajouter au devis à 21 %."),
      );
      return;
    }
    if (target.rooms) {
      const allocation = lines.map((line) => ({ ...line, qty: target.quantity ?? line.qty }));
      const result = distributeProducts(s, allocation, target.rooms);
      const destinations = target.rooms.length ? target.rooms : [UNASSIGNED_ROOM];
      for (const id of destinations) unfold(id);
      if (isolated && !destinations.includes(isolated.id)) setIsolate(false);
      if (reversible) undoable(tt("Modification appliquée."), result.state, withoutLines(result.lines));
      else change(result.state);
      setPicker(null);
      return;
    }
    const next = (previous: QuoteState): QuoteState => {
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
          (target.sectionTitle ? undefined : focusedRoom),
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
    };

    const destination = owner
      ? s.groups.find((group) => group.id === owner)?.sectionId
      : target.section || (!target.extra && !target.sectionTitle && focusedRoom?.id);

    if (destination) {
      unfold(destination);
      if (!owner && destination !== focusedRoom?.id) aimRoom(sections.find((r) => r.id === destination), true);
    }

    if (reversible) undoable(tt("Modification appliquée."), next, withoutLines(lines));
    else change(next);
    if (owner && catalogueTarget?.group === owner &&
        catalogueTarget.mode === (target.parent ? "option" : "alternative"))
      onCatalogueTarget?.(null);
    setPicker(null);
  }
  async function addCard(card: CatalogueCard, target: Target) {
    if (locked) return;
    setError("");
    let variant = card.id;
    if (target.chooseRooms || (card.variants || 1) > 1) {
      const owner = target.lot ? undefined : target.group || target.parent;
      const g = owner ? s.groups.find((x) => x.id === owner) : undefined;
      const chosen = await chooseFinish({
        numericId: card.numericId,
        destination: target.chooseRooms ? {
          project: s.project || q.number || tt("Projet"),
          rooms: sections.filter((section) => section.id !== UNASSIGNED_ROOM),
          initial: target.section === UNASSIGNED_ROOM ? undefined : target.section,
          qty: 1,
          select: (ids, quantity) => { target = { kind: "products", rooms: ids, quantity }; },
        } : undefined,
        title: card.title,
        variantId: (card.variants || 1) > 1 && !card.variantTitle ? undefined : card.id,
        taken: owner
          ? [...(g?.items || []), ...optionsOf(s, owner)].flatMap((l) =>
              l.variantId ? [l.variantId, l.name] : [l.name],
            )
          : [],
        action: target.lot
          ? tt("Ajouter au lot")
          : target.extra
            ? tt("Ajouter en option")
            : target.group
              ? tt("Proposer en variante")
              : tt("Ajouter au devis"),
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
      if (!r.ok || !d.items?.length) throw new KeyedError(d.error || "Ce produit n’a pas pu être ajouté. Réessayez.", d.vars);
      // La pièce peut avoir été renommée ou retirée pendant la requête.
      catalogueActions.current.add(d.items, target, true);
    } catch (e) {
      const shown = shownError(e, "Ce produit n’a pas pu être ajouté. Réessayez.");
      setError(tt(shown.text, shown.vars));
    }
  }
  function aim(g: QuoteState["groups"][number], mode: CatalogueTarget["mode"]) {
    if (!onCatalogueTarget) return;
    const base = g.items[0];
    const family = g.items.find((i) => i.family)?.family;
    const target: CatalogueTarget = {
      group: g.id,
      name: base.name,
      mode,
      family,
      resolvingFamily: mode === "alternative" && !family && !!(base.variantId || base.sku),
      taken: [...g.items, ...optionsOf(s, g.id)].flatMap((l) =>
        l.variantId ? [l.variantId, l.name] : [l.name],
      ),
    };
    onCatalogueTarget(target);
    if (!base.variantId && !base.sku) return;
    const url = new URL("/app/catalog", location.origin);
    url.searchParams.set("kind", "family");
    if (base.variantId) url.searchParams.set("variante", base.variantId);
    else url.searchParams.set("sku", base.sku);
    fetch(url)
      .then((r) => r.json())
      .then((d: { family?: string; product?: CatalogueTarget["product"] }) => {
        onCatalogueTarget({
          ...target,
          family: family || d.family || undefined,
          product: d.product || undefined,
          resolvingFamily: false,
          refine: true,
        });
      })
      .catch(() => {
        if (target.resolvingFamily) onCatalogueTarget({ ...target, resolvingFamily: false, refine: true });
      });
  }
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
  function startLot(item: Line) {
    const id = crypto.randomUUID();
    const next = makeLot(s, item.id, id);
    undoable(tt("Modification appliquée."), next);
    const lot = next.groups.flatMap((g) => g.items).find((i) => i.id === id);
    if (lot) aimLot(lot);
  }
  function aimRoom(
    section?: { id: string; title: string },
    quiet = false,
  ) {
    if (!onCatalogueTarget) {
      if (quiet) setLocalRoom(section?.id);
      return false;
    }
    onCatalogueTarget({
      group: "",
      mode: "room",
      section: section?.id || "",
      name: section?.title || "",
      taken: [],
      quiet,
    });
    return true;
  }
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
  const catalogueActions = useRef({ addCard, add });
  catalogueActions.current = { addCard, add };
  useEffect(() => {
    const onAdd = (e: Event) => {
      // SAFETY: CATALOGUE_ADD n'est émis que par CatalogueBrowser, avec une CatalogueCard en détail.
      const card = (e as CustomEvent<CatalogueCard>).detail;
      catalogueActions.current.addCard(
        card,
        card.group && card.mode === "lot"
          ? { kind: "products", lot: card.group }
          : card.group && card.mode === "option"
            ? { kind: "products", extra: true, parent: card.group }
            : card.group
              ? { kind: "products", group: card.group }
              : { kind: "products", section: card.section, chooseRooms: true },
      );
    };
    window.addEventListener(CATALOGUE_ADD, onAdd);
    return () => window.removeEventListener(CATALOGUE_ADD, onAdd);
  }, []);
  function pick(target: Target) {
    setPicker(target);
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
      const shown = shownError(e, "PDF indisponible");
      setError(tt(shown.text, shown.vars));
    } finally {
      setWorking(false);
      setPdfWait("");
    }
  }
  // Ref en plus de l'état : le navigateur peut envoyer dragover avant le rendu.
  const dragRef = useRef<DragSource | null>(null);
  const showDragPreview = useDragPreview();
  function blockedDrop(target: DropTarget) {
    if (target.kind !== "group") return false;
    const source = dragRef.current;
    const group = s.groups.find((g) => g.id === target.groupId);
    if (!group || group.items[0].pendingQuote) return true;
    if (source?.kind === "group")
      return source.groupId === group.id || s.groups.some((g) => g.id === source.groupId && g.items[0].pendingQuote);
    return source?.kind === "line" && group.items.some((i) => i.id === source.lineId);
  }
  function dropProps(key: string, target: DropTarget) {
    if (locked) return {};
    return {
      onDragOver: (e: React.DragEvent) => {
        if (!dragRef.current && !catalogueDrag.current) return;
        e.preventDefault();
        e.stopPropagation();
        if (blockedDrop(target)) {
          e.dataTransfer.dropEffect = "none";
          setDropAt(null);
          return;
        }
        e.dataTransfer.dropEffect = dragRef.current ? "move" : "copy";
        if (dropAt !== key) setDropAt(key);
      },
      onDragLeave: (e: React.DragEvent) => {
        // SAFETY: relatedTarget d'un dragleave est un Node du document ou null, et contains accepte null.
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropAt(null);
      },
      onDrop: (e: React.DragEvent) => {
        const card = catalogueDrag.current;
        if (blockedDrop(target)) {
          e.preventDefault();
          e.stopPropagation();
          setDropAt(null);
          return;
        }
        if (card && !dragRef.current) {
          e.preventDefault();
          e.stopPropagation();
          catalogueDrag.current = null;
          setDropAt(null);
          if (catalogueTarget && catalogueTarget.mode !== "room")
            onCatalogueTarget?.(null);
          const optionParent = card.mode === "option"
            ? target.kind === "group" ? target.groupId : card.group
            : undefined;
          void addCard(
            card,
            optionParent
              ? { kind: "products", extra: true, parent: optionParent }
              : target.kind === "group"
              ? { kind: "products", group: target.groupId }
              : card.mode === "alternative" && card.group
                ? { kind: "products", group: card.group }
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
        if (next !== s) {
          if (target.kind === "section" && target.sectionId) unfold(target.sectionId);
          undoable(target.kind === "group" ? tt("Variante ajoutée.") : tt("Modification appliquée."), next);
        }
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
        title={tt("Glisser {name}", { name })}
        aria-hidden="true"
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", name);
          dragRef.current = source;
          // La première poignée déplace le bloc entier, les autres une seule variante.
          const preview = source.kind === "group"
            ? e.currentTarget.closest(".alternative-group")
            : e.currentTarget.parentElement;
          if (preview) showDragPreview(e, preview, name);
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
  function prepare(next?: "share" | DocumentKind, mode?: PdfPriceMode) {
    if (hasPendingQuote(s)) {
      setError(tt("Renseignez le prix des lignes en attente avant de continuer."));
      return;
    }
    setAfterPrepare({ next, mode });
    // Fiche du bureau incomplète : la fenêtre demande les seuls champs qui
    // manquent (constat 13, 15/12/2026). Un collègue, qui ne modifie pas la
    // fiche, va la voir dans « Mon bureau ».
    if (firmMissing.length) {
      if (firmFields.length) setModal("firm");
      else navigate(`/app/cabinet?retour=/app/quotes/${q.id}`);
      return;
    }
    const valid = quoteSchema.safeParse(s);
    if (!valid.success) {
      reject(quoteIssues(s, valid.error.issues));
      return;
    }
    setModal("pdf");
  }
  useEffect(() => {
    if (takePdfRequest() && !firmMissing.length) prepare();
  }, [firmMissing, prepare]);
  function editManual(line: Line) {
    const group = s.groups.find((g) => g.items.some((i) => i.id === line.id));
    const allowPending = group?.items.length === 1 && !optionsOf(s, group.id).length;
    setManual({ kind: "product", line, allowPending });
  }
  function manualChoice(parent: string, option: boolean) {
    setPicker(null);
    onCatalogueTarget?.(null);
    setManual(option ? { kind: "option", parent } : { kind: "product", variantOf: parent });
  }
  function reclassify(item: Line, parent: string, role: "option" | "variant") {
    const next = reclassifyLine(s, item.id, parent, role);
    if (next === s) {
      setError(tt("Le nombre maximal de variantes ou d’options est atteint."));
      return;
    }
    setAttach(null);
    onCatalogueTarget?.(null);
    undoable(role === "option" ? tt("Option ajoutée, hors total.") : tt("Variante ajoutée."), next);
  }
  function targetsFor(g: QuoteState["groups"][number]) {
    return s.groups.filter((x) => x !== g && x.sectionId === g.sectionId && !x.items[0].pendingQuote);
  }
  // Constat 5 : les gestes rares d'un produit, dans son menu ⋯.
  function groupActions(g: QuoteState["groups"][number]) {
    const movable = (
      <DropdownMenuItem onSelect={() => setMoving(g.id)}>
        {tt(LIBELLES.deplacer)}
      </DropdownMenuItem>
    );
    if (g.items[0].pendingQuote) return movable;
    return (
      <>
        <DropdownMenuItem
          onSelect={() =>
            onCatalogueTarget ? aim(g, "alternative") : pick({ kind: "products", group: g.id })
          }
        >
          {tt(LIBELLES.alternative)}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() =>
            onCatalogueTarget
              ? aim(g, "option")
              : pick({ kind: "products", extra: true, parent: g.id })
          }
        >
          {tt(LIBELLES.option)}
        </DropdownMenuItem>
        {!g.items[0].parts && (
          <DropdownMenuItem onSelect={() => startLot(g.items[0])}>
            {tt(LIBELLES.lot)}
          </DropdownMenuItem>
        )}
        {canAttach(s, g) && targetsFor(g).length > 0 && (
          <DropdownMenuItem onSelect={() => setAttach({ source: g.id, target: "" })}>
            {tt("Rattacher à un produit")}
          </DropdownMenuItem>
        )}
        {movable}
      </>
    );
  }

  function alternatives(g: QuoteState["groups"][number], rows: ReactNode) {
    if (g.items.length < 2) return rows;

    return (
      <VariantRadioGroup
        aria-label={tt("Variante de {name}", { name: g.items[0].name })}
        disabled={busy || locked}
        value={g.selected}
        onValueChange={(selected) =>
          change({
            ...s,
            groups: s.groups.map((x) => x.id === g.id ? { ...x, selected } : x),
          })
        }
      >
        {rows}
      </VariantRadioGroup>
    );
  }

  // Les lignes de plusieurs pièces peuvent être entrelacées dans un devis.
  const movingRoom = moving ? sections.find((room) => room.groups.some((g) => g.id === moving)) : undefined;
  const movingIndex = movingRoom?.groups.findIndex((g) => g.id === moving) ?? -1;
  const movingGroup = movingRoom?.groups[movingIndex];
  function assignRoom(groupId: string, target: { id: string; title: string }, state = s) {
    if (locked || busy || !state.groups.some((g) => g.id === groupId && g.sectionId === UNASSIGNED_ROOM)) return;
    const next = dropOnQuote(
      state,
      { kind: "group", groupId },
      { kind: "section", sectionId: target.id, title: target.title },
    );
    const last = focusedRoom?.id === UNASSIGNED_ROOM && focusedRoom.groups.length === 1;
    unfold(target.id);
    if (last) aimRoom(target, true);
    undoable(tt("Produit déplacé dans {name}.", { name: target.title }), next, undefined,
      last ? () => aimRoom(focusedRoom, true) : undefined);
  }
  function assignment(groupId: string) {
    const label = tt("Affecter à une pièce");
    return (
      <div className="product-assignment">
        <ChoiceSelect label={label} placeholder={label} value="" disabled={busy} contentClassName="assignment-menu"
          options={[
            ...sections.filter((room) => room.id !== UNASSIGNED_ROOM)
              .map(({ id, title }) => ({ value: id, label: title || tt("Produits") })),
            { value: NEW_ROOM, label: tt("Ajouter une pièce") },
          ]}
          onChange={(id) => {
            if (id === NEW_ROOM) return setNewLot({ groupId });
            const target = sections.find((room) => room.id === id);
            if (target) assignRoom(groupId, target);
          }}
        />
      </div>
    );
  }
  function move(step: -1 | 1) {
    const neighbor = movingRoom?.groups[movingIndex + step];
    if (!movingGroup || !neighbor) return;
    change({
      ...s,
      groups: s.groups.map((g) => g === movingGroup ? neighbor : g === neighbor ? movingGroup : g),
    });
  }
  const sourceGroup = attach && s.groups.find((g) => g.id === attach.source);
  const attachDialog = sourceGroup && attach && (
    <Modal title={tt("Rattacher à un produit")} onClose={() => setAttach(null)}>
      <div className="move-dialog-body">
        <strong>{sourceGroup.items[0].name}</strong>
        <label>
          {tt("Produit associé")}
          <NativeSelect value={attach.target} onChange={(e) => setAttach({ ...attach, target: e.target.value })}>
            <option value="" disabled>{tt("Choisir le produit associé")}</option>
            {targetsFor(sourceGroup).map((g) => (
              <option key={g.id} value={g.id}>
                {[g.items[0].name, g.items[0].manualRef || g.items[0].sku].filter(Boolean).join(" · ")}
              </option>
            ))}
          </NativeSelect>
        </label>
        <p className="muted">{tt("Le client choisit une seule variante.")}</p>
        <Button variant="secondary" disabled={!attach.target} onClick={() => reclassify(sourceGroup.items[0], attach.target, "variant")}>
          {tt("Transformer en variante")}
        </Button>
        <p className="muted">{tt("Le client peut ajouter cette option ou la laisser de côté.")}</p>
        <Button variant="secondary" disabled={!attach.target} onClick={() => reclassify(sourceGroup.items[0], attach.target, "option")}>
          {tt("Transformer en option")}
        </Button>
      </div>
    </Modal>
  );
  const moveDialog = movingRoom && movingGroup && (
    <Modal
      title={tt("Déplacer {name}", { name: movingGroup.items[0].name })}
      onClose={() => setMoving(null)}
    >
      <div className="move-dialog-body">
        <label>
          {tt("Pièce")}
          <NativeSelect
            value={movingRoom.id}
            onChange={(e) => {
              const target = sections.find((x) => x.id === e.target.value);
              if (!target) return;
              unfold(target.id);
              aimRoom(target, true);
              change(dropOnQuote(
                s,
                { kind: "group", groupId: movingGroup.id },
                { kind: "section", sectionId: target.id, title: target.title },
              ));
            }}
          >
            {sections.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title || tt("Produits")}
              </option>
            ))}
          </NativeSelect>
        </label>
        <div className="button-row">
          <Button variant="secondary"
            type="button"
            disabled={movingIndex === 0}
            onClick={() => move(-1)}
          >
            {tt("Monter")}
          </Button>
          <Button variant="secondary"
            type="button"
            disabled={movingIndex === movingRoom.groups.length - 1}
            onClick={() => move(1)}
          >
            {tt("Descendre")}
          </Button>
        </div>
        {movingGroup.items.length > 1 && (
          <label className="check">
            <Checkbox
              checked={!movingGroup.syncQty}
              onCheckedChange={(checked) =>
                change({
                  ...s,
                  groups: s.groups.map((x) =>
                    x.id === movingGroup.id
                      ? {
                          ...x,
                          syncQty: checked !== true,
                          items: checked === true
                            ? x.items
                            : x.items.map((i) => ({ ...i, qty: x.items[0].qty })),
                        }
                      : x,
                  ),
                })
              }
            />
            {tt("Utiliser des quantités différentes")}
          </label>
        )}
      </div>
    </Modal>
  );
  const starting = !locked && q.status === "draft" && !s.groups.length && !services(s).length;
  const emptyDraft = starting && !sections.length;
  function manualTrigger(kind: "product" | "service") {
    const waiting = waitingManual && manual?.kind === kind && !manual.line && !("variantOf" in manual);
    const props = {
      id: `add-manual-${kind}`,
      onFocus: ManualLineDialog.preload,
      onPointerEnter: ManualLineDialog.preload,
      "aria-busy": waiting || undefined,
      onClick: () => setManual({ kind }),
    };
    const label = (
      <>
        <span>{kind === "service" ? tt("Ajouter une prestation") : tt("Ajouter un produit hors catalogue")}</span>
        {waiting && <span aria-hidden="true">{tt("Chargement…")}</span>}
      </>
    );
    return kind === "product" && !emptyDraft
      ? <button type="button" className="manual-add add-action" {...props}>{label}</button>
      : <Button type="button" variant="secondary" className="manual-add" {...props}>{label}</Button>;
  }
  const addProducts = () => {
    if (!aimRoom(focusedRoom)) pick({ kind: "products", section: focusedRoom?.id });
  };
  const productsSection = (
    <s-section>
      {/* Les largeurs réservées en CSS doivent rester les mêmes entre l'appui et le clic. */}
      <div className="section-toolbar" data-no-steady="">
        {hasRooms ? (
          <div className="product-section-title">
            <h2 ref={productsTitle} tabIndex={-1}>{tt("Produits")}</h2>
            {!showPictures && !isolated && collapsibleRooms.length > 1 && (
              <Button type="button" className="rooms-fold" variant="ghost" size="sm"
                aria-expanded={expanded}
                aria-controls={collapsibleRooms.map(({ id }) => `lot-lignes-${id}`).join(" ")}
                data-measure={expanded ? tt("Tout déplier") : tt("Tout replier")}
                onClick={() => setFolded(expanded ? new Set(collapsibleRooms.map((r) => r.id)) : new Set())}>
                <span>{expanded ? tt("Tout replier") : tt("Tout déplier")}</span>
              </Button>
            )}
          </div>
        ) : <span className="muted">{tt("Prix unitaires HTVA")}</span>}
        {!locked && <div className={emptyDraft ? "draft-actions" : hasRooms ? "quote-add-actions" : undefined}>
          <Button variant="secondary" onClick={() => setNewLot(true)}>{tt("Ajouter une pièce")}</Button>
          {emptyDraft && (
            <>
              {manualTrigger("service")}
              {manualTrigger("product")}
            </>
          )}
          {!starting && (
            <Button variant={hasRooms ? "default" : "secondary"} disabled={!interactive} onClick={addProducts}>
              {tt("Ajouter des produits")}
            </Button>
          )}
        </div>}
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
          <span>{tt("Déposez un produit ici")}</span>
        </div>
      )}
      {sections.map((section, sectionIndex) => (
        <div
          className={`quote-lot${dropAt === `s:${section.id}` ? " drop-over" : ""}${
            sections.length > 1 && focusedRoom?.id === section.id
              ? " is-target"
              : ""
          }`}
          hidden={!!isolated && isolated.id !== section.id}
          id={`lot-${section.id}`}
          key={section.id}
          {...dropProps(`s:${section.id}`, {
            kind: "section",
            sectionId: section.id,
            title: section.title,
          })}
        >
          <div className={showPictures ? "lot-heading" : "lot-heading room-heading"}
            role="group" aria-label={section.title || tt("Produits")} tabIndex={-1}>
            {section.id === UNASSIGNED_ROOM ? <strong>{tt("À répartir")}</strong> : <TitreChamp
              disabled={locked}
              className="text-base leading-snug md:text-base"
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
            />}
            {sections.length > 1 && !locked && (
              <span className="room-move">
                <TooltipButton
                  disabled={sectionIndex === 0}
                  aria-label={tt("Monter la pièce {title}", { title: section.title })}
                  hint={tt("Monter la pièce")}
                  onClick={(event) => shiftRoom(sectionIndex, -1, event.detail > 0)}
                >
                  ↑
                </TooltipButton>
                <TooltipButton
                  disabled={sectionIndex === sections.length - 1}
                  aria-label={tt("Descendre la pièce {title}", { title: section.title })}
                  hint={tt("Descendre la pièce")}
                  onClick={(event) => shiftRoom(sectionIndex, 1, event.detail > 0)}
                >
                  ↓
                </TooltipButton>
              </span>
            )}
            {section.groups.length === 0 && !locked && (
              <Button variant="link"
                type="button"
                onClick={() =>
                  undoable(tt("Modification appliquée."), {
                    ...s,
                    rooms: s.rooms?.filter((r) => r.id !== section.id),
                  })
                }
              >
                {tt("Retirer la pièce")}
              </Button>
            )}
            {section.groups.length > 0 && (
              <span className="room-subtotal">
                {tx("{v1} HTVA", { v1: money(
                  section.groups.reduce(
                    (n, g) =>
                      n + lineTotal(chosen(g)),
                    0,
                  ),
                ) })}
              </span>
            )}
            {!showPictures && section.groups.length > 0 && (
              <Button variant="ghost"
                type="button"
                className="room-fold"
                data-room-toggle=""
                aria-expanded={!folded.has(section.id)}
                aria-controls={`lot-lignes-${section.id}`}
                aria-label={folded.has(section.id)
                  ? tt("Déplier la pièce {title}", { title: section.title })
                  : tt("Replier la pièce {title}", { title: section.title })}
                onClick={(event) => toggleRoom(section.id, event.detail > 0)}
              >
                {folded.has(section.id) ? tt("Déplier") : tt("Replier")}
                {folded.has(section.id) ? <ChevronDown aria-hidden="true" /> : <ChevronUp aria-hidden="true" />}
              </Button>
            )}
          </div>
          {showPictures && section.groups.length > 0 && (
            <ProductGallery groups={section.groups} state={s} onEdit={editProduct}
              onManual={busy || locked ? undefined : editManual}
              onQty={(id, qty) => patch(id, { qty })} onMove={setMoving}
              assignment={section.id === UNASSIGNED_ROOM ? assignment : undefined} />
          )}
          {!showPictures && section.groups.length > 0 && (
          <fieldset className="unframed" disabled={locked} id={`lot-lignes-${section.id}`} hidden={folded.has(section.id)}>
          <div className="line-head" aria-hidden="true">
            <span>{tt("Produit")}</span>
            <span>{tt("Qté")}</span>
            <span>{admin ? tt(LIBELLES.prix) : tt("Prix public HTVA")}</span>
            <span>{tt(LIBELLES.remise)}</span>
            <span>{tt(LIBELLES.total)}</span>
          </div>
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
              {alternatives(g, g.items.map((i, n) => (
                <div
                  className={dragging?.kind === "line" && dragging.lineId === i.id ? "drag-row is-dragging" : "drag-row"}
                  key={i.id} id={`edit-product-${i.id}`} tabIndex={-1}
                >
                  {dragHandle(
                    n
                      ? { kind: "line", lineId: i.id }
                      : { kind: "group", groupId: g.id },
                    i.name,
                  )}
                  {i.parts ? (
                    <LotRow
                      disabled={busy || locked}
                      line={i}
                      actions={n ? undefined : groupActions(g)}
                      error={lineErrors[i.id]}
                      base={n ? g.items[0] : undefined}
                      selected={g.items.length > 1 && g.selected === i.id}
                      hasAlternatives={g.items.length > 1}
                      onChange={(p) => patch(i.id, p)}
                      onRemove={() => remove(i.id, i.name)}
                      onPartQty={(id, qty) => change(setQuantity(s, id, qty))}
                      onRemovePart={(id) =>
                        remove(id, i.parts?.find((p) => p.id === id)?.name ?? i.name)
                      }
                      onAddPart={() => aimLot(i)}
                      onPartInfo={(p) => setInfoLine(p)}
                      adding={
                        catalogueTarget?.mode === "lot" &&
                        catalogueTarget.group === i.id
                      }
                    />
                  ) : (
                    <ProductRow
                      disabled={busy || locked}
                      priceLocked={!admin}
                      line={i}
                      actions={n ? (
                        <DropdownMenuItem onSelect={() => reclassify(i, g.id, "option")}>
                          {tt("Transformer en option")}
                        </DropdownMenuItem>
                      ) : groupActions(g)}
                      error={lineErrors[i.id]}
                      base={n ? g.items[0] : undefined}
                      selected={g.items.length > 1 && g.selected === i.id}
                      hasAlternatives={g.items.length > 1}
                      onChange={(p) => patch(i.id, p)}
                      onRemove={() => remove(i.id, i.name)}
                      onInfo={() => setInfoLine(i)}
                      onEdit={() => editManual(i)}
                      lead={leadTimes.labels[i.variantId || i.sku] ?? null}
                    />
                  )}
                </div>
              )))}
              {optionsOf(s, g.id).map((e) => (
                <div className="drag-row" key={e.id}>
                  <ProductRow
                    disabled={busy || locked}
                    priceLocked={!admin}
                    line={e}
                    actions={e.chargePercent == null && !e.deliveryFee && !e.parts && (
                      <DropdownMenuItem onSelect={() => reclassify(e, g.id, "variant")}>
                        {tt("Transformer en variante")}
                      </DropdownMenuItem>
                    )}
                    error={lineErrors[e.id]}
                    selected={e.selected}
                    option={{
                      of: g.items[0].name,
                      onToggle: (selected) => patch(e.id, { selected }),
                    }}
                    onChange={(p) => patch(e.id, p)}
                    onRemove={() => remove(e.id, e.name)}
                    onInfo={() => setInfoLine(e)}
                    onEdit={() => setManual({ kind: "option", parent: g.id, line: e })}
                    lead={leadTimes.labels[e.variantId || e.sku] ?? null}
                  />
                </div>
              ))}
              {!locked && section.id === UNASSIGNED_ROOM && assignment(g.id)}
              {catalogueTarget?.group === g.id && (
                <div className="group-footer">
                  <p className="alternative-hint" role="status">
                    {catalogueTarget.mode === "option"
                      ? tt("Choisissez l’option dans le catalogue")
                      : tt("Choisissez la variante dans le catalogue")}
                    {(catalogueTarget.mode === "option" || catalogueTarget.mode === "alternative") && (
                      <Button variant="link"
                        type="button"
                        onClick={() => manualChoice(g.id, catalogueTarget.mode === "option")}
                      >
                        {catalogueTarget.mode === "option" ? tt("Saisir une option libre") : tt("Saisir une variante libre")}
                      </Button>
                    )}
                    <Button variant="link"
                      type="button"
                      onClick={() => onCatalogueTarget?.(null)}
                    >
                      {tt("Annuler")}
                    </Button>
                  </p>
                </div>
              )}
            </div>
          ))}
          </fieldset>
          )}
          {!locked && (showPictures || !section.groups.length || !folded.has(section.id)) && <div className="lot-footer">
            <button
              className="add-action"
              disabled={!interactive}
              onClick={() =>
                aimRoom(section) ||
                pick({ kind: "products", section: section.id })
              }
            >
              {tt("Ajouter un produit")}
            </button>
          </div>}
        </div>
      ))}
      {!emptyDraft && !locked && manualTrigger("product")}
      {moveDialog}
      {attachDialog}
    </s-section>
  );
  const optionsSection = (
    <s-section heading={tt("Prestations")}>
      <div className="section-toolbar" data-no-steady="">
        <p className="muted">
          {tt("Frais du projet, comme les déplacements ou la coordination du chantier.")}
        </p>
        {!locked && <div>{manualTrigger("service")}</div>}
      </div>
      {services(s).map((e) => (
        <div
          className={`optional-row ${e.selected ? "" : "not-included"}`}
          key={e.id}
        >
          <div className="card-title">
            <label className="check">
              <Checkbox
                aria-label={tt("Inclure {name}", { name: e.name })}
                checked={e.selected}
                onCheckedChange={(checked) =>
                  change({
                    ...s,
                    extras: s.extras.map((x) =>
                      x.id === e.id ? { ...x, selected: checked === true } : x,
                    ),
                  })
                }
              />
              <strong>{e.name}</strong>
            </label>
            <span>{e.selected ? tt("Incluse") : tt("Non comprise")}</span>
            {!locked && !e.variantId && (
              <Button variant="secondary" size="sm" type="button"
                aria-label={tt("Modifier la prestation {name}", { name: e.name })}
                onClick={() => setManual({ kind: "service", line: e })}>
                {tt("Modifier")}
              </Button>
            )}
            <button
              className="icon-button"
              aria-label={tt("Retirer {name}", { name: e.name })}
              onClick={() => remove(e.id, e.name)}
            >
              ×
            </button>
          </div>
          <div className="option-fields">
            {!e.variantId && (
              <label>
                {tt("Mode de calcul")}
                <NativeSelect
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
                </NativeSelect>
              </label>
            )}
            {e.chargePercent === null ? (
              <>
                {e.areaPricing && e.qty === 1 ? (
                  <LineSurface area={e.areaPricing} name={e.name}
                    onEdit={() => setManual({ kind: "service", line: e })} />
                ) : (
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
                )}
                {e.variantId ? (
                  <label>
                    {tt("Prix HTVA")}
                    <DecimalField
                      price
                      aria-label={tt("Prix {name}", { name: e.name })}
                      value={e.price / 100}
                      onValue={(next) =>
                        patch(e.id, {
                          price: Math.round(next * 100),
                          priceConfirmed: true,
                        })
                      }
                    />
                  </label>
                ) : (
                  <ManualUnitPrices line={e} onChange={(fields) => patch(e.id, fields)} />
                )}
              </>
            ) : (
              <label>
                {tt("Pourcentage")}
                <DecimalField
                  value={e.chargePercent}
                  onValue={(next) =>
                    patch(e.id, {
                      chargePercent: next,
                    })
                  }
                />
              </label>
            )}
            {e.chargePercent === null && (
              <label>
                {tt("Remise %")}
                <DecimalField
                  aria-label={tt("Remise {name}", { name: e.name })}
                  value={e.discount}
                  onValue={(next) =>
                    patch(e.id, { discount: next })
                  }
                />
              </label>
            )}
            <strong>{tx("{v1} HTVA", { v1: money(lineTotal(e)) })}</strong>
          </div>
          <Disclosure title={tt("Description")}>
            {e.variantId ? (
              <p className="preline">
                {e.detail || tt("Aucune description dans Shopify.")}
              </p>
            ) : (
              <label>
                {tt("Description")}
                <Textarea
                  value={e.detail}
                  maxLength={4000}
                  onChange={(ev) => patch(e.id, { detail: ev.target.value })}
                />
              </label>
            )}
          </Disclosure>
        </div>
      ))}
    </s-section>
  );
  const summarySection = (
    <s-section heading={tt("Récapitulatif")}>
      <QuoteSummary state={s} />
      {delivery && (
        <p className="lot-delivery">
          {tx("Livraison estimée : {gras}{v1}{v2}", { gras: <strong>{deliveryText(lang, delivery)}</strong>, v1: delivery.kind === "dates" && delivery.anyEstimated && tt(" (estimation)"), v2: delivery.kind === "dates" && delivery.missing > 0 &&
            (delivery.missing > 1 ? tt(" · {missing} produits sans délai connu", { missing: delivery.missing }) : tt(" · {missing} produit sans délai connu", { missing: delivery.missing })) })}
        </p>
      )}
      <Financier state={s} compact={hasRooms} />
    </s-section>
  );
  const shopifySection = admin && (
    <s-section heading={tt("Shopify")}>
      {q.conversion?.status === "uncertain" && (
        <p role="alert" className="error">
          {q.conversion.error ||
            tt("À vérifier d’abord.")}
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
          {tt("Client décidé ? Créez la commande provisoire.")}
        </p>
      )}
      {conversionPending(q.conversion) ? (
        <Button variant="secondary" disabled={busy} onClick={() => send("reconcile")}>
          {tt("Vérifier dans Shopify")}
        </Button>
      ) : (
        !q.conversion?.draftId && (
          <Button variant="secondary"
            disabled={demo || busy || dirty || !ready || locked}
            onClick={() => setModal("convert")}
          >
            {tt("Créer la commande provisoire")}
          </Button>
        )
      )}
      {demo && (
        <small className="muted">
          {tt("Boutique non connectée.")}
        </small>
      )}
    </s-section>
  );
  const active = q.status !== "deleted" && q.status !== "archived";
  const clientName =
    [s.firstName, s.lastName].flatMap((x) => x.trim() || []).join(" ") ||
    s.client.trim() ||
    tt("Votre client");
  // La copie locale et l'annulation restent accessibles si le réseau
  // coupe avant le chargement de la fenêtre.
  let leaveDialog: ReactNode = null;
  if (leave.state === "blocked" && dirty) {
    const title = failed ? tt("Modifications non enregistrées") : tt("Enregistrement…");
    // Garder « Continuer » au même endroit si l’enregistrement échoue.
    const actions = (
      <footer className="modal-actions">
        <Button variant="secondary" onClick={leave.reset}>{tt("Continuer le devis")}</Button>
      </footer>
    );
    const messages = (
      <>
        <p role="status">
          {failed ? error : tt("Le devis se fermera après l’enregistrement.")}
        </p>
        {failed && draft.storageError && (
          <p role="alert">{tt("Impossible de garder une copie sur cet appareil.")}</p>
        )}
      </>
    );
    const alternatives = failed && (
      <div className="grid gap-2">
        {!draft.storageError && (
          <Button onClick={() => {
            if (draft.keep()) leave.proceed();
          }}>
            {tt("Garder une copie et quitter")}
          </Button>
        )}
        <Button variant="destructive" onClick={discard}>{tt("Abandonner les modifications")}</Button>
      </div>
    );
    leaveDialog = (
      <Modal title={title} stable="sm" onClose={leave.reset} footer={actions}
        fallback={<><h2>{title}</h2>{messages}{actions}{alternatives}</>}>
        {messages}
        {alternatives}
      </Modal>
    );
  }

  // « Partager » : la version figée part ; un brouillon modifié se fige d'abord.
  const openShare = () => {
    if (ready && !dirty && !hasPendingQuote(s)) {
      setModal("share");
      return;
    }
    prepare("share");
  };
  const clientDocument = {
    state: { ...s, leadText: clientLeadText(delivery, s.language) },
    number: q.number || String(q.id),
    version: ready && !dirty ? current?.publishedNumber ?? nextNumber : nextNumber,
    issuedAt: ready && !dirty ? current?.pdfGeneratedAt : undefined,
    demo,
    seller: previewSeller?.seller,
    logoSrc: previewSeller?.logoSrc ?? undefined,
  };
  // Dossier complet : préparé côté serveur, le bouton dit qu'il travaille.
  async function exportZip() {
    setZipBusy(true);
    setError("");
    try {
      const r = await fetch(`/app/quotes/${q.id}/export`, { method: "POST" });
      if (!r.ok) throw Error();
      const name =
        /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ??
        `${q.number}-export.zip`;
      const url = URL.createObjectURL(await r.blob()),
        a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Panne réseau comprise : jamais le texte anglais du navigateur.
      setError(tt("Le dossier n’a pas pu être préparé. Réessayez."));
    } finally {
      setZipBusy(false);
    }
  }
  const completeEssentials = () => {
    setModal(null);
    setConditions(missingEssentials(s)[0] === "les modalités de paiement" ? "payment" : "delivery");
  };
  return (
    <FranchiseContext.Provider value={s.vatFranchise}>
    <main className="workspace quote-editor">
      <Breadcrumb
        items={[
          { label: tt("Devis"), to: "/app/devis" },
          // Le nom du projet s'affiche en entier juste dessous, en titre :
          // le fil d'Ariane garde le numéro, qu'il ne coupe plus (10/12/2026).
          { label: q.number ?? s.project },
        ]}
      />
      <header className="quote-header">
        <div>
          <h1 className="quote-title">
            <TitreChamp
              className="text-xl leading-tight tracking-tight md:text-2xl"
              aria-label={tt("Nom du projet")}
              value={s.project}
              maxLength={150}
              disabled={busy || locked}
              onChange={(v) => field("project", v)}
            />
          </h1>
          <div className="status-line">
            <StatusBadge tone={ready && !dirty ? "success" : "info"}>
              <span key={statusLabel} className={statusChanged ? "etat-change" : undefined}>
                {statusLabel}
              </span>
            </StatusBadge>
            <SyncLine confirmedAt={draft.lastSync} pending={dirty} failed={failed} />
            <ShareStatus share={share} />
          </div>
        </div>
        <div className="header-actions" data-no-steady="">
          {q.status === "draft" && !legacy && (
            <Button
              type="button"
              disabled={!interactive || busy}
              aria-busy={preparing || undefined}
              onClick={starting ? addProducts : openShare}
            >
              {starting ? tt("Ajouter des produits") : tt("Partager")}
            </Button>
          )}
          {!legacy && active && !starting && (
            <Button type="button" variant="secondary"
              disabled={!interactive || busy} onClick={() => openDocuments("commercial")}>
              {tt("Options PDF")}
            </Button>
          )}
          <RowMenu
            label={tt("Projet")}
            summary={zipBusy ? tt("Préparation…") : tt("Projet")}
            onCloseAutoFocus={(event) => {
              // Attendre la fermeture du menu pour qu’il ne reprenne pas le focus au filtre.
              if (!galleryRequested.current) return;
              galleryRequested.current = false;
              event.preventDefault();
              switchView(true);
            }}
          >
            {!legacy && !starting && (
              <DropdownMenuItem disabled={busy} onSelect={() => setModal("client-preview")}>
                <Eye size={16} aria-hidden="true" />
                {tt("Aperçu client")}
              </DropdownMenuItem>
            )}
            {!locked && !showPictures && s.groups.length > 0 && (
              <DropdownMenuItem onSelect={() => { galleryRequested.current = true; }}>
                <LayoutGrid size={16} aria-hidden="true" />
                {tt("Galerie de produits")}
              </DropdownMenuItem>
            )}
            {starting && (
              <>
                <DropdownMenuItem disabled={busy} onSelect={openShare}>{tt("Partager")}</DropdownMenuItem>
                <DropdownMenuItem disabled={busy} onSelect={() => openDocuments("inspiration")}>
                  {tt("Options PDF")}
                </DropdownMenuItem>
              </>
            )}
            {!legacy && q.status !== "deleted" && (
              <DropdownMenuItem onSelect={() => navigate(`/app/quotes/${q.id}/journal`)}>
                {tt("Journal du projet")}
              </DropdownMenuItem>
            )}
            {active && (
              <>
                <DropdownMenuItem onSelect={() => navigate(`/app/quotes/${q.id}/moodboard`)}>
                  {tt("Mood board")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => navigate(`/app/quotes/${q.id}/carnet`)}>
                  {tt("Carnet")}
                </DropdownMenuItem>
              </>
            )}
            {q.revisions.some((r) => r.publishedNumber) && (
              <DropdownMenuItem onSelect={() => setModal("versions")}>{tt("Versions")}</DropdownMenuItem>
            )}
            <DropdownMenuLabel>{tt("Exporter")}</DropdownMenuLabel>
            {lastReady && (
              <DropdownMenuItem disabled={busy} onSelect={() => download(lastReady.version)}>
                {tt("PDF de la R{n}", { n: lastReady.publishedNumber ?? 1 })}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem asChild>
              <a href={`/app/quotes/${q.id}/bordereau?version=chantier`} download>
                {tt("Bordereau chantier (CSV)")}
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href={`/app/quotes/${q.id}/bordereau?version=interne`} download>
                {tt("Bordereau interne (CSV)")}
              </a>
            </DropdownMenuItem>
            {q.revisions.some((r) => r.publishedNumber) && (
              <DropdownMenuItem disabled={zipBusy} aria-busy={zipBusy || undefined} onSelect={exportZip}>
                {zipBusy ? tt("Préparation…") : tt("Dossier complet (ZIP)")}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            {!locked && (
              <DropdownMenuItem
                onSelect={() => {
                  checker.refresh();
                  setModal("check");
                }}
              >
                {tt("Vérifier le devis")}
              </DropdownMenuItem>
            )}
            {ready && !locked && (
              <DropdownMenuItem disabled={busy || dirty} onSelect={() => setModal("refresh")}>
                {tt("Figer une nouvelle version")}
              </DropdownMenuItem>
            )}
            {canQuote && (
              <DropdownMenuItem disabled={busy || dirty} onSelect={() => send("duplicate")}>
                {legacy ? tt("Créer une copie B2B") : tt("Dupliquer le devis")}
              </DropdownMenuItem>
            )}
            {SHOWROOM_ENABLED && canQuote && active && (
              <DropdownMenuItem asChild>
                <Link to={`/app/showroom?devis=${q.id}`}>
                  {tt("Visite au showroom")}
                </Link>
              </DropdownMenuItem>
            )}
            {admin && !demo && !locked && (
              <DropdownMenuItem disabled={busy || dirty} onSelect={() => send("photos")}>
                {tt("Compléter les photos Shopify")}
              </DropdownMenuItem>
            )}
            {active ? (
              <DropdownMenuItem disabled={busy || dirty} onSelect={() => setModal("archive")}>
                {tt("Archiver")}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem disabled={busy} onSelect={() => send("unarchive")}>
                {tt("Restaurer le devis")}
              </DropdownMenuItem>
            )}
          </RowMenu>
        </div>
      </header>
      {(error || result?.error) && (
        <p role="alert" className="error">
          {error || (result?.error && tt(result.error, result.vars))}
        </p>
      )}
      {result?.ok && !result.undo && !result.firm && !dirty && (
        <p role="status" className="success">
          {tt(result.ok, result.vars)}
        </p>
      )}
      {pdfWait && (
        <p role="status" className="notice">
          {tt(pdfWait)}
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
            {tt("Le client a accepté la R{n}, sans vos modifications", { n: decision.publishedNumber ?? 1 })}
          </strong>
          <p>
            {tt("Vos changements après l’envoi ne lui sont pas parvenus. Commande et facture suivent la R{n}. Pour les proposer, rouvrez le devis.", { n: decision.publishedNumber ?? 1 })}
          </p>
        </div>
      )}
      {(decision || orders || issues.length > 0 || (q.status === "draft" && feedbacks.length > 0)) && (
        <Suspense fallback={<p role="status">{tt("Chargement…")}</p>}>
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
              state={s}
              disabled={busy || locked}
              onApply={applyFeedback}
            />
          )}
        </Suspense>
      )}
      {olderLink && share && (
        <div className="notice offer-drift" role="status">
          <strong>
            {tt("Le client a encore le lien de la R{n}", { n: share.publishedNumber ?? 1 })}
          </strong>
          <p>
            {tt("Il peut encore l’accepter sans vos modifications. Le lien se fermera dès que vous figerez une nouvelle version.")}
          </p>
          <Button variant="secondary" type="button" disabled={busy || dirty} onClick={() => setModal("unshare")}>
            {tt("Retirer le lien")}
          </Button>
        </div>
      )}
      {demo && (
        <div className="demo-ribbon">
          {tt("Démonstration · catalogue fictif")}
        </div>
      )}
      {draft.recovery && (
        <div className="notice">
          {tt("Saisie non enregistrée trouvée.")}
          <Button variant="secondary" onClick={draft.restore}>{tt("Restaurer la saisie")}</Button>
          <Button variant="secondary" onClick={draft.ignore}>{tt("Ignorer la saisie")}</Button>
        </div>
      )}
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
          {tt("Pas de copie de secours sur cet appareil (stockage plein ou navigation privée). L’enregistrement en ligne continue.")}
        </p>
      )}
      {!active && (
        <div className="notice">
          {tt("Archivé, en lecture seule.")}{" "}
          <Button variant="link" type="button" disabled={busy} onClick={() => send("unarchive")}>
            {tt("Restaurer le devis")}
          </Button>
          {q.lostReason && (
            <p className="loss-notice">
              {tt("Devis perdu : {reason}", { reason: tt(lossLabel(q.lostReason)) })}
              {q.lostNote ? ` (« ${q.lostNote} »)` : ""}
            </p>
          )}
        </div>
      )}
      {legacy && (
        <div className="notice">
          {tt("Ancien devis, en lecture seule. Copiez-le pour le modifier.")}
        </div>
      )}
      {!legacy && s.taxPolicy !== "BE21" && !locked && (
        <div className="notice">
          {tt("Ce devis utilise l’ancien réglage fiscal.")}{" "}
          <Button variant="secondary"
            onClick={() => {
              try {
                setPolicy(applyMikadoPolicy(s));
                setModal("policy");
              } catch (e) {
                const shown = shownError(e, "Le réglage fiscal n’a pas pu être mis à jour.");
                setError(tt(shown.text, shown.vars));
              }
            }}
          >
            {tt("Vérifier les prix à 21 %")}
          </Button>
        </div>
      )}
      {auto && failed && (
        <div className="save-strip">
          <span>{tt("Modifications non enregistrées")}</span>
          <div>
            <Button variant="secondary" disabled={busy} onClick={discard}>
              {tt("Abandonner")}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={retrySave}>
              {tt("Enregistrer")}
            </Button>
          </div>
        </div>
      )}
      <div className="editor-grid">
        <div className="editor-main">
          {active && (hasRooms || !admin) && (
            <div className="project-room-header">
              {hasRooms && <h2>{tt("Pièces du projet")}</h2>}
              {!admin && <Link className="project-inspiration" to={`/app/inspirations?projet=${q.id}`}>
                <Images size={16} aria-hidden="true" />
                {tt("Inspirations")}
              </Link>}
            </div>
          )}
          {hasRooms && (
            <nav id="project-rooms" className="room-gallery" aria-label={tt("Pièces du projet")}>
              {sections.map((section) => {
                const cover = s.rooms?.find((r) => r.id === section.id)?.cover;
                return (
                  <RoomEntry key={section.id} title={section.title} quoteId={q.id}
                    editable={!locked && section.id !== UNASSIGNED_ROOM} disabled={busy} custom={!!cover}
                    onChange={(photo) => undoable(tt("Modification appliquée."),
                      (current) => setRoomCover(current, section.id, photo))}>
                    <button type="button" className={`room-tile${dropAt === `s:${section.id}` ? " drop-over" : ""}`}
                      aria-controls={`lot-${section.id}`}
                      aria-pressed={locked ? undefined : focusedRoom?.id === section.id}
                      disabled={busy}
                      onClick={(event) => focusRoom(section, false, event.detail === 0 ? event.currentTarget : undefined)}
                      {...dropProps(`s:${section.id}`, {
                        kind: "section", sectionId: section.id, title: section.title,
                      })}>
                      <RoomCover section={section} quoteId={q.id} cover={cover} />
                      <strong>{section.title || tt("Produits")}</strong>
                      <span>
                        {section.groups.length === 0 ? tt("Pièce vide") : <>
                          <span className="room-count" title={tt("Produits")}>
                            <Package size={14} aria-hidden="true" />
                            <span className="sr-only">{tt("Produits")} </span>{section.groups.length}
                          </span>
                          <b>{tx("{v1} HTVA", { v1: money(section.groups.reduce((n, g) => n + lineTotal(chosen(g)), 0)) })}</b>
                        </>}
                      </span>
                    </button>
                  </RoomEntry>
                );
              })}
            </nav>
          )}
          {hasRooms && (
            <nav ref={summary} className="devis-sommaire" aria-label={tt("Sommaire des pièces")}>
              {!locked && sections.length > 1 && (
                <RoomFilter rooms={sections} current={isolated || undefined}
                  onChoose={(room) => room ? focusRoom(room, true) : showProject()} />
              )}
              {showPictures && (
                <Button ref={backToList} type="button" variant="ghost" className="product-view-list" onClick={() => switchView(false)}>
                  <List size={16} aria-hidden="true" />{tt("Retour à la liste")}
                </Button>
              )}
              <a className="devis-sommaire-total" href="#recapitulatif">
                <span>{tt("Total HTVA")}</span>
                <strong>{money(fiscal.net)}</strong>
                <ChevronDown size={16} aria-hidden="true" />
              </a>
            </nav>
          )}
          <fieldset disabled={busy} className="unframed">
            {productsSection}
            {!emptyDraft && (locked ? <fieldset disabled className="unframed">{optionsSection}</fieldset> : optionsSection)}
          </fieldset>
          <section className="coords-band">
            <h2>{tt("Client et conditions")}</h2>
            <p>
              {[
                s.client || tt("Client à compléter"),
                [s.shipping.address1, [s.shipping.zip, s.shipping.city].filter(Boolean).join(" ")]
                  .filter(Boolean)
                  .join(", "),
              ].filter(Boolean).join(" · ")}
            </p>
            <Button type="button" variant="secondary" aria-haspopup="dialog"
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                setConditions("overview");
              }}>
              {!locked && <Pencil aria-hidden="true" />}
              {locked ? tt("Voir") : tt("Modifier")}
              <span className="sr-only"> · {tt("Client et conditions")}</span>
            </Button>
          </section>
          {/* L'architecte peut aussi commander lui-même, sans signature du
              client (Cyril, 03/12/2026). */}
          {q.status === "draft" && ready && !dirty && directOrder && (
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
              leadText={clientLeadText(delivery, lang)}
            />
          )}
          <div className="recap" id="recapitulatif">
            {!emptyDraft && summarySection}
            {shopifySection}
          </div>
        </div>
      </div>
      {conditions && (
        <ClientConditionsDialog
          state={s}
          delivery={delivery}
          admin={admin}
          disabled={busy || locked}
          initialFocus={conditions}
          onChange={change}
          onEdit={() => {
            setCustomer(null);
            setModal("client");
          }}
          onSearch={() => pick({ kind: "customers" })}
          onClose={() => setConditions(null)}
          status={!locked && (
            <small className={failed ? "sync-line is-failed" : "sync-line"} role="status">
              {failed ? tt("Non enregistré") : dirty ? tt("Enregistrement…") : tt("Enregistré")}
            </small>
          )}
        />
      )}
      {picker && (
        <ProductPicker
          kind={picker.kind}
          choice={picker.group || picker.parent ? {
            option: !!picker.parent,
            onManual: () => manualChoice(picker.parent || picker.group!, !!picker.parent),
          } : undefined}
          onClose={() => setPicker(null)}
          onSelect={(choice) =>
            choice.kind === "customer" ? pickCustomer(choice.customer) : add(choice.lines, picker)
          }
        />
      )}
      {infoLine && (
        <ProductInfo
          quoteId={admin ? undefined : q.id}
          line={infoLine}
          admin={admin}
          onClose={() => setInfoLine(null)}
        />
      )}
      {modal === "client" && (
        <CustomerDialog
          state={s}
          customer={customer}
          admin={admin}
          locked={locked}
          onClose={() => {
            setPdfAfterClient(false);
            setModal(null);
          }}
          onSearch={() => {
            setModal(null);
            pick({ kind: "customers" });
          }}
          onSave={(next) => {
            change(next);
            setModal(pdfAfterClient ? "pdf" : null);
            setPdfAfterClient(false);
          }}
        />
      )}
      {manual && (
        <ManualLineDialog
          entry={manual}
          priceMode={s.vatFranchise ? "htva" : defaultPdfPriceMode(s)}
          rooms={sections}
          roomId={focusedRoom?.id}
          onWaiting={setWaitingManual}
          onClose={closeManual}
          photoFits={(fields) => {
            // Le formulaire encodé est limité à 1 Mo, y compris les caractères
            // échappés du JPEG. Garder de la place pour les identifiants générés.
            const length = (item: QuoteState | typeof fields) => new URLSearchParams({ state: JSON.stringify(item) }).toString().length;
            const previous = manual.line;
            const extra = previous ? length({ ...previous, ...fields }) - length(previous) : length(fields) + 1500;

            return extra <= 0 || length(s) + extra < 998_000;
          }}
          onSave={(fields, include, room) => {
            if (manual.line) {
              patch(manual.line.id, manual.kind === "service" ? { ...fields, selected: include } : fields);
            } else {
              const line = quoteLineSchema.parse({ id: crypto.randomUUID(), qty: 1, discount: 0, ...fields });

              if (manual.kind === "service") field("extras", [...s.extras, { ...line, selected: include }]);
              else if (manual.kind === "option") add([line], { kind: "products", extra: true, parent: manual.parent });
              else if (manual.variantOf) add([line], { kind: "products", group: manual.variantOf });
              else {
                setPictures(false);
                add([line], { kind: "products", rooms: room ? [room] : [] });
              }
            }
            setManual(null);
          }}
        />
      )}
      {newLot && (
        <Modal title={tt("Ajouter une pièce")} onClose={() => setNewLot(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget),
                title = String(data.get("title")).trim(),
                id = crypto.randomUUID();
              setNewLot(false);
              const next = addRoom(s, title, id);
              if (typeof newLot === "object") {
                assignRoom(newLot.groupId, { id, title }, next);
                return;
              }
              undoable(tt("Modification appliquée."), next);
              // Le catalogue ajoute désormais dans cette pièce (Cyril, 06/12/2026) :
              // sans cela, « + » visait la dernière pièce affichée.
              aimRoom({ id, title }, true);
              requestAnimationFrame(() =>
                document
                  .getElementById(`lot-${id}`)
                  ?.scrollIntoView({ behavior: "smooth", block: "center" }),
              );
            }}
          >
            <p className="muted">
              {tt("Salon, cuisine, chambre…")}
            </p>
            <label>
              {tt("Nom de la pièce")}
              <Input
                name="title"
                required
                pattern=".*\S.*"
                maxLength={150}
                placeholder={tt("Ex. Terrasse")}
              />
            </label>
            <footer className="modal-actions">
              <Button variant="secondary" type="button" onClick={() => setNewLot(false)}>
                {tt("Annuler")}
              </Button>
              <Button>{tt("Créer la pièce")}</Button>
            </footer>
          </form>
        </Modal>
      )}
      {modal === "documents" && (
        <PresentationsModal
          quoteId={q.id}
          initialKind={documentKind}
          version={q.version}
          versionLabel={
            current?.publishedNumber && !dirty
              ? `R${current.publishedNumber}`
              : tt("le brouillon")
          }
          published={Boolean(current?.publishedNumber)}
          priceMode={s.vatFranchise ? undefined : defaultPdfPriceMode(s, Boolean(current))}
          dirty={dirty}
          canFreeze={!locked && (!ready || dirty)}
          onPrepare={(kind, mode) => {
            setModal(null);
            prepare(kind, mode);
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "client-preview" && (
        <ClientPreview
          document={clientDocument}
          onClose={() => setModal(null)}
          onShare={!locked && !busy ? () => {
            setModal(null);
            openShare();
          } : undefined}
        />
      )}
      {(modal === "pdf" || modal === "refresh") && (
        <PrepareDialog
          document={{ ...clientDocument, version: nextNumber, issuedAt: undefined }}
          initialMode={modal === "pdf" ? afterPrepare.mode : undefined}
          forShare={modal === "pdf" && afterPrepare.next === "share"}
          previousLink={modal === "pdf" && liveLink && (dirty || olderLink)
            ? liveLink.publishedNumber ?? 1 : undefined}
          refreshNotice={modal === "refresh" ? (
            liveLink
              ? tt("Les prix du catalogue sont relus. Le lien de la R{n} se ferme : {client} ne pourra plus l’accepter ; envoyez-lui la nouvelle version.", { n: liveLink.publishedNumber ?? 1, client: clientName })
              : tt("Les prix du catalogue sont relus et une nouvelle version est figée.")
          ) : undefined}
          translatedError={error || (result?.error && tt(result.error, result.vars))}
          busy={busy || autoSaving}
          locked={locked}
          complete={fiscal.complete}
          step={autoSaving ? tt("Enregistrement…") : prepareStep}
          onClose={() => setModal(null)}
          onPrepare={(pdfPriceMode) => send(modal === "refresh" ? "refresh-pdf" : "prepare", {
            ...(pdfPriceMode && { pdfPriceMode }),
            ...(modal === "pdf" && afterPrepare.next && { suite: afterPrepare.next }),
          })}
          onComplete={completeEssentials}
          onEditClient={() => {
            setCustomer(null);
            setPdfAfterClient(true);
            setModal("client");
          }}
        />
      )}
      {modal === "policy" && policy && (
        <Modal
          title={tt("Vérifier le passage à 21 %")}
          onClose={() => setModal(null)}
        >
          <p>
            {tt("Les prix HTVA restent. Les prix TVAC non confirmés sont divisés par 1,21. Les anciens PDF ne changent pas.")}
          </p>
          <p>
            {tx("Avant : {v1} TVAC · Après : {v2} TVAC", { v1: money(fiscalTotals(s).gross), v2: money(fiscalTotals(policy).gross) })}
          </p>
          <footer className="modal-actions">
            <Button variant="secondary" onClick={() => setModal(null)}>{tt("Annuler")}</Button>
            <Button
              onClick={() => {
                undoable(tt("Modification appliquée."), policy);
                setModal(null);
              }}
            >
              {tt("Appliquer au brouillon")}
            </Button>
          </footer>
        </Modal>
      )}
      {leaveDialog}
      {modal === "check" && (
        <QuoteCheckDialog
          state={s}
          checker={checker}
          locked={locked}
          frozen={ready}
          onClose={() => setModal(null)}
          onApply={(next, summary) => {
            undoable(tt("Modification appliquée."), next);
            setModal(null);
            setCheckNote(
              `${summary} ${ready ? tt("Partagez la nouvelle version pour l’envoyer.") : ""}`.trim(),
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
          liveLink={Boolean(liveLink)}
          clientName={clientName}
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
            {tx("{client} · {v1} TVAC. Produits et options retenus seulement, sans paiement.", { client: s.client, v1: money(fiscal.gross) })}
          </p>
          <footer className="modal-actions">
            <Button variant="secondary" onClick={() => setModal(null)}>{tt("Annuler")}</Button>
            <Button
              disabled={busy}
              onClick={() => {
                send("convert");
                setModal(null);
              }}
            >
              {tt("Créer la commande provisoire")}
            </Button>
          </footer>
        </Modal>
      )}
      {modal === "share" && ready && (
        <ShareDialog
          quoteId={q.id}
          clientDocument={admin ? undefined : clientDocument}
          version={q.version}
          publishedNumber={current?.publishedNumber ?? null}
          amount={
            s.vatFranchise
              ? tt("{v1} HTVA", { v1: money(fiscal.net) })
              : tt("{v1} TVAC", { v1: money(fiscal.gross) })
          }
          share={share}
          sentAt={current?.sentAt ? String(current.sentAt) : null}
          clientName={clientName}
          clientEmail={s.email.trim()}
          missing={missingEssentials(s)}
          onComplete={completeEssentials}
          onEditClient={() => {
            setCustomer(null);
            setModal("client");
          }}
          onDownload={() => download(q.version)}
          onMarkSent={() => send("sent")}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "unshare" && (
        <UnshareConfirm clientName={clientName} onClose={() => setModal(null)} />
      )}
      {modal === "versions" && (
        <Modal title={tt("Versions")} stable={locked ? undefined : "sm"} onClose={() => setModal(null)}>
          <ul className="quote-versions">
            {q.revisions
              .filter((r) => r.publishedNumber)
              .map((r) => (
                <li key={r.version}>
                  <span>
                    <strong>R{r.publishedNumber}</strong>
                    <small>
                      {[
                        r.issuedAt && tt("figée le {v1}", { v1: new Date(r.issuedAt).toLocaleDateString(INTL[lang]) }),
                        r.sentAt && tt("envoyée le {v1}", { v1: new Date(r.sentAt).toLocaleDateString(INTL[lang]) }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                  <Button variant="secondary" disabled={busy} onClick={() => download(r.version)}>
                    {tt("PDF")}
                  </Button>
                  {!locked && (
                    <Button variant="secondary"
                      disabled={busy || dirty}
                      onClick={() => {
                        setModal(null);
                        send("restore", {
                          sourceVersion: String(r.version),
                          label: tt("R{n} reprise dans le brouillon.", { n: r.publishedNumber ?? 1 }),
                        });
                      }}
                    >
                      {tt("Reprendre")}
                    </Button>
                  )}
                </li>
              ))}
          </ul>
          {!locked && (
            <Disclosure className="quote-versions-drafts" title={tt("Brouillons précédents")}>
              {q.revisions.slice(0, 20).map((r) => (
                <Button variant="secondary" type="button"
                  key={r.version}
                  disabled={busy || dirty}
                  onClick={() => {
                    const when = new Date(r.createdAt).toLocaleString(INTL[lang]);
                    setModal(null);
                    send("restore", {
                      sourceVersion: String(r.version),
                      label: tt("Brouillon du {v1} repris.", { v1: when }),
                    });
                  }}
                >
                  {tx("Reprendre le brouillon du {v1}", { v1: new Date(r.createdAt).toLocaleString(INTL[lang]) })}
                </Button>
              ))}
            </Disclosure>
          )}
        </Modal>
      )}
      {modal === "firm" && (
        <FirmFields
          quoteId={q.id}
          fields={firmFields}
          address={firmAddress}
          onClose={() => setModal(null)}
          onDone={() => {
            const valid = quoteSchema.safeParse(s);
            if (!valid.success) {
              setModal(null);
              reject(quoteIssues(s, valid.error.issues));
              return;
            }
            setModal("pdf");
          }}
        />
      )}
    </main>
    </FranchiseContext.Provider>
  );
}
