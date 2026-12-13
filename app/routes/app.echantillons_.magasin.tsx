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
import {
  addStock,
  applyPresets,
  holdMany,
  releaseMany,
  listStock,
  removeStock,
  saveChecked,
  stockCounts,
  vendorProposals,
} from "../services/sample-stock.server";
import {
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

// Échantillons en main (11/12/2026) : Mikado Deco indique, marque par marque,
// ce qu'il a au magasin ; les architectes voient la liste. Refonte du
// 13/12/2026 (Cyril : « moche », « je ne comprends rien à comment ajouter ») :
// deux onglets, « Au magasin » et « Ajouter », une carte par échantillon avec
// sa vignette, un clic pour ajouter ou retirer, sans bouton Enregistrer.

export const meta = () => [{ title: pageTitle("Échantillons au magasin") }];

const isAdmin = (c: Awaited<ReturnType<typeof context>>) =>
  c.user?.role === "admin" && !canCreateQuotes(c);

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
  const c = await context(request);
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
  await applyPresets(c.admin).catch((e) =>
    console.error("[échantillons] préréglage", e),
  );
  const vendors = orderVendors(await allVendors(c.admin).catch(() => []));
  const asked = url.searchParams.get("marque") || "";
  const vendor = vendors.find((v) => v === asked) || vendors[0] || "";
  const [proposals, stock, counts] = await Promise.all([
    vendor ? vendorProposals(c.admin, vendor).catch(() => null) : [],
    vendor ? listStock(vendor) : [],
    stockCounts(),
  ]);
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

/** Tissus, cuirs et tapis d'abord : ce sont les échantillons qu'on prête. */
const isFabricGroup = (group: string, rows: { kind: string }[]) =>
  rows.some((r) => r.kind === "carte" || r.kind === "morceau") ||
  /tissu|revetement|coussin|cuir/.test(norm(group));

const label = (r: { model: string; finish: string }) =>
  r.finish === "—" ? r.model : r.finish;

/** Carte d'un échantillon : grande vignette, nom, et l'action à un clic. */
function SampleCard({
  vendor,
  r,
  held = false,
  status,
  onAction,
  busy,
}: {
  vendor: string;
  r: { model: string; finish: string; group: string; kind: string; note?: string };
  /** Au magasin, d'après le dernier clic. */
  held?: boolean;
  /** Mention sous le nom quand la carte vient de changer d'état. */
  status?: string;
  onAction?: () => void;
  busy?: boolean;
}) {
  const name = label(r);
  const verb = held ? "Retirer" : status ? "Remettre" : "Ajouter";
  return (
    <li className={`stock-card${held ? " is-held" : ""}${status && !held ? " is-off" : ""}`}>
      <StockThumb src={thumbUrl({ ...r, vendor })} large />
      <span className="stock-card-name" title={name}>
        {name}
      </span>
      {status ? (
        <small className={`stock-card-status${held ? " is-held" : ""}`}>{status}</small>
      ) : r.note ? (
        <small className="muted stock-card-note">{r.note}</small>
      ) : null}
      {onAction && (
        <button
          type="button"
          className={`stock-card-action ${held ? "is-remove" : "is-add"}`}
          onClick={onAction}
          disabled={busy}
          aria-label={`${verb} ${r.model ? `${r.model} ` : ""}${name}`}
        >
          {held ? "Retirer" : `+ ${verb}`}
        </button>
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
  const [tab, setTab] = useState<"held" | "add">(() =>
    d.list.some((r) => r.held) || d.manual.length ? "held" : "add",
  );
  const [q, setQ] = useState("");
  // Cartes touchées dans l'onglet ouvert : elles restent à leur place,
  // marquées, pour qu'un clic de trop se répare d'un autre clic (13/12/2026).
  const [pinned, setPinned] = useState<Set<string>>(() => new Set());
  useEffect(() => setPinned(new Set()), [tab, d.vendor]);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const say = (text: string, undo?: () => void) => {
    setToast({ text, undo });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 8000);
  };
  const send = (intent: "hold" | "release", rows: Row[], undoing = false) => {
    const next = new Set(held);
    rows.forEach((r) => (intent === "hold" ? next.add(k(r)) : next.delete(k(r))));
    setHeld(next);
    setPinned((p) => new Set([...p, ...rows.map(k)]));
    const fd = new FormData();
    fd.set("intent", intent);
    fd.set("vendor", d.vendor);
    fd.set(
      "items",
      JSON.stringify(rows.map((r) => ({ model: r.model, finish: r.finish, group: r.group, kind: r.kind }))),
    );
    fetcher.submit(fd, { method: "post" });
    const one = rows.length === 1 ? `${rows[0].model && rows[0].finish !== "—" ? `${rows[0].model} · ` : ""}${label(rows[0])}` : `${rows.length} échantillons`;
    const text = intent === "hold" ? `${one} : au magasin.` : `${one} : plus au magasin.`;
    if (undoing) say(text);
    else say(text, () => send(intent === "hold" ? "release" : "hold", rows, true));
  };
  const words = norm(q).split(" ").filter(Boolean);
  const match = (r: Row) => {
    const hay = norm(`${r.group} ${r.model} ${r.finish}`);
    return words.every((w) => hay.includes(w));
  };
  const heldRows = d.list.filter((r) => (held.has(k(r)) || (tab === "held" && pinned.has(k(r)))) && match(r));
  const addRows = d.list.filter((r) => (!held.has(k(r)) || (tab === "add" && pinned.has(k(r)))) && match(r));
  const shown = tab === "held" ? heldRows : addRows;
  const groups = groupBy(shown, (r) => r.group || r.model || "Finitions");
  const fabricGroups = groups.filter(([g, rows]) => isFabricGroup(g, rows));
  const otherGroups = groups.filter(([g, rows]) => !isFabricGroup(g, rows));
  const sections = [
    { title: "Tissus, cuirs et tapis", groups: fabricGroups },
    { title: "Finitions", groups: otherGroups },
  ].filter((s) => s.groups.length);
  const heldCount = held.size + d.manual.length;
  const error = fetcher.data?.error;
  return (
    <main className="workspace stock-page stock-admin">
      <header className="list-header">
        <div>
          <h1>Échantillons au magasin</h1>
          <p className="muted">
            Ce que vous avez au magasin d'Uccle. Les architectes voient cette
            liste. Un clic suffit pour ajouter ou retirer un échantillon.
          </p>
        </div>
        <Link to="/app/echantillons" className="button">
          Demandes
        </Link>
      </header>
      <Form method="get" className="stock-brand">
        <label>
          Marque
          <select
            name="marque"
            defaultValue={d.vendor}
            onChange={(e) => submit(e.currentTarget.form)}
          >
            {d.vendors.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name}
                {v.count ? ` (${v.count} au magasin)` : ""}
              </option>
            ))}
          </select>
        </label>
        <noscript>
          <button type="submit">Afficher</button>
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
      <div className="stock-tabs" role="tablist" aria-label="Échantillons">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "held"}
          className={tab === "held" ? "is-on" : ""}
          onClick={() => setTab("held")}
        >
          Au magasin <span>{heldCount}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "add"}
          className={tab === "add" ? "is-on" : ""}
          onClick={() => setTab("add")}
        >
          + Ajouter des échantillons <span>{d.list.length - held.size}</span>
        </button>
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
      <div className="stock-tools">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={`Chercher dans ${d.vendor} : collection, couleur`}
          aria-label="Chercher une collection ou une couleur"
        />
      </div>
      {tab === "add" && (
        <details className="stock-manual-add">
          <summary>Un échantillon absent de la liste ? L'ajouter à la main</summary>
          <Form method="post" className="stock-add">
            <input type="hidden" name="intent" value="add" />
            <input type="hidden" name="vendor" value={d.vendor} />
            <label>
              Collection ou modèle
              <input name="model" maxLength={150} placeholder="Ex. Lucens" />
            </label>
            <label>
              Couleur ou finition
              <input name="finish" required maxLength={200} placeholder="Ex. Acier" />
            </label>
            <label>
              Type
              <select name="kind" defaultValue={d.list[0]?.kind ?? "autre"}>
                {STOCK_KINDS.map((s) => (
                  <option key={s} value={s}>
                    {KIND_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Note
              <input name="note" maxLength={300} placeholder="Ex. dans le tiroir du bas" />
            </label>
            <button type="submit" disabled={busy || !d.vendor}>
              Ajouter
            </button>
          </Form>
        </details>
      )}
      {!shown.length && !(tab === "held" && d.manual.length) ? (
        <section className="list-card empty-state stock-empty">
          {q ? (
            <p>Rien ne correspond à « {q} ».</p>
          ) : tab === "held" ? (
            <>
              <p>
                <strong>Aucun échantillon {d.vendor} au magasin pour l'instant.</strong>
              </p>
              <button type="button" onClick={() => setTab("add")}>
                + Ajouter des échantillons
              </button>
            </>
          ) : (
            <p>
              <strong>Tout le catalogue {d.vendor} est déjà au magasin.</strong>
            </p>
          )}
        </section>
      ) : (
        sections.map((sec) => (
          <section key={sec.title} className="stock-section" aria-label={sec.title}>
            {sections.length > 1 && <h2 className="stock-section-title">{sec.title}</h2>}
            {sec.groups.map(([group, rows]) => (
              <details
                key={group}
                className="stock-collection"
                open={tab === "held" || sec.title !== "Finitions" || !!q || rows.length <= 24}
              >
                <summary>
                  <strong>{group}</strong>
                  <span className="muted">{rows.length}</span>
                </summary>
                {(() => {
                  const todo = rows.filter((r) => held.has(k(r)) === (tab === "held"));
                  return todo.length > 1 ? (
                    <button
                      type="button"
                      className="text-button stock-bulk"
                      onClick={() => send(tab === "held" ? "release" : "hold", todo)}
                    >
                      {tab === "held" ? `Tout retirer (${todo.length})` : `Tout ajouter (${todo.length})`}
                    </button>
                  ) : null;
                })()}
                <ul className="stock-cards">
                  {rows.map((r) => (
                    <SampleCard
                      key={k(r)}
                      vendor={d.vendor}
                      r={r}
                      held={held.has(k(r))}
                      status={
                        pinned.has(k(r))
                          ? held.has(k(r))
                            ? "✓ Au magasin"
                            : "Pas au magasin"
                          : undefined
                      }
                      onAction={() => send(held.has(k(r)) ? "release" : "hold", [r])}
                    />
                  ))}
                </ul>
              </details>
            ))}
          </section>
        ))
      )}
      {tab === "held" && d.manual.length > 0 && (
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
        {toast?.text || manualResult?.ok || ""}
        {toast?.undo && (
          <button
            type="button"
            className="stock-toast-undo"
            onClick={() => {
              toast.undo?.();
            }}
          >
            Annuler
          </button>
        )}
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
  const vendors = groupBy(shown, (r) => r.vendor);
  return (
    <main className="workspace stock-page stock-architect">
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
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Chercher une marque, une collection, une couleur"
              aria-label="Chercher un échantillon"
            />
          </div>
          {!vendors.length && <p className="muted">Rien ne correspond à « {q} ».</p>}
          {vendors.map(([vendor, list]) => (
            <section key={vendor} className="stock-section" aria-label={vendor}>
              <h2 className="stock-section-title">
                {vendor} <span className="muted">{list.length}</span>
              </h2>
              {groupBy(list, (r) => r.group || r.model || "Finitions").map(([group, items]) => (
                <div key={group} className="stock-collection">
                  <h3>
                    {items[0].model && (items[0].kind === "morceau" || items[0].kind === "carte") ? (
                      <Link
                        to={`/app/catalogue?marque=${encodeURIComponent(vendor)}&q=${encodeURIComponent(items[0].model)}`}
                      >
                        {group}
                      </Link>
                    ) : (
                      group
                    )}
                    <span className="muted">{items.length}</span>
                  </h3>
                  <ul className="stock-cards">
                    {items.map((i) => (
                      <SampleCard key={i.id} vendor={vendor} r={i} />
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          ))}
        </>
      )}
    </main>
  );
}
