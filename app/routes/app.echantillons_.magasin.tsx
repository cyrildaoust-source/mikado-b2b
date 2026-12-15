import { EmptyState } from "~/components/ui/empty";
import { ChevronRightIcon, Package as PackageIcon, SearchX as SearchXIcon } from "lucide-react";
import { SearchField } from "~/components/ui/search-field";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Count } from "~/components/ui/count";
import { SamplesNav } from "../components/samples/SamplesNav";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { HAY } from "../domain/hay-samples";
import { toast } from "sonner";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Form,
  Link,
  data,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  useFetcher,
  useSubmit,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { canCreateQuotes, context } from "../services/context.server";
import { pageTitle } from "../domain/brand";
import { allVendors } from "../services/catalog.server";
import { cached } from "../services/read-cache.server";
import {
  addStock,
  resetOnce,
  warmSamples,
  holdMany,
  releaseMany,
  listStock,
  removeStock,
  saveChecked,
  stockCounts,
  vendorProposals,
} from "../services/sample-stock.server";
import {
  byFamily,
  KVADRAT,
  KIND_LABELS,
  norm,
  parseChecked,
  parseKind,
  parseStockInput,
  PRIORITY_VENDORS,
  stockKey,
  STOCK_KINDS,
  thumbUrl,
  type Proposal,
  type StockKind,
} from "../domain/sample-stock";
import { StockThumb } from "../components/samples/StockThumb";
import { StockBrowser } from "../components/samples/StockBrowser";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { NativeSelect } from "~/components/ui/native-select";
import { FormField } from "~/components/ui/form-field";
import { Modal } from "../components/quote/Modal";

// Échantillons en main (11/12/2026) : Mikado Deco indique, marque par marque,
// ce qu'il a au magasin ; les architectes voient la liste. Refonte du
// 13/12/2026 (Cyril : « moche », « je ne comprends rien à comment ajouter ») :
// deux onglets, « Au magasin » et « Ajouter », une carte par échantillon avec
// sa vignette, un clic pour ajouter ou retirer, sans bouton Enregistrer.

export const meta = () => [{ title: pageTitle("Échantillons au magasin") }];

/**
 * Le compte Mikado Deco tient la liste, même dans la démo qui lui ouvre aussi
 * les devis (relecture 4, défaut 5 : l'admin recevait le mode d'emploi de
 * l'architecte et l'invitation à écrire à sa propre boutique).
 */
const isAdmin = (c: Awaited<ReturnType<typeof context>>) => c.user?.role === "admin";

/** Marques prioritaires d'abord (Linie Design, Vitra, Kvadrat), puis l'ordre alphabétique. */
function orderVendors(vendors: string[]) {
  const rank = (v: string) => {
    const i = PRIORITY_VENDORS.findIndex((p) => norm(p) === norm(v));
    return i < 0 ? PRIORITY_VENDORS.length : i;
  };
  return [...vendors].sort(
    (a, b) => rank(a) - rank(b) || a.localeCompare(b, "fr"),
  );
}

export async function loader({ request }: LoaderFunctionArgs) {
  const t0 = Date.now();
  const c = await context(request);
  const tAuth = Date.now() - t0;
  if (!c.user) throw redirect("/app");
  const admin = isAdmin(c);
  if (!admin && !canCreateQuotes(c)) throw redirect("/app");
  if (!admin) {
    const rows = await listStock();
    return {
      admin: false as const,
      rows: rows.map((r) => ({
        id: r.id,
        vendor: r.vendor,
        model: r.model,
        finish: r.finish,
        group: r.group,
        kind: parseKind(r.kind),
        note: r.note,
      })),
    };
  }
  const url = new URL(request.url);
  const [, catalogue] = await Promise.all([
    resetOnce().catch((e) => console.error("[échantillons] remise à zéro", e)),
    // Marques du catalogue : gardées en base une heure (cache partagé).
    (c.admin ? cached("samples:vendors", 3600000, () => allVendors(c.admin)) : allVendors(c.admin)).catch(
      () => [] as string[],
    ),
  ]);
  // Kvadrat n'a pas de fiches à son nom : ses tissus sont sur celles des autres.
  // HAY a sa liste d'échantillons, même sans fiche en ligne.
  const vendors = orderVendors([
    ...catalogue,
    ...[KVADRAT, HAY].filter((x) => !catalogue.some((v) => norm(v) === norm(x))),
  ]);
  const asked = url.searchParams.get("marque") || "";
  const vendor = vendors.find((v) => v === asked) || vendors[0] || "";
  const [proposals, stock, counts] = await Promise.all([
    vendor
      ? vendorProposals(c.admin, vendor).catch((e) => {
          console.warn("[échantillons] liste", vendor, e instanceof Error ? e.message.slice(0, 200) : e);
          return null;
        })
      : [],
    vendor ? listStock(vendor) : [],
    stockCounts(),
  ]);
  // Mesure (13/12/2026) : où partent les secondes d'une première ouverture.
  console.info(
    `[échantillons] ${vendor} auth ${tAuth} ms, total ${Date.now() - t0} ms, uptime ${Math.round(process.uptime())} s`,
  );
  if (c.admin) void warmSamples(c.admin).catch(() => {});
  const held = new Map(stock.map((r) => [r.key, r]));
  const shown = new Set(
    (proposals ?? []).map((p) => stockKey(p.model, p.finish)),
  );
  const list = (proposals ?? []).map((p) => {
    const h = held.get(stockKey(p.model, p.finish));
    return {
      ...p,
      held: !!h,
      reference: h?.reference ?? "",
      note: h?.note ?? "",
    };
  });
  return {
    admin: true as const,
    vendors: vendors.map((v) => ({ name: v, count: counts.get(v) ?? 0 })),
    vendor,
    unreadable: proposals === null,
    list,
    manual: stock
      .filter((r) => !shown.has(r.key))
      .map((r) => ({
        id: r.id,
        model: r.model,
        finish: r.finish,
        kind: parseKind(r.kind),
        reference: r.reference,
        note: r.note,
      })),
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  if (!isAdmin(c)) throw new Response("Réservé à Mikado Deco", { status: 403 });
  const form = await request.formData();
  const intent = form.get("intent");
  const vendor = String(form.get("vendor") || "");
  if (intent === "save") {
    if (!vendor)
      return data({ error: "Choisissez une marque." }, { status: 400 });
    const shown = await vendorProposals(c.admin, vendor).catch(() => null);
    if (!shown)
      return data(
        { error: "Shopify n'a pas répondu. Réessayez dans un instant." },
        { status: 503 },
      );
    const r = await saveChecked(
      vendor,
      shown,
      parseChecked(form.get("checked")),
    );
    return {
      ok: `Liste ${vendor} enregistrée : ${r.added} ajouté${r.added > 1 ? "s" : ""}, ${r.removed} retiré${r.removed > 1 ? "s" : ""}.`,
    };
  }
  if (intent === "hold" || intent === "release") {
    if (!vendor) return data({ error: "Choisissez une marque." }, { status: 400 });
    const items = parseChecked(form.get("items"));
    if (intent === "release") {
      const n = await releaseMany(vendor, items);
      return { ok: n > 1 ? `${n} échantillons retirés.` : "Échantillon retiré." };
    }
    const shown = await vendorProposals(c.admin, vendor).catch(() => null);
    if (!shown)
      return data({ error: "Shopify n'a pas répondu. Réessayez dans un instant." }, { status: 503 });
    const n = await holdMany(vendor, shown, items);
    return { ok: n > 1 ? `${n} échantillons ajoutés.` : "Échantillon ajouté." };
  }
  if (intent === "add") {
    const input = parseStockInput(Object.fromEntries(form));
    if (!input)
      return data(
        { error: "Indiquez au moins la couleur ou la finition." },
        { status: 400 },
      );
    await addStock(input);
    return {
      ok: `${input.model ? `${input.model} · ` : ""}${input.finish} ajouté.`,
    };
  }
  if (intent === "remove") {
    const id = Number(form.get("id"));
    if (!Number.isSafeInteger(id))
      return data({ error: "Ligne introuvable." }, { status: 400 });
    await removeStock(id);
    return { ok: "Échantillon retiré de la liste." };
  }
  throw new Response("Action inconnue", { status: 400 });
}

export default function SamplesInStore() {
  const d = useLoaderData<typeof loader>();
  return d.admin ? <AdminList d={d} /> : <ArchitectList rows={d.rows} />;
}

type AdminData = Extract<
  ReturnType<typeof useLoaderData<typeof loader>>,
  { admin: true }
>;
type Row = AdminData["list"][number];

function groupBy<T>(items: T[], key: (t: T) => string) {
  const m = new Map<string, T[]>();
  for (const i of items) m.set(key(i), [...(m.get(key(i)) ?? []), i]);
  return [...m];
}

const label = (r: { model: string; finish: string }) =>
  r.finish === "—" ? r.model : r.finish;

/**
 * Carte d'un échantillon : grande vignette, nom, et l'interrupteur « Au
 * magasin ». Sans interrupteur (vue architecte), la carte est seulement montrée.
 */
function SampleCard({
  vendor,
  r,
  held = false,
  onToggle,
}: {
  vendor: string;
  r: { model: string; finish: string; group: string; kind: string; note?: string };
  held?: boolean;
  onToggle?: () => void;
}) {
  const name = label(r);
  return (
    <li className={`stock-card${onToggle ? (held ? " is-held" : " is-off") : ""}`}>
      <StockThumb src={thumbUrl({ ...r, vendor })} large />
      <span className="stock-card-name" title={name}>
        {name}
      </span>
      {r.note ? <small className="muted stock-card-note">{r.note}</small> : null}
      {onToggle && (
        <label className="stock-switch">
          <input
            type="checkbox"
            checked={held}
            onChange={onToggle}
            aria-label={`J'ai ${r.model ? `${r.model} ` : ""}${name}`}
          />
          <span className="stock-switch-box" aria-hidden="true" />
          <span className="stock-switch-text">Je l'ai</span>
        </label>
      )}
    </li>
  );
}

function AdminList({ d }: { d: AdminData }) {
  const fetcher = useFetcher<{ ok?: string; error?: string }>();
  const manualResult = useActionData<{ ok?: string; error?: string }>();
  const busy = useNavigation().state !== "idle";
  const submit = useSubmit();
  const k = (p: Proposal) => stockKey(p.model, p.finish);
  const base = useMemo(() => new Set(d.list.filter((r) => r.held).map(k)), [d.list]);
  // Ce que l'écran montre tout de suite, avant la réponse du serveur.
  const [held, setHeld] = useState(base);
  useEffect(() => setHeld(base), [base]);
  const [filter, setFilter] = useState<"all" | "held" | "off">("all");
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  // Une carte basculée reste à l'écran, même sous un filtre, jusqu'au
  // prochain changement de filtre ou de marque : rien ne disparaît sous la main.
  const [pinned, setPinned] = useState<Set<string>>(() => new Set());
  useEffect(() => setPinned(new Set()), [filter, d.vendor]);
  useEffect(() => {
    if (manualResult?.ok) toast(manualResult.ok, { id: "magasin", duration: 3500 });
  }, [manualResult]);
  const toggle = (r: Row) => {
    const on = !held.has(k(r));
    const next = new Set(held);
    if (on) next.add(k(r));
    else next.delete(k(r));
    setHeld(next);
    setPinned((p) => new Set(p).add(k(r)));
    const fd = new FormData();
    fd.set("intent", on ? "hold" : "release");
    fd.set("vendor", d.vendor);
    fd.set("items", JSON.stringify([{ model: r.model, finish: r.finish, group: r.group, kind: r.kind }]));
    fetcher.submit(fd, { method: "post" });
    const one = `${r.model && r.finish !== "—" ? `${r.model} · ` : ""}${label(r)}`;
    toast(on ? `${one} coché. Enregistré.` : `${one} décoché. Enregistré.`, {
      id: "magasin",
      duration: 3500,
    });
  };
  const words = norm(q).split(" ").filter(Boolean);
  const match = (r: Row) => {
    const hay = norm(`${r.group} ${r.model} ${r.finish}`);
    return words.every((w) => hay.includes(w));
  };
  const shown = d.list.filter(
    (r) =>
      match(r) &&
      (filter === "all" ||
        pinned.has(k(r)) ||
        held.has(k(r)) === (filter === "held")),
  );
  // Rangés par famille de matière (tissus, bois, métal…), puis par groupe.
  const sections = byFamily(shown).map((f) => ({ title: f.family, groups: f.groups }));
  const heldCount = held.size + d.manual.length;
  const offCount = d.list.length - held.size;
  const error = fetcher.data?.error;
  const filters = [
    ["all", "Tous", d.list.length + d.manual.length],
    ["held", "Je les ai", heldCount],
    ["off", "Je ne les ai pas", offCount],
  ] as const;
  // Collections ouvertes d'office pendant une recherche, sous un filtre, ou seules.
  const openAll = !!q || filter !== "all";
  return (
    <main id="contenu" className="workspace stock-page stock-admin">
      {/* Vue de Mikado Deco : la liste à tenir et l'ajout à la main ; les
          demandes des architectes dans l'onglet voisin, mêmes mots des deux
          côtés (relecture 5, défauts 7, 23 et 24). */}
      {/* Même en-tête sur les deux onglets : l'ajout vit dans la barre de
          l'onglet, à côté de l'export (relecture 8, défaut 21). */}
      <header className="list-header">
        <h1>Échantillons</h1>
      </header>
      <SamplesNav current="magasin" />
      <Form method="get" className="mt-4 mb-4 flex flex-wrap items-end gap-x-4 gap-y-2">
        <FormField label="Marque">
          <NativeSelect
            name="marque"
            defaultValue={d.vendor}
            onChange={(e) => submit(e.currentTarget.form)}
          >
            {d.vendors.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name}
                {v.count ? ` (${v.count} coché${v.count > 1 ? "s" : ""})` : ""}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <noscript>
          <Button variant="outline" type="submit">Afficher</Button>
        </noscript>
        {d.vendor && (
          <Button asChild variant="link" className="px-0">
            <a href={`/app/echantillons/magasin/csv?marque=${encodeURIComponent(d.vendor)}`} download>
              Exporter la liste (Excel)
            </a>
          </Button>
        )}
        <Button type="button" variant="outline" className="sm:ml-auto" onClick={() => setAdding(true)} disabled={!d.vendor}>
          Ajouter un échantillon
        </Button>
      </Form>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchField
          wrapperClassName="min-w-0 flex-1 sm:max-w-sm"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={`Chercher dans ${d.vendor} : collection, couleur`}
          aria-label="Chercher une collection ou une couleur"
        />
        {/* Tabs segmentés communs ; trop larges, ils défilent, fondus au bord (M6). */}
        <Tabs value={filter} onValueChange={(v) => setFilter(v as typeof filter)} className="min-w-0 max-w-full">
          <TabsList aria-label="Afficher" className="max-w-full">
            {filters.map(([v, label, n]) => (
              <TabsTrigger key={v} value={v} className="flex-none px-3">
                {label}
                <Count className="ml-0">{n}</Count>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      {(error || manualResult?.error) && (
        <p className="error" role="alert">
          {error || manualResult?.error}
        </p>
      )}
      {d.unreadable && (
        <p className="error" role="alert">
          Shopify n'a pas répondu pour {d.vendor}. Rechargez la page dans un
          instant.
        </p>
      )}
      {adding && (
        <Modal title={`Ajouter un échantillon ${d.vendor}`} onClose={() => setAdding(false)}>
          <Form method="post" className="lt-form" onSubmit={() => setAdding(false)}>
            <input type="hidden" name="intent" value="add" />
            <input type="hidden" name="vendor" value={d.vendor} />
            <FormField label="Collection ou modèle" hint="facultatif">
              <Input name="model" maxLength={150} placeholder="Ex. Lucens" />
            </FormField>
            <FormField label="Couleur ou finition">
              <Input name="finish" required maxLength={200} placeholder="Ex. Acier" />
            </FormField>
            <FormField label="Type">
              <NativeSelect name="kind" defaultValue={d.list[0]?.kind ?? "autre"}>
                {STOCK_KINDS.map((s) => (
                  <option key={s} value={s}>
                    {KIND_LABELS[s]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField label="Note" hint="facultatif">
              <Input name="note" maxLength={300} placeholder="Ex. tiroir du bas" />
            </FormField>
            <div className="modal-actions">
              <Button variant="outline" type="button" onClick={() => setAdding(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={busy || !d.vendor}>
                Ajouter
              </Button>
            </div>
          </Form>
        </Modal>
      )}
      {!shown.length && !(filter !== "off" && d.manual.length) ? (
        <section className="list-card stock-empty">
          <EmptyState
            role="status"
            icon={q ? <SearchXIcon /> : <PackageIcon />}
            title={
              q
                ? `Rien ne correspond à « ${q} »`
                : filter === "held"
                  ? `Aucun échantillon ${d.vendor} coché pour l'instant`
                  : filter === "off"
                    ? `Tout le catalogue ${d.vendor} est coché`
                    : `Aucun échantillon proposé pour ${d.vendor}`
            }
            action={
              q ? (
                <Button type="button" variant="outline" onClick={() => setQ("")}>
                  Effacer la recherche
                </Button>
              ) : undefined
            }
          />
        </section>
      ) : (
        sections.map((sec) => (
          <section key={sec.title} className="stock-section" aria-label={sec.title}>
            {sections.length > 1 && <h2 className="stock-section-title">{sec.title}</h2>}
            {sec.groups.map(([group, rows]) => {
              const all = d.list.filter((r) => (r.group || r.model || "Finitions") === group);
              const n = all.filter((r) => held.has(k(r))).length;
              return (
                <Collapsible
                  key={`${group}-${openAll || sec.groups.length === 1}`}
                  defaultOpen={openAll || sec.groups.length === 1}
                  className="border-t border-border py-2"
                >
                  {/* Chevron lucide du système commun, pas le triangle natif (défaut 7). */}
                  <CollapsibleTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      className="-ml-2 h-auto min-h-9 max-w-full justify-start gap-2 px-2 py-1.5 text-left whitespace-normal [&[data-state=open]>svg]:rotate-90"
                    >
                      <ChevronRightIcon className="transition-transform" aria-hidden="true" />
                      <span className="text-base font-medium break-words">{group}</span>
                      <span className="text-xs font-normal text-muted-foreground tabular-nums">
                        {n} coché{n > 1 ? "s" : ""} sur {all.length}
                      </span>
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <ul className="stock-cards mt-3">
                      {rows.map((r) => (
                        <SampleCard
                          key={k(r)}
                          vendor={d.vendor}
                          r={r}
                          held={held.has(k(r))}
                          onToggle={() => toggle(r)}
                        />
                      ))}
                    </ul>
                  </CollapsibleContent>
                </Collapsible>
              );
            })}
          </section>
        ))
      )}
      {filter !== "off" && d.manual.length > 0 && (
        <section className="stock-section" aria-label="Ajoutés à la main">
          <h2 className="stock-section-title">Ajoutés à la main</h2>
          <ul className="stock-cards">
            {d.manual.map((r) => (
              <li key={r.id} className="stock-card is-held">
                <StockThumb src={thumbUrl({ ...r, vendor: d.vendor, group: "" })} large />
                <span className="stock-card-name">
                  {r.model ? `${r.model} · ` : ""}
                  {r.finish}
                </span>
                {r.note ? <small className="muted stock-card-note">{r.note}</small> : null}
                <Form method="post" className="mt-auto">
                  <input type="hidden" name="intent" value="remove" />
                  <input type="hidden" name="id" value={r.id} />
                  <Button type="submit" variant="outline" size="sm" disabled={busy}>
                    Retirer
                  </Button>
                </Form>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

type ArchRow = {
  id: number;
  vendor: string;
  model: string;
  finish: string;
  group: string;
  kind: StockKind;
  note: string;
};

function ArchitectList({ rows }: { rows: ArchRow[] }) {
  const [q, setQ] = useState("");
  const words = norm(q).split(" ").filter(Boolean);
  const shown = rows.filter((r) => {
    const hay = norm(`${r.vendor} ${r.group} ${r.model} ${r.finish}`);
    return words.every((w) => hay.includes(w));
  });
  return (
    <main id="contenu" className="workspace stock-page stock-architect">
      <header className="list-header">
        <div>
          <h1>Échantillons au magasin</h1>
          <p className="muted">
            Pour en emprunter, choisissez la finition sur la fiche du catalogue,
            ajoutez-la à votre sélection et demandez l'échantillon
          </p>
        </div>
        <Button asChild variant="outline">
          <Link to="/app/echantillons">Mes demandes</Link>
        </Button>
      </header>
      {!rows.length ? (
        <section className="list-card">
          <EmptyState
            icon={<PackageIcon />}
            title="La liste est en préparation"
            description="Écrivez à shop@mikadodeco.be pour savoir si un échantillon est au magasin"
          />
        </section>
      ) : (
        <>
          <div className="stock-tools">
            <SearchField
              wrapperClassName="min-w-0 flex-1 sm:max-w-sm"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Chercher une marque, une collection, une couleur"
              aria-label="Chercher un échantillon"
            />
          </div>
          {!shown.length && <p className="muted">Rien ne correspond à « {q} ».</p>}
          <StockBrowser rows={shown} open={!!q} />
        </>
      )}
    </main>
  );
}
