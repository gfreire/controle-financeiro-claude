import Link from "next/link";
import { SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FullPageMessage } from "@/components/layout/full-page-message";

/** Unknown URL (and any notFound() without a closer not-found.tsx). */
export default function NotFound() {
  return (
    <div className="flex min-h-svh items-center bg-bg">
      <FullPageMessage
        icon={<SearchX className="size-8" strokeWidth={1.5} />}
        title="Página não encontrada"
        actions={
          <Button asChild>
            <Link href="/dashboard">Ir para o Dashboard</Link>
          </Button>
        }
      >
        <p>O endereço pode estar errado, ou o item que você abriu não existe mais.</p>
      </FullPageMessage>
    </div>
  );
}
