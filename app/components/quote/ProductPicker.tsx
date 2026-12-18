import { useEffect, useRef, useState } from "react";
import type { Line, QuoteState } from "../../domain/quote";
import { Modal } from "./Modal";
import { sized } from "../catalog/image";
import { useT } from "../../i18n/react";
import { Checkbox } from "~/components/ui/checkbox";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
export type Customer = {
  id: string | null;
  name: string;
  email: string;
  address: QuoteState["shipping"];
};
/** Choix rendu par la fenêtre : un client, ou des produits cochés. */
export type PickerChoice = { kind: "customer"; customer: Customer } | { kind: "lines"; lines: Line[] };

/**
 * Fenêtre de recherche : clients Shopify du devis, et produits quand
 * l'éditeur n'a pas le catalogue à côté (devis ouvert par l'équipe Mikado
 * Deco, constat 10). L'architecte ajoute ses produits depuis le catalogue.
 */
export function ProductPicker({
  kind,
  choice,
  onClose,
  onSelect,
}: {
  kind: "products" | "customers";
  choice?: { option: boolean; onManual: () => void };
  onClose: () => void;
  onSelect: (choice: PickerChoice) => void;
}) {
  const { t, money } = useT();
  const [search, setSearch] = useState(""),
    [items, setItems] = useState<(Line | Customer)[]>([]),
    [selected, setSelected] = useState<Line[]>([]),
    [next, setNext] = useState<string | null>(null),
    [busy, setBusy] = useState(true),
    [error, setError] = useState("");
  const seq = useRef(0);
  async function lookup(after?: string, q = search) {
    const n = ++seq.current;
    setBusy(true);
    setError("");
    try {
      const url = new URL("/app/catalog", location.origin);
      url.searchParams.set("kind", kind);
      url.searchParams.set("q", q);
      if (after) url.searchParams.set("after", after);
      const r = await fetch(url);
      if (!r.ok) throw Error();
      const d = await r.json();
      if (n !== seq.current) return;
      setItems((old) => (after ? [...old, ...d.items] : d.items));
      setNext(d.next);
    } catch {
      if (n === seq.current) setError("Recherche indisponible. Réessayez.");
    } finally {
      if (n === seq.current) setBusy(false);
    }
  }
  useEffect(() => {
    void lookup();
    return () => {
      seq.current++;
      clearTimeout(timer.current);
    };
  }, []);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const type = (value: string) => {
    // Ignorer la réponse précédente dès la frappe, même pendant le délai de recherche.
    seq.current++;
    setBusy(true);
    setError("");
    setSearch(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void lookup(undefined, value), 300);
  };
  const isProducts = kind === "products";
  return (
    <Modal
      stable="lg"
      className="quote-picker-dialog"
      title={choice ? (choice.option ? t("Ajouter une option") : t("Proposer une variante"))
        : isProducts ? t("Choisir des produits") : t("Choisir un client")}
      onClose={onClose}
      footer={isProducts && (
        <footer className="modal-actions">
          <span>
            {selected.length
              ? (selected.length > 1 ? t("{length} produits choisis", { length: selected.length }) : t("{length} produit choisi", { length: selected.length }))
              : t("Cochez les produits à ajouter")}
          </span>
          <Button
            disabled={!selected.length || busy}
            onClick={() => onSelect({ kind: "lines", lines: selected })}
          >
            {t("Ajouter")}
          </Button>
        </footer>
      )}
    >
      {choice && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="muted">{choice.option
            ? t("Le client peut ajouter cette option ou la laisser de côté.")
            : t("Le client choisit une seule variante.")}</span>
          <Button variant="link" onClick={choice.onManual}>
            {choice.option ? t("Saisir une option libre") : t("Saisir une variante libre")}
          </Button>
        </div>
      )}
      <form
        className="picker-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          clearTimeout(timer.current);
          void lookup();
        }}
      >
        <Input
          type="search"
          aria-label={isProducts ? t("Rechercher un produit") : t("Rechercher un client")}
          placeholder={
            isProducts ? t("Nom du produit ou référence") : t("Nom, société ou e-mail")
          }
          value={search}
          onChange={(e) => type(e.target.value)}
        />
      </form>
      <p className="picker-status" role="status">
        {busy
          ? t("Recherche…")
          : error
            ? ""
            : !items.length
              ? search.trim()
                ? t("Aucun {v1} trouvé pour « {v2} ».", { v1: isProducts ? "produit" : "client", v2: search.trim() })
                : t("Aucun {v1} pour le moment.", { v1: isProducts ? "produit" : "client" })
              : ""}
      </p>
      {error && (
        <p role="alert" className="error">
          {t(error)}
        </p>
      )}
      {busy && !items.length && <SqueletteLignes products={isProducts} />}
      {items.length > 0 && (
        <ul className="picker-list" aria-busy={busy}>
          {items.map((i, n) =>
            "price" in i ? (
              <li key={i.id}>
                <label className="picker-item">
                  <Checkbox
                    checked={selected.some((x) => x.id === i.id)}
                    onCheckedChange={(checked) =>
                      setSelected((x) =>
                        checked === true
                          ? [...x, i]
                          : x.filter((y) => y.id !== i.id),
                      )
                    }
                  />
                  {i.image ? (
                    <img className="picker-thumb" src={sized(i.image, 96)} alt="" />
                  ) : (
                    <span className="picker-thumb" aria-hidden="true" />
                  )}
                  <span className="picker-text">
                    <strong>{i.name}</strong>
                    {i.sku && <small>{i.sku}</small>}
                  </span>
                  <span className="picker-price">{money(i.price)}</span>
                </label>
              </li>
            ) : (
              <li key={i.id || n}>
                <button
                  type="button"
                  className="picker-item"
                  onClick={() => onSelect({ kind: "customer", customer: i })}
                >
                  <span className="picker-initials" aria-hidden="true">
                    {initials(i.address.company || i.name)}
                  </span>
                  <span className="picker-text">
                    <strong>{i.address.company || i.name || i.email}</strong>
                    <small>
                      {[
                        i.address.company && i.name !== i.address.company ? i.name : "",
                        i.email,
                        i.address.city,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                  <span className="picker-go" aria-hidden="true">
                    {t("Choisir")}
                  </span>
                </button>
              </li>
            ),
          )}
        </ul>
      )}
      {next && (
        <button
          type="button"
          className="text-button picker-more"
          disabled={busy}
          onClick={() => void lookup(next)}
        >
          {t("Afficher plus")}
        </button>
      )}
    </Modal>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("") || "?";

/** Lignes d'une liste à choisir (produits, clients) pendant la première recherche. */
function SqueletteLignes({ products }: { products: boolean }) {
  return (
    <div className="picker-list" aria-hidden="true">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 p-2">
          <Skeleton className={products ? "size-11" : "size-11 rounded-full"} />
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-3 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}
