import { DialogError } from "../ui/DialogError";
import { StatusBadge } from "~/components/StatusBadge";
import { useEffect, useId, useState } from "react";
import { useFetcher } from "react-router";
import { ISSUE_KINDS, ISSUE_STATUSES } from "../../domain/delivery-issue";
import type { IssueView } from "../../services/delivery-issues.server";
import { orderDay } from "./OrderControls";
import { Modal } from "../ui/LazyDialogs";
import { useToast } from "../ui/Toast";
import { useT } from "../../i18n/react";
import { Button } from "~/components/ui/button";
import { NativeSelect } from "~/components/ui/native-select";
import { Textarea } from "~/components/ui/textarea";
import { Input } from "~/components/ui/input";

// Problème à la livraison (14/12/2026) : sous le suivi de commande.
// L'architecte signale (photo comprise) ; Mikado Deco répond et règle.
// Audit architecte, constat 33 (15/12/2026) : le signalement s'écrit dans une
// fenêtre qui dit à qui il part, puis un message confirme l'envoi.

const PHOTO_SIDE = 1600;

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
  team: boolean;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const pending = issues.filter((i) => i.status !== "resolved").length;
  return (
    <section className="issues-panel" id="suivi-livraison" aria-labelledby="issues-panel-title">
      <div className="issues-panel-head">
        <h2 id="issues-panel-title">{t("Problème à la livraison")}</h2>
        {pending > 0 && (
          <StatusBadge tone="warning">
            {pending > 1 ? t("{pending} en cours", { pending }) : t("1 en cours")}
          </StatusBadge>
        )}
      </div>
      {issues.length > 0 && (
        <ul className="issues-list">
          {issues.map((i) => (
            <IssueItem key={i.id} quoteId={quoteId} issue={i} team={team} />
          ))}
        </ul>
      )}
      {team && !issues.length && <p className="muted">{t("Aucun problème signalé.")}</p>}
      {!team && (
        <Button variant="secondary" type="button" onClick={() => setOpen(true)}>
          {t("Signaler un problème")}
        </Button>
      )}
      {open && (
        <IssueDialog quoteId={quoteId} products={products} onClose={() => setOpen(false)} />
      )}
    </section>
  );
}

function IssueItem({ quoteId, issue: i, team }: { quoteId: number; issue: IssueView; team: boolean }) {
  const { t, lang } = useT();
  return (
    <li className={`issues-item is-${i.status}`}>
      <div className="issues-item-head">
        <strong>
          {t(i.kindLabel)}
          {i.product && ` · ${i.product}`}
        </strong>
        <span className={`orders-state${i.status === "resolved" ? " is-done" : ""}`}>
          {i.status === "resolved" && i.resolvedAt
            ? t("Réglé le {day}", { day: orderDay(lang, i.resolvedAt) })
            : t(i.statusLabel)}
        </span>
      </div>
      <p className="issues-meta muted">
        {i.author
          ? t("Signalé le {day} par {author}", { day: orderDay(lang, i.createdAt), author: i.author })
          : t("Signalé le {day}", { day: orderDay(lang, i.createdAt) })}
      </p>
      <p className="issues-text">{i.description}</p>
      {i.hasPhoto && (
        <a
          href={`/app/quotes/${quoteId}/probleme?photo=${i.id}`}
          target="_blank"
          rel="noreferrer"
          className="issues-photo"
        >
          <img
            src={`/app/quotes/${quoteId}/probleme?photo=${i.id}`}
            alt={t("Photo : {kind}", { kind: t(i.kindLabel) })}
            loading="lazy"
          />
        </a>
      )}
      {team ? (
        <IssueUpdate quoteId={quoteId} issue={i} />
      ) : (
        i.response && (
          <blockquote className="issues-response">
            <span>{t("Réponse de Mikado Pro")}</span>
            {i.response}
          </blockquote>
        )
      )}
    </li>
  );
}

function IssueUpdate({ quoteId, issue: i }: { quoteId: number; issue: IssueView }) {
  const { t } = useT();
  const f = useFetcher<Result>();
  return (
    <f.Form method="post" action={`/app/quotes/${quoteId}/probleme`} className="issues-update">
      <input type="hidden" name="intent" value="update" />
      <input type="hidden" name="issue" value={i.id} />
      <label>
        {t("Statut")}
        <NativeSelect name="status" defaultValue={i.status}>
          {ISSUE_STATUSES.map((s) => (
            <option key={s.key} value={s.key}>
              {t(s.label)}
            </option>
          ))}
        </NativeSelect>
      </label>
      <label>
        {t("Réponse à l'architecte")}
        <Textarea
          name="response"
          rows={2}
          maxLength={2000}
          defaultValue={i.response}
          placeholder={t("Par exemple : verre commandé chez la marque, arrivée prévue le 8 janvier")}
        />
      </label>
      <Button variant="secondary" disabled={f.state !== "idle"}>{t("Enregistrer et prévenir l'architecte")}</Button>
      {f.data?.error && (
        <p className="error" role="alert">
          {t(f.data.error)}
        </p>
      )}
      {f.data?.ok && f.state === "idle" && (
        <p className="success" role="status">
          {t(f.data.ok)}
        </p>
      )}
    </f.Form>
  );
}

function IssueDialog({
  quoteId,
  products,
  onClose,
}: {
  quoteId: number;
  products: string[];
  onClose: () => void;
}) {
  const { t } = useT();
  const toast = useToast();
  const f = useFetcher<Result>();
  const formId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (f.state === "idle" && f.data?.reported) {
      toast(t("Signalement envoyé à Mikado Pro."));
      onClose();
    }
  }, [f.state, f.data]);
  const sending = busy || f.state !== "idle";
  return (
    <Modal title={t("Signaler un problème")} onClose={onClose} stable="lg" footer={
        <div className="issues-form-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            {t("Annuler")}
          </Button>
          <Button type="submit" form={formId} disabled={sending} aria-busy={sending || undefined}
            className="relative px-6 aria-busy:before:absolute aria-busy:before:left-2 aria-busy:before:mr-0">
            {t("Envoyer à Mikado Pro")}
          </Button>
        </div>
    }>
      <form id={formId}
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
              setError(t("Photo illisible. Essayez une autre photo."));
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
          {t("Type de problème")}
          <NativeSelect name="kind" required defaultValue="">
            <option value="" disabled>
              {t("Choisir")}
            </option>
            {ISSUE_KINDS.map((k) => (
              <option key={k.key} value={k.key}>
                {t(k.label)}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t("Produit concerné")}
          <Input name="product" list={`issue-products-${quoteId}`} maxLength={250} autoComplete="off" />
          <datalist id={`issue-products-${quoteId}`}>
            {products.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </label>
        <label className="issues-form-wide">
          {t("Ce qui s'est passé")}
          <Textarea
            name="description"
            required
            minLength={5}
            maxLength={2000}
            rows={3}
            placeholder={t("Par exemple : la suspension est arrivée avec le verre fendu, carton intact")}
          />
        </label>
        <label className="issues-form-wide">
          {t("Photo (facultatif)")}
          <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" />
        </label>
        <p className="muted issues-form-wide">
          {t("Mikado Pro suit le signalement avec la marque et vous répond ici.")}
        </p>
        {(error || f.data?.error) && (
          <DialogError>{error || t(f.data?.error ?? "")}</DialogError>
        )}
      </form>
    </Modal>
  );
}
