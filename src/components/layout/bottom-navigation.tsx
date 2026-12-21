"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/utils/cn";
import { ALL_NAV, BOTTOM_BAR_SIZE, type NavId } from "./nav-items";
import { MoreHorizontal } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** The first BOTTOM_BAR_SIZE screens of the user's order sit in the bar; the rest, in order, under "Mais". */
export function BottomNavigation({ navIds }: { navIds: NavId[] }) {
  const pathname = usePathname();
  const ordered = navIds.map((id) => ALL_NAV.find((item) => item.id === id)!).filter(Boolean);
  const items = ordered.slice(0, BOTTOM_BAR_SIZE);
  const moreItems = ordered.slice(BOTTOM_BAR_SIZE);
  const moreActive = moreItems.some((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
  const [moreOpen, setMoreOpen] = useState(false);

  // Client-side navigation doesn't unmount the popover, so close it whenever the route changes
  // (state adjusted during render, React's recommended alternative to a setState-in-effect).
  const [openedOn, setOpenedOn] = useState(pathname);
  if (openedOn !== pathname) {
    setOpenedOn(pathname);
    setMoreOpen(false);
  }

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-divider bg-bg standalone:pb-2 md:hidden">
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn("flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]", active ? "text-accent" : "text-text/70")}
          >
            <Icon className="size-5" strokeWidth={1.5} />
            {item.label}
          </Link>
        );
      })}
      <Popover open={moreOpen} onOpenChange={setMoreOpen}>
        <PopoverTrigger className={cn("flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]", moreActive ? "text-accent" : "text-text/70")}>
          <MoreHorizontal className="size-5" strokeWidth={1.5} />
          Mais
        </PopoverTrigger>
        <PopoverContent side="top" align="end" className="mb-2 flex w-44 flex-col gap-0.5">
          {moreItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMoreOpen(false)}
                className="flex items-center gap-2.5 px-2 py-2 text-sm hover:bg-text/[0.06]"
              >
                <Icon className="size-4" strokeWidth={1.5} />
                {item.label}
              </Link>
            );
          })}
        </PopoverContent>
      </Popover>
    </nav>
  );
}
