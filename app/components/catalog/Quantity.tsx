import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { useT } from "../../i18n/react";
import { Button } from "../ui/button";

export function Quantity({ title, value, onChange }: {
  title: string;
  value?: number;
  onChange?: (qty: number) => void;
}) {
  const { t } = useT();
  const [local, setLocal] = useState(1);
  const qty = value ?? local;
  const setQty = onChange ?? setLocal;
  return (
    <div className="card-quantity" role="group" aria-label={t("Quantité {name}", { name: title })}>
      <input type="hidden" name="qty" value={qty} />
      <Button variant="secondary" type="button" disabled={qty <= 1} aria-label={t("Moins")} onClick={() => setQty(qty - 1)}>
        <Minus size={14} aria-hidden="true" />
      </Button>
      <output>{qty}</output>
      <Button variant="secondary" type="button" disabled={qty >= 10000} aria-label={t("Plus")} onClick={() => setQty(qty + 1)}>
        <Plus size={14} aria-hidden="true" />
      </Button>
    </div>
  );
}
