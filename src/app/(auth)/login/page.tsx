"use client";

import { use, useActionState } from "react";
import Link from "next/link";
import { signIn } from "../actions";
import { Card, CardTitle } from "@/components/ui/card";
import { Field, Label, Input, FieldError } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Wallet2 } from "lucide-react";

export default function LoginPage({ searchParams }: { searchParams: Promise<{ link?: string }> }) {
  const [state, action, pending] = useActionState(signIn, undefined);
  // /auth/callback sends a failed e-mail link here (expired, already used, or opened in another
  // browser than the one that asked for it).
  const invalidLink = use(searchParams).link === "invalido";

  return (
    <Card className="gap-4">
      <div className="flex items-center gap-2">
        <Wallet2 className="size-6 text-accent" strokeWidth={1.5} />
        <CardTitle>Entrar</CardTitle>
      </div>
      {invalidLink && (
        <p className="border border-warning-500/40 bg-warning-500/10 p-2.5 text-xs">
          Esse link não funcionou — pode ter expirado ou sido aberto em outro navegador. Se era a confirmação do
          cadastro, tente entrar com seu e-mail e senha. Se era a troca de senha, peça outro link em &quot;Esqueci
          minha senha&quot; e abra no mesmo navegador.
        </p>
      )}
      <form action={action} className="flex flex-col gap-3">
        <Field>
          <Label htmlFor="email">E-mail</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field>
          <Label htmlFor="password">Senha</Label>
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
          <Link href="/forgot-password" className="self-end py-1.5 text-xs text-accent hover:underline">
            Esqueci minha senha
          </Link>
        </Field>
        <FieldError>{state?.error}</FieldError>
        <Button type="submit" disabled={pending} className="mt-1 w-full">
          {pending ? "Entrando..." : "Entrar"}
        </Button>
      </form>
      <p className="text-center text-xs text-text/60">
        Não tem conta?{" "}
        <Link href="/signup" className="text-accent hover:underline">
          Criar conta
        </Link>
      </p>
    </Card>
  );
}
