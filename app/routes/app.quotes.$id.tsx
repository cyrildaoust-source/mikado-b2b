import { errorFields } from "../domain/fields";
import { documentSeller } from "../services/seller.server";
import { archiveLoss } from "../domain/loss";
import { OrderAddressError } from "../domain/order-address";
import { isTransientDbError, TRANSIENT_MESSAGE } from "../lib/transient";
import { PriceUnverified, verifyCataloguePrices } from "../services/price-source.server";
import db from "../db.server";
import { quoteLeadTimes } from "../services/dashboard.server";
import { completeFirm, FirmIssueError, firmMissing, firmQuickFields, getFirm } from "../services/firm.server";
import { officeTeam } from "../services/office.server";
import { audit } from "../services/audit-log.server";
import { ownerVatFranchise } from "../services/seller.server";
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
  canCreateQuotes,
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
import { productsByIds } from "../services/shopify-api.server";
import { readForm } from "../services/form.server";
import { PdfPending, quotePdf } from "../services/pdf.server";
import Editor from "../components/Editor";
import {
  CatalogueBrowser,
  type CatalogueTarget,
} from "../components/quote/CatalogueBrowser";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { PaneDivider } from "../components/quote/PaneDivider";
import { readCatalogueWidth } from "../domain/catalogue-width";
import { useFetchers } from "react-router";
import {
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

export const meta = ({ data }: { data?: { q?: { number: string } } }) => [
  { title: pageTitle(`${data?.q?.number || "Devis"}`) },
];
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
  // Le droit d'accès et le devis se lisent ensemble ; rien n'est rendu si
  // l'accès est refusé (Promise.all rejette avec le refus).
  const [, full] = await Promise.all([
    assertQuoteAccess(c.shop, Number(params.id), ownerScope(c)),
    getQuote(c.shop, Number(params.id)),
  ]);
  // Constat 70 : données illisibles, l'éditeur ne s'ouvre pas sur un devis vide.
  if (!readState(full.state)) throw redirect(`/app/quotes/${full.id}/reparer`);
  // Le reste de la page : des lectures indépendantes, lancées ensemble. La
  // page attend la plus longue (souvent Shopify) et non leur somme ; elle est
  // relue après chaque enregistrement automatique.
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
    // Bureau en franchise de TVA : l'éditeur compte sans TVA dès l'ouverture.
    ownerVatFranchise(full.ownerId),
    activeShare(full.id),
    currentDecision(full.id),
    // Constat 33 : le coût pro de la sélection finale, vu avant de contresigner.
    signPreview(c.shop, full.id, signer(c)),
    quoteFeedbacks(full.id),
    // Suivi des commandes par marque : Mikado Deco coche, l'architecte lit.
    loadOrders(c.shop, c.admin, { quoteId: full.id }).catch(() => null),
    canSignQuote(full.ownerId, c),
    // Fiche « Mon bureau » incomplète : la fenêtre du PDF demande ce qui manque.
    c.user?.role === "architect" && full.ownerId ? getFirm(full.ownerId) : null,
    // Seule la personne qui a créé le bureau complète sa fiche depuis le devis.
    c.user?.role === "architect" ? officeTeam(c.user.id) : null,
    // Aperçu du PDF : le même en-tête que le PDF (le bureau de
    // l'architecte), et non « Mikado Deco » (Cyril, 04/12/2026).
    previewSeller(full.ownerId),
    // Délai de la marque sous chaque produit du catalogue (05/12/2026).
    quoteLeadTimes(c.admin, c.demo, full.state),
    // Commande directe : l'architecte, sur la version figée en cours.
    full.status === "draft" && c.user?.role === "architect"
      ? directOrderPreview(c.shop, full.id, full.version, c.user.id, c.admin)
      : null,
    // Problèmes à la livraison signalés sur ce projet (14/12/2026).
    quoteIssues(full.id).catch(() => []),
  ]);
  // Chaque enregistrement automatique ajoute une version : la page ne reçoit
  // que les 20 dernières et celles qui portent un PDF ou une révision, pour
  // que le rechargement après chaque enregistrement reste léger.
  const q = {
    ...full,
    state: (() => {
      const st = readState(full.state)!;
      return st.vatFranchise === franchise
        ? full.state
        : JSON.stringify({ ...st, vatFranchise: franchise });
    })(),
    revisions: full.revisions.filter(
      (r, i) => i < 20 || r.publishedNumber || r.pdfGeneratedAt,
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
    // Constat 02 : le fournisseur nommé dans les récapitulatifs d'achat.
    supplier: (({ legalName, companyNumber, vat }) => ({ legalName, companyNumber, vat }))(companyIdentity()),
    feedbacks,
    orders: orders?.projects[0] ?? null,
    ordersEditable: !isExternal(c),
    issues,
    // Compte Mikado Deco : pas de catalogue à côté du devis.
    canQuote: canCreateQuotes(c),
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
/** Coupure réseau pendant un envoi : la page reste, la saisie aussi. */
export const clientAction = (args: ClientActionFunctionArgs) =>
  keepFormOnNetworkError<Awaited<ReturnType<typeof action>>>(args);
export const shouldRevalidate = skipRevalidateWhenOffline;

/** Qui signe : l'utilisateur connecté, ou l'admin Shopify / la démo (null). */
const signer = (c: Awaited<ReturnType<typeof context>>) =>
  c.user ? { id: c.user.id, role: c.user.role, name: c.user.name } : null;

/** L'architecte signe ses devis ; Mikado Deco signe seulement les siens. */
async function canSignQuote(
  ownerId: number | null,
  c: Awaited<ReturnType<typeof context>>,
) {
  if (!ownerId) return !c.user || c.user.role === "admin";
  const owner = await db.user.findUnique({
    where: { id: ownerId },
    select: { role: true, house: true },
  });
  // Comptes boutique : l'équipe partage ses devis, chacun contresigne (Cyril, 06/12/2026).
  if (owner?.role === "architect")
    return c.user?.id === ownerId || (owner.house && Boolean(c.user?.team?.includes(ownerId)));
  return !c.user || c.user.role === "admin";
}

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
  // Commande Shopify et facturation : réservées à Mikado Deco, même par requête directe.
  if (
    ["preview", "convert", "reconcile"].includes(intent)
  )
    requireAdmin(c);
  try {
    if (intent === "unarchive") {
      await unarchiveQuote(c.shop, id, version, { undo: form.get("undo") === "1" });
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
      // Plus de version client sans remises (Cyril, 26/11/2026).
      const parsed = {
        ...quoteSchema.parse(JSON.parse(raw)),
        hideDiscounts: false,
      };
      // Constat 66 : prix du catalogue relus côté serveur avant de figer. Si la
      // source ne répond pas, le brouillon est gardé et rien n'est publié.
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
      // Figée depuis « Partager » : l'écran ouvre ensuite la fenêtre de partage.
      const share = form.get("then") === "share";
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
          share,
        };
      }
      return {
        ok: "Version figée. Son PDF est prêt.",
        frozen: true,
        share,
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
      // La page du nouveau devis retire la copie locale de l'ancien.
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
      const motive = String(form.get("motive") || "done");
      await archiveQuote(c.shop, id, version, archiveLoss(form));
      await audit({ kind: "quote.archive", shop: c.shop, actor: c.actor, ref: id, detail: { motive } });
      return redirect(`/app/devis?archive=${id}`);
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
/**
 * Clé de l'éditeur. Chaque enregistrement automatique crée une version ; si la
 * clé suivait la version, l'éditeur se remontait à chaque fois sur l'état
 * enregistré et perdait ce qui avait été tapé pendant l'envoi (lettres perdues
 * dans le nom d'une pièce). La clé ne change donc que si le devis change
 * ailleurs : reprise d'une sauvegarde, photos ajoutées, autre onglet.
 */
/** Réponse d'un enregistrement : la version écrite. */
const savedVersion = z.object({ version: z.number() });

function useEditorKey(q: { id: number; version: number; state: string }) {
  const sent = useRef(new Set<string>()),
    // Versions écrites par nos propres enregistrements. Le serveur retouche
    // l'état (validité, montants TVAC) : l'état relu ne ressemble plus à
    // l'envoyé, et l'éditeur se rechargeait en perdant les ajouts faits
    // pendant l'enregistrement (audit du 07/12/2026, produits perdus).
    ownVersions = useRef(new Set<number>()),
    seen = useRef({ id: q.id, version: q.version }),
    [epoch, setEpoch] = useState(0);
  for (const f of useFetchers()) {
    if (f.formData?.get("intent") === "save")
      sent.current.add(String(f.formData.get("state")));
    const saved = savedVersion.safeParse(f.data);
    if (saved.success) ownVersions.current.add(saved.data.version);
  }
  if (seen.current.id !== q.id || seen.current.version !== q.version) {
    const own =
      seen.current.id === q.id &&
      (sent.current.has(q.state) || ownVersions.current.has(q.version));
    seen.current = { id: q.id, version: q.version };
    if (!own) setEpoch((n) => n + 1);
    sent.current.clear();
    ownVersions.current.clear();
  }
  return `${q.id}-${epoch}`;
}
/** Largeur du catalogue choisie par l'architecte, lue par la feuille de style. */
type CatalogueStyle = CSSProperties & { "--catalogue-w": string };
const catalogueStyle = (px: number): CatalogueStyle => ({ "--catalogue-w": `${px}px` });

export default function Quote() {
  const { t: tt } = useT();
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const editorKey = useEditorKey(data.q);
  // Résultats déjà traités : ils survivent au remontage de l'éditeur.
  const [handled] = useState(() => new WeakSet<object>());
  // Pièces du devis enregistré, pour choisir la pièce depuis le catalogue.
  const rooms = useMemo(() => {
    const state = readState(data.q.state);
    return state ? quoteSections(state, { empty: true }).map((x) => ({ id: x.id, title: x.title })) : [];
  }, [data.q.state]);
  const [catalogue, setCatalogue] = useState(false);
  // Séparation déplaçable : largeur lue une fois, le glissé la garde ensuite.
  const workspace = useRef<HTMLDivElement>(null);
  const [catalogueWidth] = useState(data.catalogueWidth);
  // Alternative ou option en cours : le catalogue ajoute sous ce produit.
  const [alternative, setAlternative] = useState<CatalogueTarget | null>(null);
  const chooseAlternative = (t: CatalogueTarget | null) => {
    if (t?.refine) {
      // Famille retrouvée après coup : seulement si la même cible est encore ouverte.
      setAlternative((cur) =>
        cur && cur.group === t.group && cur.mode === t.mode ? t : cur,
      );
      return;
    }
    setAlternative(t);
    if (t?.quiet) return;
    if (t) {
      setCatalogue(true);
      // Clavier à l'écran : pas de focus automatique sur tablette et téléphone.
      if (matchMedia("(pointer: fine)").matches)
        requestAnimationFrame(() =>
        document
          .querySelector<HTMLInputElement>('.catalogue-pane input[type="search"]')
          ?.focus({ preventScroll: true }),
      );
    } else if (matchMedia("(max-width: 1000px)").matches) setCatalogue(false);
  };
  // Catalogue en volet (iPad vertical, téléphone) : Échap le referme, sauf
  // si une fenêtre ou un menu déroulant est ouvert par-dessus.
  useEffect(() => {
    if (!catalogue) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        !matchMedia("(max-width: 1000px)").matches ||
        document.querySelector("dialog[open], .catalogue-pane details[open]")
      )
        return;
      setCatalogue(false);
      setAlternative(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [catalogue]);
  // Outil pro : le catalogue à gauche du devis, tant que le devis se modifie.
  const editable =
    data.q.status === "draft" &&
    !["creating", "uncertain", "complete"].includes(
      data.q.conversion?.status || "",
    );
  if (!editable || !data.canQuote)
    return (
      <Editor key={editorKey} {...data} result={result}
      handled={handled} />
    );
  const editor = (
    <Editor
      key={editorKey}
      {...data}
      result={result}
      handled={handled}
      catalogueTarget={alternative}
      onCatalogueTarget={chooseAlternative}
    />
  );
  return (
    <div
      ref={workspace}
      className={`quote-workspace${catalogue ? " catalogue-open" : ""}`}
      style={catalogueWidth ? catalogueStyle(catalogueWidth) : undefined}
    >
      <CatalogueBrowser
        open={catalogue}
        onClose={() => {
          setCatalogue(false);
          setAlternative(null);
        }}
        alternative={alternative}
        onCancelAlternative={() => chooseAlternative(null)}
        onTarget={chooseAlternative}
        rooms={rooms}
      />
      <PaneDivider workspace={workspace} />
      <div className="quote-pane">
        <button
          type="button"
          className="catalogue-toggle"
          aria-expanded={catalogue}
          onClick={() => setCatalogue(!catalogue)}
        >
          {catalogue ? tt("Fermer le catalogue") : tt("Catalogue")}
        </button>
        {editor}
      </div>
    </div>
  );
}
