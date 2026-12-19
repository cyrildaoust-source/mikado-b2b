import { useLayoutEffect, useState } from "react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select"

// Sur les navigateurs sans ::picker(select), le champ d'origine conserve
// sa référence, sa validation, le reset du formulaire et ses événements.
function snapshot(control: HTMLSelectElement) {
  const title = Array.from(control.labels ?? []).flatMap((label) =>
    Array.from(label.childNodes).filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent)
  ).join(" ").trim()
  return {
    title: control.getAttribute("aria-label") || title || control.name,
    value: String(control.selectedIndex),
    disabled: control.disabled,
    options: Array.from(control.options, (option, index) => {
      const group = option.closest("optgroup")
      return {
        label: group ? `${group.label} · ${option.label}` : option.label,
        value: String(index),
        disabled: option.disabled || !!group?.disabled,
        hidden: option.hidden || !!group?.hidden,
      }
    }),
  }
}

export function SelectFallback({ control, size, centered }: { control: HTMLSelectElement; size: "default" | "sm"; centered?: boolean }) {
  const [field, setField] = useState(() => snapshot(control))
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const sync = () => setField(snapshot(control))
    const focus = () => control.parentElement?.querySelector<HTMLButtonElement>('[data-slot="select-trigger"]')?.focus()
    const reset = () => queueMicrotask(sync)
    const form = control.form
    const observer = new MutationObserver(sync)
    observer.observe(control, { attributes: true, childList: true, subtree: true, characterData: true })
    control.addEventListener("change", sync)
    control.addEventListener("focus", focus)
    form?.addEventListener("reset", reset)
    if (document.activeElement === control) focus()
    return () => {
      observer.disconnect()
      control.removeEventListener("change", sync)
      control.removeEventListener("focus", focus)
      form?.removeEventListener("reset", reset)
    }
  }, [control])
  useLayoutEffect(() => {
    if (String(control.selectedIndex) !== field.value) setField(snapshot(control))
  })
  return (
    <Select open={open} onOpenChange={setOpen} disabled={field.disabled} value={field.value} onValueChange={(key) => {
      if (!key || !control.options[Number(key)]) return
      control.selectedIndex = Number(key)
      control.dispatchEvent(new Event("input", { bubbles: true }))
      control.dispatchEvent(new Event("change", { bubbles: true }))
    }}>
      <SelectTrigger size={size} aria-label={field.title} data-centered={centered || undefined}
        aria-labelledby={control.getAttribute("aria-labelledby") ?? undefined}
        aria-describedby={control.getAttribute("aria-describedby") ?? undefined}
        aria-required={control.required} className="w-full min-w-0 bg-background text-left pointer-coarse:min-h-touch">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" sideOffset={4} collisionPadding={10} data-centered={centered || undefined}
        onKeyDownCapture={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) setOpen(false)
        }}
        className="w-(--radix-select-trigger-width) rounded-lg border-border shadow-lg">
        {field.options.filter((item) => !item.hidden).map((item) =>
          <SelectItem key={item.value} value={item.value} disabled={item.disabled}
            className="min-h-touch cursor-pointer rounded-md whitespace-normal wrap-anywhere">{item.label}</SelectItem>
        )}
      </SelectContent>
    </Select>
  )
}
