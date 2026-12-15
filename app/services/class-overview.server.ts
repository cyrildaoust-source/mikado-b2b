import db from "../db.server";
import { loyaltyStatus } from "../domain/dashboard";
import { acceptedHistory, byOffice, listClasses } from "./classes.server";
import { officeMap } from "./office.server";

/**
 * Paliers et palier actuel de chaque architecte actif, pour la fenêtre
 * « Modifier les paliers » ouverte hors de la page Architectes (Réglages).
 * Même calcul que la page Architectes : un collègue a le palier de son bureau.
 */
export async function classOverview(shop: string) {
  const now = new Date();
  const [users, classes, raw, offices] = await Promise.all([
    db.user.findMany({
      select: { id: true, name: true, role: true, house: true, active: true, classId: true, createdAt: true },
    }),
    listClasses(),
    acceptedHistory(shop, null, now),
    officeMap(),
  ]);
  const history = byOffice(raw, offices, users.map((u) => u.id));
  const byId = new Map(users.map((u) => [u.id, u]));
  const architects = users
    .filter((u) => u.role !== "admin" && !u.house && u.active)
    .map((u) => {
      const head = byId.get(offices.get(u.id) ?? u.id);
      const status = loyaltyStatus(
        classes,
        head?.classId ?? u.classId,
        history.get(u.id) || [],
        head?.createdAt ?? u.createdAt,
        now,
      );
      return { id: u.id, name: u.name, classId: u.classId, current: status.current };
    });
  return { classes, architects };
}
