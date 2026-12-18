import { DialogError } from "../ui/DialogError";
import { useEffect, useId } from "react";
import { Link, useFetcher } from "react-router";
import { LEGAL_FORMS } from "../../domain/firm-legal";
import type { Address } from "../../domain/postal-address";
import { FirmAddress } from "../account/FirmAddress";
import { Modal } from "./Modal";
import { useT } from "../../i18n/react";
import type { Vars } from "../../i18n/core";
import { NativeSelect } from "~/components/ui/native-select";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";

/**
 * Constat 13 (15/12/2026) : il manque à « Mon bureau » ce que le PDF imprime
 * (forme juridique, IBAN…). La fenêtre ne demande que ces champs, les
 * enregistre dans la fiche du bureau, puis le PDF continue.
 */
export function FirmFields({
  quoteId,
  fields,
  address,
  onClose,
  onDone,
}: {
  quoteId: number;
  /** Adresse actuelle du bureau, à corriger si elle est refusée. */
  address?: Address | null;
  /** Champs du formulaire « Mon bureau » qui manquent. */
  fields: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { t, list } = useT();
  const formId = useId();
  const f = useFetcher<{ ok?: string; error?: string; field?: string; missing?: string[]; vars?: Vars }>();
  // Erreur du serveur, traduite ; les champs manquants le sont un par un.
  const message = f.data?.error
    ? t(f.data.error, f.data.missing ? { missing: list(f.data.missing.map((m) => t(m))) } : f.data.vars)
    : "";
  const busy = f.state !== "idle";
  useEffect(() => {
    if (f.state === "idle" && f.data?.ok) onDone();
  }, [f.state, f.data]);
  const issue = (name: string) =>
    f.state === "idle" && f.data?.error && f.data.field === name ? (
      <DialogError>{message}</DialogError>
    ) : null;
  const has = (k: string) => fields.includes(k);
  const shown = (field?: string) =>
    Boolean(field) &&
    (has(field!) || (has("street") && ["postalCode", "city"].includes(field!)));
  return (
    <Modal
      title={t("Compléter Mon bureau")}
      onClose={onClose}
      stable={has("street") || fields.length > 3 ? "lg" : fields.length > 1 ? "md" : "sm"}
      footer={
        <footer className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            {t("Annuler")}
          </Button>
          <Button type="submit" form={formId} disabled={busy} aria-busy={busy || undefined}
            className="relative px-6 aria-busy:before:absolute aria-busy:before:left-2 aria-busy:before:mr-0">
            {t("Enregistrer et continuer")}
          </Button>
        </footer>
      }
    >
      <p className="muted m-0">{t("Le PDF imprime ces mentions. Elles restent dans Mon bureau.")}</p>
      <f.Form method="post" className="quote-firm-form" id={formId}>
        <input type="hidden" name="intent" value="firm" />
        {has("legalForm") && (
          <label>
            {t("Forme juridique")}
            <NativeSelect name="legalForm" required defaultValue="">
              <option value="" disabled>
                {t("Choisir…")}
              </option>
              {LEGAL_FORMS.map(([code, label]) => (
                <option key={code} value={code}>
                  {t(label)}
                </option>
              ))}
            </NativeSelect>
          </label>
        )}
        {has("name") && (
          <label>
            {t("Nom du bureau")}
            <Input name="name" required maxLength={150} autoComplete="organization" />
          </label>
        )}
        {has("vat") && (
          <label>
            {t("Numéro d'entreprise")}
            <Input name="vat" required maxLength={20} placeholder={t("BE0123456789")} />
          </label>
        )}
        {has("street") && (
          <>
            <FirmAddress initial={address ?? { street: "", box: "", postalCode: "", city: "", country: "BE" }} />
            {issue("street") ?? issue("postalCode") ?? issue("city")}
          </>
        )}
        {has("iban") && (
          <label>
            {t("IBAN du compte qui reçoit les acomptes")}
            <Input name="iban" required maxLength={42} autoComplete="off" placeholder="BE68 5390 0754 7034" />
            {issue("iban")}
          </label>
        )}
        {/* Problème ailleurs dans la fiche (adresse sans numéro…) : il se
            corrige dans « Mon bureau ». */}
        {f.state === "idle" && f.data?.error && !shown(f.data.field) && (
          <p role="alert" className="error">
            {message}{" "}
            <Link to={`/app/cabinet?retour=/app/quotes/${quoteId}`}>{t("Ouvrir Mon bureau")}</Link>
          </p>
        )}
      </f.Form>
    </Modal>
  );
}
