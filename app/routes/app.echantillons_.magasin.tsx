import { useMemo, useState } from "react";
import {
  Form,
  Link,
  data,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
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

// Échantillons en main (11/12/2026) : Mikado Deco coche, marque par marque,
// ce qu'il a au magasin ; les architectes voient la liste.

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

function AdminList({ d }: { d: AdminData }) {
  const result = useActionData<{ ok?: string; error?: string }>();
  const busy = useNavigation().state !== "idle";
  const submit = useSubmit();
  const k = (p: Proposal) => stockKey(p.model, p.finish);
  const [checked, setChecked] = useState(
    () => new Set(d.list.filter((r) => r.held).map(k)),
  );
  const [base, setBase] = useState(d.vendor + d.list.length);
  // Nouvelle marque ou liste rechargée : les cases repartent de la base.
  if (base !== d.vendor + d.list.length) {
    setBase(d.vendor + d.list.length);
    setChecked(new Set(d.list.filter((r) => r.held).map(k)));
  }
  const [q, setQ] = useState("");
  const [onlyHeld, setOnlyHeld] = useState(false);
  const shown = useMemo(() => {
    const words = norm(q).split(" ").filter(Boolean);
    return d.list.filter((r) => {
      if (onlyHeld && !checked.has(k(r))) return false;
      const hay = norm(`${r.group} ${r.model} ${r.finish}`);
      return words.every((w) => hay.includes(w));
    });
  }, [q, onlyHeld, d.list, checked]);
  // Cartes de tissu et morceaux de tapis d'abord, ouverts ; les finitions
  // ensuite, repliées (12/12/2026 : les tissus Vitra se perdaient en bas).
  const isFabric = ([group, rows]: [string, Row[]]) =>
    rows.some((r) => r.kind === "carte" || r.kind === "morceau") ||
    /tissu|revetement|coussin/.test(norm(group));
  const allGroups = groupBy(shown, (r) => r.group);
  const fabricGroups = allGroups.filter(isFabric);
  const otherGroups = allGroups.filter((g) => !isFabric(g));
  const sections = [
    { title: "Tissus et tapis", groups: fabricGroups, open: true },
    {
      title: "Finitions",
      groups: otherGroups,
      open: otherGroups.reduce((n, [, rows]) => n + rows.length, 0) <= 200,
    },
  ].filter((s) => s.groups.length);
  const groups = allGroups;
  const toggle = (rows: Row[], on: boolean) => {
    const next = new Set(checked);
    rows.forEach((r) => (on ? next.add(k(r)) : next.delete(k(r))));
    setChecked(next);
  };
  const changed = d.list.some((r) => r.held !== checked.has(k(r)));
  return (
    <main className="workspace samples-page stock-page">
      <header className="list-header">
        <div>
          <h1>Échantillons au magasin</h1>
          <p className="muted">
            Cochez ce que vous avez en main. Les architectes voient la liste, et
            la fiche du catalogue indique quand la finition choisie est au
            magasin.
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
                {v.count ? ` (${v.count} en main)` : ""}
              </option>
            ))}
          </select>
        </label>
        <noscript>
          <button type="submit">Afficher</button>
        </noscript>
        {d.vendor && (
          <a
            className="button"
            href={`/app/echantillons/magasin/csv?marque=${encodeURIComponent(d.vendor)}`}
            download
          >
            Télécharger la liste (Excel)
          </a>
        )}
      </Form>
      {result?.ok && (
        <p className="samples-flash" role="status">
          {result.ok}
        </p>
      )}
      {result?.error && (
        <p className="error" role="alert">
          {result.error}
        </p>
      )}
      {d.unreadable ? (
        <p className="error" role="alert">
          Shopify n'a pas répondu pour {d.vendor}. Rechargez la page dans un
          instant.
        </p>
      ) : !d.list.length ? (
        <section className="list-card empty-state">
          <p>
            <strong>
              Aucune couleur ni finition à proposer pour {d.vendor}.
            </strong>
          </p>
          <p className="muted">Ajoutez vos échantillons à la main, plus bas.</p>
        </section>
      ) : (
        <Form
          method="post"
          className="stock-form"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData();
            fd.set("intent", "save");
            fd.set("vendor", d.vendor);
            fd.set(
              "checked",
              JSON.stringify(
                d.list
                  .filter((r) => checked.has(k(r)))
                  .map((r) => ({
                    model: r.model,
                    finish: r.finish,
                    group: r.group,
                    kind: r.kind,
                  })),
              ),
            );
            submit(fd, { method: "post", preventScrollReset: true });
          }}
        >
          <div className="stock-tools">
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={`Chercher dans ${d.vendor} (modèle, couleur)`}
              aria-label="Chercher un modèle ou une couleur"
            />
            <label className="check">
              <input
                type="checkbox"
                checked={onlyHeld}
                onChange={(e) => setOnlyHeld(e.target.checked)}
              />
              Seulement ceux que j'ai
            </label>
            {shown.length > 0 && (
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  toggle(shown, !shown.every((r) => checked.has(k(r))))
                }
              >
                {shown.every((r) => checked.has(k(r)))
                  ? `Tout décocher (${shown.length})`
                  : `Tout cocher (${shown.length})`}
              </button>
            )}
          </div>
          <p className="muted stock-count">
            {checked.size} en main sur {d.list.length}{" "}
            {d.list.some((r) => r.model) ? "modèles et couleurs" : "finitions"}
            {changed ? " · pas encore enregistré" : ""}
          </p>
          <div className="stock-groups">
            {sections.map((sec) => (
              <section
                key={sec.title}
                className="stock-section"
                aria-label={sec.title}
              >
                {sections.length > 1 && (
                  <h2 className="stock-section-title">{sec.title}</h2>
                )}
                <div className="list-card stock-group-list">
                  {sec.groups.map(([group, rows]) => {
                    const all = rows.every((r) => checked.has(k(r)));
                    const some = rows.filter((r) => checked.has(k(r))).length;
                    return (
                      <details
                        key={group}
                        className="stock-group"
                        open={sec.open || !!q || groups.length <= 3}
                      >
                        <summary>
                          <strong>{group}</strong>
                          <span className="muted">
                            {some ? `${some} / ${rows.length}` : rows.length}
                          </span>
                        </summary>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => toggle(rows, !all)}
                        >
                          {all ? "Tout décocher" : "Tout cocher"}
                        </button>
                        <ul>
                          {rows.map((r) => {
                            const thumb = thumbUrl({ ...r, vendor: d.vendor });
                            return (
                              <li key={k(r)}>
                                <label className="check">
                                  <input
                                    type="checkbox"
                                    checked={checked.has(k(r))}
                                    onChange={(e) =>
                                      toggle([r], e.target.checked)
                                    }
                                  />
                                  {thumb && <StockThumb src={thumb} />}
                                  {r.finish}
                                </label>
                              </li>
                            );
                          })}
                        </ul>
                      </details>
                    );
                  })}
                </div>
              </section>
            ))}
            {!groups.length && (
              <p className="muted">Rien ne correspond à « {q} ».</p>
            )}
          </div>
          <div className="stock-save">
            <button type="submit" disabled={busy || !changed}>
              {busy
                ? "Enregistrement…"
                : changed
                  ? "Enregistrer la liste"
                  : "Liste enregistrée"}
            </button>
          </div>
        </Form>
      )}
      <section
        className="list-card stock-manual"
        aria-labelledby="stock-manual"
      >
        <h2 id="stock-manual">Ajouter à la main</h2>
        <p className="muted">
          Pour un échantillon absent de la liste : un nuancier, une liasse de
          tissus, une couleur pas encore au catalogue.
        </p>
        <Form method="post" className="stock-add">
          <input type="hidden" name="intent" value="add" />
          <input type="hidden" name="vendor" value={d.vendor} />
          <label>
            Modèle ou collection
            <input
              name="model"
              maxLength={150}
              placeholder="Ex. Lucens (vide : toute la marque)"
            />
          </label>
          <label>
            Couleur ou finition
            <input
              name="finish"
              required
              maxLength={200}
              placeholder="Ex. Acier"
            />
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
            Référence
            <input name="reference" maxLength={80} />
          </label>
          <label>
            Note
            <input
              name="note"
              maxLength={300}
              placeholder="Ex. dans le tiroir du bas"
            />
          </label>
          <button type="submit" disabled={busy || !d.vendor}>
            Ajouter
          </button>
        </Form>
        {d.manual.length > 0 && (
          <ul className="stock-manual-list">
            {d.manual.map((r) => (
              <li key={r.id}>
                <span>
                  {r.model ? `${r.model} · ` : ""}
                  {r.finish}
                  <small className="muted">
                    {" "}
                    {KIND_LABELS[r.kind]}
                    {r.reference ? ` · réf. ${r.reference}` : ""}
                    {r.note ? ` · ${r.note}` : ""}
                  </small>
                </span>
                <Form method="post">
                  <input type="hidden" name="intent" value="remove" />
                  <input type="hidden" name="id" value={r.id} />
                  <button type="submit" className="text-button" disabled={busy}>
                    Retirer
                  </button>
                </Form>
              </li>
            ))}
          </ul>
        )}
      </section>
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
    <main className="workspace samples-page stock-page">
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
              placeholder="Chercher une marque, un modèle, une couleur"
              aria-label="Chercher un échantillon"
            />
          </div>
          {!vendors.length && (
            <p className="muted">Rien ne correspond à « {q} ».</p>
          )}
          {vendors.length > 0 && (
            <div className="list-card stock-vendors">
              {vendors.map(([vendor, list]) => (
                <section
                  key={vendor}
                  className="stock-vendor"
                  aria-label={vendor}
                >
                  <h2>
                    {vendor} <span className="muted">{list.length}</span>
                  </h2>
                  {groupBy(list, (r) => r.group || r.model || "Finitions").map(
                    ([group, items]) => (
                      <div key={group} className="stock-line">
                        <strong>
                          {items[0].model &&
                          (items[0].kind === "morceau" ||
                            items[0].kind === "carte") ? (
                            <Link
                              to={`/app/catalogue?marque=${encodeURIComponent(vendor)}&q=${encodeURIComponent(items[0].model)}`}
                            >
                              {group}
                            </Link>
                          ) : (
                            group
                          )}
                        </strong>
                        {items.some((i) => thumbUrl(i)) ? (
                          <ul className="stock-chips">
                            {items.map((i) => (
                              <li key={i.id}>
                                <StockThumb src={thumbUrl(i)} />
                                <span>{i.finish === "—" ? i.model : i.finish}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span>{items.map((i) => i.finish).join(" · ")}</span>
                        )}
                      </div>
                    ),
                  )}
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </main>
  );
}
