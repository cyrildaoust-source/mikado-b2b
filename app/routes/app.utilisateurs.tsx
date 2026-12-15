import { EmptyState } from "~/components/ui/empty";
import { Users as UsersIcon } from "lucide-react";
import { dateFiche } from "~/lib/dates";
import { formatDate } from "~/lib/dates";
import { professionLabel } from "../domain/practice";
import { useEffect, useRef, useState } from "react";
import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  useNavigation,
  useSearchParams,
  useSubmit,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { Modal } from "../components/quote/Modal";
import { ConfirmAction, useConfirm } from "../components/ui/ConfirmAction";
import { ArchitectClassPick } from "../components/account/ArchitectClassPick";
import { ClassesDialog, ClassesTable, type Klass } from "../components/account/ClassesDialog";
import { useSettled } from "../components/ui/undo";
import type { UndoAction } from "../lib/undo";
import { toast } from "sonner";
import { CopyIcon, MailIcon, MoreHorizontalIcon, PlusIcon, SendIcon } from "lucide-react";
import { Textarea } from "~/components/ui/textarea";
import { FormField } from "~/components/ui/form-field";
import { cn } from "~/lib/utils";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "~/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { Label } from "~/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { z } from "zod";
import db from "../db.server";
import { context, requireAdmin } from "../services/context.server";
import {
  INVITE_DAYS,
  createInvite,
  normalizeEmail,
  refusedAdmin,
  retireOtherAdmins,
} from "../services/auth.server";
import { readForm } from "../services/form.server";
import { confirmIdentity } from "../services/identity.server";
import { audit } from "../services/audit-log.server";
import { acceptedHistory, byOffice, listClasses } from "../services/classes.server";
import { officeMap } from "../services/office.server";
import { baseClassId, firstName, loyaltyStatus, percent } from "../domain/dashboard";
import { money } from "../domain/format";
import { APP_NAME, pageTitle } from "../domain/brand";
import { mikadoAlertEmail, sendMail } from "../services/mail.server";
import { withFullName } from "../domain/person";
import { publicMessage } from "../services/errors.server";
import { Champ, useVerification } from "../components/form/Champ";
import { EMAIL_MESSAGE, EMAIL_PATTERN } from "../domain/form-messages";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { InfoTip } from "~/components/ui/info-tip";
import { accessState, type AccessState } from "../domain/access-state";

export const meta = () => [{ title: pageTitle("Architectes") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  // Un seul compte administrateur : tout autre est désactivé (Cyril, 03/12/2026).
  await retireOtherAdmins();
  const users = await db.user.findMany({
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      house: true,
      active: true,
      lastLoginAt: true,
      passwordHash: true,
      identityVerifiedAt: true,
      officeId: true,
      classId: true,
      createdAt: true,
      practice: {
        select: { profession: true, professionOther: true, completedAt: true },
      },
    },
  });
  const now = new Date();
  const [classes, raw, offices, unsent, quotes, lastQuotes] = await Promise.all([
    listClasses(),
    acceptedHistory(c.shop, null, now),
    officeMap(),
    // Constat 88 : liens de bienvenue qui ne sont pas partis.
    db.auditLog.findMany({ where: { kind: "welcome.failed" }, select: { ref: true } }),
    // Devis récents du panneau d'une personne (relecture du 14/12/2026, constat 13).
    db.quote.findMany({
      where: { shop: c.shop, ownerId: { not: null }, status: { not: "deleted" } },
      orderBy: { updatedAt: "desc" },
      take: 300,
      select: { id: true, ownerId: true, number: true, title: true, updatedAt: true },
    }),
    // Dernier devis de chaque personne : l'état se fonde sur l'activité réelle
    // (relecture 5, défaut 21).
    db.quote.groupBy({
      by: ["ownerId"],
      where: { shop: c.shop, ownerId: { not: null } },
      _max: { updatedAt: true },
    }),
  ]);
  const lastQuoteOf = new Map(lastQuotes.map((q) => [q.ownerId, q._max.updatedAt]));
  const recentOf = (id: number) =>
    quotes
      .filter((q) => q.ownerId === id)
      .slice(0, 3)
      .map(({ ownerId, ...q }) => q);
  const failed = new Set(unsent.map((l) => Number(l.ref)));
  // Statut par bureau : un collègue a le statut et le chiffre de son bureau.
  const history = byOffice(raw, offices, users.map((u) => u.id));
  const ownerOf = (id: number) => offices.get(id) ?? id;
  const byId = new Map(users.map((u) => [u.id, u]));
  return {
    users: users.map(({ passwordHash, createdAt, identityVerifiedAt, officeId, practice, ...u }) => {
      const head = byId.get(ownerOf(u.id));
      const status = loyaltyStatus(
        classes,
        head?.classId ?? u.classId,
        history.get(u.id) || [],
        head?.createdAt ?? createdAt,
        now,
      );
      return {
        ...u,
        /** Bureau rejoint : le nom de la personne qui l'a créé. */
        officeOf: offices.has(u.id) ? (head?.name ?? null) : null,
        ready: !!passwordHash,
        state: accessState({
          active: u.active,
          hasPassword: !!passwordHash,
          lastLoginAt: u.lastLoginAt,
          lastQuoteAt: lastQuoteOf.get(u.id) ?? null,
        }),
        // Profession et questionnaire (Cyril, 13/12/2026).
        profession: practice?.profession
          ? professionLabel(practice.profession, practice.professionOther)
          : null,
        practiceDone: Boolean(practice?.completedAt),
        welcomeFailed: !passwordHash && failed.has(u.id),
        // Constat 61 : un collègue suit la vérification de son bureau.
        toVerify:
          u.role !== "admin" &&
          !(officeId ? byId.get(officeId)?.identityVerifiedAt : identityVerifiedAt),
        volume: status.volume,
        current: status.current,
        recent: recentOf(u.id),
        guarantee: status.guarantee,
      };
    }),
    classes,
    me: c.user?.id ?? null,
    inviteDays: INVITE_DAYS,
  };
}

const newUser = z.object({
  name: z.string().trim().min(1).max(150),
  email: z.string().trim().email().max(250),
  // Type d'accès : architecte, compte boutique de Mikado Deco (fait des devis,
  // facturés au client) ou équipe (tableau de bord, règle l'outil).
  kind: z.enum(["architect", "house"]).default("architect"),
});

/** Personnes invitées d'un coup, au plus (relecture 3, « atteindre 9 » C, W5). */
const INVITE_MAX = 10;

/**
 * E-mail d'invitation, le même pour une création et pour « Renvoyer
 * l'invitation ». Le mot de Mikado Deco, facultatif, passe après le bonjour.
 */
function inviteMail(name: string, link: string, mode: "activation" | "recovery", message = "") {
  return [
    `Bonjour ${firstName(name) || name},`,
    "",
    ...(message ? [message, ""] : []),
    mode === "activation"
      ? `Votre accès à ${APP_NAME} est prêt.`
      : `Voici un lien pour choisir un nouveau mot de passe ${APP_NAME}.`,
    `Choisissez votre mot de passe avec ce lien, valable ${INVITE_DAYS} jours :`,
    link,
    "",
    "Une question ? Répondez à cet e-mail.",
    "",
    APP_NAME,
  ].join("\n");
}

// L'adresse de la page ouverte : un lien créé sur une Preview mène à cette Preview.
function inviteUrl(request: Request, token: string) {
  return `${new URL(request.url).origin}/invitation/${token}`;
}

const classInput = z.object({
  name: z.string().trim().min(1).max(60),
  // Saisie belge : « 12,5 » comme « 12.5 ».
  discount: z.coerce.number().min(0).max(100),
  threshold: z.coerce.number().min(0).max(100000000),
});
function readClass(form: FormData, suffix = "") {
  const raw = (k: string) =>
    String(form.get(k + suffix) ?? "")
      .replace(/\s/g, "")
      .replace(",", ".");
  return classInput.safeParse({
    name: form.get("name" + suffix),
    discount: raw("discount"),
    threshold: raw("threshold") || "0",
  });
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const form = await readForm(request),
    // Bouton « × » d'une ligne du tableau des statuts : il porte l'id à supprimer.
    intent = form.get("delete") ? "class-delete" : String(form.get("intent"));
  // Tableau des statuts : un seul « Enregistrer » pour toutes les lignes
  // (audit du 14/12/2026, constat 17), et la ligne nouvelle si elle est remplie.
  if (intent === "classes-save") {
    const ids = form.getAll("cls").map(Number).filter(Number.isSafeInteger);
    const rows = ids.map((id) => ({ id, parsed: readClass(form, `-${id}`) }));
    const fresh = String(form.get("name-new") ?? "").trim() ? readClass(form, "-new") : null;
    if (rows.some((r) => !r.parsed.success) || (fresh && !fresh.success))
      return { error: "Vérifiez le nom, la remise (0 à 100 %) et le montant du palier." };
    const data = (p: z.infer<typeof classInput>) => ({
      name: p.name,
      discount: p.discount,
      threshold: Math.round(p.threshold * 100),
    });
    const before = new Map(
      (await db.architectClass.findMany({ where: { id: { in: ids } } })).map((k) => [k.id, k]),
    );
    let changed = 0;
    for (const r of rows) {
      const next = data(r.parsed.data!);
      const was = before.get(r.id);
      if (!was || (was.name === next.name && was.discount === next.discount && was.threshold === next.threshold))
        continue;
      await db.architectClass.update({ where: { id: r.id }, data: next });
      await audit({ kind: "class.update", actor: c.actor, ref: r.id, detail: { discount: next.discount, threshold: next.threshold } });
      changed += 1;
    }
    if (fresh?.success) {
      const made = await db.architectClass.create({ data: data(fresh.data) });
      await audit({ kind: "class.create", actor: c.actor, ref: made.id, detail: { discount: made.discount, threshold: made.threshold } });
      return { ok: `Palier ${made.name} créé.` };
    }
    return { ok: changed ? "Paliers enregistrés." : "Rien n'a changé." };
  }
  if (intent === "class-create" || intent === "class-update") {
    const parsed = readClass(form);
    if (!parsed.success)
      return { error: "Vérifiez le nom, la remise (0 à 100 %) et le montant du palier." };
    const data = {
      name: parsed.data.name,
      discount: parsed.data.discount,
      threshold: Math.round(parsed.data.threshold * 100),
    };
    if (intent === "class-create") {
      const made = await db.architectClass.create({ data });
      await audit({ kind: "class.create", actor: c.actor, ref: made.id, detail: { discount: data.discount, threshold: data.threshold } });
      return { ok: `Palier ${data.name} créé.` };
    }
    const id = Number(form.get("id"));
    if (!Number.isSafeInteger(id)) return { error: "Palier introuvable." };
    const done = await db.architectClass.updateMany({ where: { id }, data });
    if (done.count)
      await audit({ kind: "class.update", actor: c.actor, ref: id, detail: { discount: data.discount, threshold: data.threshold } });
    return done.count
      ? { ok: `Palier ${data.name} enregistré.` }
      : { error: "Palier introuvable." };
  }
  if (intent === "class-delete") {
    const id = Number(form.get("delete") || form.get("id"));
    if (!Number.isSafeInteger(id)) return { error: "Palier introuvable." };
    // Le palier de base ne se supprime pas (relecture 4, défaut 22).
    const all = await db.architectClass.findMany({ select: { id: true, threshold: true, discount: true } });
    if (baseClassId(all) === id)
      return { error: "Le palier de base ne se supprime pas : sans lui, aucun architecte n'a de remise." };
    const done = await db.architectClass.deleteMany({ where: { id } });
    if (done.count) await audit({ kind: "class.delete", actor: c.actor, ref: id });
    return done.count
      ? {
          ok: "Palier supprimé. Ses architectes suivent maintenant leur chiffre.",
        }
      : { error: "Palier introuvable." };
  }
  if (intent === "user-class") {
    const id = Number(form.get("id")),
      raw = String(form.get("classId") || ""),
      classId = raw ? Number(raw) : null;
    if (
      !Number.isSafeInteger(id) ||
      (classId !== null &&
        !(await db.architectClass.findUnique({ where: { id: classId } })))
    )
      return { error: "Palier ou accès introuvable." };
    const done = await db.user.updateMany({ where: { id }, data: { classId } });
    if (done.count) await audit({ kind: "account.class", actor: c.actor, ref: id, detail: { classId } });
    return done.count
      ? { ok: "Palier enregistré." }
      : { error: "Accès introuvable." };
  }
  // Invitation (relecture 3, « atteindre 9 » C, W5 Render) : une ou plusieurs
  // personnes d'un coup, chacune reçoit son e-mail avec son lien ; le lien
  // d'un e-mail qui ne part pas reste à copier.
  if (intent === "create") {
    const kind = form.get("kind");
    const message = String(form.get("message") ?? "").trim().slice(0, 1000);
    const people = Array.from({ length: INVITE_MAX }, (_, i) => ({
      firstName: String(form.get(`firstName-${i}`) ?? ""),
      lastName: String(form.get(`lastName-${i}`) ?? ""),
      email: String(form.get(`email-${i}`) ?? ""),
    })).filter((p) => (p.firstName + p.lastName + p.email).trim());
    if (!people.length) return { error: "Indiquez au moins une personne." };
    const parsed = people.map((p) => newUser.safeParse(withFullName({ ...p, kind })));
    if (parsed.some((p) => !p.success))
      return { error: "Vérifiez le prénom, le nom et l'e-mail de chaque personne." };
    const rows = parsed.map((p) => ({ ...p.data!, email: normalizeEmail(p.data!.email) }));
    if (new Set(rows.map((r) => r.email)).size !== rows.length)
      return { error: "Une même adresse figure deux fois." };
    const taken = await db.user.findMany({ where: { email: { in: rows.map((r) => r.email) } }, select: { email: true } });
    if (taken.length)
      return {
        error: taken.length > 1
          ? `Ces adresses ont déjà un accès : ${taken.map((t) => t.email).join(", ")}.`
          : `${taken[0].email} a déjà un accès.`,
      };
    const unsent: { name: string; link: string }[] = [];
    for (const r of rows) {
      const user = await db.user.create({
        data: {
          name: r.name,
          email: r.email,
          // Jamais de second administrateur depuis cet écran.
          role: "architect",
          house: r.kind === "house",
          // Créé par Mikado Deco : rattachement vérifié (constat 61).
          identityVerifiedAt: new Date(),
        },
      });
      await audit({ kind: "account.create", actor: c.actor, ref: user.id, detail: { house: user.house } });
      const link = inviteUrl(request, await createInvite(user.id));
      const sent = await sendMail({
        to: [user.email],
        subject: `Votre accès à ${APP_NAME}`,
        text: inviteMail(user.name, link, "activation", message),
        replyTo: mikadoAlertEmail(),
      });
      await audit({ kind: "account.invite-mail", actor: c.actor, ref: user.id, detail: { mode: "activation", sent: sent.sent } });
      if (!sent.sent) unsent.push({ name: user.name, link });
    }
    const n = rows.length;
    const who = n > 1 ? `${n} personnes` : rows[0].name;
    if (!unsent.length) return { ok: `Invitation envoyée à ${who}.` };
    if (n === 1)
      return { ok: `Accès créé pour ${who}. L'e-mail n'est pas parti : copiez le lien.`, link: unsent[0].link };
    return {
      ok: `${n} accès créés. ${unsent.length} e-mail${unsent.length > 1 ? "s ne sont" : " n'est"} pas parti${unsent.length > 1 ? "s" : ""} : copiez les liens.`,
      links: unsent,
    };
  }
  const id = Number(form.get("id"));
  const user = Number.isSafeInteger(id)
    ? await db.user.findUnique({ where: { id } })
    : null;
  if (!user) return { error: "Accès introuvable." };
  if (intent === "invite" && refusedAdmin(user))
    return { error: "Aucun lien pour un autre compte administrateur." };
  // « Renvoyer l'invitation » (constat 13) : nouveau lien, envoyé par e-mail.
  // L'e-mail qui ne part pas laisse le lien à copier.
  if (intent === "invite-mail") {
    if (refusedAdmin(user)) return { error: "Aucun lien pour un autre compte administrateur." };
    const mode = user.passwordHash ? "recovery" : "activation";
    const link = inviteUrl(request, await createInvite(user.id, mode));
    const sent = await sendMail({
      to: [user.email],
      subject: `Votre accès à ${APP_NAME}`,
      text: inviteMail(user.name, link, mode),
      replyTo: mikadoAlertEmail(),
    });
    await audit({ kind: "account.invite-mail", actor: c.actor, ref: user.id, detail: { mode, sent: sent.sent } });
    return sent.sent
      ? { ok: `Invitation renvoyée à ${user.email}. Les liens précédents ne fonctionnent plus.` }
      : { ok: `L'e-mail n'est pas parti : copiez le lien pour ${user.name}.`, link };
  }
  if (intent === "invite") {
    const mode = user.passwordHash ? "recovery" : "activation";
    // Compte déjà activé : lien de secours, qui remplace le mot de passe.
    const link = inviteUrl(request, await createInvite(user.id, mode));
    await audit({ kind: "account.invite-link", actor: c.actor, ref: user.id, detail: { mode } });
    return {
      ok: `Nouveau lien pour ${user.name}. Les liens précédents ne fonctionnent plus.`,
      link,
    };
  }
  // Type d'accès corrigé après coup (Cyril, 05/12/2026) : un compte créé en
  // architecte pour la boutique passe en compte boutique, et inversement. Les
  // devis déjà contresignés gardent leur facturation.
  if (intent === "kind") {
    if (user.role !== "architect")
      return { error: "Seul un accès architecte ou boutique change de type." };
    const toHouse = !user.house;
    if (
      toHouse &&
      (user.officeId || (await db.user.count({ where: { officeId: user.id } })))
    )
      return {
        error: `${user.name} fait partie d'un bureau avec des collègues : un compte Mikado Studio n'en a pas.`,
      };
    // Constat 68 : les versions déjà publiées gardent leur débiteur figé.
    // Une acceptation qui attend la contresignature avec un débiteur lu sur
    // le compte (version ancienne) bloque le changement.
    const pending = await db.quoteDecision.count({
      where: { status: "accepted", quote: { ownerId: user.id }, revision: { debtor: null } },
    });
    if (pending)
      return {
        error: `${user.name} a ${pending} acceptation${pending > 1 ? "s" : ""} en attente de contresignature émise${pending > 1 ? "s" : ""} avant le figement du débiteur : faites-la${pending > 1 ? "s" : ""} contresigner ou rouvrir avant de changer le type.`,
      };
    await db.user.update({ where: { id }, data: { house: toHouse } });
    await audit({ kind: "account.kind", actor: c.actor, ref: user.id, detail: { house: toHouse } });
    return {
      ok: `${
        toHouse
          ? `${user.name} est maintenant un compte Mikado Studio : sans remise pro, ses prochains devis sont facturés au client et partagés avec l'équipe Mikado Studio.`
          : `${user.name} est maintenant un accès architecte.`
      } Les versions déjà émises gardent leur facturation.`,
    };
  }
  if (intent === "verify") {
    if (user.role === "admin") return { error: "Rien à vérifier pour l'équipe." };
    const done = await confirmIdentity(user.officeId ?? user.id, c.actor);
    return done
      ? { ok: `Bureau de ${user.name} confirmé : envoi au client et commande ouverts.` }
      : { error: "Ce bureau était déjà confirmé." };
  }
  if (intent === "toggle") {
    if (user.id === c.user?.id)
      return { error: "Vous ne pouvez pas retirer votre propre accès." };
    if (!user.active && refusedAdmin(user))
      return {
        error:
          "Ce compte administrateur ne peut pas être rouvert : seul le compte de Cyril ouvre cette interface.",
      };
    await db.user.update({
      where: { id },
      // Retirer l'accès fait tomber les sessions ouvertes : rouvrir le compte
      // ne ranime pas un ancien cookie.
      data: user.active
        ? { active: false, sessionVersion: { increment: 1 } }
        : { active: true },
    });
    await audit({ kind: "account.active", actor: c.actor, ref: id, detail: { active: !user.active } });
    return {
      ok: user.active
        ? `Accès retiré à ${user.name}. Ses devis sont conservés.`
        : `Accès rouvert pour ${user.name}.`,
    };
  }
  return { error: "Action inconnue." };
}

type Person = ReturnType<typeof useLoaderData<typeof loader>>["users"][number];

export default function Users() {
  const { users, me, classes, inviteDays } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const [params] = useSearchParams();
  // Inviter : fenêtre ouverte par le bouton, ou par ?inviter=1 (lien direct).
  // Fermer ne navigue pas : le message et le lien d'invitation restent affichés.
  const asked = params.get("inviter") === "1";
  const [inviting, setOpen] = useState(asked);
  useEffect(() => {
    if (asked) setOpen(true);
  }, [asked]);
  const setInviting = (on: boolean) => {
    setOpen(on);
    if (!on && asked) {
      const url = new URL(window.location.href);
      url.searchParams.delete("inviter");
      window.history.replaceState(window.history.state, "", url);
    }
  };
  const [editingClasses, setEditingClasses] = useState(false);
  // Panneau d'une personne : ouvert par un clic, ou par #compte-12 (e-mails).
  const [openId, setOpenId] = useState<number | null>(null);
  useEffect(() => {
    const m = /^#compte-(\d+)$/.exec(window.location.hash);
    if (m) setOpenId(Number(m[1]));
  }, []);
  const person = users.find((u) => u.id === openId) ?? null;
  // Une action réussie : toast ; l'invitation se ferme. Le lien d'une
  // invitation reste affiché en haut de page, ou dans le panneau ouvert.
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!result) return;
    if ("ok" in result) {
      toast.success(result.ok);
      if (inviting) setInviting(false);
    }
    if (!person) feedback.current?.scrollIntoView({ block: "center" });
  }, [result]);
  const busy = navigation.state !== "idle";
  const link = result && "link" in result ? result.link : undefined;
  const links = result && "links" in result ? result.links : undefined;
  // Colonne Type seulement s'il y a plus d'un type (constat 66).
  const kinds = new Set(users.map(kindLabel));
  const architects = users.filter((u) => u.role !== "admin" && !u.house && u.active);
  return (
    <main id="contenu" className="workspace users-page">
      <header className="list-header">
        <div>
          <h1>Architectes</h1>
        </div>
        <Button type="button" onClick={() => setInviting(true)}>
          Inviter
        </Button>
      </header>
      <div ref={feedback}>
        {result && "error" in result && !inviting && !person && (
          <p role="alert" className="error">
            {result.error}
          </p>
        )}
        {link && !person && (
          <div role="status" className="success">
            <p>Lien à envoyer vous-même, valable {inviteDays} jours, une seule fois :</p>
            <LinkBox link={link} />
          </div>
        )}
        {links && !person && (
          <div role="status" className="success grid gap-3">
            <p>Liens à envoyer vous-même, valables {inviteDays} jours, une seule fois chacun :</p>
            {links.map((l) => (
              <div key={l.link} className="grid gap-1">
                <span className="text-sm font-medium [overflow-wrap:anywhere]">{l.name}</span>
                <LinkBox link={l.link} />
              </div>
            ))}
          </div>
        )}
      </div>
      {/* Même tableau à plat que les paliers et que Devis, texte 14 px
          (relecture 3, défaut 25). */}
      <div className="mb-8">
        {users.length > 0 ? (
          <Table className="table-fixed">
            {/* Téléphone : des cartes, pas d'en-tête seul au-dessus (défaut 35). */}
            <TableHeader className="max-sm:sr-only">
              <TableRow className="hover:bg-transparent">
                <TableHead scope="col">Personne</TableHead>
                {kinds.size > 1 && (
                  <TableHead scope="col" className="hidden w-36 md:table-cell">
                    Type
                  </TableHead>
                )}
                <TableHead scope="col" className="hidden w-32 sm:table-cell">
                  Palier
                </TableHead>
                <TableHead scope="col" className="hidden w-32 text-right sm:table-cell" title="Chiffre pro HTVA sur 12 mois, hors livraison">
                  CA 12 mois
                </TableHead>
                <TableHead scope="col" className="hidden w-48 sm:table-cell">
                  État
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => {
                const architect = u.role !== "admin" && !u.house;
                return (
                  <TableRow
                    key={u.id}
                    id={`compte-${u.id}`}
                    className={u.active ? "cursor-pointer" : "cursor-pointer text-muted-foreground"}
                    onClick={(e) => {
                      if (!(e.target as HTMLElement).closest("button")) setOpenId(u.id);
                    }}
                  >
                    <TableCell className="min-w-0 whitespace-normal">
                      {/* Bouton shadcn : 14 px comme les lignes de Devis (relecture 3, défaut 25). */}
                      <Button
                        type="button"
                        variant="link"
                        className="block h-auto w-full min-w-0 p-0 text-left font-medium break-words whitespace-normal text-foreground"
                        aria-haspopup="dialog"
                        onClick={() => setOpenId(u.id)}
                      >
                        {u.name}
                        {u.id === me && <span className="font-normal text-muted-foreground"> · vous</span>}
                      </Button>
                      <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{u.email}</span>
                      {/* Écran étroit : palier, chiffre et état sous le nom. */}
                      <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground sm:hidden">
                        {architect && u.current && (
                          <span>
                            {u.current.name} · {percent(u.current.discount)}
                          </span>
                        )}
                        {architect && <span className="tabular-nums">{money(u.volume)}</span>}
                        <UserState user={u} />
                        {u.toVerify && <s-badge tone="warning">Bureau à vérifier</s-badge>}
                        {u.welcomeFailed && <s-badge tone="critical">E-mail du lien non parti</s-badge>}
                      </span>
                    </TableCell>
                    {kinds.size > 1 && (
                      <TableCell className="hidden md:table-cell">{kindLabel(u)}</TableCell>
                    )}
                    <TableCell className="hidden sm:table-cell">
                      {architect && u.current ? (
                        <>
                          {u.current.name} <span className="text-muted-foreground">· {percent(u.current.discount)}</span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">
                      {architect ? money(u.volume) : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="hidden whitespace-normal sm:table-cell">
                      <span className="flex flex-wrap gap-1">
                        <UserState user={u} />
                        {u.toVerify && <s-badge tone="warning">Bureau à vérifier</s-badge>}
                        {u.welcomeFailed && <s-badge tone="critical">E-mail du lien non parti</s-badge>}
                      </span>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <EmptyState
            icon={<UsersIcon />}
            title="Aucun accès"
            action={
              <Button type="button" onClick={() => setInviting(true)}>
                Inviter
              </Button>
            }
          />
        )}
      </div>
      {/* Le seul tableau des paliers : Réglages y renvoie (défaut 24). */}
      <section id="paliers" className="list-card grid scroll-mt-6 gap-3" aria-labelledby="classes-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="classes-title" className="flex items-center gap-1">
            Paliers
            <InfoTip label="Comment le palier se calcule">
              Le plus haut entre le minimum choisi pour l'architecte et son chiffre pro
              HTVA sur 12 mois, hors livraison. Chaque architecte voit sa remise et la
              suivante.
            </InfoTip>
          </h2>
          <Button variant="outline" size="sm" type="button" onClick={() => setEditingClasses(true)}>
            Modifier les paliers
          </Button>
        </div>
        <ClassesTable classes={classes} architects={architects} />
      </section>
      {editingClasses && (
        <ClassesDialog classes={classes} architects={architects} onClose={() => setEditingClasses(false)} />
      )}
      {inviting && (
        <InviteDialog
          error={result && "error" in result ? result.error : undefined}
          busy={busy}
          days={inviteDays}
          onClose={() => setInviting(false)}
        />
      )}
      <PersonPanel
        u={person}
        me={me}
        busy={busy}
        classes={classes}
        error={result && "error" in result ? result.error : undefined}
        link={link}
        onClose={() => setOpenId(null)}
      />
    </main>
  );
}

const kindLabel = (u: { role: string; house: boolean }) =>
  u.role === "admin" ? "Administrateur" : u.house ? "Mikado Studio" : "Architecte";

/** Lignes de la fenêtre d'invitation, au plus (même borne que le serveur). */
const INVITE_LIMIT = 10;

/** Types d'accès et leur rôle, à choisir à l'invitation (constat 51). */
const KINDS = [
  {
    value: "architect",
    label: "Architecte",
    hint: "Ses devis, facturés à son bureau, avec la remise de son palier",
  },
  {
    value: "house",
    label: "Mikado Studio",
    hint: "L'équipe de la boutique : devis communs, facturés au client, sans remise pro",
  },
] as const;

/**
 * Inviter (constats 17 et 51 ; relecture 3, défaut 25 et « atteindre 9 » C,
 * W5 Render) : une ou plusieurs personnes, le type d'accès, un mot facultatif.
 * La fenêtre dit ce qui part (un e-mail par personne) et combien de temps le
 * lien vaut (INVITE_DAYS, lu par le loader).
 */
function InviteDialog({ error, busy, days, onClose }: { error?: string; busy: boolean; days: number; onClose: () => void }) {
  const invite = useVerification();
  // Clés stables des lignes : retirer une personne ne mélange pas les saisies.
  const [rows, setRows] = useState([0]);
  const next = useRef(1);
  const add = () => setRows((r) => (r.length < INVITE_LIMIT ? [...r, next.current++] : r));
  const many = rows.length > 1;
  return (
    <Modal title={many ? `Inviter ${rows.length} personnes` : "Inviter"} onClose={onClose}>
      <Form method="post" className="lt-form grid gap-4" {...invite.props}>
        <div className="grid gap-3">
          {rows.map((key, i) => (
            <fieldset key={key} className={cn("m-0 grid min-w-0 gap-3 border-0 p-0", i > 0 && "border-t border-border pt-3")}>
              <legend className={many ? "mb-2 flex w-full items-center justify-between p-0 text-sm font-medium" : "sr-only"}>
                Personne {i + 1}
                {many && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 text-muted-foreground"
                    onClick={() => setRows((r) => r.filter((k) => k !== key))}
                    aria-label={`Retirer la personne ${i + 1}`}
                  >
                    Retirer
                  </Button>
                )}
              </legend>
              <div className="name-pair">
                <Champ label="Prénom" erreur={invite.erreurs[`firstName-${i}`]}>
                  <Input name={`firstName-${i}`} required maxLength={70} autoComplete="off" data-requis="Indiquez le prénom." />
                </Champ>
                <Champ label="Nom" erreur={invite.erreurs[`lastName-${i}`]}>
                  <Input name={`lastName-${i}`} required maxLength={70} autoComplete="off" data-requis="Indiquez le nom." />
                </Champ>
              </div>
              <Champ label="E-mail pro" erreur={invite.erreurs[`email-${i}`]}>
                <Input
                  name={`email-${i}`}
                  type="email"
                  inputMode="email"
                  required
                  maxLength={250}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="nom@cabinet.be"
                  title="Le lien d'invitation est lié à cette adresse. Pas celle du compte admin."
                  pattern={EMAIL_PATTERN}
                  data-requis="Indiquez l'adresse e-mail, comme nom@cabinet.be."
                  data-format={EMAIL_MESSAGE}
                />
              </Champ>
            </fieldset>
          ))}
          {rows.length < INVITE_LIMIT && (
            <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={add}>
              <PlusIcon aria-hidden="true" />
              Ajouter une personne
            </Button>
          )}
        </div>
        <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
          <legend className="mb-2 p-0 text-sm font-medium">Type d'accès</legend>
          <RadioGroup name="kind" defaultValue="architect" className="gap-2">
            {KINDS.map((k) => (
              <Label
                key={k.value}
                htmlFor={`kind-${k.value}`}
                className="flex cursor-pointer items-start gap-3 rounded-md border p-3 font-normal has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent"
              >
                <RadioGroupItem value={k.value} id={`kind-${k.value}`} className="mt-0.5 min-h-0 p-0" />
                <span className="grid gap-0.5">
                  <span className="font-medium">{k.label}</span>
                  <span className="text-xs text-muted-foreground">{k.hint}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>
        </fieldset>
        <FormField label="Message" hint="facultatif, en tête de l'e-mail">
          <Textarea name="message" rows={3} maxLength={1000} />
        </FormField>
        <p className="m-0 flex items-start gap-2 text-sm text-muted-foreground">
          <MailIcon aria-hidden="true" className="mt-0.5 size-4 flex-none" />
          <span>
            {many ? "Chaque personne reçoit un e-mail" : "Un e-mail part"} avec un lien pour choisir son mot de
            passe, valable {days} jours et utilisable une fois
          </span>
        </p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={onClose}>
            Annuler
          </Button>
          <Button name="intent" value="create" disabled={busy}>
            {many ? `Envoyer ${rows.length} invitations` : "Envoyer l'invitation"}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}

/** Lien d'invitation à copier. */
function LinkBox({ link }: { link: string }) {
  return (
    <div className="flex min-w-0 gap-2">
      <Input
        readOnly
        aria-label="Lien d'invitation"
        value={link}
        className="min-w-0 flex-1"
        onFocus={(e) => e.target.select()}
      />
      <CopyButton text={link} />
    </div>
  );
}

/**
 * Panneau d'une personne (constat 13, modèle W4 Midday) : nom et e-mail,
 * renvoyer l'invitation ou copier un lien, palier, chiffre, devis récents ;
 * les actions rares dans « … ».
 */
function PersonPanel({
  u,
  me,
  busy,
  classes,
  error,
  link,
  onClose,
}: {
  u: Person | null;
  me: number | null;
  busy: boolean;
  classes: Klass[];
  error?: string;
  link?: string;
  onClose: () => void;
}) {
  const submit = useSubmit();
  const navigation = useNavigation();
  const actionData = useActionData();
  const [ask, confirmDialog] = useConfirm();
  // Action inverse de la dernière action du menu, proposée après la réponse.
  const armed = useRef<UndoAction | null>(null);
  useSettled(navigation.state, navigation.formData, actionData, () => {
    const inverse = armed.current;
    armed.current = null;
    return inverse;
  });
  // Lien demandé par « Copier le lien » : copié dès qu'il arrive.
  const wantCopy = useRef(false);
  useEffect(() => {
    if (!link || !wantCopy.current) return;
    wantCopy.current = false;
    navigator.clipboard?.writeText(link).then(
      () => toast.success("Lien copié"),
      () => {},
    );
  }, [link]);
  const send = (intent: string, inverse?: UndoAction) => {
    if (!u) return;
    armed.current = inverse ?? null;
    void submit({ intent, id: String(u.id) }, { method: "post" });
  };
  const architect = u ? u.role !== "admin" && !u.house : false;
  return (
    <Sheet open={Boolean(u)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-md">
        {confirmDialog}
        {u && (
          <>
            <SheetHeader className="pr-20">
              <SheetTitle className="text-lg [overflow-wrap:anywhere]">{u.name}</SheetTitle>
              <SheetDescription className="[overflow-wrap:anywhere]">{u.email}</SheetDescription>
            </SheetHeader>
            {(u.active || u.id !== me) && (
              <div className="absolute top-2 right-10">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="Autres actions" disabled={busy}>
                      <MoreHorizontalIcon className="size-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {u.toVerify && u.active && (
                      <DropdownMenuItem
                        onSelect={async () => {
                          if (
                            await ask({
                              title: `Confirmer le bureau de ${u.name} ?`,
                              description:
                                "Envoi au client et commande s'ouvrent pour tout le bureau. À faire après un contact trouvé ailleurs que dans la demande.",
                              confirmLabel: "Confirmer le bureau",
                            })
                          )
                            send("verify");
                        }}
                      >
                        Confirmer le bureau
                      </DropdownMenuItem>
                    )}
                    {u.role !== "admin" && u.active && (
                      <DropdownMenuItem
                        onSelect={async () => {
                          if (
                            await ask({
                              title: u.house ? `Passer ${u.name} en architecte ?` : `Passer ${u.name} en Mikado Studio ?`,
                              description: u.house
                                ? "Ses prochains devis sont facturés au bureau, avec sa remise pro."
                                : "Plus de remise pro : ses prochains devis sont facturés au client, et l'équipe Mikado Studio les voit.",
                              confirmLabel: u.house ? "Passer en architecte" : "Passer en Mikado Studio",
                            })
                          )
                            send("kind", {
                              label: u.house ? `${u.name} passé en architecte` : `${u.name} passé en Mikado Studio`,
                              action: "/app/utilisateurs",
                              data: { intent: "kind", id: String(u.id) },
                            });
                        }}
                      >
                        {u.house ? "Passer en architecte" : "Passer en Mikado Studio"}
                      </DropdownMenuItem>
                    )}
                    {u.id !== me && (
                      <>
                        <DropdownMenuSeparator />
                        {u.active ? (
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={async () => {
                              if (
                                await ask({
                                  title: `Désactiver l'accès de ${u.name} ?`,
                                  description: `${u.email} est déconnecté tout de suite. Ses devis restent.`,
                                  confirmLabel: "Désactiver l'accès",
                                  tone: "danger",
                                })
                              )
                                send("toggle", {
                                  label: `Accès désactivé pour ${u.name}`,
                                  action: "/app/utilisateurs",
                                  data: { intent: "toggle", id: String(u.id) },
                                });
                            }}
                          >
                            Désactiver l'accès
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem
                            onSelect={() =>
                              send("toggle", {
                                label: `Accès rouvert pour ${u.name}`,
                                action: "/app/utilisateurs",
                                data: { intent: "toggle", id: String(u.id) },
                              })
                            }
                          >
                            Rouvrir l'accès
                          </DropdownMenuItem>
                        )}
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
            <div className="grid flex-1 content-start gap-6 overflow-y-auto px-4 pb-6">
              <div className="flex flex-wrap items-center gap-1.5">
                <UserState user={u} />
                {u.toVerify && <s-badge tone="warning">Bureau à vérifier</s-badge>}
                {u.welcomeFailed && <s-badge tone="critical">E-mail du lien non parti</s-badge>}
                <span className="text-sm text-muted-foreground">
                  {[kindLabel(u), u.profession, u.officeOf ? `bureau de ${u.officeOf}` : null].filter(Boolean).join(" · ")}
                </span>
              </div>
              {u.active && u.role !== "admin" && (
                <Form method="post" className="grid gap-2">
                  <input type="hidden" name="id" value={u.id} />
                  <div className="flex flex-wrap gap-2">
                    <ConfirmAction
                      name="intent"
                      value="invite-mail"
                      disabled={busy}
                      // Compte actif : action rare, en contour ; le bleu reste
                      // à « Renvoyer l'invitation » (relecture 8, défaut 19).
                      variant={u.state.kind !== "invited" ? "outline" : "default"}
                      title={u.state.kind !== "invited" ? `Envoyer un lien de connexion à ${u.name} ?` : `Renvoyer l'invitation à ${u.name} ?`}
                      description={`Un e-mail part à ${u.email}. Les liens précédents ne fonctionnent plus.`}
                      confirmLabel="Envoyer l'e-mail"
                    >
                      <SendIcon className="size-4" aria-hidden="true" />
                      {u.state.kind !== "invited" ? "Envoyer un lien de connexion" : "Renvoyer l'invitation"}
                    </ConfirmAction>
                    <Button
                      variant="outline"
                      name="intent"
                      value="invite"
                      disabled={busy}
                      title="Crée un nouveau lien, valable 7 jours. Les liens précédents ne fonctionnent plus."
                      onClick={() => (wantCopy.current = true)}
                    >
                      <CopyIcon className="size-4" aria-hidden="true" />
                      Copier le lien
                    </Button>
                  </div>
                  {link && <LinkBox link={link} />}
                </Form>
              )}
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              {architect && (
                <section className="grid gap-2" aria-labelledby="panel-class">
                  <h3 id="panel-class" className="text-sm font-medium">
                    Palier
                  </h3>
                  <p className="text-sm">
                    {u.current ? (
                      <>
                        {u.current.name} · {percent(u.current.discount)}
                      </>
                    ) : (
                      <span className="text-muted-foreground">Aucun palier</span>
                    )}
                    {u.guarantee && (
                      <span className="text-muted-foreground"> · garanti jusqu'au {shortDate(u.guarantee.until)}</span>
                    )}
                  </p>
                  {classes.length > 0 && <ArchitectClassPick user={u} classes={classes} />}
                </section>
              )}
              {architect && (
                <section className="grid gap-1" aria-labelledby="panel-volume">
                  {/* Même libellé que la colonne du tableau, légende collée au
                      chiffre comme dans les cartes KPI (relecture 5, défaut 16). */}
                  <h3 id="panel-volume" className="m-0 text-sm font-medium">
                    CA 12 mois
                  </h3>
                  <p className="m-0 text-2xl leading-tight font-semibold tabular-nums">{money(u.volume)}</p>
                  <p className="m-0 text-xs text-muted-foreground">HTVA, hors livraison</p>
                </section>
              )}
              {u.role !== "admin" && (
                <section className="grid gap-2" aria-labelledby="panel-quotes">
                  <h3 id="panel-quotes" className="text-sm font-medium">
                    Devis récents
                  </h3>
                  {u.recent.length ? (
                    <ul className="m-0 grid list-none divide-y divide-border rounded-md border border-border p-0">
                      {u.recent.map((q) => (
                        <li key={q.id}>
                          <Link
                            to={`/app/quotes/${q.id}`}
                            className="grid gap-0.5 px-3 py-2 text-sm hover:bg-muted/50"
                          >
                            <span className="font-medium break-words">
                              {q.title}
                            </span>
                            {q.number && <span className="text-xs text-muted-foreground">{q.number}</span>}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">Aucun devis</p>
                  )}
                  {architect && (
                    <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                      <Link className="text-primary underline-offset-4 hover:underline" to={`/app/devis?archi=${u.id}`}>
                        Tous ses devis
                      </Link>
                      <Link className="text-primary underline-offset-4 hover:underline" to={`/app/cabinet?compte=${u.id}`}>
                        Fiche du bureau
                      </Link>
                      {u.practiceDone && (
                        <Link className="text-primary underline-offset-4 hover:underline" to={`/app/pratique?compte=${u.id}`}>
                          Sa pratique
                        </Link>
                      )}
                    </p>
                  )}
                </section>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** État fondé sur la dernière activité réelle (relecture 5, défaut 21). */
function UserState({
  user,
}: {
  user: { state: { kind: AccessState["kind"]; at?: string | Date } };
}) {
  const s = user.state;
  if (s.kind === "revoked") return <s-badge tone="critical">Accès retiré</s-badge>;
  if (s.kind === "invited") return <s-badge>Invitation en attente</s-badge>;
  if (s.kind === "ready") return <s-badge tone="success">Prêt</s-badge>;
  return <s-badge tone="success">{s.at ? `Actif le ${dateFiche(s.at)}` : "Actif"}</s-badge>;
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button variant="outline"
      type="button"
      onClick={async (e) => {
        const field = e.currentTarget.parentElement?.querySelector("input");
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2500);
        } catch {
          // Presse-papiers refusé : le lien est sélectionné, prêt à copier.
          setDone(false);
          field?.select();
        }
      }}
    >
      {done ? "Lien copié" : "Copier"}
    </Button>
  );
}

const shortDate = (iso: string) => formatDate(iso, "fiche");
