import * as React from "react"
import { cn } from "~/lib/utils"
import { ChevronDownIcon } from "lucide-react"

const NativeSelect = React.forwardRef<
  HTMLSelectElement,
  Omit<React.ComponentPropsWithoutRef<"select">, "size"> & { size?: "sm" | "default"; systemPicker?: boolean; centered?: boolean }
>(function NativeSelect({ className, size = "default", systemPicker, centered, ...props }, ref) {
  const control = React.useRef<HTMLSelectElement>(null)
  React.useImperativeHandle(ref, () => control.current!, [])
  const [Picker, setPicker] = React.useState<typeof import("../form/SelectFallback").SelectFallback>()
  React.useEffect(() => {
    if (systemPicker || props.multiple || CSS.supports("appearance", "base-select")) return
    void import("../form/SelectFallback").then(({ SelectFallback }) => setPicker(() => SelectFallback))
      .catch(() => { /* Le formulaire reste utilisable hors ligne. */ })
  }, [props.multiple, systemPicker])
  const enhanced = !systemPicker && Picker && !props.multiple && control.current
  return (
    <span
      className="group/native-select relative inline-block w-full has-[select:disabled]:opacity-50"
      data-slot="native-select-wrapper"
    >
      <select
        ref={control}
        data-slot={systemPicker ? "system-select" : "native-select"}
        data-size={size}
        data-centered={centered || undefined}
        className={cn(
          "h-9 w-full min-w-0 appearance-none rounded-md border border-input bg-background px-3 py-2 pr-9 text-sm shadow-xs transition-[color,box-shadow] outline-none selection:bg-primary selection:text-primary-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed data-[size=sm]:h-8 data-[size=sm]:py-1",
          "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
          "aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
          className
        )}
        {...props}
        aria-hidden={enhanced ? true : props["aria-hidden"]}
        tabIndex={enhanced ? -1 : props.tabIndex}
      />
      {enhanced && Picker ? (
        <Picker control={enhanced} size={size} centered={centered} />
      ) : !systemPicker && <ChevronDownIcon
        className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground opacity-50 select-none"
        aria-hidden="true"
        data-slot="native-select-icon"
      />}
    </span>
  )
})

function NativeSelectOption({
  className,
  ...props
}: React.ComponentProps<"option">) {
  return (
    <option
      data-slot="native-select-option"
      className={cn("bg-[Canvas] text-[CanvasText]", className)}
      {...props}
    />
  )
}

function NativeSelectOptGroup({
  className,
  ...props
}: React.ComponentProps<"optgroup">) {
  return (
    <optgroup
      data-slot="native-select-optgroup"
      className={cn("bg-[Canvas] text-[CanvasText]", className)}
      {...props}
    />
  )
}

export { NativeSelect, NativeSelectOptGroup, NativeSelectOption }
