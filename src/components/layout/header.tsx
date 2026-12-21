import { HideValuesToggle } from "./hide-values-toggle";

// "Sair" moved to Configurações, behind a confirmation (auditoria mobile U11). The right side holds
// the "ocultar valores" eye (auditoria F4).
export function Header({ userName, userEmail }: { userName: string | null; userEmail: string | null }) {
  return (
    <header className="flex min-h-12 items-center justify-between border-b border-divider px-4 py-3 md:px-6">
      <div className="font-heading text-base font-semibold md:hidden">Finanças</div>
      <div className="hidden text-sm opacity-70 md:block">{userName || userEmail}</div>
      <HideValuesToggle />
    </header>
  );
}
