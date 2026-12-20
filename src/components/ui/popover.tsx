"use client";

import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { cn } from "@/lib/utils/cn";
import { useResolvedChild } from "./resolve-child";

export const Popover = PopoverPrimitive.Root;

/** Radix's trigger, with the child unwrapped first when a Server Component passed it (see useResolvedChild). */
export function PopoverTrigger({ children, ...props }: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  const child = useResolvedChild(children);
  return <PopoverPrimitive.Trigger {...props}>{child}</PopoverPrimitive.Trigger>;
}

export function PopoverContent({ className, ...props }: React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        className={cn("z-50 border border-divider bg-surface p-3 shadow-md", className)}
        sideOffset={6}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
