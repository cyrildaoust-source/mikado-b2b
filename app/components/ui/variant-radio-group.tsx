import { createContext, useContext, useId, type ReactNode } from "react";

type Choice = {
  name: string;
  value: string;
  disabled: boolean;
  onValueChange: (value: string) => void;
};

const Group = createContext<Choice | null>(null);

// Les lignes du devis restent dans le HTML initial, sans attendre un module
// interactif pour les hydrater. Le navigateur gère les flèches et l'exclusivité.
export function VariantRadioGroup({
  value, disabled, onValueChange, children, "aria-label": label, name, className, as: Root = "div",
}: Omit<Choice, "name"> & {
  children: ReactNode;
  as?: "div" | "fieldset";
  name?: string;
  "aria-label"?: string;
  className?: string;
}) {
  const id = useId();

  return (
    <Group.Provider value={{ name: name ?? id, value, disabled, onValueChange }}>
      <Root role="radiogroup" aria-label={label} className={className}>{children}</Root>
    </Group.Provider>
  );
}

export function VariantRadioItem({ value, "aria-label": label }: { value: string; "aria-label"?: string }) {
  const group = useContext(Group)!;

  return (
    <input
      type="radio"
      name={group.name}
      value={value}
      aria-label={label}
      checked={group.value === value}
      disabled={group.disabled}
      onChange={() => group.onValueChange(value)}
      className="focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
    />
  );
}
