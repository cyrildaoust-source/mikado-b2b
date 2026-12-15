import db from "../db.server";
import { architectStatus } from "./classes.server";
import { officeOwnerId } from "./office.server";
import { gql, ShopifyRejected, type Admin } from "./shopify-api.server";

/**
 * Audit S2 (15/12/2026) : le calcul du statut reste dans l'outil ; le statut
 * du bureau et sa remise sont publiés sur son entreprise Shopify, pour la
 * facture et Flow. Rien n'est appelé sans boutique connectée (démo), et rien
 * ne dépend du forfait : sans entreprise Shopify liée, rien n'est écrit.
 */
export const STATUS_NAMESPACE = "mikado_pro";

const FIND = `query BureauEntreprise($q: String!) {
  customers(first: 1, query: $q) {
    nodes {
      companyContactProfiles {
        company {
          id
          statut: metafield(namespace: "${STATUS_NAMESPACE}", key: "statut") { value }
          remise: metafield(namespace: "${STATUS_NAMESPACE}", key: "remise") { value }
        }
      }
    }
  }
}`;

const SET = `mutation StatutBureau($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) {
    metafields { key value }
    userErrors { field message }
  }
}`;

export type ProgramStatus = { name: string; discount: number };

/** Mutation qui publie le statut et le % sur l'entreprise Shopify. */
export function statusMutation(companyId: string, status: ProgramStatus) {
  const field = (key: string, type: string, value: string) => ({
    ownerId: companyId,
    namespace: STATUS_NAMESPACE,
    key,
    type,
    value,
  });
  return {
    query: SET,
    variables: {
      metafields: [
        field("statut", "single_line_text_field", status.name),
        field("remise", "number_decimal", String(status.discount)),
      ],
    },
  };
}

/** Recherche Shopify d'un client par e-mail, guillemets échappés. */
export const emailQuery = (email: string) =>
  `email:"${email.replace(/[\\"]/g, "\\$&")}"`;

type Found = {
  customers: {
    nodes: {
      companyContactProfiles: {
        company: {
          id: string;
          statut: { value: string } | null;
          remise: { value: string } | null;
        };
      }[];
    }[];
  };
};

/**
 * Publie le statut du bureau de `userId` s'il a changé depuis la dernière
 * publication (les valeurs lues sur l'entreprise font foi).
 */
export async function publishOfficeStatus(
  shop: string,
  userId: number,
  admin: Admin | null,
): Promise<"demo" | "none" | "unchanged" | "written"> {
  if (!admin) return "demo";
  const head = await officeOwnerId(userId);
  const [status, user] = await Promise.all([
    architectStatus(shop, head),
    db.user.findUnique({ where: { id: head }, select: { email: true } }),
  ]);
  const current = status?.current;
  if (!current || !user) return "none";
  const found = await gql<Found>(admin, FIND, { q: emailQuery(user.email) });
  const company = found.customers.nodes[0]?.companyContactProfiles[0]?.company;
  if (!company) return "none";
  if (
    company.statut?.value === current.name &&
    company.remise &&
    Number(company.remise.value) === current.discountPercent
  )
    return "unchanged";
  const m = statusMutation(company.id, { name: current.name, discount: current.discountPercent });
  const r = await gql<{ metafieldsSet: { userErrors: { message: string }[] } }>(admin, m.query, m.variables);
  if (r.metafieldsSet.userErrors.length)
    throw new ShopifyRejected(r.metafieldsSet.userErrors.map((e) => e.message).join("; "));
  return "written";
}

/**
 * Après un geste qui peut changer le statut (facture, avoir, classe) :
 * publication sans bloquer ni faire échouer le geste.
 */
export function publishStatusAfter(
  shop: string,
  admin: Admin | null,
  who: { userId?: number | null; decisionId?: number },
) {
  if (!admin) return;
  (async () => {
    const userId =
      who.userId ??
      (who.decisionId
        ? (
            await db.quoteDecision.findUnique({
              where: { id: who.decisionId },
              select: { quote: { select: { ownerId: true } } },
            })
          )?.quote.ownerId
        : null);
    if (userId) await publishOfficeStatus(shop, userId, admin);
  })().catch((e) => console.error("[statut Shopify]", e instanceof Error ? e.message : e));
}

/** Passage quotidien : le palier glissant peut changer sans geste de personne. */
export async function publishAllStatuses(shop: string, admin: Admin | null) {
  if (!admin) return { written: 0, failed: 0 };
  const heads = await db.user.findMany({
    where: { role: "architect", active: true, house: false, officeId: null },
    select: { id: true },
  });
  let written = 0,
    failed = 0;
  for (const h of heads) {
    try {
      if ((await publishOfficeStatus(shop, h.id, admin)) === "written") written++;
    } catch (e) {
      failed++;
      console.error("[statut Shopify]", h.id, e instanceof Error ? e.message : e);
    }
  }
  return { written, failed };
}
