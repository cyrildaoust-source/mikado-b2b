/*
 * Tissus Dedar (dedar.com) : coloris lus sur la fiche publique d'un produit.
 * Chaque coloris y est une vignette « bc-swatch » de cdn.dedar.com dont le
 * texte alternatif donne le nom et le numéro (« Acacia 012 »). Import voulu
 * par Cyril le 26/11/2026 (« un maximum de tissus »).
 */

import { childrenOf, decodeJson, listOf, numberOf, objectOf, textOf, type Json, type JsonObject } from "./json-tree";

export const DEDAR_SITE = "https://dedar.com";
export const DEDAR_SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/;

export type DedarSwatch = {
  colour: string;
  name: string;
  /** Vignette 150 px (bc-swatch). */
  src: string;
  /** Photo du coloris en grand (bc-variant), quand la fiche en donne une. */
  image?: string;
  /** Nom de teinte donné par Dedar (« rose indien »). */
  tint?: string;
};

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .trim();

/** Vignettes de coloris d'une fiche : une par fichier, dans l'ordre de la page. */
export function dedarSwatches(html: string): DedarSwatch[] {
  const out: DedarSwatch[] = [];
  const seen = new Set<string>();
  for (const tag of html.match(/<img\b[^>]*>/gi) || []) {
    const src = tag.match(/\bsrc="(https:\/\/cdn\.dedar\.com\/bc-swatch-\d+-[a-f0-9]+\.(?:jpe?g|png|webp))[^"]*"/i);
    const alt = tag.match(/\balt="([^"]*)"/i);
    if (!src || !alt) continue;
    const label = decode(alt[1]);
    const m = label.match(/^(.*?)\s+([0-9]{2,4}[A-Z]?)$/);
    if (!m || seen.has(src[1])) continue;
    seen.add(src[1]);
    out.push({ name: m[1].trim(), colour: m[2], src: src[1] });
  }
  return out;
}

/** Nom de la collection : le nom le plus fréquent des vignettes, sinon le titre tiré du slug. */
export function dedarCollection(swatches: DedarSwatch[], slug: string) {
  const counts = new Map<string, number>();
  for (const s of swatches) counts.set(s.name, (counts.get(s.name) || 0) + 1);
  const best = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  return best || slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

/** Fiches produit listées par le plan du site (products.xml). */
export function dedarProductSlugs(xml: string) {
  const slugs = new Set<string>();
  for (const m of xml.matchAll(/<loc>https:\/\/dedar\.com\/products\/([a-z0-9-]+)\/?<\/loc>/g)) slugs.add(m[1]);
  return [...slugs];
}

// ——— Données Nuxt de la page (__NUXT_DATA__) ———
// La page n'affiche que quelques vignettes ; les autres coloris sont dans la
// charge utile Nuxt, un tableau aplati où chaque valeur renvoie aux autres par
// leur indice (format « devalue »).

const TAGS = new Set(["Reactive", "ShallowReactive", "Ref", "ShallowRef", "NuxtError", "EmptyRef", "EmptyShallowRef"]);

/** Reconstruit l'arbre d'une charge devalue. Les cycles sont coupés (null). */
export function unflattenPayload(flat: Json[]): Json {
  const memo = new Map<number, Json>();
  const busy = new Set<number>();
  const at = (i: Json | undefined): Json => {
    const index = numberOf(i);
    if (index === null || index < 0 || index >= flat.length) return null;
    if (memo.has(index)) return memo.get(index) ?? null;
    if (busy.has(index)) return null;
    busy.add(index);
    const v = flat[index];
    let out: Json = v;
    const list = listOf(v);
    const object = objectOf(v);
    if (list) {
      const tag = textOf(list[0]);
      if (tag !== null) {
        out = TAGS.has(tag) ? at(list[1]) : tag === "Set" ? list.slice(1).map(at) : tag === "Date" ? (list[1] ?? null) : null;
      } else out = list.map(at);
    } else if (object) {
      const o: JsonObject = {};
      for (const [k, idx] of Object.entries(object)) o[k] = at(idx);
      out = o;
    }
    busy.delete(index);
    memo.set(index, out);
    return out;
  };
  return at(0);
}

const SWATCH_URL = /^https:\/\/cdn\.dedar\.com\/bc-swatch-\d+-[a-f0-9]+\.(?:jpe?g|png|webp)/i;
const LABEL = /^(.*?\S)\s+([0-9]{2,4}[A-Z]?)$/;
const CODE = /^[0-9]{2,4}[A-Z]?$/;
const CODE_KEYS = /^(code|colou?r|colou?r_?code|colou?rway|variant_?code|number|num|sku)$/i;

type Node = JsonObject;
type TraceHit = { stack: Node[] | null };
type ProductHit = { product: Node | null; variants: Json[] };

/** Nom et numéro portés directement par un objet (« Acacia 012 », ou un champ code). */
function labelOf(o: Node): { name: string; colour: string } | null {
  let name = "";
  let colour = "";
  for (const [k, v] of Object.entries(o)) {
    const text = textOf(v);
    if (text !== null) {
      const m = decode(text).match(LABEL);
      if (m && !/^bc /i.test(m[1]) && !/swatch/i.test(m[1])) return { name: m[1].trim(), colour: m[2] };
      if (CODE_KEYS.test(k) && CODE.test(text.trim())) colour = text.trim();
      if (/^(name|title|product_?name)$/i.test(k) && !/swatch/i.test(text)) name ||= decode(text);
    }
  }
  return colour ? { name, colour } : null;
}

/** Charge Nuxt (__NUXT_DATA__) de la page, déjà dépliée ; null si absente ou illisible. */
function nuxtPayload(html: string): Json | null {
  const script = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!script) return null;
  const flat = listOf(decodeJson(script[1]));
  return flat ? unflattenPayload(flat) : null;
}

/** Coloris trouvés dans la charge Nuxt : chaque vignette prend le nom du plus proche objet parent qui en porte un. */
export function dedarPayloadSwatches(html: string): DedarSwatch[] {
  const root = nuxtPayload(html);
  if (root === null) return [];
  const out: DedarSwatch[] = [];
  const seen = new Set<string>();
  const seenNodes = new Set<Json>();
  const walk = (v: Json, stack: Node[]) => {
    const text = textOf(v);
    if (text !== null) {
      const src = text.match(SWATCH_URL)?.[0];
      if (!src || seen.has(src)) return;
      for (let i = stack.length - 1; i >= Math.max(0, stack.length - 4); i--) {
        const l = labelOf(stack[i]);
        if (l) {
          seen.add(src);
          out.push({ name: l.name, colour: l.colour, src });
          return;
        }
      }
      return;
    }
    if (seenNodes.has(v)) return;
    const list = listOf(v);
    const object = objectOf(v);
    if (!list && !object) return;
    seenNodes.add(v);
    if (list) for (const x of list) walk(x, stack);
    else if (object) for (const x of Object.values(object)) walk(x, [...stack, object]);
  };
  walk(root, []);
  return out;
}

/** Vignettes de la page puis celles de la charge Nuxt, sans doublon de fichier ni de numéro. */
export function dedarAllSwatches(html: string, slug = ""): DedarSwatch[] {
  const variants = slug ? dedarVariants(html, slug) : [];
  if (variants.length) {
    // Les vignettes de la page que la charge n'aurait pas complètent la liste.
    const codes = new Set(variants.map((v) => v.colour));
    return [...variants, ...dedarSwatches(html).filter((s) => !codes.has(s.colour))];
  }
  const out = dedarSwatches(html);
  const extra = dedarPayloadSwatches(html);
  // Les fiches liées (« vous aimerez aussi ») sont aussi dans la charge : on ne garde que la collection de la page.
  const name = dedarCollection(out.length ? out : extra, "").toLowerCase();
  const files = new Set(out.map((s) => s.src));
  const codes = new Set(out.map((s) => s.colour));
  for (const s of extra) {
    if (files.has(s.src) || codes.has(s.colour)) continue;
    if (s.name && name && s.name.toLowerCase() !== name) continue;
    files.add(s.src);
    codes.add(s.colour);
    out.push({ ...s, name: s.name || out[0]?.name || "" });
  }
  return out;
}

/** Diagnostic : la chaîne de parents d'une vignette, valeurs simples seulement. */
export function dedarPayloadTrace(html: string, id: string) {
  const script = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!script) return null;
  const parsed = decodeJson(script[1]);
  if (parsed === null) throw new SyntaxError("Charge Nuxt illisible.");
  const root = unflattenPayload(listOf(parsed) ?? []);
  const seenNodes = new Set<Json>();
  const hit: TraceHit = { stack: null };
  const walk = (v: Json, stack: Node[]) => {
    if (hit.stack) return;
    const text = textOf(v);
    if (text !== null) {
      if (text.includes(id) && SWATCH_URL.test(text)) hit.stack = stack;
      return;
    }
    if (seenNodes.has(v)) return;
    const list = listOf(v);
    const object = objectOf(v);
    if (!list && !object) return;
    seenNodes.add(v);
    if (list) for (const x of list) walk(x, stack);
    else if (object) for (const x of Object.values(object)) walk(x, [...stack, object]);
  };
  walk(root, []);
  const chain = hit.stack ?? [];
  return chain.slice(-5).map((o) =>
    Object.fromEntries(
      Object.entries(o).map(([k, v]) => {
        const list = listOf(v);
        if (list) return [k, `[${list.length}]`];
        return [k, v === null || objectOf(v) ? "{…}" : String(v).slice(0, 80)];
      }),
    ),
  );
}

const VARIANT_URL = /^https:\/\/cdn\.dedar\.com\/bc-variant-\d+-[a-f0-9]+\.(?:jpe?g|png|webp)/i;

/** Toutes les chaînes d'un sous-arbre (profondeur bornée). */
function strings(v: Json, out: string[] = [], depth = 0, seen = new Set<Json>()): string[] {
  const text = textOf(v);
  if (text !== null) out.push(text);
  else if ((listOf(v) || objectOf(v)) && depth < 6 && !seen.has(v)) {
    seen.add(v);
    for (const x of childrenOf(v)) strings(x, out, depth + 1, seen);
  }
  return out;
}

/**
 * Coloris de la fiche d'après la charge Nuxt : chaque variante du produit dont
 * le slug est celui de la page porte un code (« 012 »), une teinte, une
 * vignette et des photos en grand.
 */
export function dedarVariants(html: string, slug: string): DedarSwatch[] {
  const root = nuxtPayload(html);
  if (root === null) return [];
  const seen = new Set<Json>();
  const hit: ProductHit = { product: null, variants: [] };
  const find = (v: Json) => {
    if (hit.product || seen.has(v)) return;
    const list = listOf(v);
    const object = objectOf(v);
    if (!list && !object) return;
    seen.add(v);
    const variants = listOf(object?.variants);
    if (object && object.slug === slug && variants?.length) {
      hit.product = object;
      hit.variants = variants;
    }
    for (const x of childrenOf(v)) find(x);
  };
  find(root);
  if (!hit.product) return [];
  const title = textOf(hit.product.title);
  const name = title !== null ? decode(title) : "";
  const out: DedarSwatch[] = [];
  const codes = new Set<string>();
  for (const variant of hit.variants) {
    const v = objectOf(variant);
    const rawCode = textOf(v?.code);
    if (!v || rawCode === null || !CODE.test(rawCode.trim())) continue;
    const code = rawCode.trim();
    const all = strings(v);
    const src = all.map((x) => x.match(SWATCH_URL)?.[0]).find(Boolean);
    const image = all.map((x) => x.match(VARIANT_URL)?.[0]).find(Boolean);
    if ((!src && !image) || codes.has(code)) continue;
    codes.add(code);
    const colour = textOf(v.color);
    const tint = colour !== null ? decode(colour) : "";
    const swatch: DedarSwatch = { name, colour: code, src: src || image! };
    if (image) swatch.image = image;
    if (tint) swatch.tint = tint;
    out.push(swatch);
  }
  return out;
}
