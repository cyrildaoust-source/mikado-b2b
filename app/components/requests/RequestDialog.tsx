import { DialogError } from "../ui/DialogError";
import { useId, useState } from "react";
import { Link, useFetcher } from "react-router";
import { Modal } from "../quote/Modal";
import { useT } from "../../i18n/react";
import { MODEL_REQUEST_FORMATS, isRequestKind, REQUEST_KINDS, type RequestKind } from "../../domain/request-options";
import { Checkbox } from "~/components/ui/checkbox";
import { NativeSelect } from "~/components/ui/native-select";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { Button } from "~/components/ui/button";

/**
 * Formulaire commun pour écrire à Mikado Deco (audit architecte, constats 1
 * et 18) : type, produit, devis, message. La confirmation donne accès au suivi.
 */
export function RequestDialog({
  kind: initialKind = "autre",
  kinds,
  product,
  quotes = [],
  quote = "",
  brand = "",
  message = "",
  subject,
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
  subject?: string;
  onClose: () => void;
}) {
  const { t } = useT();
  const formId = useId();
  const f = useFetcher<{ ok?: boolean; id?: number; error?: string }>();
  const [kind, setKind] = useState<RequestKind>(initialKind);
  const offered = REQUEST_KINDS.filter((k) => !kinds || kinds.includes(k.key));
  const size = offered.length > 1 ? "lg" : "md";
  const busy = f.state !== "idle";
  if (!busy && f.data?.ok) return (
    <Modal title={t("Demande envoyée à Mikado Pro.")} onClose={onClose} stable={size} footer={
      <div className="modal-actions request-actions">
        <Button type="button" variant="secondary" onClick={onClose}>{t("Fermer")}</Button>
        <Button asChild>
          <Link to={`/app/demandes#demande-r${f.data.id}`} onClick={onClose}>{t("Suivre ma demande")}</Link>
        </Button>
      </div>
    }>
      <div role="status">
        {product && <strong>{product.title}</strong>}
        <p>{t("Mikado Pro vous répond dans Demandes et par e-mail.")}</p>
        <p>{t("Première réponse visée sous un jour ouvré.")}</p>
      </div>
    </Modal>
  );
  const title =
    subject || (offered.length === 1 ? t(offered[0].label) : t("Écrire à Mikado Pro"));
  return (
    <Modal title={title} onClose={onClose} stable={size} footer={
        <div className="modal-actions request-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            {t("Annuler")}
          </Button>
          <Button type="submit" form={formId} disabled={busy} aria-busy={busy || undefined}
            className="relative px-6 aria-busy:before:absolute aria-busy:before:left-2 aria-busy:before:mr-0">
            {t("Envoyer à Mikado Pro")}
          </Button>
        </div>
    }>
      <f.Form id={formId} method="post" action="/app/demandes" className="request-form">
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
            <NativeSelect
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
            </NativeSelect>
          </label>
        ) : (
          <input type="hidden" name="kind" value={offered[0]?.key ?? kind} />
        )}
        {quotes.length > 0 && (
          <label>
            {t("Devis (facultatif)")}
            <NativeSelect name="quote" defaultValue={quote}>
              <option value="">{t("Aucun")}</option>
              {quotes.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.title}
                </option>
              ))}
            </NativeSelect>
          </label>
        )}
        {kind === "models3d" && (
          <fieldset className="request-formats">
            <legend>{t("Formats")}</legend>
            {MODEL_REQUEST_FORMATS.map((m) => (
              <label key={m.id} className="check">
                <Checkbox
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
            <Input
              name="brand"
              required
              maxLength={80}
              defaultValue={brand}
              autoComplete="off"
              placeholder={t("Par exemple : Bolia")}
            />
          </label>
        )}
        <label>
          {kind === "models3d" || kind === "marque" ? t("Message (facultatif)") : t("Message")}
          <Textarea
            name="message"
            rows={3}
            maxLength={2000}
            defaultValue={message}
            required={kind !== "models3d" && kind !== "marque"}
          />
        </label>
        <p className="muted request-to">
          {t("Vous envoyez une demande à l’équipe Mikado Pro. Sa réponse arrivera par e-mail et dans Demandes.")}{" "}
          {t("Première réponse visée sous un jour ouvré.")}
        </p>
        {f.data?.error && (
          <DialogError>{t(f.data.error)}</DialogError>
        )}
      </f.Form>
    </Modal>
  );
}
