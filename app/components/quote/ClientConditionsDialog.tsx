import type { ReactNode } from "react";
import type { DeliveryEstimate } from "../../domain/lead-time";
import type { QuoteState } from "../../domain/quote";
import { useT } from "../../i18n/react";
import { Disclosure } from "../Disclosure";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { Textarea } from "../ui/textarea";
import { CustomerCard } from "./CustomerCard";
import { useDialogOpener } from "./Modal";
import { PaymentTerms } from "./PaymentTerms";

export function ClientConditionsDialog({
  state,
  delivery,
  admin,
  disabled,
  initialFocus,
  onChange,
  onEdit,
  onSearch,
  onClose,
  status,
}: {
  state: QuoteState;
  delivery: DeliveryEstimate | null;
  admin: boolean;
  disabled: boolean;
  initialFocus: "overview" | "payment" | "delivery";
  onChange: (next: QuoteState) => void;
  onEdit: () => void;
  onSearch: () => void;
  onClose: () => void;
  status: ReactNode;
}) {
  const { t } = useT();
  const focus = useDialogOpener();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="coords-dialog h-(--taille-760) max-h-(--taille-92dvh) grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden border-0 p-0 text-sm sm:max-w-xl data-[state=open]:animate-none data-[state=closed]:animate-none"
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          focus.onOpenAutoFocus();
          const box = event.currentTarget;
          if (!(box instanceof HTMLElement)) return;
          const field = initialFocus === "overview" || disabled ? null : box.querySelector<HTMLElement>(
            initialFocus === "payment"
              ? '[data-condition="payment"] :is(select, [role="combobox"]):not([aria-hidden="true"])'
              : '[data-condition="delivery"]',
          );
          (field ?? box).focus({ preventScroll: true });
          if (field instanceof HTMLInputElement) field.select();
          field?.scrollIntoView({ block: "center", behavior: "instant" });
        }}
        onCloseAutoFocus={focus.onCloseAutoFocus}
      >
        <DialogHeader className="border-b py-4 pl-4 pr-12 text-left sm:pl-6">
          <DialogTitle>{t("Client et conditions")}</DialogTitle>
        </DialogHeader>
        <div className="min-h-0 min-w-0 overflow-y-auto overscroll-contain px-4 [scrollbar-gutter:stable] sm:px-6">
          <section className="wrap-anywhere py-4">
            <CustomerCard state={state} admin={admin} disabled={disabled} onEdit={onEdit} onSearch={onSearch} />
          </section>
          <fieldset disabled={disabled} className="unframed">
            <h3 className="mb-3 text-base font-semibold">{t("Paiement et livraison")}</h3>
            <PaymentTerms
              state={state}
              onChange={onChange}
              delivery={delivery}
              hint={admin ? undefined : t("Mikado Deco vous facture 40/60. Ici, vos conditions pour votre client.")}
            />
            <Disclosure className="notes-details" title={t("Note visible sur le devis")}>
              <Textarea
                aria-label={t("Note visible sur le devis")}
                value={state.note}
                maxLength={4000}
                onChange={(e) => onChange({ ...state, note: e.target.value })}
              />
            </Disclosure>
          </fieldset>
        </div>
        <footer className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 sm:px-6">
          {status}
          <Button className="ml-auto" type="button" onClick={onClose}>{t("Terminé")}</Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
