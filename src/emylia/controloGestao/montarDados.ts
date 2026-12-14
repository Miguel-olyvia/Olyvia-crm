/**
 * Controlo de Gestão · monta o objeto de dados da maquete (o `D`) a partir das respostas das RPCs `cg_*`.
 *
 * É o porte direto de três scripts da maquete aprovada (vault/gestao-geral/v2):
 *   - dados-27/_montar.cjs        → `montarSnapshot` (orçamento principal, estrutura, totais)
 *   - dados-27/comerciais/build.py → `montarComerciais` (comerciais e negócios válidos, sem salários)
 *   - build.cjs                    → `montarD` (o objeto que o template lê)
 * Os nomes das chaves, os arredondamentos e as regras ficam iguais: a paridade com a maquete depende disso.
 * Diferenças intencionais (decisões de 27/11):
 *   - «cliente da equipa interna» deixa de ser uma lista de nomes e passa a ser `cliente_colaborador` (vem do SQL);
 *   - o €/h por pessoa só vem preenchido para quem já o pode ver no RH (o servidor decide; aqui só passa).
 */

type J = any;

export interface BaseCG {
  versao: number;
  gerado_em: string;
  org: string;
  sA: J;
  sB: J[] | null;
  sC: J[] | null;
  gantt: J[] | null;
  q3: J;
}

export type ExtraCG = Partial<Record<"01" | "02" | "03" | "04" | "05" | "06" | "07" | "08" | "09" | "10" | "11" | "12", J>>;

export interface LinhagemCG {
  nos: J[];
  arestas: J[];
}

const A = <T,>(x: T[] | null | undefined): T[] => x || [];
const r2 = (v: number | null | undefined) => (v == null ? null : Math.round(v * 100) / 100);

/* ------------------------------------------------------------------ _montar.cjs */
// orçamento principal: o aceite sem adenda; senão a versão mais alta sem adenda não substituída/anulada
const principal = (n: J) => {
  const o = A<J>(n.orcamentos).filter((x) => !x.adenda);
  const ac = o.find((x) => x.estado == "aceite");
  if (ac) return ac.id;
  const v = o.filter((x) => !["substituido", "anulado"].includes(x.estado)).sort((x, y) => y.versao - x.versao)[0];
  return v ? v.id : null;
};

/** 09/12 · os valores por omissão de cat_parametros (a tabela do Catálogo); horas_mes = horas_ano ÷ 12 (na tabela é 0, que anulava a taxa). */
export const PARAMETROS_OMISSAO = { tsu: 23.75, meses: 14, horas_ano: 1345, horas_mes: 1345 / 12, margem_alvo: 35, seguros_ano: 0, margem_minima: 28, atualizado_em: null };

/** 09/12 · sem parâmetros do Catálogo (sA.parametros null) o painel rebentava em .horas_mes: usa os valores por omissão e avisa.
 *  Campos que vierem a null também ficam com o valor por omissão. */
function parametrosDe(p: J): { par: J; emFalta: boolean } {
  if (!p || typeof p !== "object") return { par: { ...PARAMETROS_OMISSAO }, emFalta: true };
  const par: J = { ...PARAMETROS_OMISSAO };
  for (const [k, v] of Object.entries(p)) if (v != null) par[k] = v;
  return { par, emFalta: false };
}

/**
 * 09/12 (lote 2, desempenho) · as tarefas do plano da obra (sC[].emylia.tarefas) a partir do `gantt` da mesma obra (ligação por id).
 * As duas listas saem de estado_emylia.plano.tasks, pela mesma ordem; o servidor deixa de mandar a de sC (era ~80 % da leitura).
 * Mesma forma da de sC, campo a campo: nome, oficio = sk, fase, h_prev = h, dia, dur, tecnico = tecNome ?? tec,
 * exec_estado = ex.e, h_real = ex.h, ch = ex.ch, envios = ex.env (k, horas = h, ch, quem, dia).
 * O gantt vem com json_strip_nulls: campo em falta = null, como em sC. Fica de fora `perfil` (perfilId): não está no gantt e nada o lê.
 * Plano sem tarefas → null (o jsonb_agg de sC também dava null).
 */
export function tarefasDoGantt(g: J): J[] | null {
  const ts = A<J>(g?.plano?.tasks);
  if (!ts.length) return null;
  return ts.map((t) => {
    const ex = t && t.ex && typeof t.ex === "object" ? t.ex : null;
    const env = ex ? A<J>(ex.env) : [];
    return {
      nome: t.nome ?? null, oficio: t.sk ?? null, fase: t.fase ?? null, h_prev: t.h ?? null, dia: t.dia ?? null, dur: t.dur ?? null,
      tecnico: t.tecNome ?? t.tec ?? null,
      exec_estado: ex ? ex.e ?? null : null, h_real: ex ? ex.h ?? null : null, ch: ex ? ex.ch ?? null : null,
      envios: env.length ? env.map((v) => ({ k: v.k ?? null, horas: v.h ?? null, ch: v.ch ?? null, quem: v.quem ?? null, dia: v.dia ?? null })) : null,
    };
  });
}

/** Normaliza as obras de sC: se emylia não trouxer a lista de tarefas (servidor do lote 2), reconstrói-a a partir do gantt.
 *  Com a lista em sC (leitura antiga) fica tal e qual: compatível nos dois sentidos. Não altera a resposta da RPC. */
function obrasComTarefas(sC: J[] | null, gantt: J[] | null): J[] {
  const GP = new Map(A<J>(gantt).map((g) => [g.id, g]));
  return A<J>(sC).map((o) =>
    o && o.emylia && typeof o.emylia === "object" && !Array.isArray(o.emylia.tarefas)
      ? { ...o, emylia: { ...o.emylia, tarefas: tarefasDoGantt(GP.get(o.id)) } }
      : o,
  );
}

export function montarSnapshot(base: BaseCG) {
  const sA = base.sA;
  const neg = A<J>(base.sB);
  const obras = obrasComTarefas(base.sC, base.gantt);
  for (const n of neg) n.orcamento_principal_id = principal(n);
  const est = A<J>(sA.estrutura);
  const tot = est.filter((e) => e.ativo).reduce((a, e) => a + (+e.mensal || 0), 0);
  const { par, emFalta } = parametrosDe(sA.parametros);
  const hm = par.horas_mes;
  return {
    org: sA.org,
    parametros: par,
    parametros_em_falta: emFalta,
    margem_linha: sA.margem_linha,
    estrutura: { linhas: est, total_mensal_ativo: tot, horas_mes: hm, taxa_estrutura_eur_h: hm > 0 ? Math.round((tot / hm) * 1e4) / 1e4 : null },
    oficios: A<J>(sA.oficios),
    cargos: A<J>(sA.cargos),
    pessoas: A<J>(sA.pessoas),
    equipamentos: A<J>(sA.equipamentos),
    warehouses: A<J>(sA.warehouses),
    servicos_catalogo: sA.servicos_catalogo,
    ativos_count: sA.ativos,
    frota_count: sA.frota,
    negocios: neg,
    obras,
  };
}

/* ------------------------------------------------------------------ comerciais/build.py (sem salários) */
function motivoComercial(n: J, q: J): string | null {
  const t = `${n.titulo || ""} ${n.cliente || ""}`;
  if (/teste/i.test(t)) return "TESTE";
  if (/\bdemo\b/i.test(t)) return "demo";
  if (/^[a-z]{4,8}$/.test((n.titulo || "").trim())) return "sem significado";
  if (n.cliente_colaborador) return "equipa interna";
  if (q && q.calc && (q.preco_final || q.calc.preco_linhas || 0) > 0 && q.calc.custo_linhas <= 0) return "custo 0";
  return null;
}

export function montarComerciais(snap: ReturnType<typeof montarSnapshot>, q3: J) {
  const comOrg = A<J>(q3?.comerciais_org);
  const pessByUser = new Map(comOrg.map((c) => [c.anew_user, c]));
  const users = new Map(A<J>(q3?.users).map((u) => [u.anew_user, u]));
  const nomeUser = (u: string | null) => {
    if (u == null) return null;
    if (pessByUser.has(u)) return pessByUser.get(u).nome;
    return (users.get(u)?.nome || u) + " (conta sem ficha RH)";
  };
  const asg = new Map(A<J>(q3?.neg).map((n) => [n.numero, n.assigned_to]));
  const deals: J[] = [];
  for (const n of snap.negocios) {
    // 30/11: como o ecrã (template v2g) — o aceite de versão mais alta; perdidos e anulados não contam na carteira
    if (n.estado === "perdido" || n.anulado_em) continue;
    const q = A<J>(n.orcamentos).filter((o) => o.estado == "aceite" && !o.adenda).sort((a, b) => (b.versao ?? 0) - (a.versao ?? 0))[0];
    if (!q || !q.calc) continue;
    const m = motivoComercial(n, q);
    const pf = q.preco_final || q.calc.preco_linhas;
    const c = q.calc.custo_linhas;
    const u = asg.get(n.numero) ?? null;
    deals.push({ numero: n.numero, valido: m == null, comercial: nomeUser(u), comercial_user_id: u, preco_sem_iva: r2(pf), custo: r2(c) });
  }
  const val = deals.filter((x) => x.valido);
  const agg = new Map<string, { n: number; valor: number; custo: number; numeros: number[] }>();
  for (const x of val) {
    const k = x.comercial;
    if (!agg.has(k)) agg.set(k, { n: 0, valor: 0, custo: 0, numeros: [] });
    const a = agg.get(k)!;
    a.n++;
    a.valor += x.preco_sem_iva;
    a.custo += x.custo;
    a.numeros.push(x.numero);
  }
  const asgVals = new Set(asg.values());
  return comOrg.map((c) => {
    const a = agg.get(c.nome) || { n: 0, valor: 0, custo: 0, numeros: [] };
    const dono = deals.some((x) => x.comercial_user_id === c.anew_user) || asgVals.has(c.anew_user);
    return {
      nome: c.nome, pessoa_id: c.pessoa, anew_user_id: c.anew_user, cargo: c.cargo, tem_negocios_atribuidos: dono,
      negocios_validos: a.n, numeros: a.numeros, carteira_sem_iva: r2(a.valor), custo_previsto: r2(a.custo),
      // 04/12 (20270135200000): custo mensal para a empresa a partir da retribuição do RH; só com a permissão de ver retribuições
      custo_visivel: !!c.custo_visivel, custo_mes: c.custo_mes ?? null, pelo_cargo: !!c.pelo_cargo,
    };
  });
}

/* ------------------------------------------------------------------ build.cjs */
function planoDe(GP: Map<string, J>, id: string) {
  const g = GP.get(id);
  if (!g || !g.plano) return null;
  const p = g.plano;
  return {
    inicio: p.inicio, estado: p.estado, dia: p.dia, origem: p.origem, fimAceite: p.fimAceite, base: p.base || null,
    // 04/12 · a regra de dias de trabalho da obra (Plano.trabalho, Estúdio da obra): sábados, domingos, feriados, dias extra e fora
    trabalho: p.trabalho || null,
    tasks: A<J>(p.tasks).map((t) => ({
      nome: t.nome, fase: t.fase, dia: t.dia, dur: t.dur, h: t.h, hN: t.hNossa, ordem: t.ordem, sk: t.sk, tec: t.tec || null, tecN: t.tecNome || null,
      svcs: A(t.svcs), deps: t.deps, semDeps: t.semDeps, corrige: t.corrige, adenda: t.adenda, nova: t.nova, interna: t.interna, problema: t.problema, bloqueio: t.bloqueio, antecipada: t.antecipada,
      ex: t.ex ? { e: t.ex.e || null, h: t.ex.h || 0, ch: t.ex.ch == null ? null : t.ex.ch, pausa: !!t.ex.pausa, env: A<J>(t.ex.env).map((v) => ({ k: v.k, dia: v.dia, h: v.h, ch: v.ch, quem: v.quem })) } : null,
    })),
    imp: A<J>(g.imprevistos).map((i) => ({ id: i.id, dia: i.dia, texto: i.texto, estado: i.estado })),
    orc: g.orc && { numero: g.orc.numero, desc: g.orc.desc || 0, pf: g.orc.pf, linhas: A<J>(g.orc.linhas).map((l) => ({ t: l.t, k: l.chave, d: l.d, q: l.q, pu: l.pu, cu: l.cu, mo: l.mo, h: l.h })) },
  };
}

const pk = (o: J, ks: string[]) => (o ? Object.fromEntries(ks.filter((k) => k in o).map((k) => [k, o[k]])) : null);
/**
 * 10/12 · a leitura (cg_ler_operacao/compras/agentes) devolve null num json_agg/json_object_agg sem linhas (ex.: nenhum auto de
 * receção): a maquete faz .filter/.map/Object.entries sobre esses campos e o separador não abria. Só preenche o que vem null
 * (ou falta) com a forma vazia; com dados fica exatamente igual.
 */
const vz = (o: J, vazio: J): J => {
  const r: J = o ? { ...o } : {};
  for (const k of Object.keys(vazio)) if (r[k] == null) r[k] = vazio[k];
  return r;
};

function montarExtra(X: ExtraCG) {
  const ks = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"] as const;
  if (!ks.every((k) => X[k])) return undefined;
  const x = X as Required<ExtraCG>;
  return {
    gerado_em: Object.fromEntries(ks.map((k) => [k, x[k].gerado_em])),
    qual: Object.fromEntries(A<J>(x["11"].nos).filter((n) => n.tipo === "negocio" && n.numero != null).map((n) => [n.numero, n.qualidade])),
    funil: { ...pk(x["01"], ["total", "por_qualidade", "por_fase", "conversao_reais", "motivos_perda", "datas"]), por_origem: A<J>(x["01"].por_origem).map((o) => pk(o, ["origem", "total", "reais", "aceites"])) },
    visitas: { ...pk(x["02"], ["agenda_total", "agenda_por_semana", "agenda_confirmadas", "agenda_ligada_a_negocio", "recursos_agenda"]), v: pk(x["02"].visita_no_negocio, ["estado", "por_dia", "fotos_visita", "negocios_com_medidas", "medidas_fechadas"]) },
    propostas: pk(x["03"], ["por_estado", "em_aberto_enviadas_nao_aceites", "taxa_aceitacao", "desconto", "aprovacao_margem", "adendas", "envios_proposta", "envios_contrato", "contratos", "motivos_recusa"]),
    portal: vz(pk(x["04"], ["contas_portal", "documentos_publicados", "aceitacao_otp", "avisos_ao_cliente", "avisos_falhados", "mensagens"]),
      { contas_portal: [], documentos_publicados: [], avisos_ao_cliente: [], mensagens: [], aceitacao_otp: { propostas_otp: 0, propostas_aceites: 0, contratos_otp: 0, contratos_assinados: 0, contratos_por_metodo: {} } }),
    inv: vz(pk(x["05"], ["armazens", "ruturas", "movimentos", "transferencias", "reservas_ec"]), { armazens: [], movimentos: [], ruturas: {}, reservas_ec: {} }),
    compras: (() => {
      const c = vz(pk(x["06"], ["pos_por_estado", "por_receber", "sla_contrato", "portal_fornecedor", "fornecedores", "top_fornecedores_valor", "guias_fornecedor", "rececoes", "alteracoes_preco"]),
        { pos_por_estado: [], top_fornecedores_valor: [], guias_fornecedor: [], por_receber: {}, sla_contrato: {}, fornecedores: {}, rececoes: {}, alteracoes_preco: {} });
      return { ...c, portal_fornecedor: vz(c.portal_fornecedor, { publicacoes: [], contas_ligadas: [], contratos: [], eventos_contrato: {} }) };
    })(),
    rh: vz(pk(x["07"], ["pessoas_registo", "ativas", "com_vinculo_em_vigor", "por_tipo_contrato", "tecnicos_obra", "sem_data_admissao", "saidas_por_mes", "contratos_a_terminar", "acessos_dados_sensiveis", "ausencias_pedidos_mudelar", "ausencias_tipos_configurados", "por_cargo"]),
      { por_tipo_contrato: [], saidas_por_mes: [], por_cargo: [], contratos_a_terminar: { ate_30_dias: 0, ate_90_dias: 0, sem_data_fim: 0, termo_certo_sem_data_fim: 0 }, acessos_dados_sensiveis: { n: 0, por_campo: {} } }),
    pos: vz(pk(x["08"], ["obras_por_estado", "autos_rececao", "garantia_contratada", "satisfacao", "imprevistos", "problemas_cliente_assistencia", "alteracoes_plano_em_curso", "mudancas_plano"]),
      { obras_por_estado: [], autos_rececao: [], garantia_contratada: {}, satisfacao: { respostas: 0, media: null, distribuicao: {} },
        imprevistos: { total: 0, obras: 0, por_gravidade: null, por_estado: null, por_pedido: null, dias_atraso_total: null } }),
    notif: vz({ ...pk(x["09"], ["notificacoes", "notificacoes_por_tipo", "correio_agendado", "historico_negocio_por_dia"]), correio: x["09"].correio_enviado },
      { notificacoes: { total: 0, por_ler: 0, por_tratar: 0, de: null, ate: null }, notificacoes_por_tipo: [], correio_agendado: [], historico_negocio_por_dia: [], correio: [] }),
    cerebro: (() => {
      const b = vz(pk(x["10"], ["notas_por_tipo", "ultima_escrita", "resumo_do_dia", "obras", "propostas_por_agente", "decisoes_a_espera_total", "decisoes_a_espera_obras_reais", "feitos_historico", "recusadas", "propostas_vistas", "degraus_mudados_a_mao", "degraus_de_origem", "avisos_sino_agentes"]),
        { notas_por_tipo: [], obras: [], propostas_por_agente: [], degraus_mudados_a_mao: [], degraus_de_origem: {}, resumo_do_dia: {}, avisos_sino_agentes: { n: 0, por_ler: 0 } });
      return { ...b, feitos_historico: vz(b.feitos_historico, { total: 0, desfeitos: 0, sozinhos: 0, aprovados_por_pessoa: 0, por_agente: {}, por_dia: [] }) };
    })(),
    grafo: { resumo: x["11"].resumo, nos: A<J>(x["11"].nos).map((n) => ({ id: n.id, t: n.tipo, nr: n.numero, r: n.rotulo, g: n.grau, q: n.qualidade, p: n.agentes_a_pedir,
      // 30/11: os valores da nota do Cérebro (olyvia_conhecimento.dados/título/texto), com a RLS do /cerebro; kc = ?no= do /cerebro (não «ch»: a maquete usa n.ch na física do grafo)
      kc: n.chave ?? null, at: n.atualizado_em ?? null, ti: n.titulo ?? null, tx: n.texto ?? null, v: n.v ?? null })), arestas: A<J>(x["11"].arestas).map((a) => [a.de, a.para, a.tipo, a.ativa ? 1 : 0]) },
    modulos: A<J>(x["12"].modulos).map((m) => ({ tabela: m.tabela, area: m.area, mudelar: m.mudelar, outras: m.outras_orgs_ref })),
    clientes: pk(x["12"].clientes, ["entidades", "com_negocio", "com_portal"]),
  };
}

const horaLisboa = (iso: string) =>
  new Intl.DateTimeFormat("pt-PT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" }).format(new Date(iso)).replace(":", "h");
const diaLisboa = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Lisbon" }).format(new Date(iso));

/* ------------------------------------------------------------------ Saúde das Ligações (cg_ler_saude, em direto) */
export type SaudeCG = Record<string, { n: number; total?: number | null; exemplos?: (string | number)[] | null; [k: string]: unknown }>;

/** O que cada verificação mede (o texto que acompanha os números). */
const SAUDE_TXT: Record<string, string> = {
  "t.client_contracts.signature_method": "contratos assinados sem forma de assinatura nem prova da assinatura",
  "t.faturas.numero": "faturas fora da série real (FT/FR/FS/NC aaaa/…)",
  "t.faturas.base_mao_obra": "faturas com base de mão de obra a 0",
  "t.ops_obra.iniciada_em": "obras «planeada» já com data de início",
  "t.ops_obra.real": "obras com dois custos reais diferentes (real e por fases)",
  "t.pessoas_vinculos": "vínculos a termo certo em vigor sem data de fim",
  "t.stocks": "linhas de stock com quantidade e sem custo médio",
  "t.ops_obra.plano.exec": "tarefas feitas ou validadas sem horas registadas no plano",
  "i.al.sem_custo_real": "obras em curso sem nenhum custo real registado",
  "i.com.custo": "comerciais sem retribuição em vigor",
  "i.cm.taxa_aceitacao": "orçamentos aceites no mesmo dia em que foram enviados (importados já aceites)",
  "i.op.vazios": "módulos da app sem registos nesta organização",
};
/** Avisos (estado «suspeito», não incoerência): o registo existe mas um campo não foi gravado pelo módulo. */
const SAUDE_AVISO: Record<string, string> = {
  "t.client_contracts.signature_method":
    "contratos assinados sem a forma de assinatura gravada. A assinatura existe (o portal guarda a prova do código por SMS), mas não preenche este campo; o ecrã do negócio pode não mostrar quem assinou e como",
};
/** Nós da linhagem que dependem da mesma verificação. */
const SAUDE_ALIAS: Record<string, string> = { "i.dec.custo_comerciais": "i.com.custo", "i.obr.horas_reg": "t.ops_obra.plano.exec" };

/** Põe o estado e a nota de cada nó verificado em direto; os outros ficam como estão. */
export function aplicarSaude(lig: LinhagemCG, saude: SaudeCG | null | undefined): LinhagemCG {
  if (!saude) return lig;
  const nos = lig.nos.map((no) => {
    const k = SAUDE_ALIAS[no.id] || no.id;
    const v = saude[k];
    if (!v || typeof v.n !== "number") return no;
    const problema = no.estado && no.estado !== "ok" ? no.estado : k.startsWith("i.") ? "suspeito" : "incoerencia_bd";
    const ex = (v.exemplos || []).slice(0, 5).join(", ");
    const de = v.total != null ? ` de ${v.total}` : "";
    const aviso = typeof v.aviso === "number" && SAUDE_AVISO[k] ? v.aviso : 0;
    if (v.n === 0 && aviso > 0) {
      const exA = (Array.isArray(v.exemplos_aviso) ? v.exemplos_aviso : []).slice(0, 5).join(", ");
      return { ...no, estado: "suspeito", nota: `Em direto: ${aviso}${de} ${SAUDE_AVISO[k]}${exA ? ` (ex.: ${exA})` : ""}. Reportado ao módulo; o painel não corrige.` };
    }
    const nota = v.n > 0
      ? `Em direto: ${v.n}${de} ${SAUDE_TXT[k] || ""}${ex ? ` (ex.: ${ex})` : ""}${aviso ? `; e mais ${aviso} sem a forma gravada mas com a prova da assinatura` : ""}. Reportado ao módulo; o painel não corrige.`
      : `Em direto: nenhum caso${de ? ` (${v.total} verificados)` : ""} — ${SAUDE_TXT[k] || "verificação"}.`;
    return { ...no, estado: v.n > 0 ? problema : "ok", nota };
  });
  return { ...lig, nos };
}

/* ------------------------------------------------------------------ fontes (cg_ler_fontes, em direto) */
/** Por tabela: registos da organização e a última alteração (col_data = as colunas de data usadas). */
export type FontesCG = Record<string, { n: number; ultima: string | null; col_data?: string | null }>;

/* ------------------------------------------------------------------ equipamentos nas obras (cg_ler_equipamentos_obras, em direto) */
/**
 * Tarefa do plano vivo (ops_obra.estado_emylia.plano.tasks[i]) que usa algum equipamento; dia/dur em dias úteis desde o início do plano.
 * Execução (versão 2): estado = exec.estado («em curso», «feita», «validada» ou null), horas = exec.horas, quem = quem a deu como feita.
 */
export interface TarefaEqCG {
  i: number; nome: string | null; fase: number | null; dia: number | null; dur: number | null;
  estado?: string | null; horas?: number | null; quem?: string | null;
}
/**
 * Por equipamento (cat_equipamentos), as obras cujo plano usa os serviços a que ele está ligado (cat_servico_equipamentos → services.chave).
 * As obras vêm uma só vez (com as tarefas); cada equipamento só aponta para a obra e para as posições das tarefas.
 */
export interface EquipObrasCG {
  versao?: number;
  gerado_em?: string;
  obras: { id: string; codigo: string; numero: number | null; estado: string; inicio: string | null; tarefas: TarefaEqCG[] | null }[];
  /** horas_reais = Σ exec.horas das tarefas feitas/validadas que usam a máquina (cada tarefa uma vez); n_reais = quantas (versão 2) */
  equip: { id: string; obras: { id: string; t: number[] | null }[] | null; horas_reais?: number | string | null; n_reais?: number | null }[];
}

/** Só leitura: o que o ecrã precisa. Null (função por instalar ou falhou) → as secções novas mostram «—».
 *  Sem uso real (leitura da versão 1): horas_reais fica null e o ecrã mostra «—» nas secções do uso real. */
export function montarEqObras(eq: EquipObrasCG | null | undefined) {
  if (!eq || typeof eq !== "object" || !Array.isArray(eq.obras) || !Array.isArray(eq.equip)) return null;
  return {
    obras: eq.obras.map((o) => ({
      id: o.id, codigo: o.codigo, numero: o.numero ?? null, estado: o.estado, inicio: o.inicio ?? null,
      tarefas: A(o.tarefas).map((t) => ({
        i: t.i, nome: t.nome ?? "", fase: t.fase ?? null, dia: t.dia ?? null, dur: t.dur ?? null,
        estado: t.estado ?? null, horas: t.horas == null ? null : +t.horas, quem: t.quem ?? null,
      })),
    })),
    equip: eq.equip.map((e) => ({
      id: e.id, obras: A(e.obras).map((o) => ({ id: o.id, t: A(o.t) })),
      horas_reais: e.horas_reais == null ? null : +e.horas_reais, n_reais: e.horas_reais == null ? null : +(e.n_reais ?? 0),
    })),
  };
}

/* ------------------------------------------------------------------ qualidade dos dados (cg_ler_qualidade, em direto) */
/** Só contagens (nunca nomes nem valores): pessoas ativas sem retribuição em vigor (técnicas/escritório) e meses processados no RH. */
export interface QualidadeCG {
  pessoas_sem_retribuicao?: { n?: number | null; tecnicas?: number | null; escritorio?: number | null; total?: number | null } | null;
  meses_processados?: number | null;
  gerado_em?: string | null;
}
const numOuNull = (v: unknown) => (v == null || v === "" || !Number.isFinite(+(v as number)) ? null : +(v as number));
/** Só leitura: as contagens que o cartão «Qualidade dos dados» usa. Null (função por instalar ou falhou) → o cartão mostra «—». */
export function montarQual(q: QualidadeCG | null | undefined) {
  if (!q || typeof q !== "object") return null;
  const p = q.pessoas_sem_retribuicao && typeof q.pessoas_sem_retribuicao === "object" ? q.pessoas_sem_retribuicao : null;
  return {
    sem_ret: p ? { n: numOuNull(p.n), tecnicas: numOuNull(p.tecnicas), escritorio: numOuNull(p.escritorio), total: numOuNull(p.total) } : null,
    meses: numOuNull(q.meses_processados),
    gerado_em: q.gerado_em ?? null,
  };
}

/* ------------------------------------------------------------------ prazos das obras (cg_ler_prazos, em direto) */
/** Por negócio com obra, a proposta aceite: só as 2 chaves de `proposals.terms` (já validadas no servidor, como lerTermos). */
export interface PrazoCG {
  negocio_id: string;
  proposta?: string | null;
  prazo_execucao_dias?: number | null;
  inicio_previsto?: string | null;
  aceite_em?: string | null;
}
export type PrazosCG = PrazoCG[];
const DIA_ISO = /^\d{4}-\d{2}-\d{2}$/;
/** Só leitura: o prometido ao cliente por negócio (Map negocio_id → prazo). Null (função por instalar ou falhou) → o cartão mostra «—». */
export function montarPrazos(p: PrazosCG | null | undefined) {
  if (!Array.isArray(p)) return null;
  const out: Record<string, { proposta: string | null; prazo: number | null; inicio: string | null; aceite: string | null }> = {};
  for (const x of p) {
    if (!x || typeof x !== "object" || !x.negocio_id) continue;
    const prazo = numOuNull(x.prazo_execucao_dias);
    out[String(x.negocio_id)] = {
      proposta: x.proposta ?? null,
      prazo: prazo != null && Number.isInteger(prazo) && prazo > 0 ? prazo : null,
      inicio: typeof x.inicio_previsto === "string" && DIA_ISO.test(x.inicio_previsto) ? x.inicio_previsto : null,
      aceite: x.aceite_em ?? null,
    };
  }
  return out;
}

export function montarD(base: BaseCG, extra: ExtraCG, lig: LinhagemCG | null, saude?: SaudeCG | null, fontes?: FontesCG | null, eqObras?: EquipObrasCG | null, qualidade?: QualidadeCG | null, prazos?: PrazosCG | null) {
  const s = montarSnapshot(base);
  const comerciais = montarComerciais(s, base.q3);
  const GP = new Map(A<J>(base.gantt).map((g) => [g.id, g]));
  const D: J = {
    meta: { gerado_em: diaLisboa(base.gerado_em), hora: horaLisboa(base.gerado_em), org: s.org?.nome ?? "", org_id: s.org?.id ?? "", fonte: "Olyvia · leitura em direto (cg_ler_base)" },
    par: (({ tsu, meses, horas_ano, horas_mes, margem_alvo, seguros_ano, margem_minima, atualizado_em }: J) => ({ tsu, meses, horas_ano, horas_mes, margem_alvo, seguros_ano, margem_minima, atualizado_em }))(s.parametros),
    // 09/12 · sem parâmetros do Catálogo: valores por omissão e o aviso «Faltam parâmetros do Catálogo» (maquete: alertas)
    par_em_falta: s.parametros_em_falta,
    margem_linha: s.margem_linha,
    // 03/12 (20270134100000): horas produtivas dos técnicos (RH, ao vivo, por técnico) e o pessoal de escritório nos custos fixos
    hp: base.sA.horas_produtivas ?? null, escritorio: base.sA.pessoal_escritorio ?? null,
    est: { linhas: s.estrutura.linhas.map((l: J) => ({ nome: l.nome, categoria: l.categoria, mensal: l.mensal, ativo: l.ativo, origem: l.origem ?? null })), total: s.estrutura.total_mensal_ativo, taxa: s.estrutura.taxa_estrutura_eur_h },
    oficios: s.oficios.map((o: J) => ({ id: o.id, nome: o.nome, fonte: o.fonte, n: o.n, nomes: o.nomes, ch: o.custo_hora, ativo: o.ativo })),
    cargos: s.cargos.map((c: J) => ({ nome: c.nome, ch: c.custo_hora, tecnico: c.tecnico_obra })),
    pessoas: s.pessoas.map((p: J) => ({ id: p.id, nome: p.nome, cargo: p.cargo, oficios: A(p.oficios), tecnica: p.tecnica, ch: p.custo_hora, origem: p.custo_hora_origem, estado: p.estado })),
    equip: s.equipamentos.map((e: J) => ({ id: e.id, nome: e.nome, ativo: e.ativo, compra: e.compra, residual: e.residual, vida_anos: e.vida_anos, vida_horas: e.vida_horas, uso: e.uso_ano_horas, manut: e.manutencao_ano, eh: e.eur_hora, vida_h: e.vida_efetiva_h, armazem: e.armazem, warehouse_id: e.warehouse_id, servicos: e.servicos_que_usam })),
    armazens: s.warehouses.map((w: J) => ({ id: w.id, code: w.code, nome: w.nome, cidade: (w.cidade || "").trim(), stock_linhas: w.stock_linhas })),
    servicos: s.servicos_catalogo, ativos: s.ativos_count, frota: s.frota_count,
    comerciais: comerciais.map((c) => ({ id: c.pessoa_id, uid: c.anew_user_id ?? null, nome: c.nome, cargo: c.cargo, tem: !!c.tem_negocios_atribuidos, n: c.negocios_validos, numeros: A(c.numeros), carteira: c.carteira_sem_iva, custo_prev: c.custo_previsto, custo_vis: !!c.custo_visivel,
      // custo_mes por pessoa só para o ecrã (já depende da permissão); o Analista nunca o manda ao modelo (maquete: anSemCustoPessoa)
      custo_mes: c.custo_mes ?? null,
      // 14/12 · cg_ler_base pode dizer que o custo é a estimativa pelo cargo (sem retribuição em vigor), como o RH › Custos
      pelo_cargo: !!c.pelo_cargo })),
    negocios: s.negocios.map((n: J) => ({
      id: n.id, numero: n.numero, estado: n.estado, fase: n.fase, linha: n.linha, vd: n.venda_direta, titulo: n.titulo, cliente: n.cliente, cliente_colaborador: !!n.cliente_colaborador,
      comercial: n.comercial, comercial_id: n.comercial_id ?? null, anulado: !!n.anulado_em, perdido_em: n.perdido_em ?? null, criado: n.criado, ganho_em: n.ganho_em, servico: n.servico_pedido, obra_ids: A(n.obra_ids), principal: n.orcamento_principal_id,
      // 09/12 · custo e horas das linhas da adenda (adenda_linhas): os custos da adenda comparam-se com a receita dela, não com o orçamento principal
      adendas: A<J>(n.adendas).map((a) => ({ numero: a.numero, estado: a.estado, total: a.total, tciva: a.total_com_iva, assinada: a.assinada, custo: a.custo_linhas ?? null, horas: a.horas ?? null })),
      // 09/12 · notas de crédito do negócio (negocio_respostas.nc_lista); sem o campo (base antiga) fica []. valor SEM IVA (o formulário
      // dos Pagamentos pede-o assim); null = por confirmar (não abate)
      nc: A<J>(n.nc).map((x) => ({ numero: x.numero ?? null, valor: x.valor == null || !Number.isFinite(+x.valor) ? null : +x.valor, motivo: x.motivo ?? null, data: x.data ?? null })),
      orc: A<J>(n.orcamentos).map((o) => ({
        id: o.id, numero: o.numero, versao: o.versao, estado: o.estado, adenda: o.adenda, enviado: o.enviado, aceite: o.aceite,
        pf: o.preco_final, tciva: o.total_com_iva, desc: o.desconto_fracao, aprovacao: o.aprovacao, inicio: o.inicio_obra,
        parcelas: A<J>(o.parcelas).map((p) => ({ pct: p.pct, rotulo: p.rotulo })),
        c: o.calc && (({ horas, ajuste, mao_obra, n_linhas, estrutura, consumiveis, custo_linhas, equipamentos, n_congeladas, preco_linhas, custo_servicos, preco_servicos, custo_materiais, preco_materiais }: J) =>
          ({ horas, ajuste, mao_obra, n_linhas, estrutura, consumiveis, custo_linhas, equipamentos, n_congeladas, preco_linhas, custo_servicos, preco_servicos, custo_materiais, preco_materiais }))(o.calc),
      })),
      ct: A<J>(n.contratos).map((c) => ({
        id: c.id, numero: c.numero, ec: c.ec, estado: c.estado, assinado: c.assinado, ec_em: c.ec_emitida_em, total: c.total, tsiva: c.total_sem_iva, adenda: c.adenda, vd: !!c.venda_direta, subst: !!c.substituido,
        pos: A<J>(c.pos).map((p) => ({ numero: p.numero, data: p.data, estado: p.estado, fornecedor: p.fornecedor, total: p.total, receb: p.recebido_valor, itens: p.itens, entrega: p.entrega })),
        saidas: c.stock_saidas,
      })),
      prop: A<J>(n.propostas).map((p) => ({ numero: p.numero, estado: p.estado, enviada: p.enviada, aceite: p.aceite, valor: p.valor, vsiva: p.valor_sem_iva })),
      fat: A<J>(n.faturas).map((f) => ({
        numero: f.numero, estado: f.estado, emitida: f.emitida, venc: f.vencimento, total: f.total, iva: f.iva, base_mat: f.base_materiais, base_mo: f.base_mao_obra, adenda: f.adenda,
        pag: A<J>(f.pagamentos).map((p) => ({ valor: p.valor, metodo: p.metodo, recibo: p.recibo, validado: p.validado, recusado: p.recusado })),
      })),
    })),
    obras: s.obras.map((o: J) => ({
      id: o.id, codigo: o.codigo, estado: o.estado, titulo: o.titulo, negocio_id: o.negocio_id, numero: o.negocio_numero, criada: o.criada_em,
      iniciada: o.iniciada_em, concluida: o.concluida_em, inicio_prev: o.data_inicio_prevista, mpd: o.minutos_por_dia, pl: planoDe(GP, o.id),
      fases: A<J>(o.fases).map((f) => ({
        nome: f.nome, ordem: f.ordem,
        tarefas: A<J>(f.tarefas).map((t) => ({
          nome: t.nome, ordem: t.ordem, estado: t.estado, oficio: t.oficio,
          pessoas: A<J>(t.pessoas).map((p) => ({ nome: p.nome, ch: p.custo_hora })), ini: t.inicio_planeado, fim: t.fim_planeado, ini0: t.inicio_original, fim0: t.fim_original,
          min: t.minutos_previstos, np: t.pessoas_previstas, atrasos: A(t.atrasos).length,
        })),
      })),
      em: o.emylia && {
        ec: o.emylia.ec, plano_estado: o.emylia.plano_estado, plano_inicio: o.emylia.plano_inicio, plano_origem: o.emylia.plano_origem,
        alteracoes: A(o.emylia.alteracoes).length, imprevistos: A(o.emylia.imprevistos).length,
        real: o.emylia.real && { custoReal: o.emylia.real.custoReal, tasks: o.emylia.real.tasks },
        realFases: o.emylia.realFases && {
          preco: o.emylia.realFases.preco, custoPrev: o.emylia.realFases.custoPrev, custoReal: o.emylia.realFases.custoReal, diasPrev: o.emylia.realFases.diasPrev, diasReal: o.emylia.realFases.diasReal,
          fases: A<J>(o.emylia.realFases.fases).map((f) => ({ n: f.n, nome: f.curto || f.nome, preco: f.preco, prev: f.prev, real: f.real, margemPrev: f.margemPrev, margemReal: f.margemReal })),
        },
        tarefas: A<J>(o.emylia.tarefas).map((t) => ({
          nome: t.nome, fase: t.fase, dia: t.dia, dur: t.dur, h_prev: t.h_prev, h_real: t.h_real, ch: t.ch, oficio: t.oficio, tecnico: t.tecnico, exec: t.exec_estado,
          envios: A<J>(t.envios).map((e) => ({ k: e.k, ch: e.ch, quem: e.quem, horas: e.horas })),
        })),
      },
    })),
  };
  const ex = montarExtra(extra);
  if (ex) D.extra = ex;
  if (lig) D.lig = aplicarSaude(lig, saude);
  // as Ligações mostram n/última de cada tabela fonte; sem a função (por instalar) fica «—» no ecrã
  if (fontes && typeof fontes === "object") D.fontes = fontes;
  // equipamentos nas obras (só leitura); sem a função ou se falhar, as secções novas mostram «—»
  const eqob = montarEqObras(eqObras);
  if (eqob) D.eqob = eqob;
  // 11/12 · qualidade dos dados (cartão em Ligações): a saúde em bruto (cg_ler_saude, já aplicada à linhagem acima) e as contagens
  // de cg_ler_qualidade; sem as funções (por instalar ou falharam) o cartão mostra «—» nessas linhas
  if (saude && typeof saude === "object") D.saude = saude;
  const qual = montarQual(qualidade);
  if (qual) D.qual = qual;
  // 11/12 · prazos das obras (cartão no separador Obras): o prometido ao cliente na proposta aceite (cg_ler_prazos); sem a função
  // (por instalar ou falhou) o cartão mostra «—» nessa coluna; o atraso face ao orçamento vem do plano (D.obras[].pl), como antes
  const prz = montarPrazos(prazos);
  if (prz) D.prazos = prz;
  return D;
}
