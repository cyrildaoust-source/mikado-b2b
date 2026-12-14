import { isInstagram, professionLabel, readProfession } from "../domain/practice";
import { seedPractice } from "./practice.server";
import { TERMS_VERSION } from "../domain/legal";
import { randomBytes } from "node:crypto";
import { audit } from "./audit-log.server";
import { pseudonym } from "./pseudonym.server";
import { z } from "zod";
import db from "../db.server";
import { createInvite, normalizeEmail } from "./auth.server";
import { appUrl, mikadoAlertEmail, sendMail } from "./mail.server";
import { checkVies } from "./vies.server";
import { officeOwnerId } from "./office.server";
import {
  commissionLines,
  sameVat,
  statementLines,
  isReferralCode,
  makeReferralCode,
  referralEnd,
  stageOf,
  totalsOf,
  type CommissionLine,
  type ReferralSale,
  type Stage,
} from "../domain/referral";
import { APP_NAME } from "../domain/brand";
import { withFullName } from "../domain/person";
import { parseVat } from "../domain/vat";
import { EMAIL_MESSAGE, VAT_MESSAGE } from "../domain/form-messages";
import { firstName, percent } from "../domain/dashboard";
import { architectStatus } from "./classes.server";
import { asLang, translate, type Lang } from "../i18n/core";

// Parrainage : le lien personnel, les demandes d'accès laissées sur ce lien,
// les filleuls et la commission (voir app/domain/referral.ts).

/** Code du lien de l'architecte, créé à la première demande. */
export async function ensureReferralCode(userId: number) {
  const u = await db.user.findUnique({
    where: { id: userId },
    select: { referralCode: true },
  });
  if (!u) throw new Response("Compte introuvable", { status: 404 });
  if (u.referralCode) return u.referralCode;
  for (let i = 0; i < 5; i++) {
    const code = makeReferralCode((n) => randomBytes(n));
    try {
      // Écriture conditionnelle : deux onglets ouverts gardent le même code.
      const done = await db.user.updateMany({
        where: { id: userId, referralCode: null },
        data: { referralCode: code },
      });
      if (done.count) return code;
      const again = await db.user.findUnique({
        where: { id: userId },
        select: { referralCode: true },
      });
      if (again?.referralCode) return again.referralCode;
    } catch {
      // Code déjà pris par un autre compte : on en tire un autre.
    }
  }
  throw new Error("Impossible de créer le lien de parrainage.");
}

/** Parrain d'un lien, s'il a encore un accès actif. */
export async function findReferrer(code: string) {
  if (!isReferralCode(code)) return null;
  const u = await db.user.findUnique({
    where: { referralCode: code },
    select: {
      id: true,
      name: true,
      active: true,
      firm: { select: { name: true, logoMime: true } },
    },
  });
  if (!u || !u.active) return null;
  return {
    id: u.id,
    name: u.name,
    firm: u.firm?.name || "",
  };
}

/** Ventes contresignées ou facturées des filleuls, par filleul. */
async function salesOf(shop: string, userIds: number[]) {
  const map = new Map<number, ReferralSale[]>();
  if (!userIds.length) return map;
  const rows = await db.quoteDecision.findMany({
    where: {
      status: { in: ["signed", "invoiced"] },
      architectSignedAt: { not: null },
      quote: { shop, ownerId: { in: userIds } },
    },
    select: {
      id: true,
      quoteId: true,
      status: true,
      architectSignedAt: true,
      billing: true,
      paidAt: true,
      creditedMerchandise: true,
      quote: { select: { ownerId: true } },
    },
  });
  for (const r of rows) {
    const owner = r.quote.ownerId;
    if (owner === null || !r.architectSignedAt) continue;
    let merchandise = 0;
    try {
      // SAFETY: billing est écrit par decision.server.ts (JSON.stringify du bilan), qui porte ces champs.
      const b = JSON.parse(r.billing || "{}") as {
        kind?: string;
        merchandisePro?: number;
      };
      if (b.kind === "architect" && typeof b.merchandisePro === "number")
        merchandise = b.merchandisePro;
    } catch {
      // Montant illisible : pas de commission plutôt qu'une commission fausse.
    }
    map.set(owner, [
      ...(map.get(owner) || []),
      {
        quoteId: r.quoteId,
        decisionId: r.id,
        signedAt: r.architectSignedAt,
        status: r.status,
        merchandise,
        paidAt: r.paidAt,
        credited: r.creditedMerchandise,
      },
    ]);
  }
  return map;
}

export type Filleul = {
  key: string;
  name: string;
  firm: string;
  stage: Stage;
  since: string;
  /** Fin de la période de commission (ISO), pour un compte créé. */
  until: string | null;
  lines: (Omit<CommissionLine, "signedAt" | "paidAt"> & {
    signedAt: string;
    paidAt: string | null;
  })[];
  earned: number;
  pending: number;
  /** Raison pour laquelle ce compte n'ouvre aucune commission. */
  excluded: string | null;
};

const iso = (d: Date) => d.toISOString();

/** Filleuls d'un parrain, demandes en cours comprises, du plus récent au plus ancien. */
async function filleulsOf(shop: string, referrerId: number) {
  const [parrain, users, requests] = await Promise.all([
    db.user.findUnique({
      where: { id: referrerId },
      select: { house: true, firm: { select: { vat: true } } },
    }),
    db.user.findMany({
      where: { referredById: referrerId },
      select: {
        id: true,
        name: true,
        house: true,
        passwordHash: true,
        createdAt: true,
        referredAt: true,
        firm: { select: { name: true, vat: true } },
      },
    }),
    db.referralRequest.findMany({
      where: { referrerId, status: "open" },
      select: { id: true, name: true, firm: true, createdAt: true },
    }),
  ]);
  const sales = await salesOf(
    shop,
    users.map((u) => u.id),
  );
  const out: Filleul[] = [
    ...users.map((u) => {
      const from = u.referredAt ?? u.createdAt;
      const excluded = exclusion(parrain, u);
      const lines = commissionLines(sales.get(u.id) || [], from).map((l) =>
        excluded ? { ...l, commission: 0, state: "cancelled" as const } : l,
      );
      const t = totalsOf(lines);
      return {
        key: `u${u.id}`,
        name: u.name,
        firm: u.firm?.name || "",
        stage: stageOf({
          hasAccount: true,
          ready: !!u.passwordHash,
          sales: lines.length,
        }),
        since: iso(from),
        until: iso(referralEnd(from)),
        lines: lines.map((l) => ({
          ...l,
          signedAt: iso(l.signedAt),
          paidAt: l.paidAt ? iso(l.paidAt) : null,
        })),
        earned: t.earned,
        pending: t.pending,
        excluded,
      };
    }),
    ...requests.map((r) => ({
      key: `r${r.id}`,
      name: r.name,
      firm: r.firm,
      // SAFETY: "request" est une valeur de Stage.
      stage: "request" as Stage,
      since: iso(r.createdAt),
      until: null,
      lines: [],
      earned: 0,
      pending: 0,
      excluded: null,
    })),
  ];
  return out.sort((a, b) => b.since.localeCompare(a.since));
}

/**
 * Pas de commission entre deux comptes d'un même cabinet (même numéro de TVA)
 * ni pour un compte boutique de Mikado Deco.
 */
function exclusion(
  parrain: { house: boolean; firm: { vat: string } | null } | null,
  filleul: { house: boolean; firm: { vat: string } | null },
) {
  if (parrain?.house || filleul.house)
    return "Compte de la boutique Mikado Deco";
  if (sameVat(parrain?.firm?.vat, filleul.firm?.vat))
    return "Même numéro de TVA que le parrain";
  return null;
}

/** Relevés d'un parrain, du plus récent au plus ancien. */
async function statementsOf(referrerId: number) {
  const rows = await db.referralStatement.findMany({
    where: { referrerId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      number: true,
      until: true,
      total: true,
      createdAt: true,
      settledAt: true,
      settlement: true,
      _count: { select: { lines: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    until: iso(r.until),
    total: r.total,
    createdAt: iso(r.createdAt),
    settledAt: r.settledAt ? iso(r.settledAt) : null,
    settlement: r.settlement,
    lines: r._count.lines,
  }));
}
export type Statement = Awaited<ReturnType<typeof statementsOf>>[number];

/** Ce qui entrerait dans un relevé établi à `until` pour ce parrain. */
const nextStatement = (filleuls: Filleul[], until: Date) =>
  nextStatementIn(db, filleuls, until);

/** Page « Parrainage » d'une architecte. */
export async function referralOverview(shop: string, userId: number) {
  const code = await ensureReferralCode(userId);
  const [filleuls, statements, credit] = await Promise.all([
    filleulsOf(shop, userId),
    statementsOf(userId),
    creditOf(userId),
  ]);
  const open = (await nextStatement(filleuls, new Date())).reduce(
    (n, l) => n + l.commission,
    0,
  );
  return {
    code,
    filleuls,
    earned: filleuls.reduce((n, f) => n + f.earned, 0),
    pending: filleuls.reduce((n, f) => n + f.pending, 0),
    statements,
    /** Acquis, pas encore sur un relevé. */
    open,
    credit,
  };
}

/**
 * Ce que le navigateur du parrain reçoit (audit, constat 41) : par filleul,
 * nom, bureau, étape, période et agrégats. Ni lignes de vente, ni montants
 * pro par dossier, ni identifiant interne : le détail reste à Mikado Deco.
 */
export type FilleulSummary = Omit<Filleul, "lines">;
export function referralForReferrer(
  o: Awaited<ReturnType<typeof referralOverview>>,
) {
  return {
    ...o,
    filleuls: o.filleuls.map(
      ({ lines: _lines, key: _key, ...f }, i): FilleulSummary => ({
        ...f,
        key: `f${i}`,
      }),
    ),
  };
}

/** Vue de Mikado Deco : demandes à traiter, puis chaque parrain et ses filleuls. */
export async function referralAdmin(shop: string) {
  const [requests, parrains, architects] = await Promise.all([
    db.referralRequest.findMany({
      where: { status: "open" },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        firm: true,
        email: true,
        phone: true,
        message: true,
        vat: true,
        note: true,
        profession: true,
        professionOther: true,
        web: true,
        createdAt: true,
        referrer: { select: { id: true, name: true } },
      },
    }),
    db.user.findMany({
      where: {
        OR: [{ referrals: { some: {} } }, { referralRequests: { some: {} } }],
      },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.user.findMany({
      where: { role: "architect" },
      orderBy: { name: "asc" },
      select: { id: true, name: true, referredById: true },
    }),
  ]);
  const groups = await Promise.all(
    parrains.map(async (p) => {
      const filleuls = await filleulsOf(shop, p.id);
      const [statements, next, credit] = await Promise.all([
        statementsOf(p.id),
        nextStatement(filleuls, new Date()),
        creditOf(p.id),
      ]);
      return {
        id: p.id,
        name: p.name,
        filleuls,
        earned: filleuls.reduce((n, f) => n + f.earned, 0),
        pending: filleuls.reduce((n, f) => n + f.pending, 0),
        statements,
        open: next.reduce((n, l) => n + l.commission, 0),
        credit,
      };
    }),
  );
  return {
    requests: requests.map((r) => ({ ...r, createdAt: iso(r.createdAt) })),
    groups,
    architects,
  };
}

export const requestInput = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Indiquez votre prénom et votre nom.")
    .max(150),
  firm: z.string().trim().min(2, "Indiquez le nom de votre bureau.").max(150),
  email: z.string().trim().email(EMAIL_MESSAGE).max(250),
  vat: z
    .string()
    .trim()
    .max(30)
    .transform((v, ctx) => {
      const vat = parseVat(v);
      if (!vat) {
        ctx.addIssue({
          code: "custom",
          message: VAT_MESSAGE,
        });
        return z.NEVER;
      }
      return vat;
    }),
  phone: z.string().trim().max(40).default(""),
  message: z.string().trim().max(1000).default(""),
  /// Site web ou compte Instagram, facultatif (Cyril, 13/12/2026).
  web: z.string().trim().max(250).default(""),
});

export class ReferralRefused extends Error {}

/**
 * « opened-unsent » : le compte existe mais l'e-mail du lien n'est pas parti
 * (audit, constat 88). L'écran le dit et propose la reprise contrôlée par
 * « Mot de passe oublié », qui n'envoie qu'à l'adresse du compte.
 */
export type RequestOutcome =
  "opened" | "opened-unsent" | "pending" | "duplicate" | "known";

/**
 * Demande d'accès laissée sur un lien de parrainage (Cyril, 03/12/2026 : plus
 * de création à la main). Le numéro de TVA est contrôlé dans le registre
 * européen ; s'il est actif et neuf, l'accès s'ouvre au statut de départ,
 * relié au parrain, et le lien du mot de passe part par e-mail. Un cas
 * douteux (registre muet, TVA déjà connue) attend Mikado Deco comme avant.
 * Limites : 5 demandes par heure depuis une même adresse, une demande
 * ouverte par e-mail, et rien pour une adresse qui a déjà un accès.
 */
export async function createReferralRequest(
  referrer: { id: number; name: string } | null,
  raw: Record<string, unknown>,
  ip: string,
  /** Langue du formulaire : celle des réponses au demandeur. */
  lang: Lang = "fr",
): Promise<{ outcome: RequestOutcome }> {
  const t = (src: string, v?: Record<string, string | number>) => translate(lang, src, v);
  const input = requestInput.parse(withFullName(raw));
  // Profession (Cyril, 13/12/2026) : exigée par le formulaire
  // (handleSignup), lue ici sans l'exiger.
  const job = readProfession(raw.profession, raw.professionOther, false);
  const email = normalizeEmail(input.email);
  const vat = input.vat.display;
  // Constat 65 : l'adresse IP n'est gardée que sous forme d'empreinte, pour le quota.
  ip = ip ? pseudonym("ip", ip) : "";
  if (ip) {
    const recent = await db.referralRequest.count({
      where: { ip, createdAt: { gte: new Date(Date.now() - 3600000) } },
    });
    if (recent >= 5)
      throw new ReferralRefused(
        "Trop de demandes depuis cette connexion. Réessayez dans une heure.",
      );
  }
  // Constat 64 : une adresse qui a déjà un accès reçoit la marche à suivre par
  // e-mail (une fois par jour au plus) ; l'écran ne dit rien de plus.
  const known = await db.user.findUnique({
    where: { email },
    select: { id: true, name: true, locale: true },
  });
  if (known) {
    const since = new Date(Date.now() - 86400_000);
    const already = await db.auditLog.count({
      where: {
        kind: "signup.known",
        ref: String(known.id),
        at: { gte: since },
      },
    });
    if (!already) {
      await audit({ kind: "signup.known", ref: known.id });
      const tt = (src: string, v?: Record<string, string>) => translate(asLang(known.locale, lang), src, v);
      await sendMail({
        to: [email],
        subject: tt("Votre accès à {app}", { app: APP_NAME }),
        text: [
          tt("Bonjour {name},", { name: firstName(known.name) || "" }).replace(" ,", ","),
          "",
          tt("Une demande d'accès à {app} vient d'être faite avec votre adresse. Vous avez déjà un accès.", { app: APP_NAME }),
          tt("Connectez-vous : {link}", { link: `${appUrl()}/connexion` }),
          tt("Mot de passe oublié : {link}", { link: `${appUrl()}/mot-de-passe-oublie` }),
          "",
          tt("Si vous n'êtes pas à l'origine de cette demande, ignorez ce message."),
          "",
          "Mikado Pro",
        ].join("\n"),
      }).catch((e) => console.error("[inscription] e-mail au titulaire", e));
    }
    return { outcome: "known" };
  }
  const open = await db.referralRequest.findFirst({
    where: { email, status: "open" },
    select: { id: true },
  });
  if (open) return { outcome: "duplicate" };

  const hold = await holdReason(referrer?.id ?? null, vat);
  const registry = hold ? null : await checkVies(input.vat);
  // Numéro sans TVA active (indépendant en franchise) : pas de refus, la
  // demande attend l'accord de Cyril (03/12/2026).
  const vatActive = registry?.status !== "invalid";
  const data = {
    vatActive,
    name: input.name,
    firm: input.firm,
    email,
    phone: input.phone,
    message: input.message,
    vat,
    ...job,
    web: input.web,
    locale: lang,
    referrerId: referrer?.id ?? null,
    ip,
    termsVersion: raw.terms === "on" ? TERMS_VERSION : undefined,
    termsAcceptedAt: raw.terms === "on" ? new Date() : undefined,
  };
  const who = [
    `${input.name}, ${input.firm} (TVA ${vat}).`,
    ...(job.profession
      ? [`Profession : ${professionLabel(job.profession, job.professionOther)}.`]
      : []),
    ...(input.web ? [`Site ou Instagram : ${input.web}`] : []),
    referrer
      ? `Parrain : ${referrer.name}.`
      : "Inscription directe, sans parrain.",
    `E-mail : ${email}${input.phone ? ` · Téléphone : ${input.phone}` : ""}`,
  ];

  // Registre muet ou numéro sans TVA active (franchise) : l'accès s'ouvre
  // aussi tout de suite, Mikado Deco retire l'accès après coup s'il le faut
  // (Cyril, 13/12/2026). Seul un numéro déjà connu (hold) attend Cyril : sans
  // cela, n'importe qui rejoindrait le bureau d'un autre.
  if (hold || !registry) {
    const note = hold;
    const r = await db.referralRequest.create({ data: { ...data, note } });
    await sendMail({
      to: [mikadoAlertEmail()],
      subject: `[${APP_NAME}] Demande d’accès à vérifier · n° ${r.id}`,
      text: [
        ...who,
        input.message ? `\nMessage :\n${input.message}` : "",
        `\nPas d'ouverture automatique : ${note}.`,
        `Créez l'accès ou écartez la demande : ${appUrl()}/app/parrainage`,
      ].join("\n"),
      replyTo: email,
      idempotencyKey: `referral-request-${r.id}`,
      tag: `referral-request-${r.id}`,
    });
    // Constat 89 : accusé de réception au demandeur, avec sa référence.
    await sendMail({
      to: [email],
      subject: t("Demande d’accès reçue · n° {id}", { id: r.id }),
      text: [
        t("Bonjour {name},", { name: firstName(input.name) || input.name }),
        "",
        t("Mikado Pro a bien reçu votre demande d'accès à {app} (référence n° {id}).", { app: APP_NAME, id: r.id }),
        t("Elle est vérifiée à la main. Vous recevrez la réponse par e-mail, à cette adresse."),
        t("Une question ? Répondez simplement à cet e-mail."),
        "",
        "Mikado Pro",
      ].join("\n"),
      replyTo: mikadoAlertEmail(),
      idempotencyKey: `referral-ack-${r.id}`,
      tag: `referral-ack-${r.id}`,
    }).catch(() => null);
    return { outcome: "pending" };
  }

  const note =
    registry.status === "valid"
      ? registry.name
        ? `Au registre : ${registry.name}`
        : "Numéro actif au registre"
      : registry.status === "invalid"
        ? "Numéro d'entreprise sans TVA active au registre européen (franchise ?), accès ouvert sans contrôle du registre"
        : "Registre européen de TVA indisponible au moment de la demande, accès ouvert sans contrôle du registre";
  const { user, requestId } = await db.$transaction(async (tx) => {
    const r = await tx.referralRequest.create({
      data: {
        ...data,
        note,
        auto: true,
        status: "invited",
        handledAt: new Date(),
      },
    });
    const u = await tx.user.create({
      data: {
        name: input.name,
        email,
        role: "architect",
        locale: lang,
        referredById: referrer?.id ?? null,
        referredAt: referrer ? new Date() : null,
        // Ouverture automatique : le registre prouve le numéro, pas le mandat
        // du demandeur (constat 61). Mikado Deco confirme à part.
        identityVerifiedAt: null,
      },
    });
    await tx.firmProfile.create({
      data: {
        userId: u.id,
        name: input.firm,
        vat,
        vatActive,
        address: registry.status === "valid" ? registry.address : "",
        phone: input.phone,
        email,
        website: isInstagram(input.web) ? "" : input.web,
      },
    });
    await seedPractice(tx, u.id, { ...job, web: input.web });
    await tx.referralRequest.update({
      where: { id: r.id },
      data: { userId: u.id },
    });
    return { user: u, requestId: r.id };
  });
  const link = `${appUrl()}/invitation/${await createInvite(user.id)}`;
  const welcome = await sendMail({
    to: [email],
    subject: t("Votre accès à {app} est ouvert", { app: APP_NAME }),
    text: [
      t("Bonjour {name},", { name: firstName(input.name) || input.name }),
      "",
      t("Votre accès à {app} est prêt.", { app: APP_NAME }),
      t("Choisissez votre mot de passe avec ce lien, valable 7 jours :"),
      link,
      "",
      ...(await startingRate(user.id, lang)),
      t("Une question ? Répondez simplement à cet e-mail."),
      "",
      "Mikado Pro",
    ].join("\n"),
    replyTo: mikadoAlertEmail(),
    idempotencyKey: `referral-welcome-${requestId}`,
  });
  const alert = await sendMail({
    to: [mikadoAlertEmail()],
    subject: `[${APP_NAME}] Nouveau compte ouvert · n° ${requestId}`,
    text: [
      ...who,
      note + ".",
      input.message ? `\nMessage :\n${input.message}` : "",
      welcome.sent
        ? "\nL'accès est ouvert et le lien du mot de passe est parti."
        : "\nL'accès est ouvert, mais l'e-mail de bienvenue n'est pas parti : renvoyez le lien depuis Accès.",
      "Identité du bureau à confirmer par un contact indépendant (téléphone ou adresse trouvés ailleurs) : d'ici là, le compte prépare ses devis sans les envoyer ni commander.",
      `Confirmer ou retirer l'accès : ${appUrl()}/app/utilisateurs#compte-${user.id}`,
    ].join("\n"),
    replyTo: email,
    idempotencyKey: `referral-opened-${requestId}`,
  });
  if (!welcome.sent) {
    // File visible dans « Accès », indépendante des e-mails : Mikado Deco voit
    // le compte dont le lien n'est pas parti, même si son alerte échoue aussi.
    await audit({
      kind: "welcome.failed",
      ref: user.id,
      detail: {
        alert: alert.sent,
        reason: "reason" in welcome ? welcome.reason : null,
      },
    });
    return { outcome: "opened-unsent" };
  }
  return { outcome: "opened" };
}

/** Raison d'attendre Mikado Deco avant tout appel au registre, ou "". */
async function holdReason(referrerId: number | null, vat: string) {
  const firms = await db.firmProfile.findMany({
    where: { vat: { not: "" } },
    select: { userId: true, vat: true },
  });
  const same = firms.filter((f) => sameVat(f.vat, vat));
  if (same.some((f) => f.userId === referrerId))
    return "même numéro de TVA que le parrain";
  if (same.length)
    return "ce numéro a déjà un bureau : en acceptant, le compte rejoint ce bureau";
  return "";
}

/** Mikado Deco crée l'accès d'une demande : le compte est relié au parrain. */
export async function inviteFromRequest(id: number) {
  const r = await db.referralRequest.findUnique({ where: { id } });
  if (!r || r.status !== "open")
    throw new ReferralRefused("Demande déjà traitée.");
  const exists = await db.user.findUnique({ where: { email: r.email } });
  if (exists) throw new ReferralRefused("Cet e-mail a déjà un accès.");
  // Même numéro qu'un bureau existant : le compte rejoint ce bureau, sans
  // parrain ni fiche à lui (Cyril, 03/12/2026).
  const office = r.vat
    ? ((
        await db.firmProfile.findMany({
          where: { vat: { not: "" }, user: { officeId: null } },
          select: { userId: true, vat: true },
          orderBy: { userId: "asc" },
        })
      ).find((f) => sameVat(f.vat, r.vat))?.userId ?? null)
    : null;
  const user = await db.$transaction(async (tx) => {
    const done = await tx.referralRequest.updateMany({
      where: { id, status: "open" },
      data: { status: "invited", handledAt: new Date() },
    });
    if (!done.count) throw new ReferralRefused("Demande déjà traitée.");
    const u = await tx.user.create({
      data: {
        name: r.name,
        email: r.email,
        role: "architect",
        locale: r.locale || null,
        officeId: office,
        // Mikado Deco a traité la demande à la main : rattachement vérifié.
        identityVerifiedAt: new Date(),
        referredById: office ? null : r.referrerId,
        referredAt: !office && r.referrerId ? new Date() : null,
      },
    });
    if (!office && (r.firm || r.phone || r.vat))
      await tx.firmProfile.create({
        data: {
          userId: u.id,
          name: r.firm,
          vat: r.vat,
          vatActive: r.vatActive,
          phone: r.phone,
          email: r.email,
          website: isInstagram(r.web) ? "" : r.web,
        },
      });
    await seedPractice(tx, u.id, r);
    await tx.referralRequest.update({ where: { id }, data: { userId: u.id } });
    return u;
  });
  // Constat 89 : la décision part au demandeur, avec le lien, sans relais à la main.
  const token = await createInvite(user.id);
  const lang = asLang(r.locale);
  const t = (src: string, v?: Record<string, string | number>) => translate(lang, src, v);
  const sent = await sendMail({
    to: [r.email],
    subject: t("Votre accès à {app} est ouvert · demande n° {id}", { app: APP_NAME, id: r.id }),
    text: [
      t("Bonjour {name},", { name: firstName(r.name) || r.name }),
      "",
      t("Votre demande d'accès à {app} (référence n° {id}) est acceptée.", { app: APP_NAME, id: r.id }),
      t("Choisissez votre mot de passe avec ce lien, valable 7 jours :"),
      `${appUrl()}/invitation/${token}`,
      "",
      ...(await startingRate(user.id, lang)),
      t("Une question ? Répondez simplement à cet e-mail."),
      "",
      "Mikado Pro",
    ].join("\n"),
    replyTo: mikadoAlertEmail(),
    idempotencyKey: `referral-invited-${r.id}`,
    tag: `referral-invited-${r.id}`,
  });
  if (!sent.sent)
    await audit({
      kind: "welcome.failed",
      ref: user.id,
      detail: { reason: sent.reason },
    });
  return { user, token, mailed: sent.sent };
}

/**
 * Écarte une demande. Par défaut, le demandeur en est prévenu (constat 89) ;
 * `notify: false` pour une demande manifestement abusive.
 */
export async function dismissRequest(id: number, notify = true) {
  const r = await db.referralRequest.findUnique({
    where: { id },
    select: { email: true, name: true, locale: true },
  });
  const done = await db.referralRequest.updateMany({
    where: { id, status: "open" },
    data: { status: "dismissed", handledAt: new Date() },
  });
  if (!done.count || !r) throw new ReferralRefused("Demande déjà traitée.");
  if (!notify) return { mailed: false };
  const tr = (src: string, v?: Record<string, string | number>) => translate(asLang(r.locale), src, v);
  const sent = await sendMail({
    to: [r.email],
    subject: tr("Votre demande d’accès · n° {id}", { id }),
    text: [
      tr("Bonjour {name},", { name: firstName(r.name) || r.name }),
      "",
      tr("Mikado Pro n'ouvre pas d'accès à {app} pour votre demande (référence n° {id}).", { app: APP_NAME, id }),
      tr("Pour en parler, répondez simplement à cet e-mail."),
      "",
      "Mikado Pro",
    ].join("\n"),
    replyTo: mikadoAlertEmail(),
    idempotencyKey: `referral-dismissed-${id}`,
    tag: `referral-dismissed-${id}`,
  });
  return { mailed: sent.sent };
}

/** Mikado Deco relie (ou détache) un compte existant à un parrain. */
/**
 * Relie un filleul à son parrain (ou le délie). Rend « unchanged » quand le
 * compte avait déjà ce parrain, pour que la page le dise au lieu de se taire.
 */
export async function setReferrer(
  userId: number,
  referrerId: number | null,
): Promise<"changed" | "unchanged"> {
  if (referrerId === userId)
    throw new ReferralRefused("Un compte ne peut pas être son propre parrain.");
  // Deux comptes du même bureau : pas de parrainage entre eux (Cyril, 03/12/2026).
  if (
    referrerId !== null &&
    (await officeOwnerId(userId)) === (await officeOwnerId(referrerId))
  )
    throw new ReferralRefused(
      "Ces deux comptes sont dans le même bureau : pas de parrainage entre eux.",
    );
  if (referrerId !== null) {
    // Pas de boucle : le parrain choisi ne doit pas descendre de ce compte.
    let cur: number | null = referrerId;
    for (let i = 0; cur !== null && i < 50; i++) {
      if (cur === userId)
        throw new ReferralRefused("Ce lien ferait une boucle de parrainage.");
      const next: { referredById: number | null } | null =
        await db.user.findUnique({
          where: { id: cur },
          select: { referredById: true },
        });
      cur = next?.referredById ?? null;
    }
  }
  const u = await db.user.findUnique({
    where: { id: userId },
    select: {
      referredById: true,
      createdAt: true,
      house: true,
      firm: { select: { vat: true } },
    },
  });
  if (!u) throw new ReferralRefused("Accès introuvable.");
  if (u.referredById === referrerId) return "unchanged";
  // Un filleul déjà repris sur un relevé garde son parrain.
  if (
    await db.referralStatementLine.findFirst({
      where: { filleulId: userId },
      select: { id: true },
    })
  )
    throw new ReferralRefused(
      "Ce compte a déjà des commissions sur un relevé : son parrain ne change plus.",
    );
  if (referrerId !== null) {
    const p = await db.user.findUnique({
      where: { id: referrerId },
      select: { house: true, firm: { select: { vat: true } } },
    });
    if (!p) throw new ReferralRefused("Parrain introuvable.");
    const why = exclusion(p, u);
    if (why)
      throw new ReferralRefused(
        `Parrainage impossible : ${why.toLowerCase()}.`,
      );
  }
  await db.user.update({
    where: { id: userId },
    data: {
      referredById: referrerId,
      // La période de commission part de l'ouverture du compte.
      referredAt: referrerId === null ? null : u.createdAt,
    },
  });
  return "changed";
}

/**
 * Relevés figés au `until` donné, pour chaque parrain qui a des commissions
 * acquises non relevées. Un verrou de base empêche deux relevés simultanés ;
 * les numéros suivent l'année : PAR-2026-001.
 */
export async function createStatements(
  shop: string,
  until: Date,
  adminId: number | null,
) {
  if (Number.isNaN(until.getTime()) || until.getTime() > Date.now())
    throw new ReferralRefused(
      "La date du relevé ne peut pas être dans le futur.",
    );
  const parrains = await db.user.findMany({
    where: { referrals: { some: {} } },
    select: { id: true },
  });
  return db.$transaction(
    async (tx) => {
      await lockReferral(tx);
      const created: { number: string; referrerId: number; total: number }[] =
        [];
      for (const p of parrains) {
        const st = await statementFor(tx, shop, p.id, until, adminId);
        if (st) created.push(st);
      }
      return created;
    },
    { timeout: 30_000 },
  );
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

/** Un seul mouvement d'argent du parrainage à la fois, dans toute la base. */
export const lockReferral = (tx: Tx) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(4207031203)`;

/** Relevé d'un parrain jusqu'à `until`, s'il y a quelque chose à relever. Sous le verrou. */
async function statementFor(
  tx: Tx,
  shop: string,
  referrerId: number,
  until: Date,
  adminId: number | null,
) {
  const filleuls = await filleulsOf(shop, referrerId);
  const lines = await nextStatementIn(tx, filleuls, until);
  if (!lines.length) return null;
  const total = lines.reduce((n, l) => n + l.commission, 0);
  const year = until.getUTCFullYear();
  const seq =
    (await tx.referralStatement.count({
      where: { number: { startsWith: `PAR-${year}-` } },
    })) + 1;
  const number = `PAR-${year}-${String(seq).padStart(3, "0")}`;
  await tx.referralStatement.create({
    data: {
      number,
      referrerId,
      until,
      total,
      createdById: adminId,
      lines: { create: lines },
    },
  });
  return { number, referrerId, total };
}

/** Solde de crédit : relevés moins utilisations actives. */
async function balanceIn(tx: Tx | typeof db, referrerId: number) {
  const [st, used] = await Promise.all([
    tx.referralStatement.aggregate({
      where: { referrerId },
      _sum: { total: true },
    }),
    tx.referralCreditUse.aggregate({
      where: { referrerId, cancelledAt: null },
      _sum: { amount: true },
    }),
  ]);
  return (st._sum.total ?? 0) - (used._sum.amount ?? 0);
}

/**
 * Constat 39 : un seul crédit, réparti sur les factures à émettre d'un même
 * architecte dans l'ordre de la file (la plus ancienne acceptation d'abord),
 * chacune plafonnée à son montant. Fonction pure.
 */
export function allocateCredit(
  available: number,
  rows: { id: number; net: number }[],
) {
  const out = new Map<number, number>();
  let left = Math.max(0, available);
  for (const r of rows) {
    const take = Math.max(0, Math.min(left, r.net));
    out.set(r.id, take);
    left -= take;
  }
  return out;
}

/** Factures à émettre d'un architecte, sans crédit déjà réservé, dans l'ordre de la file. */
async function pendingInvoices(
  tx: Tx | typeof db,
  shop: string,
  ownerId: number,
) {
  const rows = await tx.quoteDecision.findMany({
    where: { status: "signed", quote: { shop, ownerId } },
    orderBy: [{ acceptedAt: "asc" }, { id: "asc" }],
    select: { id: true, billing: true },
  });
  const reserved = new Set(
    (
      await tx.referralCreditUse.findMany({
        where: { decisionId: { in: rows.map((r) => r.id) }, cancelledAt: null },
        select: { decisionId: true },
      })
    ).map((u) => u.decisionId),
  );
  return rows.flatMap((r) => {
    if (reserved.has(r.id) || !r.billing) return [];
    // SAFETY: billing est écrit par decision.server.ts (JSON.stringify du bilan), qui porte kind et net.
    const b = JSON.parse(r.billing) as { kind?: string; net?: number };
    return b.kind === "architect" && typeof b.net === "number" && b.net > 0
      ? [{ id: r.id, net: b.net }]
      : [];
  });
}

/**
 * Crédit proposé à chaque facture à émettre de `ownerId` : le solde, avec ce
 * qui est acquis et pas encore relevé, réparti dans l'ordre de la file.
 * Lecture seule, une fois par architecte (constat 78) ; `applyCredit` refait
 * le même calcul sous le verrou.
 */
export async function creditPlan(shop: string, ownerId: number) {
  const open = (
    await nextStatement(await filleulsOf(shop, ownerId), new Date())
  ).reduce((n, l) => n + l.commission, 0);
  return allocateCredit(
    (await balanceIn(db, ownerId)) + open,
    await pendingInvoices(db, shop, ownerId),
  );
}

/** Crédit proposé pour une facture de `net` hors file (aperçu seul). */
export async function creditPreview(
  shop: string,
  ownerId: number | null,
  net: number,
) {
  if (!ownerId || net <= 0) return 0;
  const open = (
    await nextStatement(await filleulsOf(shop, ownerId), new Date())
  ).reduce((n, l) => n + l.commission, 0);
  return Math.max(0, Math.min((await balanceIn(db, ownerId)) + open, net));
}

/** Part du crédit qui revient à `decisionId`, sous le verrou, relevé établi. */
async function shareFor(
  tx: Tx,
  shop: string,
  ownerId: number,
  decisionId: number,
  adminId: number | null,
) {
  await statementFor(tx, shop, ownerId, new Date(), adminId);
  return (
    allocateCredit(
      await balanceIn(tx, ownerId),
      await pendingInvoices(tx, shop, ownerId),
    ).get(decisionId) ?? 0
  );
}

const CHANGED =
  "Le crédit de parrainage a changé depuis l'ouverture de la page. Rechargez-la avant de facturer.";

/**
 * Applique le crédit du parrain à sa facture, dans la transaction de la
 * facturation et sous le verrou : relevé de ce qui est acquis, puis une
 * utilisation liée à la facture (une seule active, garantie par la base). Le
 * montant doit être celui que Mikado Deco a vu en facturant, sinon rien ne se
 * fait. Un crédit déjà réservé sur la facture (constat 39) est repris tel quel.
 */
export async function applyCredit(
  tx: Tx,
  shop: string,
  ownerId: number | null,
  decisionId: number,
  net: number,
  expected: number,
  adminId: number | null,
) {
  await lockReferral(tx);
  const reserved = await tx.referralCreditUse.findFirst({
    where: { decisionId, cancelledAt: null },
    select: { amount: true },
  });
  if (reserved) {
    if (reserved.amount !== expected) throw new ReferralRefused(CHANGED);
    return reserved.amount;
  }
  // La ligne vient de passer en « invoiced » dans cette transaction : elle
  // reprend sa place dans la file pour le calcul de sa part.
  let amount = 0;
  if (ownerId && net > 0) {
    await statementFor(tx, shop, ownerId, new Date(), adminId);
    const rows = await pendingInvoices(tx, shop, ownerId);
    const me = await tx.quoteDecision.findUniqueOrThrow({
      where: { id: decisionId },
      select: { acceptedAt: true },
    });
    const before = await tx.quoteDecision.findMany({
      where: {
        id: { in: rows.map((r) => r.id) },
        acceptedAt: { lte: me.acceptedAt },
      },
      select: { id: true, acceptedAt: true },
    });
    const earlier = new Set(
      before
        .filter((r) => r.acceptedAt < me.acceptedAt || r.id < decisionId)
        .map((r) => r.id),
    );
    const order = [
      ...rows.filter((r) => earlier.has(r.id)),
      { id: decisionId, net },
      ...rows.filter((r) => !earlier.has(r.id)),
    ];
    amount =
      allocateCredit(await balanceIn(tx, ownerId), order).get(decisionId) ?? 0;
  }
  if (amount !== expected) throw new ReferralRefused(CHANGED);
  if (amount > 0)
    await tx.referralCreditUse.create({
      data: {
        referrerId: ownerId!,
        kind: "invoice",
        decisionId,
        amount,
        createdById: adminId,
      },
    });
  return amount;
}

/**
 * Constat 39 : réserve le crédit proposé sur une facture avant de l'émettre
 * dans la comptabilité. Les autres aperçus se recalculent sans lui ; il est
 * repris à la facturation, ou libéré par `releaseCredit`.
 */
export async function reserveCredit(
  shop: string,
  decisionId: number,
  expected: number,
  adminId: number | null,
) {
  return db.$transaction(
    async (tx) => {
      await lockReferral(tx);
      const d = await tx.quoteDecision.findFirst({
        where: { id: decisionId, status: "signed", quote: { shop } },
        select: { quote: { select: { ownerId: true } } },
      });
      if (!d?.quote.ownerId)
        throw new ReferralRefused("Cette facture n'est plus à émettre.");
      const amount = await shareFor(
        tx,
        shop,
        d.quote.ownerId,
        decisionId,
        adminId,
      );
      if (amount !== expected || amount <= 0)
        throw new ReferralRefused(CHANGED);
      await tx.referralCreditUse.create({
        data: {
          referrerId: d.quote.ownerId,
          kind: "invoice",
          decisionId,
          amount,
          note: "Réservé avant facture",
          createdById: adminId,
        },
      });
      return amount;
    },
    { timeout: 30_000 },
  );
}

/** Libère un crédit réservé sur une facture pas encore émise : il revient au solde. */
export async function releaseCredit(shop: string, decisionId: number) {
  return db.$transaction(async (tx) => {
    await lockReferral(tx);
    const d = await tx.quoteDecision.findFirst({
      where: { id: decisionId, quote: { shop } },
      select: { status: true },
    });
    if (!d || d.status === "invoiced")
      throw new ReferralRefused(
        "Le crédit d'une facture émise se corrige par un avoir.",
      );
    const done = await tx.referralCreditUse.updateMany({
      where: { decisionId, cancelledAt: null },
      data: { cancelledAt: new Date() },
    });
    return done.count;
  });
}

/**
 * Avoir sur une facture qui avait utilisé du crédit : le crédit ne dépasse
 * jamais ce qui reste facturé. L'utilisation est annulée et, s'il reste une
 * facture, remplacée par une utilisation au montant restant ; le surplus
 * revient au solde. Rend le crédit qui reste sur la facture.
 */
export async function adjustCredit(
  tx: Tx,
  decisionId: number,
  remainingNet: number,
  adminId: number | null,
) {
  await lockReferral(tx);
  const use = await tx.referralCreditUse.findFirst({
    where: { decisionId, cancelledAt: null },
  });
  if (!use) return 0;
  const keep = Math.max(0, Math.min(use.amount, remainingNet));
  if (keep === use.amount) return keep;
  await tx.referralCreditUse.update({
    where: { id: use.id },
    data: { cancelledAt: new Date() },
  });
  if (keep > 0)
    await tx.referralCreditUse.create({
      data: {
        referrerId: use.referrerId,
        kind: "invoice",
        decisionId,
        amount: keep,
        note: `Réduit après avoir (était ${use.amount})`,
        createdById: adminId,
      },
    });
  return keep;
}

/**
 * Crédit inutilisé versé (fin d'année) : ce qui est acquis est d'abord relevé,
 * puis tout le solde est versé, une fois.
 */
export async function payOutCredit(
  shop: string,
  referrerId: number,
  adminId: number | null,
  note: string,
) {
  const how = note.trim();
  if (how.length < 3)
    throw new ReferralRefused("Indiquez le virement (date ou référence).");
  return db.$transaction(
    async (tx) => {
      await lockReferral(tx);
      await statementFor(tx, shop, referrerId, new Date(), adminId);
      const amount = await balanceIn(tx, referrerId);
      if (amount <= 0) throw new ReferralRefused("Aucun crédit à verser.");
      await tx.referralCreditUse.create({
        data: {
          referrerId,
          kind: "payout",
          amount,
          note: how.slice(0, 200),
          createdById: adminId,
        },
      });
      return amount;
    },
    { timeout: 30_000 },
  );
}

/** Crédit d'un parrain : solde et utilisations, pour les pages. */
export async function creditOf(referrerId: number) {
  const [balance, uses] = await Promise.all([
    balanceIn(db, referrerId),
    db.referralCreditUse.findMany({
      where: { referrerId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        kind: true,
        amount: true,
        note: true,
        createdAt: true,
        cancelledAt: true,
        decisionId: true,
      },
    }),
  ]);
  const numbers = new Map(
    (
      await db.quoteDecision.findMany({
        where: {
          id: { in: uses.flatMap((u) => (u.decisionId ? [u.decisionId] : [])) },
        },
        select: {
          id: true,
          invoiceNumber: true,
          status: true,
          quote: { select: { number: true, title: true } },
        },
      })
    ).map((d) => [
      d.id,
      // Constat 44 : chaque mouvement relié à sa facture (ou « réservé »).
      `${d.invoiceNumber ? `${d.invoiceNumber} · ` : d.status === "signed" ? "à émettre · " : ""}devis ${d.quote.number ?? ""} · ${d.quote.title}`,
    ]),
  );
  const active = uses.filter((u) => !u.cancelledAt);
  return {
    balance,
    /** Constat 44 : déjà déduit de factures, et versé. */
    deducted: active
      .filter((u) => u.kind !== "payout")
      .reduce((n, u) => n + u.amount, 0),
    paidOut: active
      .filter((u) => u.kind === "payout")
      .reduce((n, u) => n + u.amount, 0),
    uses: uses.map((u) => ({
      id: u.id,
      kind: u.kind,
      amount: u.amount,
      label:
        u.kind === "payout"
          ? `Versé · ${u.note}`
          : `Facture ${numbers.get(u.decisionId!) ?? ""}${u.note ? ` · ${u.note}` : ""}`,
      at: iso(u.createdAt),
      cancelledAt: u.cancelledAt ? iso(u.cancelledAt) : null,
    })),
  };
}
export type Credit = Awaited<ReturnType<typeof creditOf>>;

async function nextStatementIn(
  tx: Pick<typeof db, "referralStatementLine">,
  filleuls: Filleul[],
  until: Date,
) {
  const lines = filleuls.flatMap((f) =>
    f.key.startsWith("u")
      ? f.lines.map((l) => ({
          ...l,
          signedAt: new Date(l.signedAt),
          paidAt: l.paidAt ? new Date(l.paidAt) : null,
          filleulId: Number(f.key.slice(1)),
        }))
      : [],
  );
  const ids = lines.flatMap((l) =>
    l.decisionId === undefined ? [] : [l.decisionId],
  );
  const stated = new Map<number, number>();
  if (ids.length)
    for (const r of await tx.referralStatementLine.groupBy({
      by: ["decisionId"],
      where: { decisionId: { in: ids } },
      _sum: { commission: true },
    }))
      stated.set(r.decisionId, r._sum.commission ?? 0);
  return statementLines(lines, stated, until);
}

/**
 * Constat 86 : le courriel de bienvenue dit la classe et le taux de départ,
 * et où choisir « Votre prix pro HTVA » : l'écran affiche d'abord le prix
 * public HTVA.
 */
export async function startingRate(userId: number, lang: Lang = "fr") {
  const t = (src: string, v?: Record<string, string>) => translate(lang, src, v);
  const status = await architectStatus(
    process.env.SHOPIFY_SHOP || "",
    userId,
  ).catch(() => null);
  const c = status?.current;
  return [
    c
      ? t("Votre statut de départ : {name}, {rate} de remise sur le prix public HTVA.", { name: c.name, rate: percent(c.discount) })
      : t("Votre statut pro sera confirmé par Mikado Pro ; d'ici là, les prix affichés sont les prix publics."),
    t("À la première connexion, l'outil affiche le prix public HTVA. Pour voir votre prix pro :"),
    t("- sur ordinateur et tablette, cliquez sur « Prix public HTVA » en haut à droite, puis choisissez « Votre prix pro HTVA » ;"),
    t("- sur téléphone, ouvrez le menu (☰), puis choisissez « Votre prix pro HTVA » dans la liste des prix."),
    t("Ce choix est gardé sur l'appareil."),
    "",
  ];
}
