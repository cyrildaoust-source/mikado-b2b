import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { money } from "../../domain/format";
import type { DirectOrderPreview } from "../../services/decision.server";
import { useT } from "../../i18n/react";
import type { Vars } from "../../i18n/core";
import { Disclosure } from "../Disclosure";
import { Button } from "../ui/button";
import type { Supplier } from "./DecisionPanel";
import { DirectOrderDialog } from "./QuoteDialogs";

export type DirectOrderProps = {
  deliveryTo?: string;
  leadText?: string;
  version: number;
  preview: DirectOrderPreview;
  supplier?: Supplier | null;
  signerName: string;
  disabled?: boolean;
};

export type OrderResult = { ok?: string; error?: string; field?: string; vars?: Vars };

/**
 * Commande directe (Cyril, 03/12/2026) : l'architecte commande lui-même la
 * version prête, sans faire signer son client. Section repliée sous les pièces
 * (constat 4, 15/12/2026) ; « Commander » ouvre une fenêtre qui montre ce que
 * Mikado Deco facturera au prix pro, puis prénom, nom et les deux cases.
 */
export function DirectOrderPanel(props: DirectOrderProps) {
  const { preview: p, disabled } = props;
  const { t, tx } = useT();
  const f = useFetcher<OrderResult>();
  const [open, setOpen] = useState(false);

  // Le suivi de la commande continue même quand la fenêtre est fermée.
  useEffect(() => {
    if (f.state === "idle" && f.data?.ok) setOpen(false);
  }, [f.state, f.data]);

  return (
    <>
      <Disclosure
        className="direct-order"
        title={t("Commande directe")}
        aside={tx("{v1} HTVA au prix pro{v2}", { v1: money(p.net), v2: p.deliveryPercent > 0 ? t(", livraison comprise") : "" })}
      >
        <div className="direct-order-actions">
          <p className="muted">{t("Vous commandez vous-même, sans signature du client.")}</p>
          <Button variant="secondary" type="button" disabled={disabled} onClick={() => setOpen(true)}>
            {t("Commander")}
          </Button>
        </div>
      </Disclosure>
      {open && <DirectOrderDialog {...props} fetcher={f} onClose={() => setOpen(false)} />}
    </>
  );
}
