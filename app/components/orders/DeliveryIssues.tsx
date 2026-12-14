import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { ISSUE_KINDS, ISSUE_STATUSES } from "../../domain/delivery-issue";
import type { IssueView } from "../../services/delivery-issues.server";
import { orderDay } from "./OrderControls";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { Input } from "~/components/ui/input";
import { NativeSelect } from "~/components/ui/native-select";

// Problème à la livraison (14/12/2026) : sous le suivi de commande.
// L'architecte signale (photo comprise) ; Mikado Deco répond et règle.

const PHOTO_SIDE = 1600;

/** Photo ramenée à 1 600 px de côté, en JPEG, avant l'envoi. */
async function shrink(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }
  const scale = Math.min(1, PHOTO_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  return blob ?? file;
}

type Result = { ok?: string; error?: string; reported?: boolean };

export function DeliveryIssuesPanel({
  quoteId,
  issues,
  products,
  team,
}: {
  quoteId: number;
  issues: IssueView[];
  products: string[];
  /** Mikado Deco : répond et change le statut ; ne signale pas. */
  team: boolean;
}) {
  const [open, setOpen] = useState(false);
  const pending = issues.filter((i) => i.status !== "resolved").length;
  return (
    <section className="issues-panel" aria-labelledby="issues-panel-title">
      <div className="issues-panel-head">
        <h2 id="issues-panel-title">Problème à la livraison</h2>
        {pending > 0 && (
          <s-badge tone="warning">
            {pending > 1 ? `${pending} en cours` : "1 en cours"}
          </s-badge>
        )}
      </div>
      {!team && (
        <p className="muted issues-lead">
          Une pièce abîmée, manquante ou erronée chez votre client ? Signalez-la
          ici, avec une photo si possible. Mikado Pro s'en occupe avec la marque
          et vous répond sur cette page et par e-mail.
        </p>
      )}
      {issues.length > 0 && (
        <ul className="issues-list">
          {issues.map((i) => (
            <IssueItem key={i.id} quoteId={quoteId} issue={i} team={team} />
          ))}
        </ul>
      )}
      {team && !issues.length && <p className="muted">Aucun problème signalé.</p>}
      {!team &&
        (open ? (
          <IssueForm quoteId={quoteId} products={products} onDone={() => setOpen(false)} />
        ) : (
          <Button variant="outline" type="button" onClick={() => setOpen(true)}>
            Signaler un problème
          </Button>
        ))}
    </section>
  );
}

function IssueItem({ quoteId, issue: i, team }: { quoteId: number; issue: IssueView; team: boolean }) {
  return (
    <li className={`issues-item is-${i.status}`}>
      <div className="issues-item-head">
        <strong>
          {i.kindLabel}
          {i.product && ` · ${i.product}`}
        </strong>
        <span className={`orders-state${i.status === "resolved" ? " is-done" : ""}`}>
          {i.statusLabel}
          {i.status === "resolved" && i.resolvedAt && ` le ${orderDay(i.resolvedAt)}`}
        </span>
      </div>
      <p className="issues-meta muted">
        Signalé le {orderDay(i.createdAt)}
        {i.author && ` par ${i.author}`}
      </p>
      <p className="issues-text">{i.description}</p>
      {i.hasPhoto && (
        <a
          href={`/app/quotes/${quoteId}/probleme?photo=${i.id}`}
          target="_blank"
          rel="noreferrer"
          className="issues-photo"
        >
          <img src={`/app/quotes/${quoteId}/probleme?photo=${i.id}`} alt={`Photo : ${i.kindLabel}`} loading="lazy" />
        </a>
      )}
      {team ? (
        <IssueUpdate quoteId={quoteId} issue={i} />
      ) : (
        i.response && (
          <blockquote className="issues-response">
            <span>Mikado Pro</span>
            {i.response}
          </blockquote>
        )
      )}
    </li>
  );
}

function IssueUpdate({ quoteId, issue: i }: { quoteId: number; issue: IssueView }) {
  const f = useFetcher<Result>();
  return (
    <f.Form method="post" action={`/app/quotes/${quoteId}/probleme`} className="issues-update">
      <input type="hidden" name="intent" value="update" />
      <input type="hidden" name="issue" value={i.id} />
      <label>
        Statut
        <NativeSelect name="status" defaultValue={i.status}>
          {ISSUE_STATUSES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </NativeSelect>
      </label>
      <label>
        Réponse à l'architecte
        <Textarea
          name="response"
          rows={2}
          maxLength={2000}
          defaultValue={i.response}
          placeholder="Par exemple : verre commandé chez la marque, arrivée prévue le 8 janvier"
        />
      </label>
      <Button variant="outline" disabled={f.state !== "idle"}>Enregistrer et prévenir l'architecte</Button>
      {f.data?.error && (
        <p className="error" role="alert">
          {f.data.error}
        </p>
      )}
      {f.data?.ok && f.state === "idle" && (
        <p className="success" role="status">
          {f.data.ok}
        </p>
      )}
    </f.Form>
  );
}

function IssueForm({
  quoteId,
  products,
  onDone,
}: {
  quoteId: number;
  products: string[];
  onDone: () => void;
}) {
  const f = useFetcher<Result>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (f.state === "idle" && f.data?.reported) onDone();
  }, [f.state, f.data, onDone]);
  return (
    <form
      ref={form}
      className="issues-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setError("");
        const data = new FormData(e.currentTarget);
        const photo = data.get("photo");
        if (photo instanceof File && photo.size) {
          setBusy(true);
          try {
            const small = await shrink(photo);
            data.set("photo", small, "photo.jpg");
          } catch {
            setError("Photo illisible. Essayez une autre photo.");
            setBusy(false);
            return;
          }
          setBusy(false);
        } else data.delete("photo");
        f.submit(data, {
          method: "post",
          action: `/app/quotes/${quoteId}/probleme`,
          encType: "multipart/form-data",
        });
      }}
    >
      <label>
        Type de problème
        <NativeSelect name="kind" required defaultValue="">
          <option value="" disabled>
            Choisir
          </option>
          {ISSUE_KINDS.map((k) => (
            <option key={k.key} value={k.key}>
              {k.label}
            </option>
          ))}
        </NativeSelect>
      </label>
      <label>
        Produit concerné
        <Input name="product" list={`issue-products-${quoteId}`} maxLength={250} autoComplete="off" />
        <datalist id={`issue-products-${quoteId}`}>
          {products.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
      </label>
      <label className="issues-form-wide">
        Ce qui s'est passé
        <Textarea
          name="description"
          required
          minLength={5}
          maxLength={2000}
          rows={3}
          placeholder="Par exemple : la suspension est arrivée avec le verre fendu, carton intact"
        />
      </label>
      <label className="issues-form-wide">
        Photo (facultatif)
        <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" />
      </label>
      <div className="issues-form-actions">
        <Button variant="outline" type="button" onClick={onDone}>
          Annuler
        </Button>
        <Button disabled={busy || f.state !== "idle"}>
          {busy || f.state !== "idle" ? "Envoi…" : "Envoyer à Mikado Pro"}
        </Button>
      </div>
      {(error || f.data?.error) && (
        <p className="error" role="alert">
          {error || f.data?.error}
        </p>
      )}
    </form>
  );
}
