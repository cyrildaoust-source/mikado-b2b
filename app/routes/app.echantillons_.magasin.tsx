import { Disclosure } from "../components/Disclosure";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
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
import {
  canCreateQuotes,
  canAccessSamples, context,
  isMikadoDesk,
} from "../services/context.server";
import { pageTitle } from "../domain/brand";
import { allVendors, vendorListSchema } from "../services/catalog.server";
import { cached } from "../services/read-cache.server";
import {
  addStock,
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
  KIND_LABELS,
  mergeStock,
  norm,
  parseChecked,
  parseKind,
  parseStockInput,
  STOCK_KINDS,
  stockKey,
  stockVendors,
  thumbUrl,
  type Proposal,
  type StockKind,
} from "../domain/sample-stock";
import { StockThumb } from "../components/samples/StockThumb";
import { StockBrowser } from "../components/samples/StockBrowser";
import { Checkbox } from "~/components/ui/checkbox";
import { NativeSelect } from "~/components/ui/native-select";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";

export const meta = () => [{ title: pageTitle("Échantillons au magasin") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const t0 = Date.now();
  const c = await context(request);
  const tAuth = Date.now() - t0;
  if (!c.user || !canAccessSamples(c)) throw redirect("/app");
  const admin = isMikadoDesk(c);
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
  const catalogue = await (c.admin
    ? cached("samples:vendors", 3600000, vendorListSchema, () => allVendors(c.admin))
    : allVendors(c.admin)
  ).catch((): string[] => []);
  const vendors = stockVendors(catalogue);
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
  console.info(
    `[échantillons] ${vendor} auth ${tAuth} ms, total ${Date.now() - t0} ms, uptime ${Math.round(process.uptime())} s`,
  );
  if (c.admin) void warmSamples(c.admin).catch(() => {});
  const { list, manual } = mergeStock(proposals ?? [], stock);
  return {
    admin: true as const,
    vendors: vendors.map((v) => ({ name: v, count: counts.get(v) ?? 0 })),
    vendor,
    unreadable: proposals === null,
    list,
    manual,
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  if (!isMikadoDesk(c)) throw new Response("Réservé à Mikado Deco", { status: 403 });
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

const label = (r: { model: string; finish: string }) =>
  r.finish === "—" ? r.model : r.finish;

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
          <Checkbox
            checked={held}
            onCheckedChange={onToggle}
            aria-label={`J'ai ${r.model ? `${r.model} ` : ""}${name}`}
          />
          <span>Je l'ai</span>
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
  const [held, setHeld] = useState(base);
  useEffect(() => setHeld(base), [base]);
  const [filter, setFilter] = useState<"all" | "held" | "off">("all");
  const [q, setQ] = useState("");
  const [pinned, setPinned] = useState<Set<string>>(() => new Set());
  useEffect(() => setPinned(new Set()), [filter, d.vendor]);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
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
    setToast(on ? `${one} coché. Enregistré.` : `${one} décoché. Enregistré.`);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3500);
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
  const sections = byFamily(shown).map((f) => ({ title: f.family, groups: f.groups }));
  const heldCount = held.size + d.manual.length;
  const offCount = d.list.length - held.size;
  const error = fetcher.data?.error;
  return (
    <main className="workspace stock-page">
      <header className="list-header">
        <div>
          <h1>Mes échantillons</h1>
          <p className="muted">
            Tous les échantillons de la marque. Cochez ceux que vous avez, au fil
            des arrivées : chaque case s'enregistre aussitôt. Les architectes
            voient ceux qui sont cochés.
          </p>
        </div>
        <Link to="/app/echantillons" className="button">
          Demandes
        </Link>
      </header>
      <Form method="get" className="stock-brand">
        <label>
          Marque
          <NativeSelect
            name="marque"
            defaultValue={d.vendor}
            onChange={(e) => submit(e.currentTarget.form)}
          >
            {d.vendors.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name}
                {v.count ? ` (${v.count} cochés)` : ""}
              </option>
            ))}
          </NativeSelect>
        </label>
        <noscript>
          <Button variant="secondary" type="submit">Afficher</Button>
        </noscript>
        {d.vendor && (
          <a
            className="text-button"
            href={`/app/echantillons/magasin/csv?marque=${encodeURIComponent(d.vendor)}`}
            download
          >
            Exporter la liste (Excel)
          </a>
        )}
      </Form>
      <ToggleGroup
        type="single"
        value={filter}
        onValueChange={(next) => {
          if (next === "all" || next === "held" || next === "off") setFilter(next);
        }}
        spacing={1}
        className="mb-4 flex-wrap"
        aria-label="Afficher"
      >
        {[
          ["all", "Tous", d.list.length + d.manual.length],
          ["held", "En magasin", heldCount],
          ["off", "Manquants", offCount],
        ].map(([value, label, count]) => (
          <ToggleGroupItem key={value} value={String(value)} className="px-2">
            {label} <span className="text-xs tabular-nums">{count}</span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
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
      <div className="stock-tools">
        <Input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={`Chercher dans ${d.vendor} : collection, couleur`}
          aria-label="Chercher une collection ou une couleur"
        />
      </div>
      {(
        <Disclosure className="stock-manual-add" title="Ajouter un échantillon" keepMounted>
          <Form method="post" className="stock-add">
            <input type="hidden" name="intent" value="add" />
            <input type="hidden" name="vendor" value={d.vendor} />
            <label>
              Collection ou modèle
              <Input name="model" maxLength={150} placeholder="Ex. Lucens" />
            </label>
            <label>
              Couleur ou finition
              <Input name="finish" required maxLength={200} placeholder="Ex. Acier" />
            </label>
            <label>
              Type
              <NativeSelect name="kind" defaultValue={d.list[0]?.kind ?? "autre"}>
                {STOCK_KINDS.map((s) => (
                  <option key={s} value={s}>
                    {KIND_LABELS[s]}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label>
              Note
              <Input name="note" maxLength={300} placeholder="Ex. dans le tiroir du bas" />
            </label>
            <Button type="submit" disabled={busy || !d.vendor}>
              Ajouter
            </Button>
          </Form>
        </Disclosure>
      )}
      {!shown.length && !(filter !== "off" && d.manual.length) ? (
        <section className="list-card empty-state stock-empty">
          <p>
            {q
              ? `Rien ne correspond à « ${q} ».`
              : filter === "held"
                ? `Aucun échantillon ${d.vendor} coché pour l'instant.`
                : filter === "off"
                  ? `Tout le catalogue ${d.vendor} est coché.`
                  : `Aucun échantillon proposé pour ${d.vendor}.`}
          </p>
        </section>
      ) : (
        sections.map((sec) => (
          <section key={sec.title} className="stock-section" aria-label={sec.title}>
            {sections.length > 1 && <h2 className="stock-section-title">{sec.title}</h2>}
            {sec.groups.map(([group, rows]) => {
              const expanded = !!q || filter !== "all" || sec.groups.length === 1;
              const all = d.list.filter((r) => (r.group || r.model || "Finitions") === group);
              return (
                <Disclosure
                  key={[group, expanded].join("/")}
                  className="stock-collection"
                  defaultOpen={expanded}
                  title={group}
                  aside={String(all.filter((r) => held.has(k(r))).length) + " sur " + all.length + " cochés"}
                >
                  <ul className="stock-cards">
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
                </Disclosure>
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
                <Form method="post">
                  <input type="hidden" name="intent" value="remove" />
                  <input type="hidden" name="id" value={r.id} />
                  <button type="submit" className="stock-card-action is-remove" disabled={busy}>
                    Retirer
                  </button>
                </Form>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="stock-toast" role="status" aria-live="polite">
        {toast || manualResult?.ok || ""}
      </p>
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
    <main className="workspace stock-page">
      <header className="list-header">
        <div>
          <h1>Échantillons au magasin</h1>
          <p className="muted">
            Ce que nous avons en main au magasin d'Uccle. Pour en emprunter,
            choisissez la finition sur la fiche du catalogue, ajoutez-la à votre
            sélection et demandez l'échantillon.
          </p>
        </div>
        <Link to="/app/echantillons" className="button">
          Mes demandes
        </Link>
      </header>
      {!rows.length ? (
        <section className="list-card empty-state">
          <p>
            <strong>La liste est en préparation.</strong>
          </p>
          <p className="muted">
            Écrivez à shop@mikadodeco.be pour savoir si un échantillon est au
            magasin.
          </p>
        </section>
      ) : (
        <>
          <div className="stock-tools">
            <Input
              type="search"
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
