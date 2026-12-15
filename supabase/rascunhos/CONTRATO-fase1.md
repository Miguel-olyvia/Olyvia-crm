# Contrato da Fase 1 BMG (edifícios, espaços, equipamentos, inspeções, ocorrências, material)

Estado: **aplicado na base RH a 15/12/2026** (migrações `20270160100000`, `…110000`, `…120000`, `…130000`, com a demonstração `DADOS-demo-fase1.sql`). Nunca na principal. Os nomes, parâmetros, chaves do JSON e códigos de erro deste ficheiro são o contrato. Se mudarem, muda primeiro este ficheiro e só depois o SQL.

## 0. Regras gerais

- **Todas as escritas passam por RPC** (`supabase.rpc(nome, params)`). As tabelas `bmg_*` só têm política de SELECT. O frontend usa **só as RPC** e não faz `select` direto às tabelas: algumas colunas de custo nem têm permissão de leitura.
- Todas as RPC são `SECURITY DEFINER` e só estão disponíveis para `authenticated`. Exigem sessão.
- Nomes dos parâmetros: exatamente como abaixo (`p_…`). Datas em `YYYY-MM-DD`; instantes em ISO 8601 (`timestamptz`); números em JSON numérico.
- **Módulo:** quem escreve tem de o fazer numa empresa com o módulo `bmg_edificios` ativo (`org_modulo_ativo`). A Mudelar não tem esse módulo, por isso recebe sempre BMG003 (ou BMG002).
- **Criar, executar, editar** (regra do utilizador: só o Responsável cria; o técnico executa):
  - `bmg.ocorrencias.criar`: abrir ocorrências. Têm-na o Responsável BM24/BMClean, o Gestor FM, a Direção e o Concierge (o porteiro comunica avarias ao FM). Os técnicos **não**.
  - `bmg.ocorrencias.executar`: mudar o estado **no sentido do fluxo** (aberta → em curso → resolvida), registar material e notas, nas ocorrências da própria empresa. Têm-na os técnicos (e todos os que têm editar).
  - `bmg.ocorrencias.editar`: tudo o que executar faz, mais alterar os campos (título, descrição, tipo, prioridade, espaço, equipamento, responsável, SLA, fora de contrato, extra), **recuar/reabrir** o estado e preparar estimativas.
- **Paginação:** `p_limite` vai de 1 a 200 (os valores acima de 200 passam a 200) e `p_offset` é ≥ 0. As listas devolvem `{ "total", "limite", "offset", "itens": [...] }`.
- **Atualização parcial:** nas `bmg_guardar_*`, sem `id` cria um registo novo. Com `id`, altera **só as chaves presentes** em `p_dados`. Uma chave presente com `null` limpa o campo (quando o campo o permite).

### Valores fechados (CHECK na base)

| Campo | Valores (gravados) | Rótulo no ecrã |
|---|---|---|
| `edificio.nivel` | `Standard`, `Premium`, `Luxury` | igual |
| `edificio.modelo` | `corporate`, `residencial`, `null` | |
| `edificio.estado` | `ativo`, `em_arranque`, `terminado` | Ativo, Em arranque, Terminado |
| `edificio.estilo` | `azulejo`, `pombalino`, `moderno`, `vidro` | ESTILOS do protótipo |
| `edificio.cobertura` | `plana`, `telhado`, `mansarda` | COBERTURAS do protótipo |
| `empresa.papel` | `gestor` (a dona, a BMGest), `manutencao` (BM24), `limpeza` (BMClean) | Gestão, Manutenção, Limpeza |
| `servicos[]` (derivado) | `limpeza`, `manutencao`, `concierge` | BMClean, BM24, Concierge |
| `espaco.tipo` | `cave`, `rc`, `piso`, `cobertura`, `maquinas`, `elevador`, `outro` | Cave, Rés-do-chão, Piso, Cobertura, Casa das máquinas, Caixa do elevador, Outro |
| `equipamento.tipo` | `elevador`, `bomba_agua`, `portao_garagem`, `quadro_eletrico`, `avac`, `extintores`, `grupo_gerador`, `videoporteiro`, `outro` | TIPOS_EQ do protótipo |
| `equipamento.estado` | `operacional`, `revisao_agendada`, `avariado`, `fora_servico` | Operacional, Revisão agendada, Avariado, Fora de serviço |
| `inspecao.tipo` | texto livre (1–120); sugestões = TIPOS_INSP do protótipo | |
| `ocorrencia.tipo` | `preventiva`, `corretiva`, `pedido` | Preventiva, Corretiva, Pedido |
| `ocorrencia.prioridade` | `alta`, `media`, `baixa` | Alta, Média, Baixa |
| `ocorrencia.estado` | `aberta`, `em_curso`, `resolvida` | Aberta, Em curso, Resolvida |
| `ocorrencia.origem` | `equipa`, `concierge`, `portal`, `telefone` | Equipa, Concierge, Portal, Telefone |
| `estimativa.estado` | `rascunho`, `enviada`, `aprovada`, `recusada`, `substituida` | Rascunho, Enviada ao cliente, Aprovada, Recusada, Substituída |
| `armazem.tipo` (derivado) | `arrecadacao`, `carrinha`, `armazem` | |

- O dono do edifício é **sempre** a BMGest (`org_perfil.tipo_negocio = 'gestao_fm'`). A dona fica com uma linha `papel='gestor'` em `empresas`, criada automaticamente.
- O Concierge é um serviço da BMGest: é o booleano `concierge` do edifício e não é uma empresa ligada.
- `nome_curto` da empresa = o nome até à primeira vírgula: «BMGest», «BM24», «BMClean».

### Erros

A mensagem tem sempre a forma `BMGnnn: texto em pt-PT`. O frontend mostra o texto depois de `": "` e pode decidir pelo prefixo. O código vem também no `code` (SQLSTATE) do erro do PostgREST.

| Código | SQLSTATE | Quando | Texto (exemplo) |
|---|---|---|---|
| BMG001 | 28000 | sem sessão | `BMG001: Sessão sem utilizador.` |
| BMG002 | 42501 | sem permissão | `BMG002: Sem permissão para <ação> nesta empresa.` |
| BMG003 | 42501 | módulo desligado na empresa | `BMG003: O módulo Edifícios não está ativo nesta empresa.` |
| BMG004 | P0002 | registo inexistente ou invisível | `BMG004: Edifício não encontrado.` (ou Espaço / Equipamento / Inspeção / Ocorrência / Estimativa / Armazém / Produto) |
| BMG005 | 22023 | dados inválidos | `BMG005: <campo>: <motivo>.` (ex.: `BMG005: nome é obrigatório.`, `BMG005: prioridade inválida.`). Valores que só a base recusa (CHECK) chegam como `BMG005: dados inválidos (<nome da regra>).`: o ecrã deve mostrar uma mensagem genérica. |
| BMG006 | 23514 | empresa não ligada (ou desligada) ao edifício | `BMG006: A empresa não está ligada a este edifício.` |
| BMG007 | 23514 | a dona do edifício não pode ser BM24/BMClean, ou papel não condiz com a empresa | `BMG007: O dono do edifício é sempre a BMGest.` / `BMG007: O papel não corresponde ao tipo da empresa.` |
| BMG008 | 23514 | desligar a dona | `BMG008: Não se pode desligar a empresa dona do edifício.` |
| BMG009 | 23505 | duplicado | `BMG009: Já existe um registo igual (<nome da regra>).` (edifício com o mesmo nome, espaço igual) |
| BMG010 | 23514 | **gate da corretiva** | `BMG010: Uma corretiva só passa a «Em curso» ou «Resolvida» com uma estimativa aprovada pelo cliente.` |
| BMG011 | 23514 | estimativa já decidida/substituída | `BMG011: Esta estimativa já foi decidida e não pode ser alterada.` |
| BMG012 | 23514 | aprovar estimativa não enviada | `BMG012: Só se aprova ou recusa uma estimativa enviada ao cliente.` |
| BMG013 | 23514 | estimativa numa ocorrência que não é corretiva | `BMG013: Só as corretivas têm estimativa.` |
| BMG014 | 23514 | pessoa não é da empresa da ocorrência/equipamento ou não está ativa | `BMG014: O responsável tem de ser uma pessoa ativa da empresa.` |
| BMG020 | 42501 | armazém de outra empresa | `BMG020: O armazém não pertence à empresa da ocorrência.` |
| BMG021 | 23514 | sem stock / stock livre insuficiente | `BMG021: Stock insuficiente: disponível 3 (reservado para encomendas 1).` |
| BMG022 | 23514 | decimais numa unidade contável | `BMG022: A unidade deste produto é contável: a quantidade tem de ser inteira.` |
| BMG023 | 23514 | material numa ocorrência resolvida | `BMG023: A ocorrência está resolvida: reabra-a para registar material.` |

---

## 1. Leituras

### 1.1 `bmg_ler_carteira(p_org uuid, p_limite int default 200, p_offset int default 0) → jsonb`

`p_org` é a empresa ativa. O resultado traz:
- os edifícios de que `p_org` é dona;
- os edifícios a que `p_org` está ligada com ligação ativa;
- se `p_org` for o Grupo (ascendente), os edifícios das empresas descendentes onde o utilizador também tem `bmg.edificios.ver`.

Exige `bmg.edificios.ver` em `p_org`. Sem essa permissão (Mudelar) devolve a lista vazia `{"total":0,…,"itens":[]}` e **não** dá erro. Ordem: `nome`.

```json
{ "total": 5, "limite": 200, "offset": 0,
  "itens": [ {
    "id": "uuid", "nome": "Edifício República 50", "morada": "Av. da República 50, 1050-196 Lisboa", "zona": "Avenidas Novas",
    "lat": 38.7398, "lng": -9.1455, "tipo": "Escritórios corporate", "nivel": "Premium", "modelo": "corporate", "estado": "ativo",
    "organization_id": "uuid-da-BMGest", "foto_url": null,
    "empresas": [ { "org_id": "uuid", "nome_curto": "BMGest", "papel": "gestor" },
                  { "org_id": "uuid", "nome_curto": "BM24",   "papel": "manutencao" } ],
    "servicos": ["limpeza", "manutencao", "concierge"],
    "ocorrencias_abertas": { "total": 4, "urgente": 1, "alta": 2 },
    "maquete": { "pisos": 8, "caves": 2, "fracoes_por_piso": 4, "estilo": "pombalino", "cobertura": "mansarda", "cor": "#f1d3a8",
                 "largura": 20, "profundidade": 16, "altura_piso": 3.1, "ano": 1972, "fachadas": {} }
  } ] }
```

- `ocorrencias_abertas` conta só as ocorrências que o utilizador **vê** (as da própria empresa e, com `ver_grupo_edificio`, as das outras) no estado `aberta` ou `em_curso`.
  - `alta`: as que têm prioridade alta.
  - `urgente`: as que têm prioridade alta **e** o SLA ultrapassado (`sla_limite < agora`).
- `empresas` só traz as ligações ativas.

### 1.2 `bmg_ler_edificio(p_id uuid) → jsonb`

Erro BMG004 se o edifício não existir ou não for visível.

```json
{
  "edificio": { "id", "organization_id", "dono_nome_curto", "nome", "morada", "zona", "lat", "lng", "tipo", "nivel", "modelo", "estado",
                "concierge": true, "admin_nome", "contacto_nome", "telefone", "gestor_pessoa_id", "gestor_nome", "notas", "foto_url",
                "servicos": ["limpeza","manutencao","concierge"],
                "maquete": { …como em 1.1… }, "created_at", "updated_at" },
  "empresas":     [ { "org_id", "nome_curto", "papel", "desde", "ate", "ativa": true } ],
  "espacos":      [ { "id", "nome", "tipo", "nivel", "notas" } ],
  "equipamentos": [ { "id", "organization_id", "empresa", "espaco_id", "espaco_nome", "nome", "tipo", "marca", "ultima_revisao",
                      "proxima_revisao", "estado", "tecnico_pessoa_id", "tecnico_nome", "visitas_ano", "subcontratado",
                      "custo_visita", "notas", "pode_editar": true } ],
  "inspecoes":    [ { "id", "organization_id", "empresa", "tipo", "equipamento_id", "equipamento_nome", "entidade_inspetora",
                      "ultima", "validade", "tecnico_pessoa_id", "tecnico_nome", "notas", "pode_editar": true } ],
  "ocorrencias":  [ OCORRENCIA_RESUMO … ],
  "ocorrencias_total": 12,
  "permissoes": { "editar_edificio": true, "gerir_empresas": true, "editar_espacos": true,
                  "criar_ocorrencia": true, "orgs_criar_ocorrencia": ["uuid", …],
                  "orgs_executar_ocorrencia": ["uuid", …],
                  "editar_manutencao": true, "orgs_editar_manutencao": ["uuid", …],
                  "aprovar_estimativa": true, "ver_custos": false }
}
```

- `espacos` vêm pela ordem do protótipo (`rankEsp`): máquinas, cobertura e elevador primeiro; depois por nível, de cima para baixo.
- `custo_visita` só vem preenchido com `bmg.custos.ver` na empresa do equipamento. Sem essa permissão vem sempre `null`.
- `equipamentos` e `inspecoes` trazem só o que o utilizador vê: `bmg.manutencao.ver` na empresa da linha, ou `bmg.edificios.ver` na dona do edifício.
- `ocorrencias` traz as 200 mais relevantes: por estado (aberta, em_curso, resolvida), depois por prioridade, depois `criada_em` da mais recente para a mais antiga. Para mais, usar `bmg_ler_ocorrencias` com `edificio_id`.
- `permissoes`:
  - `orgs_criar_ocorrencia` são as empresas que o utilizador pode escolher em «Empresa responsável». São a dona e as ligadas ativas onde ele pode criar. Quem pode criar na dona pode também abrir ocorrências para as ligadas, porque o FM e o concierge despacham.
  - `orgs_executar_ocorrencia` são as empresas ligadas ao edifício onde o utilizador executa (executar ou editar). Para o botão «Nova ocorrência» usar `criar_ocorrencia`; o técnico vem com `false`.
  - `orgs_editar_manutencao` são as empresas onde pode criar ou alterar equipamentos e inspeções.

#### OCORRENCIA_RESUMO (igual em todas as leituras)

```json
{ "id", "numero": "OC-2026-0007", "edificio_id", "edificio_nome", "organization_id", "empresa": "BM24",
  "espaco_id", "espaco_nome", "equipamento_id", "equipamento_nome",
  "titulo", "descricao", "tipo", "prioridade", "estado", "origem",
  "responsavel_pessoa_id", "responsavel_nome",
  "criada_em", "resolvida_em", "sla_horas", "sla_limite",
  "fora_contrato": false, "orcamento_extra": 0,
  "estimativa": { "id", "versao", "valor", "estado", "enviada_em", "decidida_em" } | null,
  "material_n": 2,
  "pode_executar": true, "pode_editar": true, "pode_aprovar": false }
```

- `pode_executar` é `true` com `bmg.ocorrencias.executar` **ou** `bmg.ocorrencias.editar` na empresa **da ocorrência** (módulo ativo). Mostra: avançar o estado, «Registar material», «Nota».
- `pode_editar` só é `true` com `bmg.ocorrencias.editar` na empresa da ocorrência (módulo ativo). Mostra: editar campos, recuar/reabrir o estado, estimativas.
- As ocorrências de outras empresas vêm com os dois a `false`: são só de leitura, sem gravar, sem mudar o estado e sem material.
- Técnico: `pode_executar=true`, `pode_editar=false`. Responsável/FM/Direção: os dois `true`.
- `pode_aprovar` = `bmg.ocorrencias.aprovar_estimativa` na empresa da ocorrência **ou** na dona do edifício, com a ocorrência `corretiva` e a última estimativa `enviada`.
- `estimativa` é a última versão.
- `sla_horas` é o SLA copiado à abertura. Na Fase 1 não há contratos, por isso vem do campo `sla_horas` enviado na criação, ou `null` («Sem SLA»).
- `sla_limite` = `criada_em + sla_horas`.

### 1.3 `bmg_ler_ocorrencias(p_org uuid, p_filtros jsonb default '{}', p_limite int default 50, p_offset int default 0) → jsonb`

O âmbito são as ocorrências da empresa `p_org` (exige `bmg.ocorrencias.ver` em `p_org`). Com `bmg.ocorrencias.ver_grupo_edificio` em `p_org`, entram também as das outras empresas nos edifícios de que `p_org` é dona ou a que está ligada (essas só de leitura). Sem permissão, a lista vem vazia.

`p_filtros` (todas as chaves são opcionais):

| chave | tipo | efeito |
|---|---|---|
| `edificio_id` | uuid | só esse edifício |
| `estado` | `abertas` (aberta+em_curso, **omissão**), `aberta`, `em_curso`, `resolvida`, `todas` | |
| `prioridade` | `alta`/`media`/`baixa` | |
| `tipo` | `preventiva`/`corretiva`/`pedido` | |
| `empresa_org_id` | uuid | só a empresa executora indicada |
| `pesquisa` | texto | `ilike` no título, número e nome do edifício |

```json
{ "total": 37, "limite": 50, "offset": 0,
  "kpis": { "abertas": 12, "sla_ultrapassado": 2, "sla_em_risco": 3, "extras_por_faturar": 1 },
  "itens": [ OCORRENCIA_RESUMO … ] }
```

- Ordem: SLA mais apertado primeiro (`sla_limite` asc, nulos no fim), depois prioridade, depois `criada_em` desc.
- `kpis` são calculados sobre o âmbito com o filtro de `edificio_id` e `empresa_org_id`, mas sem o filtro de estado nem a paginação.
  - `sla_em_risco`: aberta, com SLA, faltando menos de 30 % do prazo.
  - `extras_por_faturar`: na Fase 1 ainda não há faturas, por isso conta as ocorrências com `fora_contrato` e `orcamento_extra > 0`.

### 1.4 `bmg_ler_ocorrencia(p_id uuid) → jsonb`

```json
{ "ocorrencia": OCORRENCIA_RESUMO,
  "estimativas": [ { "id", "versao", "valor", "descricao", "estado", "enviada_em", "decidida_em", "decidida_por_nome", "nota_decisao", "created_at" } ],
  "material": [ { "id", "product_id", "produto_nome", "sku", "unidade", "warehouse_id", "armazem_nome", "quantidade", "custo_unit",
                  "documento", "stock_movement_id", "created_at", "por_nome" } ],
  "eventos": [ { "id", "tipo", "texto", "em", "por_nome" } ] }
```

- `custo_unit` só vem com `bmg.custos.ver` na empresa da ocorrência. Sem ela vem `null`.
- `eventos` traz os 200 mais recentes, do mais recente para o mais antigo. `tipo` ∈ `criada`, `editada`, `estado`, `estimativa`, `aprovacao`, `material`, `nota`.

### 1.5 `bmg_pessoas_resumo(p_org uuid) → jsonb`

Devolve `[ { "id", "nome", "cargo" } ]`: as pessoas **ativas** do RH da empresa `p_org`, ordenadas por nome, até 1000. Ativa quer dizer `estado_registo='activo'`, não apagada e sem `data_saida` passada. `cargo` = nome do cargo do RH ou o texto `pessoas.cargo`. Serve para o campo «Responsável» e «Técnico».

Pode chamar quem tem `bmg.ocorrencias.criar`, `bmg.ocorrencias.editar`, `bmg.manutencao.editar` ou `bmg.edificios.editar` em `p_org`. Pode também quem tem `bmg.ocorrencias.criar` ou `bmg.edificios.editar` numa empresa dona de um edifício a que `p_org` está ligada (é o FM a despachar). Para os outros, devolve `[]`. Não devolve contactos nem dados salariais.

### 1.6 `bmg_armazens_ocorrencia(p_ocorrencia uuid) → jsonb`

`[ { "id", "nome", "codigo", "tipo": "arrecadacao"|"carrinha"|"armazem", "do_edificio": true } ]`

São os armazéns ativos **da empresa da ocorrência**. Vem primeiro a arrecadação deste edifício, depois as carrinhas, depois os restantes. Sem `pode_executar` na ocorrência devolve `[]`.

### 1.7 `bmg_stock_armazem(p_ocorrencia uuid, p_armazem uuid, p_pesquisa text default null, p_limite int default 50, p_offset int default 0) → jsonb`

```json
{ "total": 8, "limite": 50, "offset": 0,
  "itens": [ { "product_id", "nome", "sku", "unidade", "quantidade": 14, "livre": 14, "inteiro": true } ] }
```

- Traz os produtos com `quantidade > 0` no armazém.
- `livre` = quantidade − reservado para Encomendas de Cliente nesse armazém.
- `inteiro=true`: só aceita quantidades inteiras.
- Mesmas permissões de 1.6. Armazém de outra empresa → BMG020.

---

## 2. Escritas

| RPC | Devolve | Permissão (na empresa indicada) |
|---|---|---|
| `bmg_guardar_edificio(p_dados jsonb)` | `uuid` | `bmg.edificios.editar` na dona |
| `bmg_ligar_empresa(p_edificio uuid, p_org uuid, p_papel text)` | `void` | `bmg.edificios.editar` na dona; `p_org` com módulo ativo |
| `bmg_desligar_empresa(p_edificio uuid, p_org uuid)` | `void` | `bmg.edificios.editar` na dona |
| `bmg_guardar_espaco(p_dados jsonb)` | `uuid` | `bmg.edificios.editar` na dona |
| `bmg_apagar_espaco(p_id uuid)` | `void` | `bmg.edificios.editar` na dona |
| `bmg_guardar_equipamento(p_dados jsonb)` | `uuid` | `bmg.manutencao.editar` na empresa do equipamento |
| `bmg_apagar_equipamento(p_id uuid)` | `void` | idem |
| `bmg_guardar_inspecao(p_dados jsonb)` | `uuid` | `bmg.manutencao.editar` na empresa da inspeção |
| `bmg_apagar_inspecao(p_id uuid)` | `void` | idem |
| `bmg_criar_ocorrencia(p_dados jsonb)` | `uuid` | `bmg.ocorrencias.criar` na empresa executora **ou** na dona do edifício |
| `bmg_editar_ocorrencia(p_id uuid, p_dados jsonb)` | `void` | `bmg.ocorrencias.editar` na empresa da ocorrência |
| `bmg_mudar_estado_ocorrencia(p_id uuid, p_estado text, p_nota text default null)` | `void` | `bmg.ocorrencias.executar` ou `editar` (avançar); recuar/reabrir só `editar` |
| `bmg_nota_ocorrencia(p_id uuid, p_texto text)` | `void` | `bmg.ocorrencias.executar` ou `editar` na empresa da ocorrência |
| `bmg_guardar_estimativa(p_dados jsonb)` | `uuid` | `bmg.ocorrencias.editar` na empresa da ocorrência |
| `bmg_aprovar_estimativa(p_id uuid, p_aprovada boolean, p_nota text default null)` | `void` | `bmg.ocorrencias.aprovar_estimativa` na empresa da ocorrência **ou** na dona do edifício |
| `bmg_aplicar_material(p_ocorrencia uuid, p_armazem uuid, p_produto uuid, p_quantidade numeric)` | `jsonb` | `bmg.ocorrencias.executar` ou `editar` na empresa da ocorrência (não pede `inventory.edit`) |

### 2.1 `bmg_guardar_edificio(p_dados)`

As chaves são:
- `id`, `organization_id` (obrigatório só na criação; tem de ser a BMGest → senão BMG007);
- `nome` (obrigatório, 1–150), `morada` (obrigatória na criação, até 300), `zona`, `lat` (−90..90), `lng` (−180..180), `tipo` (até 120), `nivel`, `modelo`, `estado`;
- `concierge` (bool), `admin_nome`, `contacto_nome`, `telefone`, `gestor_pessoa_id` (pessoa ativa da BMGest → BMG014), `notas`, `foto_url` (até 500);
- `pisos` (0–40), `caves` (0–6), `fracoes_por_piso` (1–8), `ano` (1700–2100), `estilo`, `cobertura`, `cor` (`#rrggbb`), `largura` (8–80), `profundidade` (9–60), `altura_piso` (2.5–5), `fachadas` (objeto JSON).

Ao criar, faz tudo como o `garantirEspacos` do protótipo:
- cria a ligação `gestor` da dona;
- cria os espaços base: caves −1..−n «Cave -k · Garagem», rés-do-chão «Rés-do-chão · Hall de entrada» (ou «· Hall e portaria» com concierge), pisos 1..n, Cobertura, Casa das máquinas, Caixa do elevador.

Ao alterar `pisos`/`caves`, acrescenta só os espaços em falta e nunca apaga nenhum.

### 2.2 `bmg_ligar_empresa` / `bmg_desligar_empresa`

- `p_papel` ∈ `manutencao` (a empresa tem de ter `org_perfil.tipo_negocio='manutencao'`) ou `limpeza` (`'limpeza'`). Se não condiz → BMG007.
- Ligar de novo uma empresa desligada reativa a ligação.
- Desligar: se a empresa tem registos no edifício (ocorrências, equipamentos, inspeções), a ligação fica inativa (`ate = hoje`) e os registos ficam visíveis à empresa. Se não tem registos, a ligação é apagada. A dona → BMG008.

### 2.3 Espaços

`bmg_guardar_espaco(p_dados)` recebe `id`, `edificio_id` (obrigatório na criação), `nome` (1–120), `tipo`, `nivel` (−10..60), `notas`. O par nome/tipo/nível tem de ser único no edifício (BMG009).

`bmg_apagar_espaco(p_id)` apaga o espaço. Os equipamentos e as ocorrências que o referiam ficam com `espaco_id = null` («Sem espaço»).

### 2.4 Equipamentos e inspeções

`bmg_guardar_equipamento(p_dados)` recebe:
- `id`, `edificio_id` e `organization_id` (obrigatórios na criação; empresa ligada ativa → BMG006);
- `espaco_id` (do mesmo edifício), `nome` (1–150), `tipo`, `marca`, `ultima_revisao`, `proxima_revisao`, `estado`;
- `tecnico_pessoa_id` (pessoa ativa da empresa do equipamento → BMG014), `visitas_ano` (0–365), `subcontratado`, `custo_visita` (≥0; se vier no `p_dados` sem `bmg.custos.ver` → BMG002), `notas`.

`bmg_guardar_inspecao(p_dados)` recebe `id`, `edificio_id`, `organization_id` (como acima), `tipo` (obrigatório), `equipamento_id` (do mesmo edifício, ou null = «Instalação do edifício»), `entidade_inspetora`, `ultima`, `validade`, `tecnico_pessoa_id`, `notas`.

Ao apagar um equipamento, as inspeções e as ocorrências que o referiam ficam com `equipamento_id = null`.

### 2.5 Ocorrências

`bmg_criar_ocorrencia(p_dados)` recebe:
- `edificio_id` (obrigatório), `organization_id` (obrigatório: a empresa executora, que tem de ser a dona ou uma ligada ativa → BMG006);
- `titulo` (1–200, obrigatório), `descricao` (até 4000), `tipo` (omissão `pedido`), `prioridade` (omissão `media`), `origem` (omissão `equipa`);
- `espaco_id`, `equipamento_id` (do mesmo edifício; o equipamento tem de ser da mesma empresa);
- `responsavel_pessoa_id` (pessoa ativa da empresa executora → BMG014; o nome fica copiado em `responsavel_nome`);
- `sla_horas` (1–720 ou null), `criada_em` (omissão agora; não pode ser futura nem com mais de 1 ano), `fora_contrato` (omissão false), `orcamento_extra` (≥0).

O estado nasce sempre `aberta`. O número `OC-AAAA-nnnn` é atribuído por empresa e por ano, sem buracos por concorrência.

`bmg_editar_ocorrencia(p_id, p_dados)` aceita as mesmas chaves, **exceto** `edificio_id`, `organization_id`, `criada_em` e `estado`.

`bmg_mudar_estado_ocorrencia(p_id, p_estado, p_nota)`:
- Avançar (aberta → em curso, em curso → resolvida, aberta → resolvida): `executar` ou `editar`. Recuar (resolvida → em curso/aberta, em curso → aberta): só `editar`, senão `BMG002: Sem permissão para reabrir ocorrências nesta empresa.` `resolvida` preenche `resolvida_em`; sair de `resolvida` limpa-o.
- Uma **corretiva** só passa a `em_curso` ou `resolvida` com uma estimativa `aprovada` → BMG010. O gatilho na tabela garante a mesma regra.
- `p_nota` fica no evento.

### 2.6 Estimativas (só corretivas → BMG013)

`bmg_nota_ocorrencia(p_id, p_texto)` acrescenta uma nota (1–2000 caracteres) à linha do tempo (evento `nota`).

`bmg_guardar_estimativa(p_dados)` recebe `id` (para alterar um rascunho), `ocorrencia_id` (na criação), `valor` (≥0, obrigatório), `descricao` e `enviar` (bool; `true` passa a `enviada` e marca `enviada_em`).
- Criar uma estimativa nova passa a anterior `rascunho`/`enviada` a `substituida`. A versão é 1, 2, 3…
- Alterar uma estimativa `aprovada`/`recusada`/`substituida` → BMG011. Alterar uma `enviada` só permite reenviar o mesmo valor; para mudar o valor cria-se uma versão nova.

`bmg_aprovar_estimativa(p_id, p_aprovada, p_nota)` regista a decisão do cliente. A estimativa tem de estar `enviada` (BMG012). Fica `aprovada` ou `recusada`, com `decidida_em`, `decidida_por` (utilizador) e `nota_decisao`. Se for aprovada, a ocorrência for `fora_contrato` e o `orcamento_extra` estiver a 0, o `orcamento_extra` passa a ser o valor da estimativa, como no protótipo.

### 2.7 `bmg_aplicar_material(p_ocorrencia, p_armazem, p_produto, p_quantidade) → jsonb`

```json
{ "material_id": "uuid", "stock_movement_id": "uuid", "documento": "OC-2026-0007", "saldo_apos": 11 }
```

Regras:
- `pode_executar` na ocorrência;
- a ocorrência não pode estar `resolvida` (BMG023);
- o armazém tem de ser da empresa da ocorrência e estar ativo (BMG020);
- tem de existir stock do produto nesse armazém (BMG021);
- quantidade > 0 e inteira se a unidade for contável (BMG022);
- a quantidade não pode passar o **stock livre**, isto é, sem tocar no que está reservado para Encomendas de Cliente nesse armazém (BMG021).

O movimento criado é igual a uma saída do Inventário:
- `stock_movements` com `movement_type='saida'`, `document_type='ajuste'`, `document_number` = número da ocorrência, `reference_id` = id da ocorrência, `counterparty` = nome do edifício, `notes` = «Ocorrência OC-… · título»;
- o stock desce pelo gatilho do Inventário (`fn_stock_movements_apply`);
- o custo unitário fica com o custo médio do armazém nesse momento (só visível com `bmg.custos.ver`);
- não é preciso `inventory.edit`: chega `bmg.ocorrencias.executar` (ou `editar`) na empresa da ocorrência (o técnico da BM24 regista material da sua carrinha);
- quantidades decimais são aceites para unidades mensuráveis (m², L, kg…); para unidades contáveis (`un`, `ea`, `pcs`, `box`, `pkg`) têm de ser inteiras.

Desfazer material não existe na Fase 1. Corrige-se no Inventário com uma entrada de ajuste.

---

## 3. Colunas que o ecrã mostra (por separador)

- **Carteira (cartões/mapa):** nome, morada, zona, tipo · nível (chip), serviços (chips), empresas, ocorrências abertas (total, alta, urgente), lat/lng, maquete, foto_url.
- **Ficha › Dados:** todos os campos de `edificio`, com o gestor de cliente pelo nome. Empresas ligadas com papel, «desde» e «até».
- **Ficha › Espaços:** nome, tipo (rótulo), nível, notas.
- **Ficha › Manutenção:**
  - Equipamentos: nome, tipo, espaço, marca/modelo, última revisão, próxima revisão (em atraso se < hoje), estado, técnico, custo por visita (só com `ver_custos`).
  - Inspeções: tipo, equipamento (ou «Instalação do edifício»), entidade, última, válida até, acompanha.
- **Ficha › Ocorrências e página Ocorrências:** número, título, espaço, empresa (chip), tipo, prioridade, estado, SLA (a partir de `sla_limite`; «Sem SLA» se nulo), registada (`criada_em`), responsável, origem, material (`material_n`), extra (`fora_contrato`/`orcamento_extra`), e o cadeado «só leitura» quando `pode_executar=false`.
- **Detalhe da ocorrência:** linha do tempo (`eventos`), estimativas (versão, valor, estado, datas), material (produto, quantidade, armazém, documento; custo só com permissão), botões: avançar estado, material e nota com `pode_executar`; editar, recuar e estimativas com `pode_editar`; aprovar com `pode_aprovar`.
