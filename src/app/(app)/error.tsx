"use client";

import { useEffect } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FullPageMessage } from "@/components/layout/full-page-message";

/** Error inside an app screen: renders within the app shell, so the bottom nav still works. */
export default function AppError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <FullPageMessage
      icon={<TriangleAlert className="size-8" strokeWidth={1.5} />}
      title="Não deu pra carregar esta tela"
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
  );
}
