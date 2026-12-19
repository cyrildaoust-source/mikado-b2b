import { z } from "zod";
import db from "../db.server";
import { discoveryPage, inspirationToSave } from "./inspiration-gallery.server";
import { context, ownerScope, ownerWhere, requireCanCreateQuotes } from "./context.server";
import { readForm } from "./form.server";

export async function inspirationAccess(request: Request) {
  const c = await context(request);
  requireCanCreateQuotes(c);

  if (!c.user?.id || c.user.role !== "architect") throw new Response(null, { status: 403 });

  const account = { shop: c.shop, userId: c.user.id };
  const permitted = { shop: c.shop, ...ownerWhere(ownerScope(c)), status: { notIn: ["archived", "deleted"] } };
  const own = { ...account, OR: [{ quoteId: null }, { quote: { is: permitted } }] };

  return { admin: c.admin, account, permitted, own };
}

type Access = Awaited<ReturnType<typeof inspirationAccess>>;

export function discover(access: Access, q: string, after?: string, prepare = false) {
  return discoveryPage(access.admin, access.account.shop, q, after, prepare);
}

// La réponse initiale peut partir pendant cette lecture. Une lecture lente
// rend la main avant la fermeture du flux React Router (5 s). Le chargement
// classique reprend alors le même curseur et peut réutiliser la lecture en cache.
export async function prepareNextScenes(access: Access, cursor: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      discover(access, "", cursor),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 3000); }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const key = z.coerce.number().int().positive().max(2147483647);

const saveInput = z.object({
  productId: z.string().regex(/^\d{1,20}$/),
  imageKey: z.string().regex(/^[0-9a-f]{64}$/),
  target: z.string().regex(/^(?:p:[1-9]\d*|l:.{0,80}|new)$/),
  name: z.string().trim().min(1).max(80).optional(),
  move: key.optional(),
});

export async function changeInspiration(request: Request) {
  const access = await inspirationAccess(request);
  const { account, own, permitted, admin } = access;
  const form = await readForm(request);

  if (form.get("intent") === "remove") {
    const id = key.safeParse(form.get("id"));

    if (!id.success) return { failure: "invalid" };
    await db.inspiration.deleteMany({ where: { ...own, id: id.data } });

    return { removed: true };
  }

  const parsed = saveInput.safeParse(Object.fromEntries(form));

  if (!parsed.success) return { failure: "invalid" };
  const { productId, imageKey, target, move, name } = parsed.data;

  if (target === "new" && !name) return { failure: "invalid" };

  const project = target.startsWith("p:") ? key.safeParse(target.slice(2)) : null;

  if (project && !project.success) return { failure: "invalid" };
  const quoteId = project?.data ?? null;
  const collection = target === "new" ? `l:${name}` : target;

  const previous = await db.inspiration.findFirst({
    where: { ...own, productId, imageKey }, select: { id: true },
  });

  const scene = await inspirationToSave(admin, productId, imageKey, !!previous);

  if (!scene) return { failure: "gone" };

  return db.$transaction(async (tx) => {
    if (quoteId && !(await tx.quote.findFirst({ where: { ...permitted, id: quoteId }, select: { id: true } })))
      return { failure: "invalid" };

    const source = move ? await tx.inspiration.findFirst({
      where: { ...own, id: move, productId, imageKey }, select: { id: true, collection: true },
    }) : null;

    if (move && !source) return { failure: "invalid" };

    const unique = { ...account, collection, productId, imageKey };
    await tx.inspiration.upsert({
      where: { shop_userId_collection_productId_imageKey: unique },
      create: { ...unique, quoteId, image: scene.image, alt: scene.alt },
      update: { alt: scene.alt },
    });

    if (source && source.collection !== collection)
      await tx.inspiration.deleteMany({ where: { ...own, id: source.id } });

    return { collection };
  });
}
