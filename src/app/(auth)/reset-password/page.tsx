"use client";

import { useActionState } from "react";
import Link from "next/link";
import { updatePassword } from "../actions";
import { Card, CardTitle } from "@/components/ui/card";
import { Field, Label, Input, FieldError } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { KeyRound } from "lucide-react";

/**
 * New password for the signed-in user — reached from the "Esqueci minha senha" e-mail link (the
 * callback already signed them in) or from Configurações → "Trocar senha". The proxy sends
 * logged-out visitors to /login, so there's always a session here.
 */
export default function ResetPasswordPage() {
  const [state, action, pending] = useActionState(updatePassword, undefined);

  return (
    <Card className="gap-4">
      <div className="flex items-center gap-2">
        <KeyRound className="size-6 text-accent" strokeWidth={1.5} />
        <CardTitle>Nova senha</CardTitle>
      </div>
      {state?.success ? (
        <>
          <p className="text-sm text-success-600">{state.success}</p>
          <Button asChild className="w-full">
            <Link href="/dashboard">Ir para o app</Link>
          </Button>
        </>
      ) : (
        <>
          <form action={action} className="flex flex-col gap-3">
            <Field>
              <Label htmlFor="password">Nova senha</Label>
              <Input id="password" name="password" type="password" autoComplete="new-password" minLength={6} required />
            </Field>
            <Field>
              <Label htmlFor="confirmPassword">Repita a nova senha</Label>
              <Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" minLength={6} required />
            </Field>
            <FieldError>{state?.error}</FieldError>
            <Button type="submit" disabled={pending} className="mt-1 w-full">
              {pending ? "Salvando..." : "Salvar nova senha"}
            </Button>
          </form>
          <p className="text-center text-xs text-text/70">
            <Link href="/dashboard" className="inline-block py-2 text-accent hover:underline">
              Cancelar
            </Link>
          </p>
        </>
      )}
    </Card>
  );
}
