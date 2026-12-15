import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from "react";

export function TitreChamp({
  value,
  onChange,
  className,
  ...rest
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value"> & {
  value: string;
  onChange: (value: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const e = ref.current;
    if (!e) return;
    const fit = () => {
      e.style.height = "auto";
      const cs = getComputedStyle(e);
      const borders = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
      e.style.height = `${e.scrollHeight + borders}px`;
    };
    fit();
    let width = e.clientWidth;
    const ro = new ResizeObserver(() => {
      if (e.clientWidth === width) return;
      width = e.clientWidth;
      fit();
    });
    ro.observe(e);
    void document.fonts?.ready.then(fit);
    return () => ro.disconnect();
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      className={["titre-champ", className].filter(Boolean).join(" ")}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\s*[\r\n]+\s*/g, " "))}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      {...rest}
    />
  );
}
