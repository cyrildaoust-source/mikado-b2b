import { useT } from "../../i18n/react";
import { useEffect, useState } from "react";
import { NativeSelect } from "../ui/native-select";
import type { ControleProps } from "./Champ";

export type ChoiceProps = ControleProps & {
  name: string;
  options: readonly (readonly [string, string])[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
};

export function Choice({
  name, options, value, defaultValue, onValueChange, disabled, autoFocus, ...control
}: ChoiceProps) {
  const { t } = useT();
  const [Enhanced, setEnhanced] = useState<typeof import("./ChoiceSelect").ChoiceSelect>();
  const [selected, setSelected] = useState(defaultValue);
  const current = value ?? selected;
  const change = onValueChange ?? setSelected;
  useEffect(() => {
    void import("./ChoiceSelect")
      .then(({ ChoiceSelect }) => setEnhanced(() => ChoiceSelect))
      .catch(() => undefined);
  }, []);
  const shared = { ...control, name, value: current, disabled, autoFocus };
  return Enhanced ? (
    <Enhanced {...shared} options={options} onValueChange={change} />
  ) : (
    <NativeSelect
      {...shared}
      onChange={(event) => change(event.currentTarget.value)}
      className="border-0 bg-muted shadow-none pointer-coarse:min-h-touch"
    >
      {!current && <option value="">{t("Choisir…")}</option>}
      {options.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
    </NativeSelect>
  );
}
