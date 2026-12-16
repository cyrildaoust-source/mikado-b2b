import { pathToFileURL } from "node:url";
import { Prisma, PrismaClient } from "@prisma/client";
import { supabaseConfig, supabaseDatabaseUrls } from "../app/services/supabase-config.server";
import { checkProject } from "./migrate-identities";
import { storageFields } from "./migrate-storage";

// Instantané de production uniquement. Les numéros commerciaux sont aussi utilisés en démo.
// Les empreintes englobent tous les champs des devis, chaque version et le contenu des PDF.
const keep = [11, 12];
const tests = [13, 14, 15, 16, 17, 18, 19, 20];
const digests: Record<number, string> = {
  11: "4f8ff6c9bc7426e35cd4f92eb353cee04ecc8d69abbb5985c4f6d872df0e4295",
  12: "77d69b5aaf871566d53180791cefc31aa886fddde290f6ff8689d6feea012105",
  13: "51a3a510ad2d47d27c6ddfbdadb7115c9cad4896e5486ea24690b2aa56d8b54a",
  14: "7c6ea6776bc58ac2a8368c3c06dc6b0edf0a06e3df80284a0f69756f5441ce37",
  15: "5d15434ad7d94faac37ee0ef289805f01206bff466d1e26129052387d46bed0a",
  16: "478bed8997cc97e0b4a03bceaca372d15c0584cdc182d22125a7eb075c876e8f",
  17: "740677062de2d6078c52b220f72bb91e0db699041fc3e2b64647418777070aa3",
  18: "ca86244404f94a32fd2d1eea28a16f48925fa4900c6973cdd14c7a980d96eefb",
  19: "f7538c2587ad462924d2b5cbafd47e1619a1c3bcc9cc74918a2c1e7e69b2f851",
  20: "8ca5c74f0532020bbe4c4e146cd2ecea7947a49c95edadda2fa66e40ae196deb",
};
const pdfs = [
  "v1/revision/d6067d9d2c1efbdeec8b2bd32f604808a66f19298b5f24e7ed00587c9f45f4ca",
  "v1/revision/d07109880f3fd85be0468a9b10e9cb94f329240355def5e0511d2938300e044a",
  "v1/revision/1dc51d5e7c332c920576f686828313c2d3fafbc23530993888a5efb8f2c7f695",
  "v1/revision/d7435659f9a8090b5a4788472d43aacb56cfa2621161d04fe825518f157e8927",
];
const receipt = "beta.cleanup.20261216";
const invalid = () => Error("État différent de l’inventaire de la bêta.");

export function cleanupStage(env: Readonly<NodeJS.ProcessEnv>) {
  const [stage, commit, ...other] = (env.MIKADO_BETA_CLEANUP || "").split("/");
  if (env.VERCEL !== "1" || env.VERCEL_ENV !== "production" || env.VERCEL_GIT_COMMIT_REF !== "main" ||
      !commit || !/^[a-f0-9]{40}$/.test(commit) || commit !== env.VERCEL_GIT_COMMIT_SHA || other.length ||
      env.MIKADO_BACKEND !== "supabase" || !env.SUPABASE_PROJECT_REF || env.APP_DEMO_MODE === "true" ||
      env.MIKADO_MIGRATION !== "off" || (stage !== "check" && stage !== "apply" && stage !== "verify"))
    throw invalid();
  return stage;
}

type Tx = Prisma.TransactionClient;
type Row = { id: number; n: number; digest: string };

export function confirmSnapshot(rows: Row[], done: boolean) {
  const expected = done ? keep : [...keep, ...tests];
  if (rows.length !== expected.length ||
      rows.some((row, i) => row.id !== expected[i] || row.digest !== digests[row.id])) throw invalid();
  return rows.reduce((sum, row) => sum + row.n, 0);
}

async function snapshot(db: Tx, done: boolean) {
  const rows = await db.$queryRaw<Row[]>`
    SELECT q.id, count(r.*)::int AS n, encode(sha256(convert_to(jsonb_build_array(to_jsonb(q),
      jsonb_agg(jsonb_build_array(to_jsonb(r)-ARRAY['pdf','pdfPath'],
        coalesce(encode(sha256(r.pdf),'hex'),right(r."pdfPath",64))) ORDER BY r.id))::text,'UTF8')), 'hex') AS digest
    FROM "Quote" q LEFT JOIN "Revision" r ON r."quoteId"=q.id
    WHERE q.id BETWEEN 11 AND 20 GROUP BY q.id ORDER BY q.id`;
  const revisions = confirmSnapshot(rows, done);
  if (await db.moodBoard.count({ where: { quoteId: { in: keep } } }) !== 2) throw invalid();
  if (!done) {
    const [linked] = await db.$queryRaw<{ digest: string }[]>`
      SELECT encode(sha256(convert_to(jsonb_build_array(
      (SELECT jsonb_agg(to_jsonb(a) ORDER BY "quoteId") FROM "MoodBoard" a WHERE "quoteId" BETWEEN 11 AND 20),
      (SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM "BrandOrder" a WHERE "quoteId" BETWEEN 11 AND 20),
      (SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM "QuoteDecision" a WHERE "quoteId" BETWEEN 11 AND 20),
      (SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM "QuoteFeedback" a WHERE "quoteId" BETWEEN 11 AND 20)
      )::text,'UTF8')), 'hex') AS digest`;
    if (linked.digest !== "9b80ff97ffdd2076bbf247380b1396e4e61514ebf6c11b48657b2e606f140ab2") throw invalid();
  }
  return { quotes: rows.length, revisions };
}

async function checkAccounts(db: PrismaClient) {
  const [status] = await db.$queryRaw<{ linked: number; recovered: boolean; requested: boolean }[]>`
    SELECT count(*)::int AS linked,
      bool_or(u.id = 1 AND COALESCE(u."lastLoginAt" > (a.created_at AT TIME ZONE 'UTC'),false)) AS recovered,
      bool_or(u.id = 1 AND EXISTS (SELECT FROM "PasswordReset" p WHERE p."userId" = u.id
        AND p."createdAt" >= (a.created_at AT TIME ZONE 'UTC'))) AS requested
    FROM public."User" u JOIN auth.users a ON a.id=u."supabaseId" AND lower(a.email) = lower(u.email)
    WHERE u.id IN (1,5,6) AND u.active AND u."passwordHash" IS NULL AND a.email_confirmed_at IS NOT NULL
      AND a.deleted_at IS NULL AND (a.banned_until IS NULL OR a.banned_until <= now())`;
  if (status.linked !== 3) throw invalid();
  const host = (process.env.SHOPIFY_APP_URL || "https://pro.mikadodeco.be").replace(/\/$/, "");
  console.log("MIKADO_BETA access", JSON.stringify({ ...status, host: host === "https://pro.mikadodeco.be",
    mail: Boolean(process.env.RESEND_API_KEY) && process.env.MAIL_SIMULATE !== "true" }));
}

type Alias = { id: number; active: boolean; email: string; supabaseId: string | null; role: string; house: boolean };
type Remote = { id: string; email: string };

export function matchAlias(admin: string, local: Alias | null, identities: Remote[], pending: boolean) {
  const [name, domain, extra] = admin.toLowerCase().split("@");
  const expected = name + "+architecte@" + domain;
  if (!name || !domain || extra !== undefined || name.includes("+") || identities.length > 1) throw invalid();
  if (!local) {
    if (!pending || identities.length) throw invalid();
    return null;
  }
  if (local.id !== 7 || local.role !== "architect" || local.house || local.active === pending ||
      !local.supabaseId || local.email !== expected ||
      (!identities.length && !pending) ||
      identities.some(user => user.id !== local.supabaseId || user.email !== expected)) throw invalid();
  return { id: local.supabaseId, email: expected, remote: identities.length === 1 };
}

async function testAccount(db: Tx, pending: boolean) {
  const admin = await db.user.findFirstOrThrow({ where: { id: 1, active: true, role: "admin" }, select: { email: true } });
  if (admin.email !== (process.env.ADMIN_EMAIL || process.env.BOOTSTRAP_ADMIN_EMAIL)?.trim().toLowerCase()) throw invalid();
  const address = admin.email.replace("@", "+architecte@");
  const local = await db.user.findUnique({
    where: { id: 7 }, select: { id: true, active: true, email: true, supabaseId: true, role: true, house: true },
  });
  const identities = await db.$queryRaw<Remote[]>`
    SELECT id::text, lower(email) AS email FROM auth.users
    WHERE lower(email) = ${address} OR id::text = ${local?.supabaseId ?? ""}`;
  const alias = matchAlias(admin.email, local, identities, pending);
  if (!alias) return null;
  const [row] = await db.$queryRaw<{ independent: boolean }[]>`
    SELECT NOT EXISTS (SELECT FROM "Quote" WHERE "ownerId" = 7 AND id NOT IN (18, 19))
      AND NOT EXISTS (SELECT FROM "User" WHERE "officeId" = 7 OR "referredById" = 7)
      AND NOT EXISTS (SELECT FROM "Notebook" WHERE "ownerId" = 7)
      AND NOT EXISTS (SELECT FROM "ProjectNote" WHERE "authorId" = 7)
      AND NOT EXISTS (SELECT FROM "FirmProfile" WHERE "userId" = 7 AND
        ("logoPath" IS NOT NULL OR "salesTermsPdfPath" IS NOT NULL OR logo IS NOT NULL OR "salesTermsPdf" IS NOT NULL))
      AND NOT EXISTS (SELECT FROM "SampleRequest" WHERE "userId" = 7)
      AND NOT EXISTS (SELECT FROM "ShowroomVisit" WHERE "userId" = 7)
      AND NOT EXISTS (SELECT FROM "MikadoRequest" WHERE "userId" = 7)
      AND NOT EXISTS (SELECT FROM "ReferralCreditUse" WHERE "referrerId" = 7)
      AND NOT EXISTS (SELECT FROM "ReferralStatement" WHERE "referrerId" = 7) AS independent`;
  if (!row?.independent) throw invalid();
  return alias;
}

// L’accès Mikado est révoqué en transaction avant l’appel à Auth. En cas de
// panne, la reprise retrouve le même UUID sur le compte désactivé.
async function removeTestAccount(db: PrismaClient, apply: boolean) {
  const alias = await testAccount(db, true);
  if (!alias) return;
  if (!apply) throw invalid();
  if (alias.remote) {
    const { url, secretKey } = supabaseConfig();
    const headers = new Headers({ apikey: secretKey, "Content-Type": "application/json" });
    if (secretKey.startsWith("eyJ")) headers.set("Authorization", "Bearer " + secretKey);
    const response = await fetch(url + "/auth/v1/admin/users/" + encodeURIComponent(alias.id), {
      method: "DELETE", redirect: "error", headers, body: JSON.stringify({ should_soft_delete: false }),
      signal: AbortSignal.timeout(15000),
    });
    await response.body?.cancel();
    if (!response.ok) throw invalid();
  }
  await db.$transaction(async tx => {
    const check = await testAccount(tx, true);
    if (!check || check.id !== alias.id || check.remote) throw invalid();
    const result = await tx.user.deleteMany({
      where: { id: 7, email: alias.email, supabaseId: alias.id, active: false, role: "architect", house: false },
    });
    if (result.count !== 1) throw invalid();
    await tx.auditLog.create({ data: { kind: "beta.test-account.removed", detail: '{"users":1}' } });
  }, { isolationLevel: "Serializable" });
  if (await testAccount(db, true)) throw invalid();
}

// Seuls les huit identifiants vérifiés sont concernés, sans réinitialiser les compteurs.
export async function removeFixtures(tx: Tx) {
  const where = { quoteId: { in: tests } };
  const flags = await Promise.all([
    tx.conversion.count({ where }), tx.deliveryIssue.count({ where }), tx.moodImage.count({ where }),
    tx.notebook.count({ where: { OR: [where, { legacyQuoteId: { in: tests } }] } }),
    tx.showroomVisit.count({ where }), tx.projectNote.count({ where }),
    tx.quoteShare.count({ where: { OR: [
      { ...where, revision: { quoteId: { notIn: tests } } },
      { quoteId: { notIn: tests }, revision: where },
    ] } }),
  ]);
  if (flags.some(Boolean)) throw invalid();
  const decisions = await tx.quoteDecision.findMany({ where, select: { id: true } });
  const feedback = await tx.quoteFeedback.findMany({ where, select: { id: true } });
  if (decisions.length !== 1 || feedback.length !== 1) throw invalid();
  const mail = await tx.mailOutbox.deleteMany({ where: { sentAt: { not: null }, OR: [
    { kind: "feedback-architect", refId: feedback[0].id },
    { kind: { in: ["accepted-architect", "client-accepted", "client-signed"] }, refId: decisions[0].id },
  ] } });
  if (mail.count !== 4 || (await tx.quoteDecision.deleteMany({ where })).count !== 1 ||
      (await tx.quote.deleteMany({ where: { id: { in: tests } } })).count !== 8) throw invalid();
  await tx.auditLog.create({ data: { kind: receipt, detail: JSON.stringify({ quotes: 8, revisions: 96, mails: 4 }) } });
}

// Un refus de Storage peut être repris après validation de la transaction.
// Aucun objet référencé, ni aucun fichier hors de la liste connue, ne peut partir.
async function remaining(db: PrismaClient) {
  const { bucket } = supabaseConfig();
  const objects = await db.$queryRaw<{ name: string }[]>`
    SELECT name FROM storage.objects WHERE bucket_id = ${bucket} AND name IN (${Prisma.join(pdfs)})`;
  return objects.map((row) => row.name);
}

async function cleanStorage(db: PrismaClient, apply: boolean) {
  const paths = await remaining(db);
  if (!paths.length) return;
  if (!apply) throw invalid();
  for (const field of storageFields) {
    const table = Prisma.raw(`"${field.model}"`);
    const path = Prisma.raw(`"${field.bytes}Path"`);
    const [row] = await db.$queryRaw<{ used: boolean }[]>`
      SELECT EXISTS(SELECT FROM public.${table} WHERE ${path} IN (${Prisma.join(paths)})) AS used`;
    if (row.used) throw invalid();
  }
  const { url, bucket, secretKey } = supabaseConfig();
  const headers = new Headers({ apikey: secretKey, "Content-Type": "application/json" });
  if (secretKey.startsWith("eyJ")) headers.set("Authorization", "Bearer " + secretKey);
  const response = await fetch(url + "/storage/v1/object/" + bucket, {
    method: "DELETE", redirect: "error", headers, body: JSON.stringify({ prefixes: paths }),
    signal: AbortSignal.timeout(20000),
  });
  await response.body?.cancel();
  if (!response.ok || (await remaining(db)).length) throw invalid();
}

let step = "autorisation";
async function run() {
  const stage = cleanupStage(process.env);
  const db = new PrismaClient({ datasourceUrl: supabaseDatabaseUrls(process.env).DATABASE_URL_UNPOOLED });
  try {
    step = "accès";
    await checkProject(db);
    await checkAccounts(db);
    step = "inventaire";
    const done = Boolean(await db.auditLog.count({ where: { kind: receipt } }));
    const alias = await testAccount(db, done);
    const counts = await snapshot(db, done);
    console.log("MIKADO_BETA inventory", JSON.stringify({ ...counts, done, alias: Boolean(alias), pdfs: (await remaining(db)).length }));
    if (stage === "check") return;
    if (!done) {
      if (stage !== "apply" || (await remaining(db)).length !== pdfs.length) throw invalid();
      step = "transaction";
      await db.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL lock_timeout = '4s'`;
        await tx.$executeRaw`LOCK TABLE "Quote", "Revision", "MoodBoard", "QuoteDecision", "QuoteShare",
          "BrandOrder", "QuoteFeedback", "MailOutbox" IN SHARE ROW EXCLUSIVE MODE`;
        await snapshot(tx, false);
        const checked = await testAccount(tx, false);
        if (!checked || checked.id !== alias?.id) throw invalid();
        await removeFixtures(tx);
        const blocked = await tx.user.updateMany({
          where: { id: 7, active: true, email: checked.email, supabaseId: checked.id },
          data: { active: false, sessionVersion: { increment: 1 } },
        });
        if (blocked.count !== 1) throw invalid();
        await snapshot(tx, true);
      }, { timeout: 30000 });
    }
    step = "compte de test";
    await removeTestAccount(db, stage === "apply");
    step = "PDF de test";
    await cleanStorage(db, stage === "apply");
    step = "contrôle final";
    const after = await snapshot(db, true);
    await checkAccounts(db);
    console.log("MIKADO_BETA verified", JSON.stringify({ ...after, pdfs: 0, alias: false }));
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch(() => {
    console.error("MIKADO_BETA interrompu", step);
    process.exitCode = 1;
  });
}
