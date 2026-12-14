import { documentSeller } from "../services/seller.server";
import { readLoss } from "../domain/loss";
import { OrderAddressError } from "../domain/order-address";
import { isTransientDbError, TRANSIENT_MESSAGE } from "../lib/transient";
import { PriceUnverified, verifyCataloguePrices } from "../services/price-source.server";
import db from "../db.server";
import { quoteLeadTimes } from "../services/dashboard.server";
import { firmMissing, getFirm } from "../services/firm.server";
import { ownerVatFranchise } from "../services/seller.server";
import { sendShareToClient } from "../services/share-mail.server";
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
  unarchiveQuote,
  trashQuote,
  restoreTrashedQuote,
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
import { odooPublicUrl } from "../services/odoo.server";
import { acceptOrder } from "../services/order.server";
import {
  billingMode,
  preflightBilling,
  requestBilling,
  retryBilling,
  simulateBilling,
} from "../services/billing-v2.server";
import { billingKinds, type BillingKind } from "../domain/billing";
import { fiscalTotals } from "../domain/quote";
import Editor from "../components/Editor";
import {
  CatalogueBrowser,
  type CatalogueTarget,
} from "../components/quote/CatalogueBrowser";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFetchers } from "react-router";
import { rememberQuote } from "../services/current-quote.server";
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
import { applyFeedback, quoteFeedbacks } from "../services/feedback.server";
import { loadOrders } from "../services/orders.server";
import { quoteIssues } from "../services/delivery-issues.server";
import { pageTitle } from "../domain/brand";
import { publicMessage } from "../services/errors.server";
import { useT } from "../i18n/react";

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
  if (!readState(full.state)) throw redirect(`/app/quotes/${full.id}/reparer`);
  const [
    franchise,
    cookie,
    share,
    decision,
    preview,
    feedbacks,
    orders,
    canSign,
    firm,
    seller,
    leadTimes,
    directOrder,
    issues,
  ] = await Promise.all([
    ownerVatFranchise(full.ownerId),
    rememberQuote(full.id),
    activeShare(full.id),
    currentDecision(full.id),
    signPreview(c.shop, full.id, signer(c)),
    quoteFeedbacks(full.id),
    loadOrders(c.shop, c.admin, { quoteId: full.id }).catch(() => null),
    canSignQuote(full.ownerId, c),
    c.user?.role === "architect" && full.ownerId ? getFirm(full.ownerId) : null,
    previewSeller(full.ownerId),
    quoteLeadTimes(c.admin, c.demo, full.state),
    full.status === "draft" && c.user?.role === "architect"
      ? directOrderPreview(c.shop, full.id, full.version, c.user.id, c.admin)
      : null,
    quoteIssues(full.id).catch(() => []),
  ]);
  const q = {
    ...full,
    state: (() => {
      const st = readState(full.state)!;
      return st.vatFranchise === franchise
        ? full.state
        : JSON.stringify({ ...st, vatFranchise: franchise });
    })(),
    revisions: full.revisions.filter(
      (r, i) =>
        i < RECENT_REVISIONS_SENT_TO_PAGE || r.publishedNumber || r.pdfGeneratedAt,
    ),
  };
  const headers = { "Set-Cookie": cookie };
  return data({
    q,
    demo: c.demo,
    embedded: c.embedded,
    admin: c.embedded || c.user?.role === "admin",
    shop: c.shop,
    actor: c.actor,
    billingMode: billingMode(c.shop),
    odooUrl: c.demo ? null : odooPublicUrl(),
    share,
    decision,
    signPreview: preview,
    supplier: (({ legalName, companyNumber, vat }) => ({ legalName, companyNumber, vat }))(companyIdentity()),
    feedbacks,
    orders: orders?.projects[0] ?? null,
    ordersEditable: !isExternal(c),
    issues,
    canQuote: canCreateQuotes(c),
    signerName: c.user?.name ?? "",
    canSign,
    firmMissing: firm ? firmMissing(firm) : [],
    previewSeller: seller,
    leadTimes,
    directOrder,
  }, { headers });
}
export const clientAction = (args: ClientActionFunctionArgs) =>
  keepFormOnNetworkError<Awaited<ReturnType<typeof action>>>(args);
export const shouldRevalidate = skipRevalidateWhenOffline;

const signer = (c: Awaited<ReturnType<typeof context>>) =>
  c.user ? { id: c.user.id, role: c.user.role, name: c.user.name } : null;

async function canSignQuote(
  ownerId: number | null,
  c: Awaited<ReturnType<typeof context>>,
) {
  if (!ownerId) return !c.user || c.user.role === "admin";
  const owner = await db.user.findUnique({
    where: { id: ownerId },
    select: { role: true, house: true },
  });
  if (owner?.role === "architect")
    return c.user?.id === ownerId || (owner.house && Boolean(c.user?.team?.includes(ownerId)));
  return !c.user || c.user.role === "admin";
}

function externalState<S extends Parameters<typeof lockPrices>[0] & { customerId: string | null }>(
  s: S,
): S {
  return { ...lockPrices(s), customerId: null };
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
    ["accept-order", "billing-request", "billing-retry", "billing-simulate", "preview", "convert", "reconcile"].includes(intent)
  )
    requireAdmin(c);
  try {
    if (intent === "accept-order") {
      await preflightBilling(c.shop, id);
      await acceptOrder(c.shop, id, version, c.admin);
      const q = await getQuote(c.shop, id);
      if (fiscalTotals(quoteSchema.parse(JSON.parse(q.state))).deposit)
        await requestBilling(c.shop, id, "deposit", c.actor);
      return {
        ok: c.demo
          ? "Commande simulée. Demande d’acompte enregistrée."
          : "Commande confirmée. Demande d’acompte enregistrée.",
      };
    }
    if (intent === "billing-request") {
      const kind = String(form.get("kind")) as BillingKind;
      if (!billingKinds.includes(kind)) throw Error("Échéance inconnue.");
      await requestBilling(
        c.shop,
        id,
        kind,
        c.actor,
        form.get("milestoneConfirmed") === "true",
      );
      return { ok: "Demande de brouillon Odoo enregistrée." };
    }
    if (intent === "billing-retry") {
      await retryBilling(c.shop, id, String(form.get("requestId")));
      return { ok: "Demande remise en attente." };
    }
    if (intent === "billing-simulate") {
      await simulateBilling(c.shop, id, String(form.get("stage")));
      return { ok: "Étape Odoo simulée. Aucun paiement réel." };
    }
    if (intent === "trash") {
      await trashQuote(c.shop, id, version);
      return redirect(
        `${c.embedded ? "/app" : "/app/devis"}?supprime=${id}`,
      );
    }
    if (intent === "restore-trash") {
      await restoreTrashedQuote(c.shop, id, version);
      return { ok: "Devis restauré depuis la corbeille." };
    }
    if (intent === "unarchive") {
      await unarchiveQuote(c.shop, id, version);
      return { ok: "Devis restauré." };
    }
    if (intent === "prepare" || intent === "refresh-pdf") {
      const raw = intent === "refresh-pdf"
        ? (await getQuote(c.shop, id)).state
        : String(form.get("state"));
      if (raw.length > 1000000) throw Error("Devis trop volumineux.");
      const parsed = {
        ...quoteSchema.parse(JSON.parse(raw)),
        hideDiscounts: false,
      };
      let checked: typeof parsed;
      try {
        checked = await verifyCataloguePrices(c.admin, parsed);
      } catch (e) {
        if (!(e instanceof PriceUnverified) || intent === "refresh-pdf") throw e;
        await saveQuote(c.shop, id, version, isExternal(c) ? externalState(parsed) : parsed);
        return { error: e.message };
      }
      const state = isExternal(c) ? externalState(checked) : checked;
      if (!state.client.trim())
        throw Error("Choisissez un client avant de préparer le PDF.");
      const v = await saveQuote(c.shop, id, version, state, intent === "refresh-pdf");
      await publishQuote(c.shop, id, v, c.admin);
      try {
        await quotePdf(c.shop, id, v);
      } catch (e) {
        return {
          ok:
            e instanceof PdfPending && e.status.state !== "failed"
              ? "Votre PDF est en préparation. La version est figée et conservée dans l’historique ; il se télécharge dans un instant."
              : "Votre PDF n’a pas pu être produit pour l’instant. La version est figée et conservée dans l’historique : réessayez avec « Télécharger le PDF ».",
          pdfPending: v,
        };
      }
      return {
        ok: "Votre PDF est prêt. La version est conservée dans l’historique.",
      };
    }
    if (intent === "photos") {
      const q = await getQuote(c.shop, id);
      if (q.version !== version || q.status !== "draft") throw Error("Rechargez le devis avant de compléter ses photos.");
      const state = quoteSchema.parse(JSON.parse(q.state));
      const lines = [...state.groups.flatMap(g => g.items.flatMap(i => [i, ...(i.parts ?? [])])), ...state.extras];
      const ids = [...new Set(lines.filter(l => !l.image && l.variantId).map(l => l.variantId!))];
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
      return { ok: count ? `${count} photo(s) ajoutée(s). Préparez un nouveau PDF pour les inclure.` : "Aucune photo supplémentaire disponible dans Shopify." };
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
      return { ok: "Devis enregistré.", version: saved };
    }
    if (intent === "apply-feedback") {
      await applyFeedback(c.shop, id, version, Number(form.get("feedback")));
      return { ok: "Choix du client repris. Vérifiez le devis, puis préparez le PDF de la nouvelle version." };
    }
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
      return {
        ok: "Lien créé. Envoyez-le à votre client maintenant : il ne sera plus affiché.",
        shareUrl: `${new URL(request.url).origin}/d/${token}`,
      };
    }
    if (intent === "sign") {
      await signDecision(c.shop, id, signer(c), {
        firstName: form.get("firstName") ?? "",
        lastName: form.get("lastName") ?? "",
        confirm: form.get("confirm") ?? "",
        seal: form.get("seal") ?? "",
      }, c.admin);
      return { ok: "Contresigné. Mikado Deco a reçu la commande pour facturation." };
    }
    if (intent === "order-direct") {
      await orderDirect(c.shop, id, version, signer(c), Object.fromEntries(form), {
        ip: clientIp(request),
        agent: request.headers.get("user-agent") || "",
        admin: c.admin,
      });
      return { ok: "Commande transmise à Mikado Deco pour facturation." };
    }
    if (intent === "reopen") {
      await reopenDecision(c.shop, id, signer(c));
      return { ok: "Devis rouvert. Le lien est retiré ; préparez une nouvelle version." };
    }
    if (intent === "share-email") {
      const { to } = await sendShareToClient(c.shop, id, version, {
        url: form.get("url"),
        message: form.get("message"),
      });
      return { ok: `Proposition envoyée à ${to}, au nom de votre bureau.`, sentTo: to };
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
      return { ok: "Révision figée. Son PDF est disponible." };
    }
    if (intent === "sent") {
      await markSent(c.shop, id, version);
      return { ok: "Envoi déclaré." };
    }
    if (intent === "restore") {
      await restoreRevision(
        c.shop,
        id,
        version,
        Number(form.get("sourceVersion")),
      );
      return { ok: "Ancienne sauvegarde reprise dans un nouveau brouillon." };
    }
    if (intent === "archive") {
      await archiveQuote(c.shop, id, version, readLoss(form));
      return redirect("/app/devis");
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
    if (e instanceof OrderAddressError) return { error: e.message, field: e.field };
    return {
      error:
        e instanceof Error && e.name === "ZodError"
          ? "Vérifiez les champs du devis."
          : publicMessage(e, "devis"),
    };
  }
}
function useKeyRemountedOnOutsideVersion(q: {
  id: number;
  version: number;
  state: string;
}) {
  const statesWeSaved = useRef(new Set<string>()),
    versionsOurSavesReturned = useRef(new Set<number>()),
    shown = useRef({ id: q.id, version: q.version }),
    [remounts, setRemounts] = useState(0);
  for (const f of useFetchers()) {
    if (f.formData?.get("intent") === "save")
      statesWeSaved.current.add(String(f.formData.get("state")));
    const v = (f.data as { version?: unknown } | undefined)?.version;
    if (typeof v === "number") versionsOurSavesReturned.current.add(v);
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
  const { t: tt } = useT();
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const editorKey = useKeyRemountedOnOutsideVersion(data.q);
  const rooms = useMemo(() => {
    const state = readState(data.q.state);
    return state ? quoteSections(state, { empty: true }).map((x) => ({ id: x.id, title: x.title })) : [];
  }, [data.q.state]);
  const [catalogue, setCatalogue] = useState(false);
  const [alternative, setAlternative] = useState<CatalogueTarget | null>(null);
  const chooseAlternative = (t: CatalogueTarget | null) => {
    if (t?.refine) {
      setAlternative((cur) =>
        cur && cur.group === t.group && cur.mode === t.mode ? t : cur,
      );
      return;
    }
    setAlternative(t);
    if (t?.quiet) return;
    if (t) {
      setCatalogue(true);
      if (matchMedia("(pointer: fine)").matches)
        requestAnimationFrame(() =>
        document
          .querySelector<HTMLInputElement>('.catalogue-pane input[type="search"]')
          ?.focus({ preventScroll: true }),
      );
    } else if (matchMedia("(max-width: 1000px)").matches) setCatalogue(false);
  };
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
  const editable =
    data.q.status === "draft" &&
    !["creating", "uncertain", "complete"].includes(
      data.q.conversion?.status || "",
    );
  if (data.embedded || !editable || !data.canQuote)
    return (
      <Editor key={editorKey} {...data} result={result} />
    );
  const editor = (
    <Editor
      key={editorKey}
      {...data}
      result={result}
      catalogueTarget={alternative}
      onCatalogueTarget={chooseAlternative}
    />
  );
  return (
    <div className={`quote-workspace${catalogue ? " catalogue-open" : ""}`}>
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
