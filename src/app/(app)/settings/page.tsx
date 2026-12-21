import Link from "next/link";
import { getCategories } from "@/services/categories.service";
import { getProfile } from "@/services/profile.service";
import { Card, CardTitle, CardKicker } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CategoryFormDialog } from "@/features/categories/components/category-form-dialog";
import { SubcategoryFormDialog } from "@/features/categories/components/subcategory-form-dialog";
import { DeleteCategoryDialog } from "@/features/categories/components/delete-category-dialog";
import { User, PackagePlus, Pencil, KeyRound } from "lucide-react";
import { HelpButton } from "@/components/ui/help-button";
import { ResetHelpHintsButton } from "@/features/settings/components/reset-help-hints-button";
import { SignOutButton } from "@/features/settings/components/sign-out-button";
import { NavOrderEditor } from "@/features/settings/components/nav-order-editor";
import { resolveNavOrder } from "@/components/layout/nav-items";
import type { CategoryDTO } from "@/types/dto";

export default async function SettingsPage() {
  const [categories, profile] = await Promise.all([getCategories(), getProfile()]);
  // System categories (Juros, Ajuste, Estorno…) get their own collapsed block at the end
  // (auditoria mobile U22) — they can't be edited, so mixing them into the user's lists only adds noise.
  const expenseCategories = categories.filter((c) => c.type === "EXPENSE" && !c.isSystem);
  const incomeCategories = categories.filter((c) => c.type === "INCOME" && !c.isSystem);
  const systemCategories = categories.filter((c) => c.isSystem);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-2">
        <h1 className="font-heading text-2xl font-semibold">Configurações</h1>
        <HelpButton title="Configurações">
          <p>Suas categorias e subcategorias — crie, edite ou apague (com opção de reclassificar o que já foi lançado nelas).</p>
          <p>&quot;Importar categorias padrão&quot; reabre o pacote inicial pra pegar algo que faltou, tipo &quot;Transporte&quot; só quando você comprar um carro.</p>
        </HelpButton>
      </div>

      <Card elevation="sm" className="max-w-md">
        <CardKicker className="flex items-center gap-1"><User className="size-3" strokeWidth={1.5} /> Perfil</CardKicker>
        <CardTitle>{profile.name ?? "Sem nome"}</CardTitle>
        <p className="text-sm opacity-70">{profile.email}</p>
        {/* Side by side (owner, 2026-12-21) — "Sair" used to sit alone on the line below. */}
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="secondary" size="sm">
            <Link href="/reset-password"><KeyRound className="size-3.5" strokeWidth={1.5} /> Trocar senha</Link>
          </Button>
          <SignOutButton />
        </div>
      </Card>

      <section className="flex flex-col gap-2">
        <h2 className="font-heading text-lg font-semibold">Menu</h2>
        <p className="text-xs opacity-70">
          Coloque em cima o que você mais usa. As 4 primeiras telas ficam na barra de baixo do celular, o resto no &quot;Mais&quot;, nessa ordem. No computador o menu lateral segue a mesma ordem.
        </p>
        <NavOrderEditor initialIds={resolveNavOrder(profile.preferences.navOrder).map((item) => item.id)} />
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-heading text-lg font-semibold">Ajuda</h2>
        <p className="text-xs opacity-70">
          Cada gráfico e alguns campos têm um &quot;?&quot; que abre sozinho na primeira vez que você vê a tela. Reative se quiser rever as explicações do começo.
        </p>
        <ResetHelpHintsButton />
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading text-lg font-semibold">Categorias</h2>
          <Button asChild variant="secondary" size="sm">
            <Link href="/onboarding"><PackagePlus className="size-3.5" strokeWidth={1.5} /> Importar categorias padrão</Link>
          </Button>
        </div>
        <p className="text-xs opacity-70">
          Importa mais categorias do pacote inicial que você ainda não usa — útil quando sua vida financeira muda (ex: comprar um carro e importar &quot;Transporte&quot; depois).
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="font-heading text-lg font-semibold">Categorias de despesa</h2>
          <CategoryFormDialog defaultType="EXPENSE" />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {expenseCategories.map((category) => (
            <Card key={category.id} elevation="sm" className="gap-2" frame={false}>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-heading font-semibold">
                  <span className="size-2.5" style={{ background: category.color }} />
                  {category.icon} {category.name}
                </span>
                <div className="flex items-center gap-1 pointer-coarse:gap-6 hit-snug">
                    <CategoryFormDialog
                      category={category}
                      trigger={
                        <button className="p-1.5 -m-1.5 text-text/70 hover:text-accent" aria-label="Editar categoria">
                          <Pencil className="size-3.5" strokeWidth={1.5} />
                        </button>
                      }
                    />
                    <DeleteCategoryDialog target={{ kind: "category", id: category.id, name: category.name }} categories={categories} />
                  </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pointer-coarse:gap-2 hit-snug">
                {category.subcategories.map((s) => (
                  <span key={s.id} className="flex items-center gap-1 bg-neutral-100 px-2 py-0.5 pointer-coarse:py-1.5 text-xs text-neutral-800">
                    {s.name}
                    <DeleteCategoryDialog target={{ kind: "subcategory", id: s.id, name: s.name, parentCategoryId: category.id }} categories={categories} />
                  </span>
                ))}
                <SubcategoryFormDialog categoryId={category.id} />
              </div>
            </Card>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="font-heading text-lg font-semibold">Categorias de receita</h2>
          <CategoryFormDialog defaultType="INCOME" />
        </div>
        <p className="text-xs opacity-70">Categorias de receita não têm subcategoria — use a descrição do lançamento para detalhar.</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {incomeCategories.map((category) => (
            <Card key={category.id} elevation="sm" className="gap-2" frame={false}>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-heading font-semibold">
                  <span className="size-2.5" style={{ background: category.color }} />
                  {category.icon} {category.name}
                </span>
                <div className="flex items-center gap-1 pointer-coarse:gap-6 hit-snug">
                    <CategoryFormDialog
                      category={category}
                      trigger={
                        <button className="p-1.5 -m-1.5 text-text/70 hover:text-accent" aria-label="Editar categoria">
                          <Pencil className="size-3.5" strokeWidth={1.5} />
                        </button>
                      }
                    />
                    <DeleteCategoryDialog target={{ kind: "category", id: category.id, name: category.name }} categories={categories} />
                  </div>
              </div>
            </Card>
          ))}
        </div>
      </section>

      <details className="group flex flex-col gap-2">
        <summary className="cursor-pointer list-none font-heading text-lg font-semibold [&::-webkit-details-marker]:hidden">
          <span className="inline-block transition-transform group-open:rotate-90">›</span> Categorias do sistema ({systemCategories.length})
        </summary>
        <p className="mt-2 text-xs opacity-70">
          Usadas automaticamente por ações do app (juros, ajuste de saldo, estorno, rendimento, pagamento de fatura…). Não dá pra editar nem escolher num formulário — elas só aparecem nos filtros.
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {systemCategories.map((category: CategoryDTO) => (
            <Badge key={category.id} variant="neutral">
              {category.icon} {category.name} · {category.type === "INCOME" ? "receita" : "despesa"}
            </Badge>
          ))}
        </div>
      </details>
    </div>
  );
}
