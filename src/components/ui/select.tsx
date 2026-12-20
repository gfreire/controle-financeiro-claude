"use client";

import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils/cn";

/**
 * Label of the selected item, found by walking `Select`'s own children. Radix only shows it after
 * hydration (SelectItemText portals its text into SelectValue in a client effect), so every select
 * rendered on the server came out blank and the page jumped when the text appeared (mobile audit,
 * B7). With the label as SelectValue's children it is in the server HTML from the start.
 */
const SelectedLabelContext = React.createContext<React.ReactNode>(undefined);

function findItemLabel(node: React.ReactNode, value: string): React.ReactNode {
  let found: React.ReactNode;
  React.Children.forEach(node, (child) => {
    if (found !== undefined || !React.isValidElement(child)) return;
    const props = child.props as { value?: unknown; children?: React.ReactNode };
    if (child.type === SelectItem) {
      if (props.value === value) found = props.children;
      return;
    }
    found = findItemLabel(props.children, value);
  });
  return found;
}

export function Select({ children, value, defaultValue, onValueChange, ...props }: React.ComponentProps<typeof SelectPrimitive.Root>) {
  // Mirrors Radix's own state for uncontrolled selects, so the label follows the user's pick.
  const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue);
  const current = value !== undefined ? value : uncontrolledValue;
  // Items rendered by another component (not inline SelectItems) aren't found: those fall back
  // to Radix's own client-side label, as before.
  const label = current ? findItemLabel(children, current) : undefined;

  return (
    <SelectedLabelContext.Provider value={label}>
      <SelectPrimitive.Root
        value={value}
        defaultValue={defaultValue}
        onValueChange={(next) => {
          setUncontrolledValue(next);
          onValueChange?.(next);
        }}
        {...props}
      >
        {children}
      </SelectPrimitive.Root>
    </SelectedLabelContext.Provider>
  );
}

export const SelectGroup = SelectPrimitive.Group;

export function SelectValue({ children, ...props }: React.ComponentProps<typeof SelectPrimitive.Value>) {
  const label = React.useContext(SelectedLabelContext);
  return <SelectPrimitive.Value {...props}>{children ?? label}</SelectPrimitive.Value>;
}

export function SelectLabel({ className, ...props }: React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label>) {
  return (
    <SelectPrimitive.Label
      className={cn("px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wide opacity-50", className)}
      {...props}
    />
  );
}

export function SelectTrigger({ className, children, ...props }: React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>) {
  return (
    <SelectPrimitive.Trigger
      className={cn(
        "flex h-9 w-full items-center justify-between border border-divider bg-surface px-2.5 text-base sm:text-sm",
        "hover:border-text/45 focus-visible:border-accent focus-visible:outline-none data-[placeholder]:text-text/40",
        className
      )}
      {...props}
    >
      {/* min-w-0 lets truncate actually shrink inside a flex row instead of the row growing
          taller — without it, a long value (e.g. "Receita e despesa") wrapped to two lines and
          made this trigger's height disagree with a shorter neighboring Select's single line. */}
      <span className="min-w-0 flex-1 truncate text-left">{children}</span>
      <SelectPrimitive.Icon asChild>
        <ChevronDown className="size-4 shrink-0 opacity-60" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
}

export function SelectContent({ className, children, ...props }: React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        className={cn("z-50 max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-y-auto border border-divider bg-surface shadow-md", className)}
        position="popper"
        sideOffset={4}
        {...props}
      >
        <SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
}

export function SelectItem({ className, children, ...props }: React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      className={cn(
        "relative flex cursor-pointer select-none items-center gap-2 px-2 py-1.5 text-sm outline-none",
        "data-[highlighted]:bg-accent/10 data-[state=checked]:text-accent-700",
        className
      )}
      {...props}
    >
      <SelectPrimitive.ItemIndicator>
        <Check className="size-3.5" />
      </SelectPrimitive.ItemIndicator>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  );
}
