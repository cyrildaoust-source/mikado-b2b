import db from "../db.server";
import {
  EMPTY_PRACTICE,
  isInstagram,
  normalizeInstagram,
  type Practice,
} from "../domain/practice";

// Pratique de l'architecte (Cyril, 13/12/2026) : app/domain/practice.ts pour
// les questions, ici la lecture et l'enregistrement.

type Tx = Pick<typeof db, "practiceProfile">;

export async function getPractice(userId: number) {
  const row = await db.practiceProfile.findUnique({ where: { userId } });
  if (!row) return { practice: EMPTY_PRACTICE, completedAt: null, skippedAt: null };
  const { userId: _u, completedAt, skippedAt, updatedAt: _d, ...practice } = row;
  // SAFETY: practice est écrit par savePractice au format Practice.
  return { practice: practice as Practice, completedAt, skippedAt };
}

/** Questionnaire enregistré : il ne s'ouvre plus de lui-même. */
export async function savePractice(userId: number, practice: Practice) {
  const data = { ...practice, completedAt: new Date() };
  await db.practiceProfile.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
}

/** « Plus tard » : la page ne revient plus d'elle-même, l'onglet reste. */
export async function skipPractice(userId: number) {
  await db.practiceProfile.upsert({
    where: { userId },
    create: { userId, skippedAt: new Date() },
    update: { skippedAt: new Date() },
  });
}

/** Profession donnée à l'inscription, reprise à la création du compte. */
export async function seedPractice(
  tx: Tx,
  userId: number,
  from: { profession: string; professionOther: string; web: string },
) {
  if (!from.profession && !from.web) return;
  let instagram = "";
  if (isInstagram(from.web))
    try {
      instagram = normalizeInstagram(from.web.replace(/[?#].*$/, ""));
    } catch {
      // Compte illisible : il reste dans la demande, la personne le corrigera.
    }
  await tx.practiceProfile.create({
    data: {
      userId,
      profession: from.profession,
      professionOther: from.professionOther,
      instagram,
    },
  });
}

/**
 * Vrai pour un architecte (pas l'équipe, pas le compte boutique) qui n'a ni
 * rempli ni remis à plus tard le questionnaire.
 */
export async function practicePending(user: {
  id: number;
  role: string;
  house?: boolean;
}) {
  if (user.role === "admin" || user.house) return false;
  const row = await db.practiceProfile.findUnique({
    where: { userId: user.id },
    select: { completedAt: true, skippedAt: true },
  });
  return !row?.completedAt && !row?.skippedAt;
}
