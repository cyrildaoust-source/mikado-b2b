// Adapté de shadcn/ui (new-york-v4/progress), MIT, docs/licences/shadcn-ui.txt.
import * as ProgressPrimitive from "@radix-ui/react-progress";
import type { ComponentProps } from "react";

type Props = Omit<ComponentProps<typeof ProgressPrimitive.Root>, "value"> & { value: number };

export function Progress({ value, max = 100, ...props }: Props) {
  const limit = max && max > 0 ? max : 100;
  const amount = Math.max(0, Math.min(value, limit));

  return (
    <ProgressPrimitive.Root data-slot="progress" value={amount} max={limit} {...props}>
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        style={{ transform: `translateX(${(amount / limit - 1) * 100}%)` }}
      />
    </ProgressPrimitive.Root>
  );
}
