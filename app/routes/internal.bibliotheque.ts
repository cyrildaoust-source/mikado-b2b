import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { requireInternal } from "../services/internal.server";
import { DEDAR_SLUG } from "../domain/dedar";
import { RUBELLI_SLUG } from "../domain/rubelli";
import { DG_KINDS } from "../domain/designersguild";
import { isOneOf } from "../domain/one-of";
import { brandData } from "../services/brand-data.server";
import {
  dedarSlugs,
  elitisMissing,
  importDedarBatch,
  importDedarProduct,
  importDesignersGuild,
  importElitis,
  importKvadratProduct,
  importRubelliPage,
  importRubelliProduct,
} from "../services/library.server";

/*
 * Remplissage de la bibliothèque de matières, un éditeur par appel. Hôtes fixes ;
 * une photo déjà connue est mise à jour, jamais doublée. `dry=1` : sans écriture.
 *   ?editeur=dedar&list=1 | &from=<n> | &product=<slug>
 *   ?editeur=elitis&from=<n>[&count=<k>] | &missing=1
 *   ?editeur=kvadrat&product=<numéro>
 *   ?editeur=rubelli&page=<n> | &product=<slug>
 *   ?editeur=designersguild&kind=fabric|wallpaper&from=<n>
 */
export const config = { maxDuration: 300 };

const headers = { "Cache-Control": "no-store" };
const bad = (error: string) => Response.json({ error }, { status: 400, headers });

async function run(url: URL): Promise<Response> {
  const p = (k: string) => url.searchParams.get(k);
  const dry = p("dry") === "1";
  const int = (k: string, fallback: string) => Number(p(k) ?? fallback);
  switch (p("editeur")) {
    case "dedar": {
      if (p("list") === "1") return Response.json({ products: await dedarSlugs() }, { headers });
      if (p("from") !== null) {
        const n = int("from", "0");
        if (!Number.isInteger(n) || n < 0) return bad("Départ invalide.");
        return Response.json(await importDedarBatch(n, 40), { headers });
      }
      const slug = p("product") || "";
      if (!DEDAR_SLUG.test(slug)) return bad("Fiche Dedar invalide.");
      return Response.json(await importDedarProduct(slug, dry), { headers });
    }
    case "elitis": {
      if (p("missing") === "1") return Response.json(await elitisMissing(), { headers });
      const from = int("from", "0"), count = int("count", "40");
      if (!Number.isInteger(from) || from < 0 || !Number.isInteger(count) || count < 1 || count > 80)
        return bad("Paramètres invalides.");
      return Response.json(await importElitis(from, count, dry), { headers });
    }
    case "kvadrat": {
      const k = (await brandData()).kvadratProducts.find((x) => x.number === p("product"));
      if (!k) return Response.json({ error: "Produit hors de la liste Kvadrat." }, { status: 404, headers });
      if (!dry) {
        const already = await db.libraryMaterial.count({ where: { maker: "Kvadrat", collection: k.name } });
        if (already) return Response.json({ product: k.number, collection: k.name, already }, { headers });
      }
      return Response.json(await importKvadratProduct(k.number, k.name, dry), { headers });
    }
    case "rubelli": {
      if (p("page") !== null) {
        const n = int("page", "0");
        if (!Number.isInteger(n) || n < 1 || n > 200) return bad("Page invalide.");
        return Response.json(await importRubelliPage(n, dry), { headers });
      }
      const slug = p("product") || "";
      if (!RUBELLI_SLUG.test(slug)) return bad("Fiche Rubelli invalide.");
      return Response.json(await importRubelliProduct(slug, dry), { headers });
    }
    case "designersguild": {
      const kind = p("kind"), from = int("from", "0");
      if (!isOneOf(DG_KINDS, kind) || !Number.isInteger(from) || from < 0) return bad("Paramètres invalides.");
      return Response.json(await importDesignersGuild(kind, from, 800, dry), { headers });
    }
    default:
      return bad("Éditeur inconnu.");
  }
}

export async function loader({ request }: LoaderFunctionArgs) {
  await requireInternal(request);
  try {
    return await run(new URL(request.url));
  } catch {
    return Response.json({ error: "Import impossible." }, { status: 502, headers });
  }
}
