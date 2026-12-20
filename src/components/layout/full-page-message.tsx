import { cn } from "@/lib/utils/cn";

/**
 * Centered icon + title + text + actions: the shared body of the app's error and 404 screens
 * (src/app/error.tsx, (app)/error.tsx, global-error.tsx, not-found.tsx). Every one of them has
 * at least one way out — the installed app (PWA) has no browser back/reload button.
 */
export function FullPageMessage({
  icon,
  title,
  children,
  actions,
  className,
}: {
  icon: React.ReactNode;
  title: string;
  children?: React.ReactNode;
  actions: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mx-auto flex w-full max-w-sm flex-col items-center gap-3 px-4 py-16 text-center", className)}>
      <div className="text-accent">{icon}</div>
      <h1 className="font-heading text-xl font-semibold">{title}</h1>
      {children && <div className="flex flex-col gap-1 text-sm opacity-70">{children}</div>}
      <div className="mt-2 flex w-full flex-col gap-2">{actions}</div>
    </div>
  );
}
