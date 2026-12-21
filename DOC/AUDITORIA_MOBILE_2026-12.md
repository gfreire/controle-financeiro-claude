# Auditoria mobile — dezembro/2026

Teste completo do app numa tela de celular, pensando em quem usa todo dia. Feito em 20/12/2026.

**Este arquivo não é carregado automaticamente nas sessões.** Ao resolver um item, marque com ✅ e a
data em vez de apagar, pra próxima auditoria saber o que já foi visto. Item que o dono decidiu não
fazer leva ❌, com o motivo.

## Como foi feito

- Navegador embutido do app emulando celular: 375×760 px, user agent de Android Chrome com toque.
  Tema escuro e tema claro.
- Conta de teste, servidor local (`npm run dev`).
- Todas as telas: login, onboarding, Dashboard, Movimentações, Contas, Cartões, Receita Programada,
  Metas, as três telas de dívidas, Orçamentos, Relatórios, Configurações e o menu "Mais".
- Fluxos feitos de verdade: lançar despesa, compra parcelada no cartão, "Pagar" de despesa
  programada pelo Dashboard, filtros, troca de mês, tema claro/escuro.
- Medições por script na própria página: alvos de toque menores que 44 px, texto menor que 12 px,
  elementos cortados ou estourando a largura, campos numéricos sem `inputMode`, contraste WCAG.
- Cada problema foi conferido no código (arquivo:linha em cada item).

**Limites.** Emulação no Chrome não é um iPhone: zoom ao tocar em campo, teclado numérico com
vírgula, áreas seguras (notch/barra inferior) e o PWA instalado no iOS ainda precisam de uma passada
num aparelho de verdade. O modo dev deixa carregamento e hidratação mais lentos que em produção. Não
criei conta nova, então cadastro + confirmação de e-mail não rodaram de ponta a ponta. Não testei
rede lenta nem offline de verdade.

**Dados de teste que ficaram na conta**: despesa de R$ 12,50 (Alimentação, Carteira, 20/12/2026) e a
compra "Teste auditoria mobile", R$ 300 em 3x no cartão do Banco do Brasil (faturas de jan a
mar/2027).

## Resumo: o que mais pesa no dia a dia

1. **Lançar um gasto custa uns 8 toques**, e gasto no cartão fica em outra tela (U2 → F1).
2. **Quase tudo é pequeno demais pro dedo**: ícones de 14 a 28 px, quando o mínimo recomendado é
   44 px (U1).
3. **O cabeçalho estoura a tela** em Movimentações e Cartões quando aparece o botão "Hoje", e corta
   "Nova movimentação" (B4).
4. **A linha da fatura tem 5 ícones espremidos** em cima do valor (B5).
5. **Salvou e nada acontece**: não existe toast; uma compra no cartão "some" porque cai na fatura
   seguinte (U5).
6. **Erro sem saída**: não tem "Esqueci minha senha" nem página de erro/offline. No app instalado,
   vira beco sem saída (B2, B3).
7. **Abrir o onboarding de novo pode zerar a Carteira** (B1).
8. **Despesas programadas somem de Orçamentos** nos meses sem orçamento (B6).

## Bugs

**Status em 20/12/2026**: B1–B12 corrigidos ✅ (B6 com o redesenho dos orçamentos, migration 0045).
**21/12/2026**: U1, U3, U5, U6 (só o layout da linha — o detalhe em bottom sheet e o arrastar pra
excluir ficaram de fora), U9, U10, U11, U13, U15, U17, U19, U21, U22 ✅. U20 encerrado sem mudança
(o dono mantém o "Isento este mês" no topo, já que quando usado o resto do formulário não importa).
U8, U14, U16, U18 e F4 ✅ (21/12/2026). F2 descartado pelo dono. F5 pendente (depois do e-mail de
recuperação de senha no Supabase).

| ID | Sev. | Onde | Resumo |
|---|---|---|---|
| B1 ✅ | Alta | Onboarding | `/onboarding/account` abre depois de concluído; "Continuar" sobrescreve o saldo inicial da Carteira |
| B2 ✅ | Alta | Global / PWA | Sem `error.tsx`, `global-error.tsx`, `not-found.tsx` nem página offline |
| B3 ✅ | Alta | Login | Sem "Esqueci minha senha" (e sem trocar senha) |
| B4 ✅ | Média | Movimentações, Cartões | Cabeçalho estoura e corta "Nova movimentação" quando aparece "Hoje" |
| B5 ✅ | Média | Cartões | Ícones da linha da fatura por cima do valor e uns dos outros |
| B6 ✅ | Média | Orçamentos | Despesa programada some no mês sem linha de orçamento da categoria |
| B7 ✅ | Média | Selects | Campos de seleção em branco até a página hidratar |
| B8 ✅ | Baixa | Gráficos | Eixo Y "R$ 2.6mil" (formato americano) e rótulos cortados |
| B9 ✅ | Baixa | Dashboard | Categoria com R$ 0,00 no donut de despesas |
| B10 ✅ | Baixa | Receita Programada | Sinal "-" quebra linha longe do valor |
| B11 ✅ | Baixa | Cadastro / Login | Mensagem de sucesso em vermelho; erros do Supabase em inglês |
| B12 ✅ | Baixa | Contas | "Total em contas" esconde conta com saldo negativo |

### B1 — Onboarding abre de novo e sobrescreve a Carteira (Alta)

✅ **Corrigido em 20/12/2026**: `/onboarding/account` manda pro Dashboard depois de concluído e a action recusa; `/onboarding/budget` manda pra `/budgets` quando o mês já tem orçamento (não dá pra usar `onboarding_completed` ali: ele já é `true` quando o cadastro novo chega nessa etapa).

- **O que acontece**: `/onboarding/account` e `/onboarding/budget` continuam abrindo depois que o
  onboarding foi concluído. A tela da conta mostra "Saldo atual" = 0, e "Continuar" grava esse número
  como saldo inicial da Carteira, mudando o saldo calculado dela. (Não cliquei, pra não estragar os
  dados de teste; o efeito está no código.)
- **Como se chega lá**: link antigo, histórico do navegador, ou o "voltar" do Android logo depois do
  primeiro cadastro (as telas do onboarding ficam no histórico).
- **Causa**: as páginas não checam `profile.onboardingCompleted`; `completeOnboardingAccount` chama
  `updateAccount(accountId, { type: "CASH", initialBalance: balance })` sem nenhuma condição
  (`src/app/onboarding/actions.ts:31-32`).
- **Correção**: nas duas páginas, `redirect("/dashboard")` quando o onboarding já foi concluído; no
  action, recusar pelo mesmo motivo. (`/onboarding` de categorias continua reabrível pelo Settings,
  como hoje.)

### B2 — Nenhuma tela de erro, 404 ou offline (Alta)

✅ **Corrigido em 20/12/2026**: `(app)/error.tsx` (dentro do app, com "Tentar de novo" e "Ir para o Dashboard"), `error.tsx`, `global-error.tsx` e `not-found.tsx` em pt-BR; `public/offline.html` em cache no service worker, servida quando a navegação falha sem internet.

- **O que acontece**: não existe `error.tsx`, `global-error.tsx` nem `not-found.tsx` em `src/app`, e
  o `public/sw.js` não tem fallback offline. Um erro de servidor, uma rota errada ou a falta de
  internet mostram a tela padrão em inglês (do Next ou do navegador), sem nenhum link. No app
  instalado não há barra do navegador; no iPhone, sem botão de voltar, o jeito costuma ser fechar e
  abrir o app.
- **Correção**: `src/app/(app)/error.tsx` com "Tentar de novo" (`reset()`) e link pro Dashboard;
  `src/app/global-error.tsx`; `src/app/not-found.tsx` em pt-BR. No service worker, só uma página
  "Sem conexão" em cache, servida quando uma navegação falha (as rotas continuam sem cache, como manda
  a regra do PWA).

### B3 — Sem "Esqueci minha senha" (Alta)

✅ **Corrigido em 20/12/2026**: "Esqueci minha senha" no login → e-mail → `/auth/callback` → `/reset-password`; "Trocar senha" em Configurações (parte do F13). O link do e-mail só funciona no mesmo navegador que pediu, a não ser que o template do Supabase passe a usar `token_hash` (o callback já aceita).

- **O que acontece**: o login não tem recuperação de senha, e Configurações não tem troca de senha.
  Quem esquecer fica preso e vai pedir ajuda pra você.
- **Correção**: link "Esqueci minha senha" → `supabase.auth.resetPasswordForEmail` → rota de nova
  senha com `updateUser({ password })`. Ver também F13.

### B4 — Cabeçalho estoura a largura (Média)

✅ **Corrigido em 20/12/2026**: `flex-wrap` no cabeçalho, e o botão vira "Nova" no celular ("Nova movimentação" a partir do `sm:`).

- **O que acontece**: em `/transactions` e `/cards`, vendo um mês que não é o atual, aparece o botão
  "Hoje" e a linha "‹ mês › Hoje + Nova movimentação" passa da tela: medido até x=399 numa tela de
  375. O `overflow-x-hidden` do layout esconde o excesso, então "Nova movimentação" fica cortado e sem
  rolagem.
- **Causa**: `<div className="flex items-center gap-2">` sem `flex-wrap`
  (`src/app/(app)/transactions/page.tsx:54`, `src/app/(app)/cards/page.tsx:88`).
- **Correção**: `flex-wrap`, ou no celular o botão numa linha própria, ou trocar por um botão
  flutuante "+" (F1).

### B5 — Ícones da linha da fatura sobrepostos (Média)

✅ **Corrigido em 20/12/2026**: no celular, um botão "⋯" de 44 px abre um menu com as ações por extenso (`PurchaseActions`); no desktop continuam os ícones, numa coluna mais larga.

- **O que acontece**: no celular, cada compra da fatura tem até 5 ícones (editar, antecipar,
  vigência, estornar, excluir) numa caixa de 80 px. Cada ícone ocupa uns 26 px de área de toque, ~102
  px no total, e o excesso invade o valor à esquerda: aparece "R$ 100,0⁄0", com o lápis por cima do
  último dígito. As áreas de toque também se sobrepõem, então um toque no lápis pode cair no ícone do
  lado.
- **Causa**: container `flex w-20 shrink-0 items-center justify-end gap-2`
  (`src/app/(app)/cards/page.tsx:209`, `:265`, `:288`).
- **Correção**: um botão "⋯" que abre um menu ou bottom sheet com as ações por extenso ("Editar",
  "Antecipar parcelas", "Vigência das parcelas", "Estornar", "Excluir"). O `DropdownMenu` já existe
  no projeto.

### B6 — Despesas programadas somem de Orçamentos (Média)

✅ **Corrigido em 20/12/2026** (decisão do usuário): orçamentos perpétuos, com início e fim de competência como as despesas programadas (migration 0045). Editar um orçamento em dezembro fecha a linha antiga em novembro e abre uma nova de dezembro em diante, porque o passado não pode ser editado. Despesas programadas sem orçamento no mês aparecem na árvore marcadas "sem orçamento".

- **O que acontece**: em dezembro/2026, `/budgets` mostrava só Saúde/Unimed. Aluguel e Streaming X,
  que o Dashboard lista como "Atrasada" em "Despesas de dezembro", não apareciam, e é em `/budgets`
  que ficam os botões de pagar, editar e excluir delas.
- **Causa**: `getBudgetTree` monta as categorias só a partir das linhas de `budgets` do mês
  (`src/services/budgets.service.ts:84-87`). Despesa programada cuja categoria não tem orçamento
  naquele mês fica de fora. O ARCHITECTURE.md diz que `directFixedExpenses` implica `budget !== null`
  "by construction", mas o piso automático só cria a linha no mês corrente (e no seguinte) da hora em
  que a despesa é salva; nos meses depois disso, sem clonar, a linha não existe.
- **Correção**: incluir na árvore as categorias que só têm despesas programadas no mês (`budget:
  null` + as despesas listadas), ou uma seção "Despesas programadas sem orçamento". Atualizar a frase
  do ARCHITECTURE.md junto.

### B7 — Selects em branco até hidratar (Média)

✅ **Corrigido em 20/12/2026**: o `Select` compartilhado acha o rótulo do item escolhido e o `SelectValue` já o renderiza no servidor, sem mexer em cada tela.

- **O que acontece**: em `/transactions` os filtros e os seletores de categoria de cada linha
  aparecem vazios por ~2 s (no dev; em produção menos, mas visível no 4G) e a página "pula" quando o
  texto aparece.
- **Causa**: o `SelectValue` do Radix só mostra o rótulo do item escolhido depois de montar no
  cliente (`src/components/ui/select.tsx:10`).
- **Correção**: passar o rótulo atual como filho, `<SelectValue>{rotuloAtual}</SelectValue>`, que já
  vem no HTML do servidor.

### B8 — Eixo Y em formato americano e cortado (Baixa)

✅ **Corrigido em 20/12/2026**: `formatCompactAmount` (pt-BR compacto, "2,6 mil", sem "R$") nos 4 gráficos.

- **O que acontece**: os gráficos mostram "R$ 2.6mil", "R$ 1.0mil", "R$ 20.0mil"; em pt-BR o ponto
  é separador de milhar, então "2.6mil" confunde. Valores sem abreviação, como "R$ 800,00", não cabem
  na faixa do eixo e saem cortados na borda.
- **Causa**: `formatCompactCurrency` usa `.toFixed(1)` (`src/lib/utils/currency.ts:16`);
  `YAxis width={52}` com fonte 11 (`src/features/dashboard/components/monthly-chart.tsx:108`,
  `src/features/cards/components/card-evolution-chart.tsx:131`). O mesmo formatador aparece em
  `goal-accumulation-chart.tsx:35-36` e `report-result-chart.tsx:34`.
- **Correção**: `Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 })` →
  "2,6 mil"; tirar o "R$" do eixo (o título já diz que é dinheiro) e os centavos; largura ~60.

### B9 — Categoria com R$ 0,00 no donut (Baixa)

✅ **Corrigido em 20/12/2026**: sem categorias zeradas, e (pedido do usuário) até 10 fatias + uma "Outras N categorias" com o resto, pra legenda sempre somar o total. Clicar nela filtra por todas as categorias do grupo.

- **O que acontece**: o donut de despesas do Dashboard lista "❤️ Saúde R$ 0,00" (a Unimed isenta no
  mês, que vira uma despesa de valor zero).
- **Causa**: `getCategoryDistribution` não filtra total zero
  (`src/services/dashboard.service.ts:729-731`).
- **Correção**: `.filter((c) => c.total !== 0)` antes do sort.

### B10 — "-" separado do valor (Baixa)

✅ **Corrigido em 20/12/2026**: `formatCurrency` cola o "-" no "R$" (WORD JOINER), em todo o app, e os valores com sinal ganharam `whitespace-nowrap`.

- **O que acontece**: em Receita Programada, o resgate quebra em duas linhas: "-" numa, "R$ 400,00"
  na outra.
- **Causa**: o span do valor não tem `whitespace-nowrap` (`src/app/(app)/reservoirs/page.tsx:96-97`).
- **Correção**: `whitespace-nowrap` (vale revisar todo valor com sinal no app).

### B11 — Sucesso em vermelho, erros em inglês (Baixa)

✅ **Corrigido em 20/12/2026**: `{ success }` separado de `{ error }`, em verde; erros comuns do Supabase traduzidos (`authErrorMessage`).

- **O que acontece**: depois do cadastro, "Conta criada! Confirme seu e-mail..." aparece em vermelho,
  como se fosse erro. E os erros do Supabase vêm crus, em inglês (ex.: "Invalid login credentials").
- **Causa**: a mensagem de sucesso volta no campo `error` (`src/app/(auth)/actions.ts:33`), que o
  `FieldError` pinta de vermelho; os erros repassam `error.message` (`actions.ts:26`).
- **Correção**: devolver `{ success }` separado de `{ error }`; traduzir os erros mais comuns
  (credenciais inválidas, e-mail já cadastrado, senha fraca, e-mail não confirmado).

### B12 — "Total em contas" esconde saldo negativo (Baixa)

✅ **Corrigido em 20/12/2026**: as contas negativas aparecem embaixo da legenda, em vermelho, e a soma fecha com o total.

- **O que acontece**: em `/accounts` o total é R$ 6.422,50, mas a legenda só mostra BB R$ 6.755,00:
  a Carteira com −R$ 332,50 some, e a conta não fecha na tela.
- **Causa**: `.filter((a) => a.balance > 0)`
  (`src/features/accounts/components/accounts-overview-charts.tsx:157`).
- **Correção**: o donut só desenha positivos (tudo bem), mas a legenda deve listar as negativas em
  vermelho, ou mostrar "Positivas R$ X · Negativas −R$ Y".

## Usabilidade

### U1 ✅ — Alvos de toque pequenos (o problema mais espalhado)

Apple e Google recomendam 44–48 px. Medido: Dashboard com 28 alvos abaixo disso ("Pagar" 43×26, "?"
de ajuda 24×24, setas do mês 28×28, "Sair" 53×28, "Ver metas" 52×16); em Contas, ícones de 14×14 e o
menu "⋮" com 16×16 e sem nome acessível; "Recalcular" de Metas com 66×17; 221 alvos pequenos num
relatório e 164 em Configurações. Os tamanhos base do botão já nascem abaixo (`h-8`/`h-9`,
`src/components/ui/button.tsx:17-20`).
**Sugestão**: no celular, botão-ícone com 44×44 de área (o ícone pode continuar pequeno), botão
padrão `h-11`; links de texto viram botões; `aria-label` em todo ícone.
**Correção posterior (21/12/2026)**: em ícones colados as áreas de 44 px se sobrepunham (tocar no lápis
abria a lixeira); esses grupos usam mais espaço e 36 px (`hit-snug`, `globals.css`).

### U2 ✅ — Lançar um gasto é longo demais

Hoje: Movimentações → Nova movimentação → valor → descrição → categoria (lista alfabética longa, sem
busca nem recentes) → subcategoria → conta (vem vazia) → rolar → Salvar. São uns 8 toques mais uma
rolagem. E se foi no cartão é outra tela (Cartões → Nova movimentação → Compra), porque "Despesa" em
Movimentações só aceita Carteira e conta bancária. É o fluxo mais usado do app, feito em pé, no
caixa.
**Sugestão**: F1 + F2.
✅ **Encerrado em 21/12/2026**: resolvido sem o F1 e o F2. A última conta e categoria já vêm preenchidas
(U17), o "Salvar" fica sempre visível (U3) e a compra no cartão é lançada em Transações.

### U3 ✅ — "Salvar" some da tela nos diálogos

O diálogo é centralizado, com rolagem interna, e os botões não ficam fixos
(`src/components/ui/dialog.tsx:78`, `:89`, `:107`). Ao escolher a categoria aparece o campo
Subcategoria e o "Salvar" desce pra fora da área visível (medido: topo do botão em y=735, diálogo
acabando em 740, tela de 760), sem nada indicando que tem mais embaixo.
**Sugestão**: no celular, diálogo como bottom sheet (sobe de baixo e ocupa a tela) com rodapé fixo:
Cancelar/Salvar sempre visíveis (`sticky bottom-0` no `DialogActions`).
**Revisto (21/12/2026)**: o dono preferiu o diálogo centralizado também no celular; ficou só o rodapé fixo.

### U4 ✅ — Dois campos "Tipo" no mesmo formulário

"Nova movimentação" tem um seletor de tipo (Movimentação / Informar Rendimento / Lançar Juros /
Ajustar Saldo / Pagar Fatura) e logo abaixo outro (Despesa / Receita / Transferência).
**Sugestão**: um controle só no topo, "Despesa | Receita | Transferência | Mais ▾", com rendimento,
juros, ajuste e fatura dentro de "Mais".
✅ **Feito em 21/12/2026**: um seletor só, em três grupos (Movimentações bancárias / Cartão de crédito /
Juros e ajustes). "Despesa" virou "Despesa (conta ou dinheiro)", pra não confundir com cartão (pedido
do dono). Entrou "Lançar crédito no cartão", e "Lançar juros" vale pra conta ou cartão.

### U5 ✅ — Nenhum retorno depois de salvar

O diálogo fecha e pronto. Não existe toast no app (`@radix-ui/react-toast` está instalado e não é
usado). O pior caso: compra no cartão depois do fechamento cai na fatura seguinte; salvei "Teste
auditoria mobile" olhando dezembro e ela simplesmente não apareceu (foi pra jan/2027).
**Sugestão**: toast "Compra salva na fatura de jan/2027 · Ver"; "Salvo ✓" nos demais casos;
"Excluído · Desfazer" (F9).

### U6 ✅ — Lista de lançamentos difícil de ler e de usar

Descrições truncadas ("Alime…"), um select de categoria editável em cada linha (fácil trocar sem
querer ao rolar, e pesado: 25 comboboxes numa página de 12 linhas), ícones de editar/excluir
pequenos.
**Sugestão**: linha em dois níveis (descrição inteira em cima; categoria · conta · data embaixo;
valor à direita). Tocar na linha abre o detalhe/edição num bottom sheet, com a troca rápida de
categoria lá dentro. Arrastar pro lado pra excluir, com desfazer.

### U7 ✅ — Filtros ocupam a primeira tela

Em Cartões são 3 linhas de filtros (cartão, categoria, tipo de compra, busca) antes do primeiro
número, e "Todas as categorias" aparece duas vezes (filtro da página e do gráfico). No Dashboard é
parecido.
**Sugestão**: no celular, um botão "Filtros (2)" que abre um sheet, e os filtros ativos como chips
com "×".
**Dono (21/12/2026)**: não quis o sheet; pediu que os filtros aceitem vários valores, como o de
categorias do Dashboard. ✅ Contas/cartões, categorias e subcategorias com seleção múltipla em
Dashboard, Movimentações e Cartões. Depois o dono entendeu a proposta e pediu o botão também: no
celular os filtros das três telas viraram "Filtros (N)" + sheet (`FiltersBar`); no computador seguem
em linha.

### U8 ✅ — Páginas longas e gráficos que não dizem nada

Donut de 100% com um item só (~370 px de altura cada) em Dívidas, Contas em Atraso e Parcelamento;
donut enorme de Metas pra uma meta só; o relatório "Todo o período" tem 13.269 px de altura.
**Sugestão**: com uma fatia só, mostrar só o número; donuts menores no celular (ou lado a lado, ou
carrossel); seções recolhíveis.
**Feito (21/12/2026)**: donut com uma fatia só vira só o valor (Contas, gastos por cartão, Dívidas/Contas em Atraso/Parcelamento). O donut de Metas continua, porque ali o anel mostra o progresso. Seções recolhíveis e donuts menores ficaram de fora.

### U9 ✅ — Texto pequeno e contraste baixo

Rótulos de 10–11 px em vários cards; valores dos gráficos chegam a 8,2 px (piso responsivo do
`monthly-chart`) e 9,9 px nos relatórios. No Dashboard, 42 de 131 textos medidos ficaram abaixo de
4,5:1 (WCAG AA), ex.: "Todas as categorias" 2,78:1, rótulos de 10 px 3,71:1. Na rua, no sol, é onde
mais pesa.
**Sugestão**: texto com no mínimo 12 px (11 px só em eixo de gráfico); escurecer o cinza secundário
até ≥ 4,5:1 nos dois temas.

### U10 ✅ — Informação escondida em ícone e tooltip

O ⚠ de inconsistência em Contas só explica no `title`, que não existe no toque; "(R$ 2.760,10)" ao
lado do limite não diz que é o disponível; vários ícones sem texto.
**Sugestão**: texto curto visível ("Disponível R$ 2.760,10"; "⚠ abaixo do limite"), com toque
abrindo a explicação.

### U11 ✅ — "Sair" no cabeçalho, sem confirmação

Um toque errado desloga (e no app instalado logar de novo é chato).
**Sugestão**: levar pra Configurações, com confirmação, e usar o espaço do cabeçalho pra algo útil
(busca, "ocultar valores").

### U12 ✅ — Menu "Mais" com 8 itens soltos

Receita Programada, Metas, Dívidas Pessoais, Contas em Atraso, Parcelamento Programado, Orçamentos,
Relatórios, Configurações. Três são o mesmo assunto (dívidas).
**Sugestão**: agrupar (Planejamento: Orçamentos, Metas, Receita Programada · Dívidas: uma tela com
abas Pessoais / Em atraso / Parcelamentos · Relatórios · Configurações). Avaliar se Orçamentos não
merece a vaga de Contas na barra de baixo.
✅ **Feito de outro jeito (21/12/2026)**: o dono achou que agrupar só põe clique a mais. Em vez
disso, Configurações → "Menu" deixa cada usuário ordenar as telas (↑/↓); as 4 primeiras vão pra
barra de baixo, o resto pro "Mais" na mesma ordem, e o menu lateral do computador segue igual.
Guardado na conta (`profiles.preferences.navOrder`, migration 0047). Configurações fica sempre por
último.

### U13 ✅ — Parcela aparece com a data da compra

No Explorador do Dashboard de dezembro, a parcela de uma compra de agosto aparece como "01/08/2026",
parecendo um lançamento perdido de outro mês.
**Sugestão**: mostrar a data de vencimento da fatura (os relatórios já fazem isso, `installmentDate:
"due"`) ou "fatura dez · compra 01/08".
**Feito (21/12/2026)**: a data fica como está, com o selo "cartão · parcela N/total" dizendo que é
parcela. Um prefixo "compra" chegou a ser colocado e saiu no mesmo dia a pedido do dono. Nos
relatórios a data é o vencimento, com "venc.".

### U14 ✅ — Relatório sem paginação

"Todo o período" carrega todas as linhas do Explorador de uma vez.
**Sugestão**: "Carregar mais" de 30 em 30, ou agrupar por mês com cabeçalho fixo.
**Feito (21/12/2026)**: "Carregar mais" de 30 em 30 no Explorador — vale pra relatórios, Dashboard e Movimentações (o dono pediu nos três).

### U15 ✅ — Teclado dos campos de valor

47 ocorrências de `type="number"` no código e nenhuma de `inputMode` ou `enterKeyHint`. No Chrome
emulado, "12,50" virou 12.50 certinho, mas no Android o teclado numérico às vezes vem sem vírgula e
no iPhone depende do idioma; precisa testar no aparelho.
**Sugestão**: `type="text" inputMode="decimal"` + `parseCurrencyInput` (já existe,
`src/lib/utils/currency.ts:21`), de preferência com máscara de moeda (digita "1250" → "12,50").

### U16 ✅ — Seletor de mês

O campo de mês tem fonte de 13 px (no iPhone, campo abaixo de 16 px dá zoom na página ao tocar) e as
setas ‹ › têm 28×28.
**Sugestão**: 16 px no celular, setas com 44×44, e deslizar pro lado pra trocar de mês.
**Feito (21/12/2026)**: campo de mês com 16 px no celular, setas maiores e deslizar pro lado em qualquer parte da tela troca o mês.

### U17 ✅ — Nada é lembrado

A conta vem vazia e a categoria também, toda vez.
**Sugestão**: lembrar a última conta/cartão e a última categoria por tipo; permitir uma conta padrão.

### U18 ✅ — Listas renderizadas duas vezes

Movimentações de agosto: 1.096 nós de DOM pra 12 linhas, 25 comboboxes (11 escondidos), 24 botões de
excluir (12 escondidos). A versão desktop e a mobile vão juntas no HTML e uma fica escondida. Pesa
em celular simples.
**Sugestão**: um layout só, que se adapta por CSS.
**Feito (21/12/2026)**: uma lista só, em grid responsivo (cartão no celular, colunas de tabela a partir de `sm:`). Agosto: 605 nós e 11 comboboxes, antes 1.096 e 25.

### U19 ✅ — Parcelamento atrasado parece pequeno no Dashboard

"Loja Magazine" está "Atrasado 5 meses" em Parcelamento Programado, mas "Despesas de dezembro"
mostra só R$ 100 (a parcela do mês). Pela regra é isso mesmo (o item vale `monthlyAmount`), mas a
pessoa perde a noção do tamanho do atraso.
**Sugestão**: na linha, "5 parcelas atrasadas · R$ 500 em aberto", sem mudar o total do donut.

### U20 ❌ — "Isento este mês" antes do pagamento

O diálogo "Pagar" de despesa programada abre com o switch "Isento este mês" como primeiro campo. O
caso comum (pagar) fica atrás do raro.
**Sugestão**: mover o switch pro fim do formulário, ou virar um link "Este mês foi isento?".
**Decisão do dono (21/12/2026)**: fica como está, no topo — quando a despesa é isenta o resto do
formulário não importa, então essa resposta vem antes. Encerrado sem mudança.

### U21 ✅ — "Em atraso" e "Saldo a favor" juntos sem explicação

O Cartão Teste Evolução mostra "Em atraso R$ 100" e "Saldo a favor R$ 800" ao mesmo tempo. Está
certo pela regra (o crédito está na fatura de janeiro), mas em Contas falta a frase que Cartões tem
("abate as próximas faturas").
**Sugestão**: repetir a explicação em Contas e, quando os dois aparecem juntos, dizer onde o crédito
entra ("R$ 800 de crédito na fatura de jan").

### U22 ✅ — Categorias do sistema misturadas em Configurações

Juros, Ajuste, Estorno, Rendimentos etc. aparecem na mesma lista das categorias da pessoa, só que
sem poder editar.
**Sugestão**: separar num bloco "Categorias do sistema", recolhido no fim, com uma linha explicando
pra que servem.

## Novas funcionalidades

### F1 ❌ — Botão "+" de lançamento rápido (prioridade)

Botão flutuante em toda tela, acima da barra de baixo. Abre direto no valor, com o teclado numérico
aberto; depois "Como pagou" em chips (Carteira, conta, cartões; escolher cartão vira compra 1x, com
opção de parcelar) e as categorias mais usadas em chips; data = hoje, descrição opcional. Meta: o
gasto comum em até 4 toques. Usa o que já existe (`createTransaction` / `createCardPurchase`).
❌ **Descartado pelo dono (21/12/2026)**: na prática o "+" só economiza um toque e é mais uma coisa
fixa na tela. O canto do botão flutuante fica reservado pra um futuro assistente de IA que conversa
sobre os dados do próprio usuário (ideia do dono, inspirada em apps de banco).
A parte útil ficou: "Compra no cartão" entrou no "Nova movimentação" de Movimentações, então uma
compra no cartão não precisa mais de uma ida até Cartões.

### F2 ❌ — Lembrar e sugerir

Última conta e categoria pré-selecionadas; sugerir a categoria pela descrição, com base no histórico
da própria pessoa ("ifood" → Alimentação/Delivery).
**Decisão do dono (21/12/2026)**: a parte "lembrar" já foi feita no U17. Sugerir categoria pela descrição não vale a pena: ele quase nunca preenche descrição (a subcategoria já diz o que é — "Combustível", "Delivery"), e a descrição é o último campo do formulário. Não fazer.

### F3 — Atalhos do app instalado

`shortcuts` no `src/app/manifest.ts`: "Novo gasto", "Pagar fatura", "Ver mês". Toque longo no ícone
abre direto. Custo quase zero.

### F4 ✅ — Ocultar valores

Olhinho no cabeçalho que troca os valores por "R$ •••", pra abrir o app no ônibus ou no trabalho.
Padrão nos apps de banco.
**Feito (21/12/2026)**: olho no cabeçalho cobre os valores com uma tarja (CSS Custom Highlight API, sem mexer no texto da página); números dos gráficos somem. Preferência por aparelho.

### F5 — Lembretes de vencimento

Push "Aluguel vence amanhã · R$ 1.200" para fatura, despesas programadas e parcelamentos. Funciona
no PWA instalado no Android e no iPhone (iOS 16.4+). Precisa de envio agendado no servidor (cron do
Supabase + Edge Function).
**Pendente — o dono quer fazer.** Depende antes de resolver o e-mail de "Esqueci minha senha" no Supabase (modelo do link de recuperação, ver B3).

### F6 — Busca global

Achar "aquela compra da Amazon" por descrição ou valor em todos os meses; hoje a busca é por mês e
por tela.

### F7 — Repetir lançamento

"Repetir" num lançamento (mercado, combustível) abre o formulário já preenchido, com a data de hoje.

### F8 — Foto do comprovante

Anexar a foto da nota pela câmera (`<input capture>`), guardada no Supabase Storage.

### F9 — Desfazer

Excluir sem diálogo de confirmação e mostrar "Excluído · Desfazer" por alguns segundos. Menos toques
e menos medo de errar.

### F10 — Offline mínimo e puxar pra atualizar

A página "Sem conexão" (B2) e, no app instalado (que não tem botão de recarregar), puxar a tela pra
atualizar. Mais pra frente: fila de lançamentos feitos sem internet.

### F11 — Exportar CSV

Do mês ou de um relatório: pra imposto de renda, dividir conta, backup.

### F12 — Resumo do mês comparado

No topo do Dashboard: "Você gastou 18% a mais que em novembro · Alimentação +R$ 320". Responde
direto às perguntas que o app quer responder (AI_CONTEXT → "Design Goal").

### F13 — Minha conta em Configurações

Editar nome/telefone (o service já tem `updateProfile`), trocar senha, escolher tema
(claro/escuro/automático), sair e excluir a conta com todos os dados (direito de eliminação da LGPD).

### F14 — Dividir conta com amigos

Lançar o total e marcar quanto cada um deve: cria automaticamente uma dívida "a receber" em Dívidas
Pessoais pra cada pessoa. Combina com o público do app.

## O que está bom (manter)

- Campos com 16 px no celular (sem zoom no iPhone) e teclado bem tratado
  (`interactiveWidget: "resizes-content"` + rolagem até o campo focado).
- Bons padrões: data de hoje, cartão pré-selecionado, prévia "3x de R$ 100,00 (1ª parcela R$
  100,00)", competência calculada sozinha.
- "Pagar" no Dashboard já abre com conta, valor e data preenchidos.
- Barra de navegação inferior com o essencial; temas claro e escuro legíveis.
- PWA instalável com banner de instalação; ajuda "?" em cada tela.
- Fora o B4, nenhuma página estoura na horizontal; valores sempre em R$ no formato brasileiro (fora
  o eixo dos gráficos, B8).

## Ordem sugerida

1. **Rápidos e de alto impacto**: B1, B4, B5, B9, B10, B11, B12, U1 (tamanhos), U20, F3.
2. **Fluxo do dia a dia**: F1 + F2 + U17, U3 (bottom sheet), U5 + F9 (toast e desfazer).
3. **Robustez**: B2, B3 + F13, B6, B7, B8.
4. **Leitura das telas**: U6, U7, U9, U13, U14, U18, U8, U22.
5. **Depois**: F4, F5, F6, F7, F11, F12, F14, F8.

Antes de fechar a etapa 2, vale uma passada num iPhone de verdade (zoom, teclado, PWA instalado): é o
que a emulação não cobre.
