"use client";

import { useEffect } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FullPageMessage } from "@/components/layout/full-page-message";

/**
 * Errors outside an app screen's own boundary: login/signup, onboarding, and the (app) layout
 * itself (its nav may be what failed, so this one stands alone, full screen).
 */
export default function RootError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-svh items-center bg-bg">
      <FullPageMessage
        icon={<TriangleAlert className="size-8" strokeWidth={1.5} />}
        title="Algo deu errado"
        actions={
          <>
            <Button onClick={() => retry()}>Tentar de novo</Button>
            <Button asChild variant="secondary">
              <Link href="/dashboard">Ir para o Dashboard</Link>
            </Button>
          </>
        }
      >
        <p>Pode ser a internet ou um erro no app. Tente de novo em alguns segundos.</p>
        {error.digest && <p className="text-xs opacity-70">Código do erro: {error.digest}</p>}
      </FullPageMessage>
    </div>
  );
}
