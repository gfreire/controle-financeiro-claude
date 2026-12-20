"use client";

import * as React from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { cn } from "@/lib/utils/cn";
import { useResolvedChild } from "./resolve-child";

export const DropdownMenu = DropdownMenuPrimitive.Root;

/** Radix's trigger, with the child unwrapped first when a Server Component passed it (see useResolvedChild). */
export function DropdownMenuTrigger({ children, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Trigger>) {
  const child = useResolvedChild(children);
  return <DropdownMenuPrimitive.Trigger {...props}>{child}</DropdownMenuPrimitive.Trigger>;
}

export function DropdownMenuContent({ className, ...props }: React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Content>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        className={cn("z-50 min-w-[10rem] border border-divider bg-surface p-1 shadow-md", className)}
        sideOffset={4}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  );
}

export function DropdownMenuItem({ className, ...props }: React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item>) {
  return (
    <DropdownMenuPrimitive.Item
      className={cn("cursor-pointer px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent/10", className)}
      {...props}
    />
  );
}

export function DropdownMenuLabel({ className, ...props }: React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Label>) {
  return <DropdownMenuPrimitive.Label className={cn("px-2 py-1 text-[11px] uppercase tracking-wide opacity-60", className)} {...props} />;
}

export function DropdownMenuSeparator({ className, ...props }: React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Separator>) {
  return <DropdownMenuPrimitive.Separator className={cn("my-1 h-px bg-divider", className)} {...props} />;
}
