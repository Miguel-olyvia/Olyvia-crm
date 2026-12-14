# Design da Olyvia: regras para os ecrãs

Estas regras valem para todos os ecrãs novos e para qualquer mudança aos que já existem.
A direção geral: menos ruído, acessível, fluido e bonito.

## 1. Cartões, não contornos (14 de dezembro de 2026)

Pedido do Rúben: «não usar mais nunca outlines nas secções, metemos cards com um pouco de sombra para facilitar a leitura».

- **As secções e os cartões não têm contorno.** Nada de `border` à volta de uma secção.
  Usa-se a classe `cartao`: fundo branco e uma sombra leve em duas camadas (`--sombra-cartao`).
  Os cantos continuam na classe do ecrã (`rounded-xl`, `rounded-2xl`).
- **O fundo da página é ligeiramente cinzento** (`bg-pagina`, token `--pagina`), para o cartão se destacar.
  O `Layout` já o põe no `<main>`. Uma página com fundo próprio usa `bg-pagina`, não `bg-background`.
- **Um cartão dentro de outro não leva sombra outra vez.** A classe `cartao` dentro de outro `cartao` passa sozinha
  a fundo suave (`--cartao-dentro`) e sem sombra. Em alternativa, usa-se só espaço entre os blocos.
- **O componente `Card`** (`src/components/ui/card.tsx`) já segue a regra. Não lhe voltar a pôr `border`.
- **Escrito no ecrã ganha:** um `bg-*` ou `shadow-*` na classe do elemento sobrepõe-se ao `cartao`
  (a regra do cartão dentro de cartão usa `:where()` para isso).
- **Em modo escuro** não há sombra: o cartão é mais claro do que a página.

```tsx
// Sim
<section className="cartao space-y-3 rounded-2xl p-4">…</section>

// Não
<section className="space-y-3 rounded-2xl border border-border bg-card p-4">…</section>
```

### O que mantém o contorno

- **Campos de formulário** (`Input`, `Textarea`, `Select`, caixas de pesquisa): a borda `border-input` fica, por acessibilidade.
- **O foco visível** (`focus-visible:ring-*`) fica sempre.
- **Opções para escolher** (cartões de escolha única, com o escolhido marcado a cor): o contorno mostra o estado.
- **Separadores entre linhas de uma lista** (`divide-y`, `border-b` numa linha de tabela) podem ficar.
- **Zonas para largar ficheiros e estados vazios** com `border-dashed`.
- **Janelas, menus e popovers**: ficam como estão (são camadas por cima, não secções).

### Avisos com cor

Os avisos com cor (âmbar, verde, vermelho) mantêm o fundo de cor. No 14 de dezembro ficaram com o contorno de cor
enquanto o Rúben não decide a versão sem contorno: ver a secção 3.

## 2. Texto secundário

`--muted-foreground` ficou um pouco mais escuro (42 % de luminosidade) para passar o contraste AA
também sobre o fundo cinzento da página.

## 3. Botões secundários e chips (aprovado pelo Rúben a 14 de dezembro de 2026)

- **Botão secundário** (`variant="outline"`): fundo suave (`bg-botao-suave`), sem contorno; no hover `bg-botao-suave-hover`.
- **Chips neutros** (frases rápidas, filtros por escolher, opções): o mesmo fundo suave, sem contorno.
- **Chip escolhido**: continua com a cor (`border-primary`, `bg-primary` ou `bg-primary/10`).
- Os tokens `--botao-suave` e `--botao-suave-hover` estão em `src/index.css`, em claro e em escuro.
- Num chip novo: `rounded-full border border-transparent bg-botao-suave hover:bg-botao-suave-hover`, e a cor só no escolhido.

**Ainda por decidir**: avisos com cor (proposta: fundo de cor um pouco mais forte, sem contorno) e mosaicos clicáveis com contorno (os números das Operações, o funil dos Negócios). Mostrar o antes e o depois ao Rúben antes de mudar.

## 4. Como aplicar a ecrãs antigos

O codemod usado no 14 de dezembro troca `border` + contorno neutro + `bg-card` por `cartao` nas secções,
e deixa de fora campos, botões, opções com estado e avisos com cor. Está em
`scripts/design/cartoes-codemod.mjs`. É idempotente:

```bash
node scripts/design/cartoes-codemod.mjs . src/caminho/do/ecra
```

Para os chips há outro codemod, também idempotente. Com `--seco` só mostra o que mudaria:

```bash
node scripts/design/chips-codemod.mjs --seco . src/caminho/do/ecra
```

Depois de correr, ver sempre o ecrã no browser, em desktop e a 375 px.

Atenção a três coisas depois do codemod:

- Uma cor de estado num ternário (`ativo ? "border-primary" : ""`) precisa de `border` junto, senão o contorno desaparece.
- Uma caixa que faz de campo (um `textarea` sem contorno lá dentro) não é um cartão: fica com `border border-input` e anel ao focar.
- Os testes que procuram `.border` passam a procurar `.cartao`.

Folhas de CSS próprias também seguem a regra:

- `src/emylia/prototipo.css` e `src/emylia/blocosPagina.css` usam `var(--sombra-cartao)`.
- O Controlo de Gestão: `maquete/maquete.css` é gerada do template congelado e não se edita à mão.
  A regra está em `maquete/cartoes.css`, carregada depois dela.

## 5. Antes de dar por feito

- Ver no browser em desktop e a 375 px.
- No telemóvel: nada sai do ecrã, sem scroll horizontal, áreas de toque com 44 px, menus e janelas abrem e fecham bem.
- O contraste do texto continua AA.
