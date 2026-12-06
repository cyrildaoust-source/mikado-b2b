// Sauvegarde et restauration PostgreSQL de Mikado Pro (audit, constat 81).
// Chiffrement authentifié AES-256-GCM ; la clé reste hors du dépôt et hors du
// dossier des archives. Les URL de connexion sont lues dans l'environnement,
// jamais en argument ni dans les messages.
//
//   SOURCE_DATABASE_URL=… node scripts/backup-pg.mjs backup  ARCHIVE.enc KEY_FILE
//   TARGET_DATABASE_URL=… node scripts/backup-pg.mjs restore ARCHIVE.enc KEY_FILE
//   SOURCE_DATABASE_URL=… TARGET_DATABASE_URL=… node scripts/backup-pg.mjs verify
//
// La restauration refuse une base cible qui contient déjà des tables : elle
// ne sert qu'à remplir une base neuve, jamais à écraser la base active.
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MAGIC = Buffer.from("MIKADOPG1");
const [action, archive, keyFile] = process.argv.slice(2);

function fail(message) {
  console.error(message);
  process.exit(1);
}
function env(name) {
  const v = process.env[name];
  if (!v) fail(`Définissez ${name}.`);
  // Prisma accepte ?schema= ; pg_dump et psql non : on le traduit.
  const u = new URL(v);
  const schema = u.searchParams.get("schema");
  u.searchParams.delete("schema");
  return { url: u.toString(), schema: schema || "public", label: `${u.hostname}/${u.pathname.slice(1)}` };
}
function key() {
  const k = readFileSync(keyFile);
  if (k.length !== 32) fail("La clé doit contenir exactement 32 octets.");
  return k;
}
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: opts.input ? "utf8" : "buffer", maxBuffer: 1 << 30, ...opts });
  if (r.status !== 0) fail(`${cmd} a échoué : ${String(r.stderr).slice(0, 400)}`);
  return r.stdout;
}
function psql(db, sql) {
  return run("psql", ["-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", db.url, "-c", sql], { encoding: "utf8" })
    .toString()
    .trim();
}

/** Empreinte comparable d'une base : lignes par table, PDF, relations clés. */
function fingerprint(db) {
  const s = db.schema.replace(/"/g, "");
  const tables = psql(
    db,
    `select table_name from information_schema.tables where table_schema='${s}' and table_type='BASE TABLE' and table_name <> '_prisma_migrations' order by 1`,
  )
    .split("\n")
    .filter(Boolean);
  const q = (t) => `"${s}"."${t}"`;
  const out = { tables: {}, pdf: "", relations: {} };
  for (const t of tables) out.tables[t] = Number(psql(db, `select count(*) from ${q(t)}`));
  if (tables.includes("Revision"))
    out.pdf = psql(
      db,
      `select coalesce(md5(string_agg(id::text || ':' || coalesce(md5(pdf),'-'), ',' order by id)),'') from ${q("Revision")}`,
    );
  const rel = {
    decisionsSansDevis: `select count(*) from ${q("QuoteDecision")} d left join ${q("Quote")} x on x.id=d."quoteId" where x.id is null`,
    partagesSansRevision: `select count(*) from ${q("QuoteShare")} p left join ${q("Revision")} r on r.id=p."revisionId" where r.id is null`,
    totalsDecisions: `select coalesce(sum(gross),0)::text || '/' || count(*) from ${q("QuoteDecision")}`,
    creditUtilise: `select coalesce(sum(amount),0) from ${q("ReferralCreditUse")} where "cancelledAt" is null`,
    releves: `select coalesce(sum(total),0) from ${q("ReferralStatement")}`,
    numeros: `select coalesce(md5(string_agg(coalesce(number,''), ',' order by id)),'') from ${q("Quote")}`,
  };
  for (const [k, sql] of Object.entries(rel)) {
    try {
      out.relations[k] = psql(db, sql);
    } catch {
      out.relations[k] = "n/a";
    }
  }
  return out;
}

const started = Date.now();
if (action === "backup") {
  if (!archive || !keyFile) fail("Usage : backup ARCHIVE.enc KEY_FILE");
  if (existsSync(archive)) fail("L'archive existe déjà : aucun écrasement autorisé.");
  const src = env("SOURCE_DATABASE_URL");
  const k = key();
    // Schéma public : vidage de la base sans CREATE SCHEMA (la base neuve l'a déjà).
  const only = src.schema === "public" ? [] : ["-n", src.schema];
  const dump = run("pg_dump", ["-Fc", "--no-owner", "--no-privileges", ...only, src.url]);
  const finger = Buffer.from(JSON.stringify(fingerprint(src)));
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", k, iv);
  c.setAAD(MAGIC);
  const header = Buffer.alloc(4);
  header.writeUInt32BE(finger.length);
  const data = Buffer.concat([c.update(Buffer.concat([header, finger, dump])), c.final()]);
  writeFileSync(archive, Buffer.concat([MAGIC, iv, c.getAuthTag(), data]), { flag: "wx", mode: 0o600 });
  console.log(
    `Sauvegarde chiffrée de ${src.label} (schéma ${src.schema}) : ${dump.length} octets, sha256 ${createHash("sha256").update(dump).digest("hex").slice(0, 16)}…, ${Date.now() - started} ms.`,
  );
} else if (action === "restore") {
  if (!archive || !keyFile) fail("Usage : restore ARCHIVE.enc KEY_FILE");
  const dst = env("TARGET_DATABASE_URL");
  const bytes = readFileSync(archive);
  if (!bytes.subarray(0, MAGIC.length).equals(MAGIC)) fail("Format d'archive inconnu.");
  const o = MAGIC.length;
  const d = createDecipheriv("aes-256-gcm", key(), bytes.subarray(o, o + 12));
  d.setAAD(MAGIC);
  d.setAuthTag(bytes.subarray(o + 12, o + 28));
  let plain;
  try {
    plain = Buffer.concat([d.update(bytes.subarray(o + 28)), d.final()]);
  } catch {
    fail("Archive altérée ou mauvaise clé : restauration refusée.");
  }
  const n = plain.readUInt32BE(0);
  const expected = JSON.parse(plain.subarray(4, 4 + n).toString());
  const existing = Number(
    psql(dst, `select count(*) from information_schema.tables where table_schema='${dst.schema}'`),
  );
  if (existing) fail("La base cible contient déjà des tables : restauration refusée (jamais d'écrasement).");
  const dir = mkdtempSync(join(tmpdir(), "mikado-pg-"));
  try {
    const file = join(dir, "dump");
    writeFileSync(file, plain.subarray(4 + n), { mode: 0o600 });
    run("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error", "-d", dst.url, file]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const got = fingerprint(dst);
  const same = JSON.stringify(got) === JSON.stringify(expected);
  console.log(JSON.stringify({ identique: same, attendu: expected, obtenu: got, ms: Date.now() - started }, null, 1));
  if (!same) fail("Restauration différente de la sauvegarde : ne pas basculer.");
  console.log(`Restauration vérifiée dans ${dst.label} en ${Date.now() - started} ms.`);
} else if (action === "verify") {
  const a = fingerprint(env("SOURCE_DATABASE_URL"));
  const b = fingerprint(env("TARGET_DATABASE_URL"));
  const same = JSON.stringify(a) === JSON.stringify(b);
  console.log(same ? "Bases identiques (comptages, PDF, relations)." : JSON.stringify({ a, b }, null, 1));
  if (!same) process.exit(1);
} else {
  fail("Usage : node scripts/backup-pg.mjs backup|restore|verify …");
}
