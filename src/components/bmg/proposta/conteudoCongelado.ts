// BMG-Services (F2d, 16/12): a proposta a partir do conteúdo congelado na R2 (bmg_portal_ler_proposta().conteudo). O servidor
// guarda o subconjunto de bmg_ler_lead que o gerador usa (`detalhe`, sem custos), os textos gerados nesse momento (`gerados`) e os
// ajustes do comercial (`textos`). Aqui completa-se o detalhe com valores vazios, corre-se o mesmo gerarProposta() e sobrepõem-se
// os textos gerados gravados (o que foi apresentado). Os pacotes vêm do resumo congelado (só preços).
import type { CalculoOrcamento, DetalheLead, Levantamento, NivelPacote } from "@/hooks/bmg/tiposF2";
import type { ConteudoProposta } from "@/hooks/bmg/tiposF2d";
import { gerarProposta, type PropostaGerada } from "./gerarProposta";

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const n = (v: unknown): number | null => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const s = (v: unknown): string | null => (typeof v === "string" ? v : v == null ? null : String(v));

/** O DetalheLead completo (com vazios) a partir do `detalhe` congelado. */
export function detalheDoConteudo(c: ConteudoProposta): DetalheLead {
  const d = obj(c.detalhe);
  const l = obj(d.lead);
  const lv = obj(d.levantamento);
  const oper = obj(lv.oper);
  const conc = obj(lv.conc);
  const dg = obj(d.diagnostico);
  const orc = obj(d.orcamento);
  const calc = obj(orc.calculo);
  const pr = obj(d.proposta);
  const resumo = c.resumo;
  const recomendado = (s(orc.pacote_escolhido) ?? resumo.recomendado ?? "Better") as NivelPacote;
  const pacotes = (arr<Record<string, unknown>>(calc.pacotes).length ? arr<Record<string, unknown>>(calc.pacotes) : (resumo.pacotes as unknown as Record<string, unknown>[]));

  const levantamento: Levantamento = {
    oper: { utilizadores: n(oper.utilizadores), dias: n(oper.dias), wc: null, cestos: null, contentores: null, garagem_m2: null, alcatifa_m2: null, distancia_km: null },
    fm_reporting: s(lv.fm_reporting),
    conc: { postos: n(conc.postos), horas_dia: n(conc.horas_dia), dias_semana: n(conc.dias_semana), seguranca_noturna: conc.seguranca_noturna == null ? null : !!conc.seguranca_noturna },
    trans: { nivel: null, janelas: null, fronteira: null },
    zonas: arr<Record<string, unknown>>(lv.zonas).map((z) => ({ zona: s(z.zona), area_m2: n(z.area_m2), cenario: null, vezes_semana: n(z.vezes_semana) })),
    fm_tarefas: arr<Record<string, unknown>>(lv.fm_tarefas).map((t) => ({ tarefa: s(t.tarefa), vezes_ano: n(t.vezes_ano), horas: null })),
    sistemas: arr<Record<string, unknown>>(lv.sistemas).map((x) => ({
      sistema: s(x.sistema) ?? "", rotulo: s(x.rotulo) ?? undefined, existe: "sim" as const, unidades: n(x.unidades),
      executa: (x.executa === "bm24" || x.executa === "subcontrato" ? x.executa : null) as "bm24" | "subcontrato" | null,
      visitas_ano: null, horas_visita: null, euro_visita: null,
    })),
    fotos: [],
    completude: { itens: [], pct: 0, em_falta: [] },
  };

  const calculo: CalculoOrcamento = {
    disponivel: pacotes.length > 0,
    motivo: null,
    aviso_valores_exemplo: false,
    pacotes: pacotes.map((p) => ({
      nivel: s(p.nivel) as NivelPacote, nome: s(p.nome) ?? s(p.nivel) ?? "", descricao: s(p.descricao), modo: "automatica" as const, ajustado: false,
      servicos: arr<string>(p.servicos) as CalculoOrcamento["pacotes"][number]["servicos"],
      custo_proprio: 0, subcontratos: 0, margem_pct: 0, desconto_pct: n(p.desconto_pct) ?? 0,
      preco_mensal: n(p.preco_mensal) ?? 0, preco_anual: n(p.preco_anual) ?? 0, margem_efetiva: 0,
      cor: "verde" as const, autorizado: false, autorizacao: null, precisa_autorizacao: false, abaixo_piso: false, verde: !!p.pode_aceitar,
    })),
    escolhido: recomendado,
    preco_escolhido: n(calc.preco_escolhido) ?? resumo.preco_recomendado,
    controlo_verde: true,
    contratos_previstos: arr<Record<string, unknown>>(calc.contratos_previstos).map((k) => ({
      servico_codigo: s(k.servico_codigo) as "S1", servico_nome: s(k.servico_nome) ?? "", organization_id: "", empresa: s(k.empresa),
      valor_mensal: 0, sla_urgente_h: n(k.sla_urgente_h), sla_normal_h: n(k.sla_normal_h),
    })) as CalculoOrcamento["contratos_previstos"],
    congelado: true,
  } as CalculoOrcamento;

  return {
    lead: {
      id: s(l.id) ?? "", numero: s(l.numero) ?? resumo.numero ?? "", organization_id: "", nome: s(l.nome) ?? resumo.nome ?? "",
      contacto_nome: s(l.contacto_nome) ?? resumo.contacto_nome ?? "", contacto_funcao: s(l.contacto_funcao) ?? resumo.contacto_funcao,
      telefone: null, email: null, origem: null, direcao: "inbound", decisor_cargo: s(l.decisor_cargo), nicho: null,
      modelo: l.modelo === "residencial" ? "residencial" : "corporate", localizacao: s(l.localizacao), zona: s(l.zona), lat: null, lng: null,
      pisos: n(l.pisos) ?? 0, caves: n(l.caves) ?? 0, fracoes_por_piso: n(l.fracoes_por_piso) ?? 2, estilo: s(l.estilo) ?? "moderno",
      nivel: s(l.nivel) ?? "", servicos: arr<string>(l.servicos) as DetalheLead["lead"]["servicos"], etapa: "followup_r3",
      etapa_idx: 0, etapa_desde: "", coluna: "followup_r3", classificacao: null, motivo_classificacao: null,
      resultado: null, responsavel_pessoa_id: null, responsavel_nome: s(l.responsavel_nome) ?? resumo.responsavel_nome, proxima_acao: null,
      r1_em: null, visita_em: null, notas: s(l.notas), demo: false, created_at: "", updated_at: "",
    },
    qualificacao: {
      icp: [], sql: arr<Record<string, unknown>>(obj(d.qualificacao).sql).map((q) => ({ chave: s(q.chave) ?? "", texto: "", resposta: q.resposta === "sim" ? "sim" as const : null })),
      icp_estado: "ok" as DetalheLead["qualificacao"]["icp_estado"], sql_estado: "ok" as DetalheLead["qualificacao"]["sql_estado"], pode_agendar_visita: false,
    },
    levantamento,
    diagnostico: { problemas: s(dg.problemas), solucao: s(dg.solucao), resultado: s(dg.resultado), ok: true },
    orcamento: { margens: { Good: 0, Better: 0, Best: 0 }, pacote_escolhido: recomendado, pacotes_ajuste: null, congelado: true, congelado_em: null, calculo },
    proposta: {
      id: s(pr.id) ?? "", versao: n(pr.versao) ?? resumo.proposta_versao ?? 1, estado: "apresentada", slides: [], slides_prontos: 13,
      r2_em: s(pr.r2_em) ?? resumo.r2_em, apresentada_em: s(pr.apresentada_em) ?? resumo.apresentada_em, valida_ate: s(pr.valida_ate) ?? resumo.valida_ate,
      d_mais: null, alerta_d30: false, preco_mensal: null, pacote: recomendado, followups: [], versoes_anteriores: 0,
    },
    fecho: { resultado: null, fechada_em: null, motivo: null, fase: null, concorrente: null, edificio_id: null, edificio_nome: null, arranque_em: null, avaliacao_em: null, contratos: [] },
    reativacoes: [], bloqueios_avancar: [], proxima_etapa: null, historico: [],
    permissoes: { pode_editar: false, pode_autorizar: false, ve_custos: false, orcamento_bloqueado: true },
  };
}

/** A proposta congelada: o gerador sobre o detalhe congelado + os textos gerados gravados; `ajustes` = os textos do comercial. */
export function propostaDoConteudo(c: ConteudoProposta): { p: PropostaGerada; ajustes: Record<string, string> } {
  const base = gerarProposta(detalheDoConteudo(c));
  const gerados = obj(c.gerados) as Record<string, string>;
  const p: PropostaGerada = { ...base, apresentada: true, valoresExemplo: false, textos: { ...base.textos, ...gerados } };
  const ajustes = Object.fromEntries(Object.entries(obj(c.textos)).filter(([, v]) => typeof v === "string")) as Record<string, string>;
  return { p, ajustes };
}
