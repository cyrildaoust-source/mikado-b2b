import db from "../db.server";
import {
  EMPTY_PRACTICE,
  isInstagram,
  normalizeInstagram,
  type Practice,
} from "../domain/practice";

type Tx = Pick<typeof db, "practiceProfile">;

export async function getPractice(userId: number) {
  const row = await db.practiceProfile.findUnique({ where: { userId } });
  if (!row) return { practice: EMPTY_PRACTICE, completedAt: null, skippedAt: null };
  const { userId: _u, completedAt, skippedAt, updatedAt: _d, ...practice } = row;
  return { practice: practice satisfies Practice, completedAt, skippedAt };
}

export async function savePractice(userId: number, practice: Partial<Practice>, complete = true) {
  const data = complete ? { ...practice, completedAt: new Date() } : practice;
  await db.practiceProfile.upsert({
    where: { userId },
    create: { userId, ...EMPTY_PRACTICE, ...data },
    update: data,
  });
}

export async function skipPractice(userId: number) {
  await db.practiceProfile.upsert({
    where: { userId },
    create: { userId, skippedAt: new Date() },
    update: { skippedAt: new Date() },
  });
}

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
