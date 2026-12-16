import { animate } from "motion/mini";
import { jeton } from "../../design/jetons";
import { prefersReducedMotion } from "../gestures";

const duration = parseFloat(jeton("--mvt-entree")) / 1000;
const ease = jeton("--mvt-courbe").match(/[\d.]+/g)!.map(Number) as [number, number, number, number];
const moving = new WeakMap<HTMLElement, ReturnType<typeof animate>>();

/** Mesurer avant de changer l'ordre. Seules les pièces qui permutent bougent. */
export function followRooms(id: string, adjacent: string) {
  if (prefersReducedMotion()) return;
  const rooms = [id, adjacent].map((key) => document.getElementById(`lot-${key}`));
  const before = rooms.flatMap((room) => room ? [{ room, top: room.getBoundingClientRect().top }] : []);
  for (const { room } of before) moving.get(room)?.cancel();

  requestAnimationFrame(() => {
    if (prefersReducedMotion()) return;
    const steps = before.map(({ room, top }) => ({ room, dy: top - room.getBoundingClientRect().top }));
    for (const { room, dy } of steps) {
      if (!room.isConnected || Math.abs(dy) < 1 || Math.abs(dy) > window.innerHeight) continue;
      moving.set(room, animate(room, { translate: [`0 ${dy}px`, "none"] }, { duration, ease }));
    }
  });
}
