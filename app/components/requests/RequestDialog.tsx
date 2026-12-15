import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { Modal } from "../quote/Modal";
import { useToast } from "../ui/Toast";
import { useT } from "../../i18n/react";
import { MODEL_REQUEST_FORMATS } from "../../domain/models3d";
import { isRequestKind, REQUEST_KINDS, type RequestKind } from "../../domain/requests";

/**
 * Formulaire commun pour écrire à Mikado Deco (audit architecte, constats 1
 * et 18) : type, produit, devis, message. La fenêtre dit à qui part la
 * demande ; l'envoi se confirme par un message passager.
 */
export function RequestDialog({
  kind: initialKind = "autre",
  kinds,
  product,
  quotes = [],
  quote = "",
  brand = "",
  message = "",
  onClose,
}: {
  kind?: RequestKind;
  /** Types proposés ; un seul : le choix disparaît. */
  kinds?: RequestKind[];
  product?: { id: string; title: string };
  quotes?: { id: number; title: string }[];
  quote?: string;
  brand?: string;
  message?: string;
  onClose: () => void;
}) {
  const { t } = useT();
  const toast = useToast();
  const f = useFetcher<{ ok?: boolean; error?: string }>();
  const [kind, setKind] = useState<RequestKind>(initialKind);
  const offered = REQUEST_KINDS.filter((k) => !kinds || kinds.includes(k.key));
  const busy = f.state !== "idle";
  useEffect(() => {
    if (f.state === "idle" && f.data?.ok) {
      toast(t("Demande envoyée à Mikado Pro."));
      onClose();
    }
  }, [f.state, f.data]);
  const title =
    offered.length === 1 ? t(offered[0].label) : t("Écrire à Mikado Pro");
  return (
    <Modal title={title} onClose={onClose} className="request-dialog">
      <f.Form method="post" action="/app/demandes" className="request-form">
        <input type="hidden" name="intent" value="create" />
        {product && (
          <>
            <input type="hidden" name="productId" value={product.id} />
            <input type="hidden" name="product" value={product.title} />
            <p className="request-product">{product.title}</p>
          </>
        )}
        {offered.length > 1 ? (
          <label>
            {t("Type")}
            <select
              name="kind"
              value={kind}
              onChange={(e) => {
                if (isRequestKind(e.target.value)) setKind(e.target.value);
              }}
            >
              {offered.map((k) => (
                <option key={k.key} value={k.key}>
                  {t(k.label)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <input type="hidden" name="kind" value={offered[0]?.key ?? kind} />
        )}
        {kind === "models3d" && (
          <fieldset className="request-formats">
            <legend>{t("Formats")}</legend>
            {MODEL_REQUEST_FORMATS.map((m) => (
              <label key={m.id} className="check">
                <input
                  type="checkbox"
                  name="format"
                  value={m.id}
                  defaultChecked={m.id === "dwg2d" || m.id === "dwg3d"}
                />
                {m.label}
              </label>
            ))}
          </fieldset>
        )}
        {kind === "marque" && (
          <label>
            {t("Marque")}
            <input
              name="brand"
              required
              maxLength={80}
              defaultValue={brand}
              autoComplete="off"
              placeholder={t("Par exemple : Bolia")}
            />
          </label>
        )}
        {quotes.length > 0 && (
          <label>
            {t("Devis (facultatif)")}
            <select name="quote" defaultValue={quote}>
              <option value="">{t("Aucun")}</option>
              {quotes.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.title}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          {kind === "models3d" || kind === "marque" ? t("Message (facultatif)") : t("Message")}
          <textarea
            name="message"
            rows={3}
            maxLength={2000}
            defaultValue={message}
            required={kind !== "models3d" && kind !== "marque"}
          />
        </label>
        <p className="muted request-to">
          {t("Mikado Pro vous répond dans Demandes et par e-mail.")}
        </p>
        {f.data?.error && (
          <p className="error" role="alert">
            {t(f.data.error)}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>
            {t("Annuler")}
          </button>
          <button className="primary" disabled={busy} aria-busy={busy || undefined}>
            {busy ? t("Envoi…") : t("Envoyer à Mikado Pro")}
          </button>
        </div>
      </f.Form>
    </Modal>
  );
}
