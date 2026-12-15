import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "~/lib/utils"
import { TAB_STRIP_FADE, useTabStrip } from "~/lib/scroll-hint"
import { Tabs as TabsPrimitive } from "radix-ui"

function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      orientation={orientation}
      className={cn(
        "group/tabs flex gap-2 data-[orientation=horizontal]:flex-col",
        className
      )}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  "group/tabs-list inline-flex w-fit items-center justify-center rounded-lg p-[3px] text-muted-foreground group-data-[orientation=horizontal]/tabs:h-9 group-data-[orientation=vertical]/tabs:h-fit group-data-[orientation=vertical]/tabs:flex-col data-[variant=line]:rounded-none",
  {
    variants: {
      variant: {
        default: "bg-muted",
        line: "gap-1 bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function TabsList({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants>) {
  // Trop large pour l'écran : la rangée défile, fondue au bord, l'onglet
  // actif ramené dans la vue (modèle M6).
  const strip = useTabStrip<HTMLDivElement>()
  return (
    <TabsPrimitive.List
      ref={strip}
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), "justify-start", TAB_STRIP_FADE, className)}
      {...props}
    />
  )
}

/** Classes d'un onglet shadcn, partagées avec NavTabs (onglets en liens). */
const tabsTriggerClass = [
        "relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-sm font-medium whitespace-nowrap text-muted-foreground transition-all group-data-[orientation=vertical]/tabs:w-full group-data-[orientation=vertical]/tabs:justify-start hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 group-data-[variant=default]/tabs-list:data-[state=active]:shadow-sm group-data-[variant=line]/tabs-list:data-[state=active]:shadow-none dark:text-muted-foreground dark:hover:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-[state=active]:bg-transparent dark:group-data-[variant=line]/tabs-list:data-[state=active]:border-transparent dark:group-data-[variant=line]/tabs-list:data-[state=active]:bg-transparent",
        "data-[state=active]:bg-background data-[state=active]:text-foreground dark:data-[state=active]:border-input dark:data-[state=active]:bg-input/30 dark:data-[state=active]:text-foreground",
        "after:absolute after:bg-foreground after:opacity-0 after:transition-opacity group-data-[orientation=horizontal]/tabs:after:inset-x-0 group-data-[orientation=horizontal]/tabs:after:bottom-[-5px] group-data-[orientation=horizontal]/tabs:after:h-0.5 group-data-[orientation=vertical]/tabs:after:inset-y-0 group-data-[orientation=vertical]/tabs:after:-right-1 group-data-[orientation=vertical]/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-[state=active]:after:opacity-100"
]

/**
 * Radix donne le focus à l'onglet par `focus()` au clic : Chrome y voit un
 * focus clavier et dessine l'anneau (relecture 2, défaut 5). Le focus est
 * posé ici d'abord, marqué « pas visible » ; l'appel de Radix ne change plus
 * rien. Au clavier, l'anneau reste.
 */
function quietFocus(e: React.MouseEvent<HTMLElement>) {
  if (e.button !== 0 || e.ctrlKey) return
  e.currentTarget.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
}

function TabsTrigger({
  className,
  onMouseDown,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        ...tabsTriggerClass,
        className
      )}
      onMouseDown={(e) => {
        onMouseDown?.(e)
        if (!e.defaultPrevented) quietFocus(e)
      }}
      {...props}
    />
  )
}

/**
 * Compteur d'un onglet (« Envoyés 3 ») : un seul dessin partout, plus discret
 * que le libellé (relecture 5, défauts 6 et 13). Libellé inactif en
 * --ink-2 opaque, compteur en --ink-3 : tous deux au-dessus de 4,5:1 sur le
 * fond gris des onglets (tests/contrast.test.ts).
 */
const tabCountClass = "text-xs font-normal tabular-nums text-(--ink-3)"

function TabCount({ className, ...props }: React.ComponentProps<"span">) {
  return <span data-slot="tab-count" className={cn(tabCountClass, className)} {...props} />
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      // Radix rend le panneau atteignable au clavier : il porte l'anneau
      // standard (relecture 2, défaut 23), jamais un arrêt invisible.
      className={cn("flex-1 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60", className)}
      {...props}
    />
  )
}

export { tabsTriggerClass, tabCountClass, TabCount }
export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
