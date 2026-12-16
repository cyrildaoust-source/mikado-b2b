import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { Modal } from "../quote/Modal";
import { useToast } from "../ui/Toast";
import { useT } from "../../i18n/react";
import { MODEL_REQUEST_FORMATS, isRequestKind, REQUEST_KINDS, type RequestKind } from "../../domain/request-options";
import { Checkbox } from "~/components/ui/checkbox";
import { NativeSelect } from "~/components/ui/native-select";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { Button } from "~/components/ui/button";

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
    <Modal title={title} onClose={onClose}>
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
          {t("Mikado Pro vous répond dans Demandes et par e-mail.")}
        </p>
        {f.data?.error && (
          <p className="error" role="alert">
            {t(f.data.error)}
          </p>
        )}
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            {t("Annuler")}
          </Button>
          <Button disabled={busy} aria-busy={busy || undefined}>
            {busy ? t("Envoi…") : t("Envoyer à Mikado Pro")}
          </Button>
        </div>
      </f.Form>
    </Modal>
  );
}
