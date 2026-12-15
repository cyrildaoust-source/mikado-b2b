import { useEffect, useState } from "react";
import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { context, requireAdmin } from "../services/context.server";
import { readForm } from "../services/form.server";
import { purgeAllowed, purgeQuotes, PurgeRefused, resetPro } from "../services/purge.server";
import { PURGE_WORD, RESET_WORD } from "../domain/purge";
import { publicMessage } from "../services/errors.server";
import { pageTitle } from "../domain/brand";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { toast } from "sonner";
import { DownloadIcon } from "lucide-react";
import db from "../db.server";
import { MIKADO_CONTACT } from "../domain/seller";
import { REFERRAL_MONTHS, REFERRAL_RATE } from "../domain/referral";
import { billingMode } from "../services/billing-v2.server";
import { classOverview } from "../services/class-overview.server";
import { classesSummary } from "../components/account/ClassesDialog";

/**
 * Réglages de l'admin (audit du 14/12/2026, constat 17 ; relecture, constats
 * 10 et 18) : société, devis et factures, paliers, parrainage, puis la zone
 * dangereuse en bas. Les effacements restent réservés au compte
 * administrateur et, en production, coupés (constat 46). Chacun s'ouvre dans
 * une fenêtre qui rappelle ce qui part et propose la sauvegarde.
 */
export const meta = () => [{ title: pageTitle("Réglages") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const gone = { role: { not: "admin" } };
  const [overview, quotes, shopify, users, firms, requests, last] = await Promise.all([
    classOverview(c.shop),
    db.quote.count({ where: { shop: c.shop } }),
    db.conversion.count({ where: { quote: { shop: c.shop } } }),
    db.user.count({ where: gone }),
    db.firmProfile.count({ where: { user: gone } }),
    db.referralRequest.count(),
    // Format réel des numéros (relecture 5, défaut 24) : le dernier devis numéroté.
    db.quote.findFirst({
      where: { shop: c.shop, number: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { number: true },
    }),
  ]);
  return {
    purge: purgeAllowed(),
    billing: billingMode(c.shop),
    lastNumber: last?.number ?? null,
    ...overview,
    // Ce que chaque effacement emporte, rappelé dans sa fenêtre (constat 18).
    counts: { quotes, shopify, users, firms, requests },
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const form = await readForm(request),
    intent = String(form.get("intent"));
  if (intent === "purge-quotes") {
    if (String(form.get("confirm") || "").trim().toUpperCase() !== PURGE_WORD)
      return { error: `Recopiez ${PURGE_WORD} pour confirmer.` };
    let n: number;
    try {
      n = await purgeQuotes(c.shop, c.actor);
    } catch (e) {
      if (e instanceof PurgeRefused) return { error: e.message };
      throw e;
    }
    return {
      ok: n
        ? `${n} devis supprimé${n > 1 ? "s" : ""}. La numérotation repart à zéro.`
        : "Il n'y avait aucun devis.",
    };
  }
  if (intent === "reset") {
    if (String(form.get("confirm") || "").trim().toUpperCase() !== RESET_WORD)
      return { error: `Recopiez ${RESET_WORD} pour confirmer.` };
    try {
      const r = await resetPro(c.shop, c.actor);
      return {
        ok: `Effacé : ${r.quotes} devis${r.shopify ? ` (dont ${r.shopify} déjà passés en commande Shopify, qui restent dans Shopify)` : ""}, ${r.users} accès, ${r.firms} fiches bureau, ${r.requests} demandes d'accès. Il ne reste que le compte de l'équipe.`,
      };
    } catch (e) {
      return { error: publicMessage(e, "reset") };
    }
  }
  return { error: "Action inconnue." };
}

export default function Settings() {
  const { purge, billing, classes, counts, lastNumber } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  useEffect(() => {
    if (result && "ok" in result) toast.success(result.ok);
  }, [result]);
  const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
  return (
    <main id="contenu" className="workspace settings-page">
      <header className="list-header">
        <div>
          <h1>Réglages</h1>
        </div>
      </header>
      {result && "error" in result && (
        <p role="alert" className="error">
          {result.error}
        </p>
      )}
      <div className="grid max-w-3xl gap-6">
        <SettingsSection title="Société">
          <Facts
            rows={[
              ["Nom", "Mikado Deco"],
              ["Adresse", `${MIKADO_CONTACT.address}, 1180 Uccle`],
              ["E-mail", MIKADO_CONTACT.email],
              ["Site", MIKADO_CONTACT.website],
            ]}
          />
        </SettingsSection>
        <SettingsSection title="Devis et factures">
          <Facts
            rows={[
              ["Numéro de devis", `Initiales du bureau, année, numéro${lastNumber ? ` : ${lastNumber}` : ""}`],
              ["TVA", "21 % sur les produits taxables"],
              [
                "Factures",
                billing === "live"
                  ? "Créées dans Odoo, numérotées par Odoo"
                  : billing === "simulation"
                    ? "Odoo simulé (démonstration) : numéros fictifs"
                    : "Odoo désactivé : numéro saisi à la main depuis Odoo",
              ],
            ]}
          />
        </SettingsSection>
        {/* Paliers : le tableau vit sur Architectes seul ; ici, une ligne et
            le lien (relecture du 15/12/2026, défaut 24). */}
        <SettingsSection
          title="Paliers"
          action={
            <Button variant="outline" size="sm" asChild>
              <Link to="/app/utilisateurs#paliers">Voir les paliers</Link>
            </Button>
          }
        >
          <Facts rows={[["Remises pro", classesSummary(classes)]]} />
        </SettingsSection>
        <SettingsSection
          title="Parrainage"
          action={
            <Button variant="outline" size="sm" asChild>
              <Link to="/app/parrainage">Voir les parrainages</Link>
            </Button>
          }
        >
          <Facts
            rows={[
              ["Commission", `${REFERRAL_RATE} % de la marchandise HTVA facturée au filleul`],
              ["Durée", `${REFERRAL_MONTHS} mois à partir de l'ouverture de son compte`],
            ]}
          />
        </SettingsSection>
        {purge && (
          <section
            className="grid gap-4 rounded-xl border border-destructive/40 p-4 sm:p-6"
            aria-labelledby="danger-title"
          >
            <h2 id="danger-title" className="text-base font-semibold text-destructive">
              Zone dangereuse
            </h2>
            <div className="grid divide-y divide-border">
              <DangerRow
                title="Vider tous les devis"
                text="Supprime tous les devis. Shopify intact"
                label="Vider les devis…"
                intent="purge-quotes"
                word={PURGE_WORD}
                lost={[
                  plural(counts.quotes, "devis, avec ses versions, liens client, acceptations et mood board", "devis, avec leurs versions, liens client, acceptations et mood boards"),
                  "La numérotation repart à zéro",
                ]}
                confirmLabel="Supprimer tous les devis"
                result={result}
              />
              <DangerRow
                title="Repartir de zéro"
                text="Supprime devis et accès, sauf l'équipe. Shopify intact"
                label="Tout effacer…"
                intent="reset"
                word={RESET_WORD}
                lost={[
                  plural(counts.quotes, "devis", "devis") +
                    (counts.shopify ? ` (dont ${counts.shopify} déjà en commande Shopify, qui restent dans Shopify)` : ""),
                  plural(counts.users, "accès architecte ou Mikado Studio", "accès architectes et Mikado Studio"),
                  plural(counts.firms, "fiche bureau", "fiches bureau"),
                  plural(counts.requests, "demande d'accès", "demandes d'accès"),
                ]}
                confirmLabel="Tout effacer sauf l'équipe"
                result={result}
              />
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

function SettingsSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const id = `reglages-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <section className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:p-6" aria-labelledby={id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-base font-semibold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="m-0 grid divide-y divide-border">
      {rows.map(([k, v]) => (
        <div key={k} className="grid gap-1 py-2.5 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
          <dt className="text-sm text-muted-foreground">{k}</dt>
          <dd className="m-0 text-sm [overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Un effacement (constat 18) : bouton rouge secondaire, puis une fenêtre qui
 * rappelle ce qui part, propose la sauvegarde et demande de recopier le mot.
 */
function DangerRow({
  title,
  text,
  label,
  intent,
  word,
  lost,
  confirmLabel,
  result,
}: {
  title: string;
  text: string;
  label: string;
  intent: string;
  word: string;
  lost: string[];
  confirmLabel: string;
  result: ReturnType<typeof useActionData<typeof action>>;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const sending = navigation.formData?.get("intent") === intent;
  // Réponse reçue : la fenêtre se ferme, le mot recopié ne reste pas.
  useEffect(() => {
    if (!result) return;
    setOpen(false);
    setTyped("");
  }, [result]);
  const fieldId = `confirm-${intent}`;
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0">
      <div className="grid min-w-0 gap-1">
        <h3 className="text-sm font-medium">{title}</h3>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
      <Button
        variant="outline"
        type="button"
        className="border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive"
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      <AlertDialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setTyped("");
        }}
      >
        <AlertDialogContent>
          <Form method="post" className="grid gap-4">
            <input type="hidden" name="intent" value={intent} />
            <AlertDialogHeader>
              <AlertDialogTitle>{title} ?</AlertDialogTitle>
              <AlertDialogDescription>Définitif. Shopify n'est pas touché. Sont supprimés :</AlertDialogDescription>
            </AlertDialogHeader>
            <ul className="m-0 grid list-disc gap-1 pl-5 text-sm">
              {lost.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted p-3 text-sm">
              <span>Sauvegarde JSON des comptes et des devis</span>
              <Button variant="outline" size="sm" asChild>
                <a href="/app/utilisateurs/sauvegarde" download>
                  <DownloadIcon aria-hidden="true" />
                  Télécharger
                </a>
              </Button>
            </div>
            <div className="grid gap-2">
              <Label htmlFor={fieldId}>Recopiez {word} pour confirmer</Label>
              <Input
                id={fieldId}
                name="confirm"
                autoComplete="off"
                required
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel type="button">Annuler</AlertDialogCancel>
              <Button
                variant="destructive"
                type="submit"
                disabled={busy || typed.trim().toUpperCase() !== word}
              >
                {sending ? "Suppression…" : confirmLabel}
              </Button>
            </AlertDialogFooter>
          </Form>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
