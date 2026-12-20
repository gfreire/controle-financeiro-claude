"use client";

import "./globals.css";
import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FullPageMessage } from "@/components/layout/full-page-message";

/**
 * Last-resort boundary: replaces the root layout when it fails, so it brings its own <html>,
 * <body> and stylesheet. Plain <a> instead of next/link — the router may be what broke.
 */
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="pt-BR">
      <body className="bg-bg text-text antialiased">
        <title>Erro — Finanças</title>
        <div className="flex min-h-svh items-center">
          <FullPageMessage
            icon={<TriangleAlert className="size-8" strokeWidth={1.5} />}
            title="Algo deu errado"
            actions={
              <>
                <Button onClick={() => retry()}>Tentar de novo</Button>
                <Button asChild variant="secondary">
                  <a href="/dashboard">Ir para o Dashboard</a>
                </Button>
              </>
            }
          >
            <p>O app não conseguiu abrir. Tente de novo em alguns segundos.</p>
            {error.digest && <p className="text-xs opacity-70">Código do erro: {error.digest}</p>}
          </FullPageMessage>
        </div>
      </body>
    </html>
  );
}
