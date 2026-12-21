"use client";

import { useActionState } from "react";
import Link from "next/link";
import { requestPasswordReset } from "../actions";
import { Card, CardTitle } from "@/components/ui/card";
import { Field, Label, Input, FieldError } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { KeyRound } from "lucide-react";

export default function ForgotPasswordPage() {
  const [state, action, pending] = useActionState(requestPasswordReset, undefined);

  return (
    <Card className="gap-4">
      <div className="flex items-center gap-2">
        <KeyRound className="size-6 text-accent" strokeWidth={1.5} />
        <CardTitle>Esqueci minha senha</CardTitle>
      </div>
      {state?.success ? (
        <p className="text-sm text-success-600">{state.success}</p>
      ) : (
        <form action={action} className="flex flex-col gap-3">
          <p className="text-sm opacity-70">Digite o e-mail da sua conta. Vamos mandar um link pra você criar uma senha nova.</p>
          <Field>
            <Label htmlFor="email">E-mail</Label>
            <Input id="email" name="email" type="email" autoComplete="email" required />
          </Field>
          <FieldError>{state?.error}</FieldError>
          <Button type="submit" disabled={pending} className="mt-1 w-full">
            {pending ? "Enviando..." : "Enviar link"}
          </Button>
        </form>
      )}
      <p className="text-center text-xs text-text/70">
        <Link href="/login" className="inline-block py-2 text-accent hover:underline">
          Voltar para o login
        </Link>
      </p>
    </Card>
  );
}
