import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth/getUser";
import { getProfile } from "@/services/profile.service";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { InstallAppBanner } from "@/components/layout/install-app-banner";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { NavigationProgressProvider } from "@/components/providers/navigation-progress";
import { HelpTourProvider } from "@/components/ui/help-hint";
import { NegativeBalanceConfirmProvider } from "@/components/providers/negative-balance-confirm";
import { ToastProvider } from "@/components/providers/toast";
import { resolveNavOrder } from "@/components/layout/nav-items";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();

  // Covers every path into the app, not just the signup->session-established happy path
  // (e.g. logging in later after confirming email) — see profiles.onboarding_completed.
  const profile = await getProfile();
  if (!profile.onboardingCompleted) {
    // Onboarding now starts at the wallet-balance step, not category picking (reordered
    // 2026-08-24) — see AI_CONTEXT.md "Onboarding — conta padrão".
    redirect("/onboarding/account");
  }

  // The user's menu order (Configurações → Menu), resolved here once and handed to both menus as
  // ids — the client menus look the icons up themselves (components can't cross as props).
  const navIds = resolveNavOrder(profile.preferences.navOrder).map((item) => item.id);

  return (
    <NavigationProgressProvider>
      <NegativeBalanceConfirmProvider>
      <ToastProvider>
        <div className="flex min-h-svh">
          <Sidebar navIds={navIds} />
          <div className="flex min-w-0 flex-1 flex-col">
            <Header userName={profile.name} userEmail={user.email ?? null} />
            <InstallAppBanner />
            <main data-app-main className="flex-1 overflow-x-hidden p-4 pb-20 standalone:max-md:pb-24 md:p-6 md:pb-6">
              <HelpTourProvider>{children}</HelpTourProvider>
            </main>
          </div>
          <BottomNavigation navIds={navIds} />
        </div>
      </ToastProvider>
      </NegativeBalanceConfirmProvider>
    </NavigationProgressProvider>
  );
}
