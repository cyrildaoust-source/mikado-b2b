import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useT } from "../../i18n/react";

const FinishDialog = lazy(() => import("./FinishDialog"));

export type FinishRequest = {
  numericId: string;
  title: string;
  variantId?: string;
  taken?: string[];
  action?: string;
  optionTarget?: {
    products: { value: string; label: string; detail: string }[];
    select: (id: string) => void;
  };
  destination?: {
    project: string;
    rooms: { id: string; title: string }[];
    initial?: string;
    qty: number;
    // L'éditeur reste lié au devis ouvert. Le catalogue peut choisir sa destination.
    catalogue?: { id?: number; variants: number; choices: { id: number; title: string; detail: string }[] };
    select: (ids: string[], quantity: number, quoteId?: number | "new", names?: string[]) => void;
  };
};

let show: ((r: FinishRequest, done: (id: string | null) => void) => void) | null =
  null;

export function chooseFinish(r: FinishRequest): Promise<string | null> {
  return new Promise((resolve) =>
    show ? show(r, resolve) : resolve(r.destination || r.optionTarget ? null : r.variantId || null),
  );
}

export function FinishChooserHost() {
  const { t } = useT();
  const [req, setReq] = useState<FinishRequest | null>(null);
  const done = useRef<((id: string | null) => void) | null>(null);
  const serial = useRef(0);

  useEffect(() => {
    show = (request, resolve) => {
      done.current?.(null);
      done.current = resolve;
      serial.current++;
      setReq(request);
    };
    return () => {
      show = null;
      done.current?.(null);
      done.current = null;
    };
  }, []);
  if (!req) return null;
  return (
    <Suspense fallback={<span className="sr-only" role="status">{t("Chargement des finitions…")}</span>}>
      <FinishDialog key={serial.current} req={req} onFinish={(id) => {
        done.current?.(id);
        done.current = null;
        setReq(null);
      }} />
    </Suspense>
  );
}
