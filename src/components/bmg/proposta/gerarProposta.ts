// BMG-Services (16/12): o gerador da proposta. Lê a ficha da lead (bmg_ler_lead: lead, qualificação, levantamento, diagnóstico,
// orçamento, proposta) e devolve o conteúdo dos 13 diapositivos: os textos gerados (que o comercial pode ajustar, por chave) e os
// dados estruturados (factos do edifício, âmbito, SLA, pacotes). Função pura: o mesmo detalhe dá sempre a mesma proposta.
// Os pacotes são copiados campo a campo (nível, nome, descrição, serviços, preço mensal/anual, desconto): custos, margens,
// semáforo e autorizações NUNCA entram. Um dado em falta fica null e o diapositivo mostra «A preencher».
import type { CodigoServico, DetalheLead, NivelPacote } from "@/hooks/bmg/tiposF2";
import { fData } from "../pecas";
import {
  COMPROMISSO_3_MESES, CONDICOES, EMPRESAS, EQUIPA, FASES_ARRANQUE, FRASE_FECHO, INCLUI, MODELO_FM, NAO_INCLUIDO, NAO_INCLUIDO_GERAL, PROXIMOS_PASSOS,
  QUEM_SOMOS,
} from "./textosBmg";

export interface PacoteCliente {
  nivel: NivelPacote;
  nome: string;
  descricao: string | null;
  servicos: CodigoServico[];
  preco_mensal: number;
  preco_anual: number;
  desconto_pct: number;
  recomendado: boolean;
}

export interface LinhaSla { codigo: CodigoServico; servico: string; empresa: string; urgente_h: number | null; normal_h: number | null }
export interface Facto { rotulo: string; valor: string; sub?: string }

export interface PropostaGerada {
  leadId: string;
  numero: string;
  versao: number;
  nome: string;
  data: string;
  /** «dd/mm/aaaa» ou o texto «30 dias a contar da apresentação». */
  validade: string;
  apresentada: boolean;
  fachada: { pisos: number; fracoes_por_piso: number; estilo: string };
  /** O âmbito: S1 sempre e os serviços do pacote recomendado (ou os pedidos). */
  servicos: CodigoServico[];
  pacotes: PacoteCliente[] | null;
  recomendado: NivelPacote;
  valoresExemplo: boolean;
  sla: LinhaSla[];
  factos: Facto[];
  /** Linhas do diapositivo 04 (até 4). */
  linhas04: number;
  /** Os textos gerados, por chave (null = a preencher). */
  textos: Record<string, string | null>;
}

const ORDEM: readonly CodigoServico[] = ["S1", "S2", "S3", "S4"];
const nf = (n: number) => n.toLocaleString("pt-PT", { maximumFractionDigits: 1 });
const vazio = (s: string | null | undefined) => !s || !s.trim();

/** «a; b\n- c» → ["a", "b", "c"]. */
export function partes(t: string | null | undefined): string[] {
  if (vazio(t)) return [];
  return t!.split(/\r?\n|;|•/).map((x) => x.replace(/^\s*(?:[-–—*·]|\d+[.)])\s*/, "").trim()).filter(Boolean);
}

/** A 1.ª frase das notas (a frase do cliente na R1) e o resto. */
function frase(t: string | null | undefined): [string | null, string[]] {
  const ls = partes(t);
  if (!ls.length) return [null, []];
  const [a, ...r] = ls;
  return [a!.replace(/^[«"“]|[»"”]$/g, ""), r];
}

/** O que ouvimos dos critérios SQL respondidos «sim» (o texto vai para o cliente, não a pergunta interna). */
const OUVIMOS_SQL: Record<string, (d: DetalheLead) => string> = {
  decisao: () => "Querem decidir nos próximos 30 a 90 dias.",
  urgencia: () => "Há urgência real em resolver a gestão do edifício.",
  decisor: (d) => `A decisão envolve diretamente ${d.lead.decisor_cargo ? `o ${d.lead.decisor_cargo}` : "quem decide"}.`,
  abertura: () => "Estão abertos a uma proposta integrada.",
  proximo: () => "O próximo passo ficou definido em conjunto.",
};

function listaServico(cod: CodigoServico, d: DetalheLead): string[] {
  const lv = d.levantamento;
  if (cod === "S1") {
    const t = lv.fm_tarefas.filter((x) => !vazio(x.tarefa)).map((x) => `${x.tarefa}${x.vezes_ano ? ` · ${nf(x.vezes_ano)}×/ano` : ""}`);
    return [...t.slice(0, 4), ...(vazio(lv.fm_reporting) ? [] : [`Reporting: ${lv.fm_reporting}`])];
  }
  if (cod === "S2") {
    return lv.sistemas.filter((s) => s.existe === "sim").slice(0, 6).map((s) =>
      `${s.rotulo ?? s.sistema}${s.unidades ? ` (${nf(s.unidades)})` : ""}${s.executa === "subcontrato" ? " · parceiro homologado" : ""}`);
  }
  if (cod === "S3") {
    return lv.zonas.filter((z) => !vazio(z.zona) || z.area_m2).slice(0, 5).map((z) =>
      [z.zona || "Zona", z.area_m2 ? `${nf(z.area_m2)} m²` : null, z.vezes_semana ? `${nf(z.vezes_semana)}×/semana` : null].filter(Boolean).join(" · "));
  }
  const c = lv.conc;
  const r: string[] = [];
  if (c.postos) r.push(`${nf(c.postos)} ${c.postos === 1 ? "posto" : "postos"}${c.horas_dia ? ` · ${nf(c.horas_dia)} h/dia` : ""}${c.dias_semana ? ` · ${nf(c.dias_semana)} dias/semana` : ""}`);
  if (c.seguranca_noturna) r.push("Segurança noturna (parceiro homologado)");
  return r;
}

export function gerarProposta(d: DetalheLead, hoje: Date = new Date()): PropostaGerada {
  const l = d.lead;
  const pr = d.proposta;
  const c = d.orcamento.calculo;
  const lv = d.levantamento;
  const recomendado = d.orcamento.pacote_escolhido ?? "Better";

  const pacotes: PacoteCliente[] | null = c?.disponivel && c.pacotes?.length
    ? c.pacotes.map((p) => ({
      nivel: p.nivel, nome: p.nome || p.nivel, descricao: p.descricao ?? null, servicos: [...p.servicos],
      preco_mensal: p.preco_mensal, preco_anual: p.preco_anual, desconto_pct: p.desconto_pct ?? 0, recomendado: p.nivel === recomendado,
    }))
    : null;
  const pk = pacotes?.find((p) => p.recomendado) ?? null;
  const pedidos = new Set<CodigoServico>(["S1", ...(l.servicos ?? []), ...(pk?.servicos ?? [])]);
  const servicos = ORDEM.filter((s) => pedidos.has(s));

  const sla: LinhaSla[] = (c?.contratos_previstos ?? []).filter((k) => servicos.includes(k.servico_codigo)).map((k) => ({
    codigo: k.servico_codigo, servico: EMPRESAS[k.servico_codigo]?.servico ?? k.servico_nome, empresa: k.empresa ?? EMPRESAS[k.servico_codigo]?.empresa ?? "—",
    urgente_h: k.sla_urgente_h ?? null, normal_h: k.sla_normal_h ?? null,
  }));

  const area = lv.zonas.reduce((a, z) => a + (Number(z.area_m2) || 0), 0);
  const sistemas = lv.sistemas.filter((s) => s.existe === "sim").length;
  const factos: Facto[] = [];
  if (l.pisos || l.caves) factos.push({ rotulo: "Pisos", valor: nf(l.pisos ?? 0), sub: l.caves ? `e ${nf(l.caves)} ${l.caves === 1 ? "cave" : "caves"}` : undefined });
  if (area > 0) factos.push({ rotulo: "Área de limpeza", valor: `${nf(area)} m²`, sub: `${lv.zonas.length} ${lv.zonas.length === 1 ? "zona" : "zonas"}` });
  if (lv.oper.utilizadores) factos.push({ rotulo: "Utilizadores por dia", valor: nf(lv.oper.utilizadores), sub: lv.oper.dias ? `${nf(lv.oper.dias)} dias por semana` : undefined });
  if (sistemas) factos.push({ rotulo: "Sistemas técnicos", valor: nf(sistemas), sub: "identificados na visita" });
  if (lv.conc.postos) factos.push({ rotulo: "Postos de concierge", valor: nf(lv.conc.postos), sub: lv.conc.horas_dia ? `${nf(lv.conc.horas_dia)} h por dia` : undefined });

  const [citacao, restoNotas] = frase(l.notas);
  const ouvimos = [
    ...restoNotas,
    ...d.qualificacao.sql.filter((q) => q.resposta === "sim" && OUVIMOS_SQL[q.chave]).map((q) => OUVIMOS_SQL[q.chave]!(d)),
  ].slice(0, 5);

  const probs = partes(d.diagnostico.problemas);
  const sols = partes(d.diagnostico.solucao);
  const res = partes(d.diagnostico.resultado);
  const linhas04 = Math.min(4, Math.max(1, probs.length, sols.length, res.length));

  const morada = [l.localizacao, l.zona].filter((x) => !vazio(x)).join(" · ");
  const para = vazio(l.contacto_nome) ? null : `Preparada para ${l.contacto_nome}${vazio(l.contacto_funcao) ? "" : `, ${l.contacto_funcao}`}`;
  const modelo = l.modelo === "residencial" ? "residencial" : "corporate";

  const textos: Record<string, string | null> = {
    "s01.kicker": "Proposta de serviços · Facility Management integrado",
    "s01.titulo": l.nome || null,
    "s01.morada": morada || null,
    "s01.para": para,

    "s02.titulo": "Um só parceiro para todo o edifício",
    "s02.texto": QUEM_SOMOS.texto,
    "s02.resumo": QUEM_SOMOS.resumo,
    "s02.citacao": QUEM_SOMOS.citacao,
    ...Object.fromEntries(QUEM_SOMOS.argumentos.map((a, k) => [`s02.arg${k + 1}`, a.texto])),

    "s03.titulo": "O que ouvimos",
    "s03.citacao": citacao,
    "s03.ouvimos": ouvimos.length ? ouvimos.join("\n") : null,

    "s04.titulo": "Cada problema com a sua solução",
    ...Object.fromEntries(Array.from({ length: linhas04 }, (_, k) => [
      [`s04.p${k + 1}`, probs[k] ?? null], [`s04.s${k + 1}`, sols[k] ?? null], [`s04.r${k + 1}`, res[k] ?? null],
    ]).flat()),

    "s05.titulo": servicos.length > 1 ? `${servicos.length} serviços, um só contrato de gestão` : "O âmbito dos serviços",
    ...Object.fromEntries(servicos.map((s) => [`s05.${s}`, [...listaServico(s, d), ...INCLUI[s]].slice(0, servicos.length > 3 ? 4 : 5).join("\n")])),
    "s05.exclui": servicos.includes("S2") ? NAO_INCLUIDO : NAO_INCLUIDO_GERAL,

    "s06.titulo": "Um interlocutor único que responde pelo edifício",
    "s06.texto": MODELO_FM[modelo],
    ...Object.fromEntries(MODELO_FM.pilares.map((p, k) => [`s06.pilar${k + 1}`, p.texto])),

    "s07.titulo": "Equipa e organização",
    "s07.direcao": EQUIPA.direcaoTexto,
    "s07.gestor": `${EQUIPA.gestorTexto} Nome indicado na adjudicação.`,
    "s07.comercial": vazio(l.responsavel_nome) ? null : `${l.responsavel_nome}, responsável comercial até ao arranque`,
    ...Object.fromEntries(servicos.map((s) => [`s07.${s}`, EQUIPA.porServico[s]])),
    "s07.nota": EQUIPA.nota,

    "s08.titulo": "Níveis de serviço contratualizados",
    "s08.texto": "Os tempos de resposta ficam escritos no contrato de cada serviço, de acordo com os critérios e o standard deste edifício. Prometemos exatamente o que entregamos.",
    "s08.piquete": l.servicos.includes("S2") || servicos.includes("S2")
      ? "Piquete e corretiva: 30 €/hora em dias úteis das 09h às 18h; 60 €/hora fora desse horário, aos sábados, domingos e feriados; deslocação fixa de 35 €. Valores atualizados anualmente."
      : "Urgências: o gestor atua de imediato em risco de segurança e comunica depois. Nenhum assunto fica sem resposta.",

    "s09.titulo": "Os primeiros 90 dias",
    ...Object.fromEntries(FASES_ARRANQUE.map((f, k) => [`s09.f${k + 1}`, f.texto])),
    "s09.nota": COMPROMISSO_3_MESES,

    "s10.titulo": "O que se mede, prova-se todos os meses",
    "s10.texto": "Recebe um relatório mensal com o estado do espaço, as ocorrências, os riscos e as decisões que dependem de si, apresentado em reunião.",
    "s10.reporting": vazio(lv.fm_reporting) ? null : `O que nos pediu: ${lv.fm_reporting}`,

    "s11.titulo": "Investimento",
    "s11.recomendacao": pk ? `Recomendamos o pacote ${pk.nome}: ${pk.descricao ?? "o equilíbrio certo entre âmbito e investimento para este edifício"}.` : null,
    "s11.nota": "Valores mensais. Os valores mantêm-se durante a validade desta proposta.",

    "s12.titulo": "Condições contratuais",
    ...Object.fromEntries(CONDICOES.map((x, k) => [`s12.c${k + 1}`, x.texto])),

    "s13.titulo": "Próximos passos",
    "s13.passos": PROXIMOS_PASSOS.join("\n"),
    "s13.frase": FRASE_FECHO,
    "s13.contacto": vazio(l.responsavel_nome) ? null : l.responsavel_nome,
    "s13.contactoDados": null,
  };

  return {
    leadId: l.id,
    numero: l.numero,
    versao: pr?.versao ?? 1,
    nome: l.nome,
    data: fData(pr?.apresentada_em ?? pr?.r2_em ?? hoje.toISOString()),
    validade: pr?.valida_ate ? `até ${fData(pr.valida_ate)}` : "30 dias a contar da apresentação",
    apresentada: pr?.estado === "apresentada",
    fachada: { pisos: l.pisos ?? 4, fracoes_por_piso: l.fracoes_por_piso ?? 2, estilo: l.estilo || "moderno" },
    servicos,
    pacotes,
    recomendado,
    valoresExemplo: !!c?.aviso_valores_exemplo,
    sla,
    factos,
    linhas04,
    textos,
  };
}
