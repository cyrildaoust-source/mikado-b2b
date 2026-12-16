import { useT } from "../../i18n/react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import type { ChoiceProps } from "./Choice";

export function ChoiceSelect({
  name, options, value, onValueChange, disabled, autoFocus, ...control
}: Omit<ChoiceProps, "defaultValue">) {
  const { t } = useT();
  return (
    <Select
      name={name}
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
    >
      <SelectTrigger
        {...control}
        data-field={name}
        autoFocus={autoFocus}
        className="w-full min-w-0 border-0 bg-muted shadow-none pointer-coarse:min-h-touch [&_[data-slot=select-value]]:truncate"
      >
        <SelectValue placeholder={t("Choisir…")} />
      </SelectTrigger>
      <SelectContent
        position="popper"
        sideOffset={4}
        collisionPadding={12}
        className="w-(--radix-select-trigger-width) border-0 shadow-lg"
      >
        {options.map(([code, label]) => (
          <SelectItem key={code} value={code} className="whitespace-normal pointer-coarse:min-h-touch">
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
