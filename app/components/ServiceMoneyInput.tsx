import { forwardRef, type ComponentPropsWithoutRef } from "react";
import { isMoneyDraft, pastedMoney } from "../domain/money-input";
import { Input } from "./ui/input";

type Props = Omit<ComponentPropsWithoutRef<"input">,
  "type" | "inputMode" | "value" | "defaultValue" | "onChange" | "onBeforeInput" | "onPaste"
> & {
  value: string;
  onValueChange: (value: string) => void;
};

function canInsert(field: HTMLInputElement, text: string) {
  const { value, selectionStart, selectionEnd } = field;
  return isMoneyDraft(value.slice(0, selectionStart ?? value.length) + text + value.slice(selectionEnd ?? value.length));
}

export const ServiceMoneyInput = forwardRef<HTMLInputElement, Props>(function ServiceMoneyInput(
  { value, onValueChange, onFocus, ...props }, ref,
) {
  return (
    <Input
      autoComplete="off"
      {...props}
      ref={ref}
      type="text"
      inputMode="decimal"
      value={value}
      onFocus={(event) => {
        event.currentTarget.select();
        onFocus?.(event);
      }}
      onBeforeInput={(event) => {
        if (event.data && !canInsert(event.currentTarget, event.data)) event.preventDefault();
      }}
      onPaste={(event) => {
        const field = event.currentTarget;
        if (field.readOnly) return;
        const text = event.clipboardData.getData("text/plain");
        const amount = pastedMoney(text);
        if (amount === null || !canInsert(field, amount)) {
          event.preventDefault();
        } else if (text !== amount) {
          event.preventDefault();
          field.setRangeText(amount, field.selectionStart ?? 0, field.selectionEnd ?? 0, "end");
          // setRangeText ne déclenche pas l'événement qui synchronise React avec le champ.
          field.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }}
      onChange={(event) => {
        const next = event.currentTarget.value;
        if (isMoneyDraft(next)) onValueChange(next);
      }}
    />
  );
});
