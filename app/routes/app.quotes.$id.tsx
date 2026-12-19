import { errorFields } from "../domain/fields";
import { documentSeller, ownerVatFranchise } from "../services/seller.server";
import { archiveLoss } from "../domain/loss";
import { OrderAddressError } from "../domain/order-address";
import { isTransientDbError, TRANSIENT_MESSAGE } from "../lib/transient";
import { PriceUnverified, verifyCataloguePrices } from "../services/price-source.server";
import { quoteLeadTimes } from "../services/dashboard.server";
import { completeFirm, FirmIssueError, firmMissing, firmQuickFields, getFirm } from "../services/firm.server";
import { officeTeam } from "../services/office.server";
import { audit } from "../services/audit-log.server";
import { createAndSendShare, shareSendFailure } from "../services/share-mail.server";
import { lockPrices } from "../domain/pro";
import {
  data,
  redirect,
  useLoaderData,
  useActionData,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
  type ClientActionFunctionArgs,
} from "react-router";
import { keepFormOnNetworkError, skipRevalidateWhenOffline } from "../lib/offline";
import {
  context,
  isExternal,
  ownerScope,
  requireAdmin,
  requireCanCreateQuotes,
} from "../services/context.server";
import {
  getQuote,
  assertQuoteAccess,
  saveQuote,
  createQuote,
  archiveQuote,
  markSent,
  unmarkSent,
  unarchiveQuote,
  restoreRevision,
} from "../services/quotes.server";
import {
  convertQuote,
  previewConversion,
  reconcile,
  publishQuote,
} from "../services/conversion.server";
import { quoteSchema, quoteSections, readState, upgradeQuote } from "../domain/quote";
import { isPdfPriceMode } from "../domain/quote-prices";
import { isDocumentKind } from "../domain/documents";
import { productsByIds } from "../services/shopify-api.server";
import { readForm } from "../services/form.server";
import { PdfPending, quotePdf } from "../services/pdf.server";
import Editor from "../components/Editor";
import { FinishChooserHost } from "../components/catalog/FinishChooser";
import type { CatalogueTarget } from "../components/quote/catalogue-drag";
import { Button } from "../components/ui/button";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { QuoteWorkspace } from "../components/quote/QuoteWorkspace";
import { readRoom, saveRoom } from "../lib/room-choice";
import { targetRoomId, UNASSIGNED_ROOM } from "../domain/add-target";
import { readCatalogueWidth } from "../domain/catalogue-width";
import { useFetchers } from "react-router";
import {
  canSign as canSignQuote,
  currentDecision,
  directOrderPreview,
  orderDirect,
  reopenDecision,
  signDecision,
  signPreview,
} from "../services/decision.server";
import { clientIp } from "../services/auth.server";
import { companyIdentity } from "../services/company.server";
import {
  activeShare,
  createShare,
  markShareCopied,
  revokeShares,
} from "../services/share.server";
import { markFeedbackApplied, quoteFeedbacks } from "../services/feedback.server";
import { readFeedbackMark } from "../domain/feedback";
import { loadOrders } from "../services/orders.server";
import { quoteIssues } from "../services/delivery-issues.server";
import { pageTitle } from "../domain/brand";
import { publicError } from "../services/errors.server";
import { useT } from "../i18n/react";
import { z } from "zod";
import { jeton } from "../design/jetons";
import titreDevis from "../styles/titre-devis.css?url";

export const links = () => [{ rel: "stylesheet", href: titreDevis }];

export const meta = ({ data }: { data?: { q?: { number: string } } }) => [
  { title: pageTitle(`${data?.q?.number || "Devis"}`) },
];
const RECENT_REVISIONS_SENT_TO_PAGE = 20;
async function previewSeller(ownerId: number | null) {
  const seller = await documentSeller(ownerId).catch(() => null);
  if (!seller) return null;
  const { logo, ...rest } = seller;
  if (!logo || !ownerId) return { seller: rest, logoSrc: null };
  const firm = await getFirm(ownerId);
  return {
    seller: rest,
    logoSrc: `/app/cabinet/logo?v=${firm.version}&compte=${ownerId}`,
  };
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const [, full] = await Promise.all([
    assertQuoteAccess(c.shop, Number(params.id), ownerScope(c)),
    getQuote(c.shop, Number(params.id)),
  ]);
  const state = readState(full.state);
  if (!state) throw redirect(`/app/quotes/${full.id}/reparer`);
  const [
    franchise,
    share,
    decision,
    preview,
    feedbacks,
    orders,
    canSign,
    firm,
    team,
    seller,
    leadTimes,
    directOrder,
    issues,
  ] = await Promise.all([
    ownerVatFranchise(full.ownerId),
    activeShare(full.id),
    currentDecision(full.id),
    signPreview(c.shop, full.id, signer(c)),
    quoteFeedbacks(full.id),
    loadOrders(c.shop, c.admin, { quoteId: full.id }).catch(() => null),
    canSignQuote(full.ownerId, signer(c)),
    // Fiche « Mon bureau » incomplète : la fenêtre du PDF demande ce qui manque.
    c.user?.role === "architect" && full.ownerId ? getFirm(full.ownerId) : null,
    // Seule la personne qui a créé le bureau complète sa fiche depuis le devis.
    c.user?.role === "architect" ? officeTeam(c.user.id) : null,
    // Aperçu du PDF : le même en-tête que le PDF (le bureau de
    // l'architecte), et non « Mikado Deco » (Cyril, 04/12/2026).
    previewSeller(full.ownerId),
    quoteLeadTimes(c.admin, c.demo, full.state),
    full.status === "draft" && c.user?.role === "architect"
      ? directOrderPreview(c.shop, full.id, full.version, c.user.id, c.admin)
      : null,
    quoteIssues(full.id).catch(() => []),
  ]);
  const q = {
    ...full,
    state: state.vatFranchise === franchise
      ? full.state
      : JSON.stringify({ ...state, vatFranchise: franchise }),
    revisions: full.revisions.filter(
      (r, i) =>
        i < RECENT_REVISIONS_SENT_TO_PAGE || r.publishedNumber || r.pdfGeneratedAt,
    ),
  };
  return data({
    q,
    demo: c.demo,
    // Commande Shopify : réservée à l'administration de Mikado.
    admin: c.user?.role === "admin",
    shop: c.shop,
    actor: c.actor,
    share,
    decision,
    signPreview: preview,
    supplier: (({ legalName, companyNumber, vat }) => ({ legalName, companyNumber, vat }))(companyIdentity()),
    feedbacks,
    orders: orders?.projects[0] ?? null,
    ordersEditable: !isExternal(c),
    issues,
    signerName: c.user?.name ?? "",
    canSign,
    firmMissing: firm ? firmMissing(firm) : [],
    // Constat 13 (15/12/2026) : la fenêtre du PDF demande ces champs-là seulement.
    // Une adresse ou un IBAN refusés par « Mon bureau » se corrigent ici aussi.
    firmFields: firm && team?.isOwner ? firmQuickFields(firm) : [],
    firmAddress: firm && team?.isOwner
      ? { street: firm.street, box: firm.box, postalCode: firm.postalCode, city: firm.city, country: firm.country }
      : null,
    previewSeller: seller,
    leadTimes,
    directOrder,
    // Largeur du catalogue choisie par l'architecte (14/12/2026).
    catalogueWidth: readCatalogueWidth(request.headers.get("Cookie")),
  });
}
export const clientAction = (args: ClientActionFunctionArgs) =>
  keepFormOnNetworkError<Awaited<ReturnType<typeof action>>>(args);
export const shouldRevalidate = skipRevalidateWhenOffline;

const signer = (c: Awaited<ReturnType<typeof context>>) =>
  c.user ? { id: c.user.id, role: c.user.role, name: c.user.name } : null;

/**
 * Devis d'un compte externe : prix catalogue verrouillés, et jamais de lien
 * vers une fiche client Shopify (l'architecte saisit les coordonnées lui-même).
 */
function externalState<S extends Parameters<typeof lockPrices>[0] & { customerId: string | null }>(
  s: S,
): S {
  return { ...lockPrices(s), customerId: null };
}

/** Retour du client repris : marqué une fois ses choix enregistrés (Editor.tsx). */
async function markFeedbackAfterSave(shop: string, id: number, form: FormData) {
  const mark = readFeedbackMark(form);
  if (!mark) return;
  // Le brouillon est enregistré : un retour introuvable ne doit pas faire
  // croire à l'architecte que sa saisie est perdue.
  await markFeedbackApplied(shop, id, mark.feedback, mark.applied).catch((e) =>
    console.error(`[devis] retour ${mark.feedback} :`, e),
  );
}

export async function action(args: ActionFunctionArgs) {
  try {
    return await quoteAction(args);
  } catch (e) {
    if (isTransientDbError(e)) return { error: TRANSIENT_MESSAGE, retry: true };
    throw e;
  }
}

async function quoteAction({ request, params }: ActionFunctionArgs) {
  const c = await context(request),
    id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  if (Number(request.headers.get("content-length")) > 1000000)
    return { error: "Devis trop volumineux." };
  const form = await readForm(request),
    intent = String(form.get("intent")),
    version = Number(form.get("version"));
  if (
    ["preview", "convert", "reconcile"].includes(intent)
  )
    requireAdmin(c);
  try {
    if (intent === "unarchive") {
      await unarchiveQuote(c.shop, id, version, {
        undo: form.get("undo") === "1",
        expectedUpdatedAt: Number(form.get("updatedAt")),
      });
      return { ok: "Devis restauré." };
    }
    // Constat 13 (15/12/2026) : les champs de « Mon bureau » qui manquent au
    // PDF, remplis sans quitter le devis, avec la validation de la page.
    if (intent === "firm") {
      if (!c.user || c.user.role !== "architect") return { error: "Complétez la fiche depuis « Mon bureau »." };
      try {
        const missing = await completeFirm(c.user.id, form);
        return missing.length
          ? { error: "Il manque encore {missing}.", missing, firm: true }
          : { ok: "Mon bureau est complété.", firm: true };
      } catch (e) {
        if (e instanceof FirmIssueError) return { ...publicError(e, "devis"), field: e.field, firm: true };
        const issue =
          e instanceof Error && "issues" in e && Array.isArray(e.issues) ? errorFields(e.issues[0]).message : "";
        if (issue) return { error: issue, firm: true };
        throw e;
      }
    }
    if (intent === "prepare" || intent === "refresh-pdf") {
      const raw = intent === "refresh-pdf"
        ? (await getQuote(c.shop, id)).state
        : String(form.get("state"));
      if (raw.length > 1000000) throw Error("Devis trop volumineux.");
      const mode = form.get("pdfPriceMode");
      if (mode !== null && !isPdfPriceMode(mode)) return { error: "Vérifiez les champs du devis." };
      const parsed = {
        ...quoteSchema.parse(JSON.parse(raw)),
        ...(mode && { pdfPriceMode: mode }),
        hideDiscounts: false,
      };
      let checked: typeof parsed;
      try {
        checked = await verifyCataloguePrices(c.admin, parsed);
      } catch (e) {
        if (!(e instanceof PriceUnverified) || intent === "refresh-pdf") throw e;
        await saveQuote(c.shop, id, version, isExternal(c) ? externalState(parsed) : parsed);
        return publicError(e, "devis");
      }
      const state = isExternal(c) ? externalState(checked) : checked;
      if (!state.client.trim())
        throw Error("Choisissez un client avant de figer la version.");
      const v = await saveQuote(c.shop, id, version, state, intent === "refresh-pdf");
      await markFeedbackAfterSave(c.shop, id, form);
      await publishQuote(c.shop, id, v, c.admin);
      const next = form.get("suite");
      const share = next === "share";
      // Constat 80 : la version est figée quoi qu'il arrive au rendu ; un PDF
      // en préparation ou en échec se reprend depuis « Télécharger ».
      try {
        await quotePdf(c.shop, id, v);
      } catch (e) {
        return {
          ok:
            e instanceof PdfPending && e.status.state !== "failed"
              ? "Version figée. Son PDF est en préparation et se télécharge dans un instant."
              : "Version figée, mais son PDF n’a pas pu être produit pour l’instant : réessayez depuis « Projet › Exporter ».",
          pdfPending: v,
          frozen: true,
          frozenVersion: v,
          share,
        };
      }
      return {
        ok: "Version figée. Son PDF est prêt.",
        frozen: true,
        frozenVersion: v,
        share,
        documentKind: isDocumentKind(next) ? next : undefined,
      };
    }
    if (intent === "photos") {
      const q = await getQuote(c.shop, id);
      if (q.version !== version || q.status !== "draft") throw Error("Rechargez le devis avant de compléter ses photos.");
      const state = quoteSchema.parse(JSON.parse(q.state));
      const lines = [...state.groups.flatMap(g => g.items.flatMap(i => [i, ...(i.parts ?? [])])), ...state.extras];
      const ids = [...new Set(lines.flatMap(l => (!l.image && l.variantId ? [l.variantId] : [])))];
      const photos = new Map<string, string>();
      for (let start = 0; start < ids.length; start += 100) {
        const result = await productsByIds(c.admin, ids.slice(start, start + 100));
        for (const item of result.items) photos.set(item.variantId!, item.image);
      }
      let count = 0;
      for (const line of lines) {
        const photo = line.variantId && photos.get(line.variantId);
        if (!line.image && photo) { line.image = photo; count++; }
      }
      if (count) await saveQuote(c.shop, id, version, state);
      return count
        ? count === 1
          ? { ok: "Une photo ajoutée. Figez une nouvelle version pour l'inclure." }
          : { ok: "{n} photos ajoutées. Figez une nouvelle version pour les inclure.", vars: { n: count } }
        : { ok: "Aucune photo supplémentaire disponible dans Shopify." };
    }
    if (intent === "save") {
      const raw = String(form.get("state"));
      if (raw.length > 1000000) throw Error("Devis trop volumineux.");
      const parsed = {
        ...quoteSchema.parse(JSON.parse(raw)),
        hideDiscounts: false,
      };
      const saved = await saveQuote(
        c.shop,
        id,
        version,
        isExternal(c) ? externalState(parsed) : parsed,
        false,
        { retry: form.get("retry") === "1" },
      );
      await markFeedbackAfterSave(c.shop, id, form);
      return { ok: "Devis enregistré.", version: saved };
    }
    // Constat 59 : saisie locale partie d'une version dépassée, gardée dans
    // un nouveau devis au lieu d'écraser celui-ci.
    if (intent === "draft-copy") {
      requireCanCreateQuotes(c);
      const raw = String(form.get("state"));
      if (raw.length > 1000000) throw Error("Devis trop volumineux.");
      const parsed = { ...quoteSchema.parse(JSON.parse(raw)), hideDiscounts: false };
      const s = isExternal(c) ? externalState(parsed) : parsed;
      const q2 = await createQuote(
        c.shop,
        { ...s, project: `${s.project} (saisie récupérée)`.slice(0, 150) },
        c.user?.id || null,
      );
      return redirect(`/app/quotes/${q2.id}?recupere=${id}`);
    }
    if (intent === "duplicate") {
      requireCanCreateQuotes(c);
      const q = await getQuote(c.shop, id);
      const state = quoteSchema.parse(JSON.parse(q.state));
      const q2 = await createQuote(
        c.shop,
        state.schemaVersion === 1 ? upgradeQuote(state) : state,
        c.user?.id || null,
      );
      return redirect(`/app/quotes/${q2.id}`);
    }
    if (intent === "share") {
      const { token } = await createShare(
        c.shop,
        id,
        version,
        c.user?.id ?? null,
        form.get("replace") === "1",
      );
      return { shareUrl: `${new URL(request.url).origin}/d/${token}` };
    }
    if (intent === "sign") {
      await signDecision(c.shop, id, signer(c), {
        firstName: form.get("firstName") ?? "",
        lastName: form.get("lastName") ?? "",
        confirm: form.get("confirm") ?? "",
        seal: form.get("seal") ?? "",
      }, c.admin);
      return { ok: "Contresigné. Mikado Pro a reçu la commande pour facturation." };
    }
    if (intent === "order-direct") {
      await orderDirect(c.shop, id, version, signer(c), Object.fromEntries(form), {
        ip: clientIp(request),
        agent: request.headers.get("user-agent") || "",
        admin: c.admin,
      });
      return { ok: "Commande transmise à Mikado Pro pour facturation." };
    }
    if (intent === "reopen") {
      await reopenDecision(c.shop, id, signer(c));
      return { ok: "Devis rouvert. Le lien est retiré ; figez une nouvelle version." };
    }
    // Constat 2 (15/12/2026) : « Partager › E-mail » crée le lien et
    // l'envoie d'un geste ; un lien actif est remplacé (son jeton n'est pas gardé).
    if (intent === "share-send") {
      const r = await createAndSendShare(
        c.shop,
        id,
        version,
        c.user?.id ?? null,
        new URL(request.url).origin,
        form.get("message"),
      );
      if (r.sent) return { sentTo: r.to };
      return { ...shareSendFailure(r), shareUrl: r.url };
    }
    if (intent === "share-copied") {
      await markShareCopied(c.shop, id);
      return { copied: true };
    }
    if (intent === "unshare") {
      await revokeShares(c.shop, id);
      return { ok: "Lien retiré. Le client ne peut plus ouvrir la proposition." };
    }
    if (intent === "publish") {
      await publishQuote(c.shop, id, version, c.admin);
      return { ok: "Version figée. Son PDF est disponible." };
    }
    if (intent === "sent") {
      await markSent(c.shop, id, version);
      return { ok: "Version marquée comme envoyée.", undo: { intent: "unsent", version } };
    }
    if (intent === "unsent") {
      if (!(await unmarkSent(c.shop, id, version)))
        return { error: "Cette version a été transmise au client : elle reste envoyée." };
      return { ok: "Version de nouveau à envoyer." };
    }
    if (intent === "restore") {
      const saved = await restoreRevision(
        c.shop,
        id,
        version,
        Number(form.get("sourceVersion")),
      );
      // Toast « Annuler » (constat 1) : reprendre le brouillon d'avant.
      return {
        ok: String(form.get("label") || "Brouillon repris."),
        undo: { intent: "restore", version: saved, sourceVersion: version },
      };
    }
    if (intent === "archive") {
      // Constat 23 (15/12/2026) : un motif facultatif ; seul « perdu » compte
      // dans les devis perdus.
      const rawMotive = form.get("motive");
      const motive = rawMotive === "lost" || rawMotive === "mistake" ? rawMotive : "done";
      const archivedAt = await archiveQuote(c.shop, id, version, archiveLoss(form), Number(form.get("updatedAt")));
      await audit({ kind: "quote.archive", shop: c.shop, actor: c.actor, ref: id, detail: { motive } });
      return redirect(`/app/devis?archive=${id}&archivedAt=${archivedAt}`);
    }
    if (intent === "preview") {
      await previewConversion(c.shop, id, version, c.admin);
      return { ok: "Calcul terminé. Vérifiez les montants avant création." };
    }
    if (intent === "convert") {
      await convertQuote(c.shop, id, version, c.admin);
      return { ok: "Commande provisoire créée." };
    }
    if (intent === "reconcile") {
      await reconcile(c.shop, id, c.admin);
      return { ok: "Commande retrouvée." };
    }
    return { error: "Action inconnue." };
  } catch (e) {
    if (e instanceof Response) throw e;
    if (isTransientDbError(e)) return { error: TRANSIENT_MESSAGE, retry: true };
    // Adresse donnée en commandant : l'erreur va sous son champ (13/12/2026).
    if (e instanceof OrderAddressError) return { ...publicError(e, "devis"), field: e.field };
    if (e instanceof Error && e.name === "ZodError") return { error: "Vérifiez les champs du devis." };
    return publicError(e, "devis");
  }
}
const savedVersion = z.object({ version: z.number() });

function useKeyRemountedOnOutsideVersion(q: { id: number; version: number; state: string }) {
  const statesWeSaved = useRef(new Set<string>()),
    versionsOurSavesReturned = useRef(new Set<number>()),
    shown = useRef({ id: q.id, version: q.version }),
    [remounts, setRemounts] = useState(0);
  for (const f of useFetchers()) {
    if (f.formData?.get("intent") === "save")
      statesWeSaved.current.add(String(f.formData.get("state")));
    const saved = savedVersion.safeParse(f.data);
    if (saved.success) versionsOurSavesReturned.current.add(saved.data.version);
  }
  if (shown.current.id !== q.id || shown.current.version !== q.version) {
    const weWroteIt =
      shown.current.id === q.id &&
      (statesWeSaved.current.has(q.state) ||
        versionsOurSavesReturned.current.has(q.version));
    shown.current = { id: q.id, version: q.version };
    if (!weWroteIt) setRemounts((n) => n + 1);
    statesWeSaved.current.clear();
    versionsOurSavesReturned.current.clear();
  }
  return `${q.id}-${remounts}`;
}

export default function Quote() {
  const { q } = useLoaderData<typeof loader>();
  return <Project key={q.id} />;
}

function Project() {
  const { t: tt } = useT();
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  // Une publication fixe aussi des champs calculés par le serveur (prix du PDF,
  // délais…). Repartir de cette version même si le brouillon était déjà sauvé.
  const lastPublished = data.q.revisions.find((r) => r.publishedNumber);
  const editorKey = `${useKeyRemountedOnOutsideVersion(data.q)}-${lastPublished?.version ?? 0}`;
  // Résultats déjà traités : ils survivent au remontage de l'éditeur.
  const [handled] = useState(() => new WeakSet<object>());
  // Le catalogue et le brouillon partent du même devis validé.
  const initial = useMemo(() => quoteSchema.parse(JSON.parse(data.q.state)), [data.q.state]);
  // Après le premier affichage, le catalogue suit les pièces du brouillon,
  // y compris entre la modification et l'enregistrement automatique.
  const [rooms, setRooms] = useState(() =>
    quoteSections(initial, { empty: true }).map(({ id, title }) => ({ id, title })),
  );
  // N’ouvrir le volet qu’une fois le catalogue disponible. Le conserver ensuite
  // pour retrouver la recherche et la position de défilement à la réouverture.
  const [catalogue, setCatalogue] = useState(false);
  const [CatalogueBrowser, setBrowser] = useState<typeof import("../components/quote/CatalogueBrowser").CatalogueBrowser>();
  const [failed, setFailed] = useState(false);
  const focusSearch = useRef(false);
  useEffect(() => {
    if (!catalogue || CatalogueBrowser) return;

    let active = true;
    const load = () => {
      if (!navigator.onLine) {
        setFailed(true);
        return;
      }

      setFailed(false);
      void import("../components/quote/CatalogueBrowser").then(
        (m) => { if (active) setBrowser(() => m.CatalogueBrowser); },
        () => { if (active) setFailed(true); },
      );
    };

    load();
    window.addEventListener("online", load);

    return () => {
      active = false;
      window.removeEventListener("online", load);
    };
  }, [catalogue, CatalogueBrowser]);
  // Séparation déplaçable : largeur lue une fois, le glissé la garde ensuite.
  const [catalogueWidth] = useState(data.catalogueWidth);
  // Alternative ou option en cours : le catalogue ajoute sous ce produit.
  const [special, setAlternative] = useState<CatalogueTarget | null>(null);
  const [chosenRoom, setChosenRoom] = useState("");
  useEffect(() => setChosenRoom(readRoom(data.q.id)), [data.q.id]);
  const room = rooms.find((r) => r.id === targetRoomId(rooms, chosenRoom));
  // Une option ou une alternative ne remplace jamais la pièce choisie.
  const alternative: CatalogueTarget | null = special ?? (room ? {
    mode: "room", section: room.id, name: room.title, group: "", taken: [], quiet: true,
  } : null);
  const syncRooms = useCallback((next: typeof rooms) => {
    setRooms((prev) =>
      prev.length === next.length && prev.every((r, i) => r.id === next[i].id && r.title === next[i].title)
        ? prev : next,
    );
    setChosenRoom((id) => id && !next.some((r) => r.id === id) ? "" : id);
  }, []);
  const chooseAlternative = (t: CatalogueTarget | null) => {
    if (t?.refine) {
      setAlternative((cur) =>
        cur && cur.group === t.group && cur.mode === t.mode ? t : cur,
      );
      return;
    }
    if (t?.mode === "room") {
      setChosenRoom(t.section ?? "");
      saveRoom(data.q.id, t.section ?? "");
      setAlternative(null);
    } else setAlternative(t);
    if (t?.quiet) return;
    if (t) {
      setCatalogue(true);
      focusSearch.current = matchMedia("(pointer: fine)").matches;
    } else if (matchMedia(`(max-width: ${jeton("--rupture-1000")})`).matches) setCatalogue(false);
  };
  useEffect(() => {
    if (!catalogue) {
      focusSearch.current = false;
      return;
    }
    if (CatalogueBrowser && focusSearch.current) {
      focusSearch.current = false;
      document.querySelector<HTMLInputElement>('.catalogue-pane input[type="search"]')
        ?.focus({ preventScroll: true });
    }
  });
  useEffect(() => {
    if (!catalogue) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        document.querySelector('dialog[open], [role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], .catalogue-pane details[open], [role="listbox"], [role="menu"]')
      )
        return;
      setCatalogue(false);
      setAlternative(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [catalogue]);
  const editable =
    data.q.status === "draft" &&
    !["creating", "uncertain", "complete"].includes(
      data.q.conversion?.status || "",
    );
  // Pour un devis existant, les deux rôles modifient le même brouillon.
  // La création d’un nouveau devis conserve son contrôle de rôle côté serveur.
  if (!editable)
    return (
      <Editor key={editorKey} {...data} initial={initial} result={result} handled={handled} />
    );
  const editor = (
    <Editor
      key={editorKey}
      {...data}
      initial={initial}
      result={result}
      handled={handled}
      roomId={room?.id}
      catalogueTarget={alternative}
      onCatalogueTarget={chooseAlternative}
      onRoomsChange={syncRooms}
    />
  );
  return (
    <>
      <QuoteWorkspace
        initialWidth={catalogueWidth}
        open={catalogue && !!CatalogueBrowser}
        catalogue={CatalogueBrowser && (
          <>
            <button
              type="button"
              className="skip-catalogue"
              onClick={(event) => event.currentTarget.closest(".quote-workspace")
                ?.querySelector<HTMLElement>(".quote-title .titre-champ")?.focus()}
            >
              {tt("Aller au devis")}
            </button>
            <CatalogueBrowser
              quoteId={data.q.id}
              open={catalogue}
              onClose={() => {
                setCatalogue(false);
                setAlternative(null);
              }}
              alternative={alternative}
              onCancelAlternative={() => chooseAlternative(null)}
              onTarget={chooseAlternative}
              rooms={rooms.filter((r) => r.id !== UNASSIGNED_ROOM)}
            />
          </>
        )}
      >
        <button
          type="button"
          className="catalogue-toggle"
          aria-expanded={catalogue && !!CatalogueBrowser}
          onClick={() => {
            if (catalogue) setAlternative(null);
            setCatalogue(!catalogue);
          }}
        >
          {catalogue ? tt("Fermer le catalogue") : tt("Catalogue")}
        </button>
        {catalogue && !CatalogueBrowser && (
          <p className="catalogue-loading" role={failed ? "alert" : "status"}>
            {failed ? tt("Catalogue indisponible pour le moment. Réessayez dans un instant.") : tt("Chargement…")}
            {failed && (
              <Button type="button" variant="link" className="min-h-touch" onClick={() => {
                setCatalogue(false);
                setAlternative(null);
              }}>{tt("Fermer")}</Button>
            )}
          </p>
        )}
        {editor}
      </QuoteWorkspace>
      <FinishChooserHost />
    </>
  );
}
