import { useEffect, useState, type InputHTMLAttributes } from "react";
import { Input } from "~/components/ui/input";

export function NumberField({ value, onChange, onFocus, onBlur, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  const controlled = value !== undefined;
  const [text, setText] = useState(String(value ?? ""));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (controlled && !focused) setText(String(value ?? "")); }, [controlled, value, focused]);
  return <Input {...props} value={text}
    onFocus={event => { setFocused(true); event.currentTarget.select(); onFocus?.(event); }}
    onChange={event => {
      let next = event.currentTarget.value.replace(/^0+(?=\d)/, "");
      if (props.step === 1 && next !== "" && Number.isFinite(Number(next))) next = String(Math.round(Number(next)));
      event.currentTarget.value = next;
      setText(next);
      onChange?.(event);
    }}
    onBlur={event => { setFocused(false); if (controlled) setText(String(value ?? "")); onBlur?.(event); }}
  />;
}
