# BMLar Beta: operação (18/12/2026). Contrato para quem desenvolve

Fonte de verdade funcional: `C:\Users\gdial\Downloads\Grupo BMG 4 empresas especificacao Olyvia 2026-12-16.md` (v1.6), secções 7 a 11.
Fonte de verdade dos dados: `src/lib/bms/tiposOperacao.ts` (colunas = campos das interfaces, com os mesmos nomes).

## 1. Contexto

- Grupo de teste **BMLar Beta** na base `testarh`: BMG Services Beta (mãe, `tipo_negocio = gestao_fm`) e três subempresas
  (BMClean `limpeza`, BM24 `manutencao`, BMConcierge `concierge`). Hierarquia em `anew_hierarchy` (mãe `PARENT_OF` cada filha).
- Já existe (não refazer): `bmg_beta_clientes`, `bmg_beta_edificios` (com `latitude`, `longitude`), `bmg_beta_ativos`
  (com `pos_x`, `pos_y`, `pos_z`, `piso`, `espaco_id`, `empresa_responsavel_id`, `estado`), `bmg_beta_negocios`.
  Migrações `20270166100000` e `20270166200000`. Funções `bmg_beta_membro(org)` e `bmg_beta_pode_editar(org)`.
- Ecrãs já feitos: `src/components/bms/` (Pipeline, Clientes, FichaEdificio, Tecnicos), `src/hooks/bms/useBms.ts`,
  peças em `src/components/bms/pecas.tsx`, página `src/pages/bms/`.
- **O trabalho do Rafael** está em `src/components/bmg/` e `src/hooks/bmg/` (tabelas `bmg_*` sem `beta`). Serve de **referência
  visual e de padrões**. **Não se altera nem se importa** (ele muda-o todos os dias). Copia-se a ideia, só com o crítico.

## 2. Tabelas novas (migração `20270168000000_bmg_beta_operacao.sql`)

| Tabela | Interface | Notas |
|---|---|---|
| `bmg_beta_contratos` | `Contrato` | do cliente; `organization_id` = a mãe |
| `bmg_beta_rotinas` | `Rotina` | do contrato; geram tarefas |
| `bmg_beta_pedidos` | `Pedido` | funil da secção 9.3; passagens validadas por gatilho |
| `bmg_beta_tarefas` | `Tarefa` | estados da secção 10.2; única por `(rotina_id, inicio_previsto)` |
| `bmg_beta_levantamentos` | `Levantamento` | vídeo, fotos e o modelo 3D (.glb) de um edifício |

Todas com `id uuid`, `organization_id`, `created_at`, `updated_at`, `created_by`, `deleted_at` (apagar = `deleted_at`).

**Pré-visualização do portal (migração `20270168100000_bmg_beta_pedidos_pre_visualizacao.sql`).** O portal do cliente ainda não
tem contas de cliente: abre-o a equipa («Ver como o cliente»). Para não se confundir com uma ação do cliente:
`pre_visualizacao` marca o pedido criado pela equipa no portal (só com `origem = 'portal'`, não muda depois de criado) e
`resposta_pre_visualizacao` marca a proposta aceite ou recusada no portal pela equipa. `respondido_por` e `respondido_em` são
postos pelo gatilho `bmg_beta_pedidos_resposta` na passagem «Proposta enviada» → «Aceite» ou «Recusado»; o ecrã não os escreve.
Bucket privado `bmg-beta` (ver `BUCKET_BETA` e os caminhos em `tiposOperacao.ts`).

**Modo «Construir» do 3D (migração `20270168200000_bmg_beta_plantas.sql`).** Pedido do Rúben a 18/12 (especificação v1.7,
secção 20): no 3D do edifício, quem edita pode fazer o edifício à mão (salas, paredes, portas, janelas, objetos de um catálogo
de modelos genéricos, andares e caves). Guarda-se em `bmg_beta_plantas`, uma linha por edifício: `dados` é o JSON
`{ v: 1, pisos: [{ nivel, salas, paredes, aberturas, objetos }] }` (medidas em metros, na mesma origem de `pos_x` e `pos_z` dos
ativos; pode haver coordenadas negativas) e `versao` sobe 1 a cada gravação (gatilho `bmg_beta_plantas_versao`); o ecrã grava com
a versão que leu, para duas pessoas não se apagarem uma à outra. Uma sala pode ficar ligada a um ativo «espaço» (`ativoId`): no 3D,
tocar nessa sala escolhe o ativo. Num piso construído, os espaços sem sala não se desenham e os equipamentos ficam gravados onde
se veem (`pos_x`, `pos_z`). Com o modelo `.glb` do levantamento à vista, manda o modelo. RLS igual à dos levantamentos: a mãe lê e
escreve, a subempresa só lê a dos edifícios que vê. Código: `src/components/bms/tresd/` (`regrasConstrucao.ts`, `Construtor.tsx`,
`CenaConstruir.tsx`, `pecas3d.tsx`) e `src/hooks/bms/usePlantaBms.ts`.

### Quem lê e quem escreve (RLS)
- **Mãe** (`bmg_beta_membro(organization_id)`): lê tudo. Escreve com `bmg_beta_pode_editar(organization_id)`.
- **Subempresa:** lê as **tarefas** e as **rotinas** em que `empresa_responsavel_id` é ela; lê os levantamentos dos edifícios onde
  tem ativos. **Não lê** contratos nem pedidos (preços e venda são da mãe). **Não escreve** nada diretamente.
- **Técnico:** check-in e check-out só pelas RPC (abaixo).

## 3. RPC (todas `SECURITY DEFINER`, `search_path = ''`, erros `BMS1xx: mensagem em português`)

| RPC | Faz |
|---|---|
| `bmg_beta_tecnicos(p_org uuid) → setof json` (campos de `TecnicoBeta`) | Mãe: técnicos das filhas. Filha: os seus. Técnico = pessoa ativa com cargo `tecnico_obra`. `custo_hora` por `fn_rh_custo_hora_pessoa`. |
| `bmg_beta_gerar_tarefas(p_org uuid, p_ate date default current_date + 28) → integer` | Cria as tarefas em falta das rotinas ativas de contratos ativos, de hoje até `p_ate`. Idempotente. |
| `bmg_beta_rotina_refazer(p_rotina uuid) → integer` | Apaga as tarefas **futuras** dessa rotina ainda `por_atribuir` ou `atribuida` e gera de novo (mudar a frequência muda as futuras, não as passadas). |
| `bmg_beta_atribuir_tarefa(p_tarefa uuid, p_pessoa uuid) → void` | Só a mãe. `p_pessoa` nulo tira o técnico. Recusa técnico com ausência aprovada ou outra tarefa nessa hora (`BMS103`). Põe `empresa_responsavel_id` = empresa da pessoa. |
| `bmg_beta_tarefa_checkin(p_tarefa uuid, p_lat numeric, p_lng numeric) → integer` (distância em m) | Quem chama é o técnico da tarefa (conta ligada em `pessoas_contas`) ou a mãe com edição. Sem coordenadas: `BMS107`. A mais de 50 m da morada: `BMS101`. Edifício sem coordenadas: aceita e guarda distância nula. Estado passa a `em_curso`. |
| `bmg_beta_tarefa_checkout(p_tarefa uuid, p_notas text, p_fotos text[]) → void` | Exige notas e pelo menos uma foto (`BMS102`). Estado passa a `concluida`. |
| `bmg_beta_tarefa_cancelar(p_tarefa uuid, p_motivo text) → void` | Só a mãe; motivo obrigatório. |
| `bmg_beta_pedido_criar_tarefa(p_pedido uuid, p_inicio timestamptz, p_duracao_min integer) → uuid` | Só a mãe; pedido em `incluido` ou `aceite`. Cria a tarefa (origem `avaria` se o pedido é avaria, senão `pedido`) e passa o pedido a `tarefa_criada`. |

Códigos: `BMS101` longe do edifício · `BMS102` faltam fotos ou notas · `BMS103` técnico ocupado ou ausente · `BMS104` sem permissão ·
`BMS105` estado da tarefa não permite · `BMS106` passagem de estado do pedido inválida · `BMS107` falta a localização.
O frontend mostra a mensagem com `mensagemErro(e)` de `useBms.ts` (tira o prefixo `BMSnnn: `).

## 4. Regras para quem desenvolve (valem para todos os agentes)

1. **Cada um só escreve nas suas pastas** (ditas na sua tarefa). Não mexer em `src/App.tsx`, `menuConfig.ts`, `src/pages/bms/`,
   `src/components/bms/*.tsx` da raiz, `useBms.ts`, `tipos.ts`, `tiposOperacao.ts`, nem em nada do Rafael (`src/components/bmg`, `src/hooks/bmg`).
   A ligação às rotas e ao menu é feita por quem coordena: no relatório final, dizer **que componentes exportou e com que props**.
2. **Nada de git** (nem commit, nem stash, nem checkout). **Nada de servidor de desenvolvimento.** Não instalar dependências.
3. Dados: `react-query` + `(supabase as any).from("bmg_beta_…")` e `.rpc(...)`, como em `src/hooks/bms/useBms.ts`
   (as tabelas novas não estão nos tipos gerados). Âmbito pela empresa ativa: `useEscopoBms()` dá `{ org, ehMae, pronto }`.
   A mãe filtra por `organization_id = org`; uma subempresa por `empresa_responsavel_id = org`.
4. Português de Portugal, sem travessões, frases curtas. Datas por extenso para a pessoa («18 de dezembro»).
5. **Estética do site da BMG** (`src/styles/tema-bmg-site.css`): cantos retos, sem sombras, linhas de 1 px, botões das peças de
   `src/components/bms/pecas.tsx` (`Cabecalho`, `BotaoPrincipal`, `BotaoSecundario`, `Chip`, `Campo`, `Dados`, `Vazio`, `Carregando`, `ErroLeitura`).
   Usar as variáveis do tema (`bg-card`, `border-border`, `text-muted-foreground`, `bg-primary`), nunca cores fixas.
6. **Telemóvel primeiro (375 px):** sem scroll horizontal da página, alvos de toque com pelo menos 44 px (`min-h-11`), textos que cabem.
   Tabelas largas viram cartões no telemóvel.
7. Acessibilidade: `aria-label` em botões só com ícone, `label` nos campos, foco visível, estados sem depender só da cor.
8. **Só o crítico:** o que a especificação pede e mais nada. Nada de stock, estimativas com SMS, pacotes, fotos 360, modo escuro próprio.
9. Verificar antes de dar por feito: `npx tsc --noEmit -p tsconfig.app.json` (sem erros nos seus ficheiros), `npx eslint <os seus ficheiros>`,
   e testes Vitest das regras puras com
   `VITE_SUPABASE_URL=https://exemplo.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=teste npx vitest run <pasta>`.
   O `tsc` do projeto inteiro demora; filtrar a saída pelos seus caminhos. Não «corrigir» erros de ficheiros de outros.
10. Relatório final curto: ficheiros criados, exports e props, o que ficou por fazer, o que não foi verificado.

## 5. O que já está pronto para usar (não reescrever)

`src/hooks/bms/useOperacao.ts`:
- `useTarefas(filtro, opcoes)`: tarefas da empresa ativa (mãe: todas; subempresa: as suas). Filtros: `edificioId`, `clienteId`,
  `tecnicoPessoaId`, `estados`, `de`, `ate`. `opcoes.refazerMs` para refazer de X em X ms.
- `useTecnicosBeta()`: os técnicos pela RPC `bmg_beta_tecnicos` (`TecnicoBeta[]`).
- `useEscreverBms(fazer, ok)`: mutação com aviso e leituras refeitas. Usar para todos os insert, update e RPC.
- `dbBms`, `lerBms`, `CHAVE_BMS`: cliente sem tipos, leitura que lança o erro, e o início de todas as chaves (`[CHAVE_BMS, org, "nome", …]`).
- Ficheiros no bucket privado: `nomeSeguro`, `carregarFicheiroBms(caminho, ficheiro)`, `enderecosAssinadosBms`, `useEnderecosAssinados`.

`src/hooks/bms/useBms.ts`: `useEscopoBms`, `useOrgAtivaBms`, `mensagemErro`, `useClientes`, `useCliente`, `useEdificios`, `useEdificio`,
`useAtivos(edificioId)`, `useNegocios`, `useSubempresas` (as três filhas com `tipoNegocio`), `useGravarAtivo`.

`src/lib/bms/tipos.ts`: `Servico`, `SERVICOS`, `Ativo`, `Edificio`, `Cliente`, `euros`, `ouNulo`, `numeroOuNulo`.
`src/lib/bms/tiposOperacao.ts`: tudo o resto, incluindo `distanciaMetros` e `RAIO_CHECKIN_M`.

Hooks próprios de cada frente ficam no ficheiro dessa frente (`src/hooks/bms/use<Frente>Bms.ts`), com chaves `[CHAVE_BMS, org, …]`.

## 6. Como ficou depois das revisões (18/12, tarde)

Duas revisões independentes ao SQL (correção e segurança) mudaram isto em relação às secções 2 e 3:

- **Posição do técnico:** não se guarda. A RPC de check-in recebe a latitude e a longitude, calcula a distância e guarda só
  `checkin_distancia_m`. Há `checkin_por` e `checkout_por` (quem fez; a mãe pode fazê-lo em nome do técnico).
- **Check-in:** só a partir de 3 horas antes da hora marcada (`BMS105`). O técnico tem de ser ainda membro da empresa responsável.
- **Tarefas:** a escrita direta não muda estado, técnico, check-in, check-out, origem nem as ligações de uma tarefa em curso ou
  concluída. Mudar a hora de uma tarefa com técnico: tirar o técnico, mudar e voltar a atribuir (`BMS103`).
- **Atribuir:** o técnico tem de ser de uma filha direta. Só uma ausência de dia inteiro bloqueia. Tirar o técnico repõe a empresa
  de origem (a da rotina, ou a filha do serviço).
- **Gerar:** `bmg_beta_gerar_tarefas(p_org, p_ate DEFAULT NULL)` (hoje em Lisboa mais 28 dias). Não cria segunda tarefa da mesma
  rotina no mesmo dia. Um contrato que deixa de estar ativo apaga as tarefas futuras ainda não começadas.
- **Subempresas:** leem os edifícios e os ativos das tarefas e rotinas que lhes estão entregues, e os levantamentos desses edifícios.
  O nome do cliente vem pela RPC `bmg_beta_clientes_nomes(p_ids uuid[])` (não leem a ficha do cliente).
- **Custo por hora** (`bmg_beta_tecnicos`): só para a mãe com edição, o administrador de sistema ou quem tem
  `hr.pessoas.retribuicao.view` na empresa da pessoa. Para os outros vem nulo.
- **Ficheiros (bucket `bmg-beta`):** por tipo de pasta. Pedidos: só a mãe. Levantamento: a mãe escreve, as filhas leem os dos
  edifícios que veem. Tarefas: escreve o técnico da tarefa, só com ela em curso (ou a mãe com edição); lê a mãe e a empresa
  responsável. Não se substitui nem se apaga.
- Códigos novos: `BMS003` edifício de outro cliente, `BMS004` ativo de outro edifício, `BMS005` negócio de outro cliente.

## 7. O 3D do edifício como jogo (18/12, noite). Especificação v1.7, secção 20

O Rúben experimentou o modo «Construir» e pediu uma experiência de jogo: rodar antes de pousar, muitos mais modelos, gráficos
bonitos, pisos ligados por escadas, o cliente a arrumar e a reportar pelo mapa, e pontuações. Ficou assim.

**Quem pode o quê (20.2).** Só a equipa da BMG Services muda a estrutura (salas, paredes, portas, janelas, escadas, pisos). O
cliente, no portal, abre «Decorar e arrumar» (`ConstruirEdificio` com `papel="cliente"`): move e roda equipamentos e mexe à
vontade na decoração. Juntar ou tirar um EQUIPAMENTO é um pedido que a BMG valida (pode haver serviços a pagar); enquanto
espera, vê-se no 3D com o marcador «À espera da BMG». Nunca há pontuação por técnico: só por subempresa.

**Tabelas e função novas (migração `20270168300000_bmg_beta_jogo.sql`).**
- `bmg_beta_avaliacoes`: 1 a 5 estrelas por tarefa concluída (chave `tarefa_id`), opcional e sem popups. A empresa e o
  edifício vêm da tarefa (gatilho). `BMS040` só tarefas concluídas, `BMS041` não muda de tarefa.
- `bmg_beta_alteracoes_ativos`: pedido de `juntar` (com `dados` = `{ nome, forma, modelo, nivel, x, z, rot }`; nome até 120 letras, piso inteiro de -5 a 60, posição até 300 m, forma conhecida) ou `apagar`
  (com `ativo_id`). Estado `pendente` → `aceite` ou `recusada` (recusar pede motivo). Um só pedido pendente de «apagar» por
  equipamento. `BMS050` a `BMS057`.
- `bmg_beta_alteracao_ativo_decidir(p_id, p_aceitar, p_motivo, p_categoria, p_subcategoria)`: a ÚNICA maneira de decidir. `SECURITY INVOKER`
  (não dá permissões novas). Ao aceitar, o equipamento entra ou sai na mesma transação. Devolve o id do equipamento.
- RLS das duas tabelas: só a mãe lê e escreve. Nenhuma subempresa as lê (para nunca se chegar às estrelas por técnico).
- `pre_visualizacao` é sempre `true` (o gatilho força): ainda não há contas de cliente. A migração que as criar alivia isto.
- A rotação dos ativos e as escadas e elevadores vão dentro do JSON da planta (`bmg_beta_plantas.dados`): `rotacoes`
  (`{ [ativoId]: 0 | 90 | 180 | 270 }`), `pisos[].ligacoes` (`{ id, tipo: "escada" | "elevador", x, z, rot }`) e
  `salas[].tinta`. Plantas antigas leem-se sem estes campos.

**Saúde do edifício (20.5).** Calcula-se no browser, nada se guarda (`jogo/regrasSaude.ts`, puro e testado; cerca de 40 ms
para 100 equipamentos). Saúde = 60 % «em dia» + 25 % problemas + 15 % inventário. Cada equipamento tem uma barra «Em dia»
(verde, amarelo, vermelho, cinza sem rotina). «Em dia» é a média, pesada pela criticidade, de um CRÉDITO por barra (verde
100, amarelo 80, atrasado 0), e não o valor cru da barra: um amarelo ainda está dentro do prazo. Isto é uma escolha de
implementação à espera de validação do Rúben. Estrelas (1 a 5), sete conquistas, sugestões «+X pontos», histórico de 182
dias, liga dos edifícios (os piores em cima) e pontuação por subempresa (tarefas a horas e estrelas dos últimos 30 dias).
Hooks em `useSaudeBms.ts`: `useSaudeDoEdificio`, `useSaudeDosEdificios`, `useLigaDaSaude`, `useAvaliacoes`,
`useAvaliarTarefa`, `useServicosConcluidos`. Uma leitura cortada (mais de 20 000 linhas) aparece como «Dados parciais» e não
festeja conquistas; uma conta que falha é um erro à vista. Uma subempresa não lê os pedidos: os problemas contam só pelo
estado dos equipamentos e o painel diz isso.

**Modelos (20.1).** Um só catálogo (`tresd/catalogo.ts`): 241 modelos, 240 visíveis, em 8 categorias, com pesquisa por
palavras (`procurarModelos`). Três origens, todas com reserva de peças simples enquanto o ficheiro carrega ou se falhar:
- peças desenhadas por nós (`pecas`), sem ficheiros;
- 107 ficheiros do Kenney Furniture Kit (CC0, `public/bmg-modelos/kenney/` com o `License.txt`), a escala 2;
- 20 equipamentos técnicos gerados com IA (Rodin, pela conta Higgsfield do Rúben; `public/bmg-modelos/ia/` com `LEIA-ME.txt`)
  e as miniaturas deles em `public/bmg-modelos/miniaturas/`.
`scripts/bmg-modelos.mjs` mede os ficheiros e escreve `modelosGlb.gerado.ts` (correr quando se junta ou muda um ficheiro).
Os ids dos modelos ficam gravados nas plantas: NUNCA se muda nem se apaga um id; esconde-se com `oculto`. Os ficheiros
carregam sem Draco nem CDN e as texturas embutidas não precisam de mexer na CSP. Cada equipamento desenha-se pelo modelo que
a ficha pede (`tresd/modeloDoAtivo.ts`: um chiller, um gerador, uma câmara) e, sem regra que sirva, pela forma.

«Novo equipamento» no editor deixa escolher os equipamentos técnicos do catálogo (39 tipos: os 40 técnicos menos o posto de atendimento, que é um posto e não um equipamento). O tipo escolhido fica na ficha:
a `subcategoria` é o nome do modelo («Chiller») e a `categoria` vem de `categoriaDoModelo` («AVAC», «Eletricidade», «Segurança
contra incêndio»...). É pela subcategoria que o 3D volta a desenhar o mesmo modelo, diga o nome o que disser. `three-stdlib`
(o carregador de GLB) vem com o drei e não está no `package.json`: se o drei mudar de versão, confirmar que continua lá.

**Onde está o quê.**
- `tresd/regrasConstrucao.ts` (puro): escadas e elevadores, buracos na laje, encostar à parede, cabe ou não cabe, tintas,
  alturas das paredes, rotação dos ativos. `tresd/regrasConstrutor.ts`: o que cada papel pode mexer.
- `tresd/pecas3d.tsx`, `Ambiente.tsx`, `Marcador.tsx`, `construir3d.ts`, `geometrias.ts`, `texturas.ts`, `ModeloGlb.tsx`,
  `Miniatura.tsx`: o desenho. As cenas continuam com `frameloop="demand"`; os marcadores só mexem uns segundos depois de um gesto.
- `tresd/Construtor.tsx` e `CenaConstruir.tsx`: o editor. `tresd/visorEdificio.tsx` (apresentação) e `Edificio3D.tsx`
  (ligação aos dados): o visor, com `Edificio3D` para a equipa e `Vista3DEdificio` para o portal.
- `jogo/`: saúde, liga, estrelas, pedidos de equipamentos, sons (`som.ts`, WebAudio, sem ficheiros) e a festa (`Festa.tsx`).
- Bancadas locais sem base (não vão para o repositório): `dev-construir.html`, `dev-visor.html`, `dev-modelos.html`.
