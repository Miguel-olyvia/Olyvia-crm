// Do contrato à obra (14/10/2026, refeito a 16/10). O circuito:
//   · Contrato assinado (ou venda direta aceite) → só o Plano da obra (do plano do orçamento, por aprovar). Encomenda nenhuma.
//   · Pagamento validado (Financeiro) → o recibo e, logo, a Encomenda de cliente, emitida sozinha no Inventário novo (inventario/ponteNegocios.ts):
//     lá se reserva o stock (FIFO) e o que falta vai à encomenda ao fornecedor preferencial. Ninguém a aprova: já está paga.
//   · Plano aprovado (Operações), com os técnicos e as férias: só depois do pagamento.
//   · Arrancar a obra (Operações), 19/10: com o pagamento validado, o plano aprovado e os materiais garantidos no Inventário: a encomenda de cliente
//     emitida e não eliminada, nenhuma linha sem fornecedor, nenhuma encomenda a fornecedor por aprovar ou por receber, e cada linha saída, pronta a
//     sair no armazém ou a bordo da carrinha (o critério da Frota para carregar). As obras antigas do exemplo (encomenda sem ref) não bloqueiam.
// O cartão do negócio só lê o estado da encomenda no Inventário (reservada, encomendada ao fornecedor, saída).
import { resumoErp } from "./erpEticadata";
import { itemCatalogo, normal } from "./catalogo";
import { DIAS, LINHAS, PAPEIS, TECS, calcMats, acertoDoValorPendente, conflitos, difDoAcerto, retificacaoPorPagar, diaDeFerias, eur, margemSemAdenda, medidasEPlanoAbertos, mudancasDeValor, nfmt, pct, r2, type Estado, type Negocio, type Papel, type Plano, type Servico, type StockKey, type Tarefa } from "./motor";
import { custosDe, perfilIdDe, receitaDe } from "./v2/custosModelo";
import { HORAS_DIA, TAREFA_DEMOLICAO, type AjustarDias, type TarefaPrevista } from "./ganttOrcamento";
import { analiseGestoraLigada, aplicarAnaliseGestora, faseDaGestora } from "./analiseGestora";
import type { FaseObra } from "./fasesObra";
import { aprender, chaveLicao, diasComLicao, type Aprendizagem } from "./aprendizagemMotor";
import { aplicarLicoesPlano, aprenderPlanos } from "./aprendizagemPlano";
import { PERFIL_DO_SK, tecnicosDoPerfil } from "./equipa/tecnicos";
import { equipaDe } from "./equipa/equipasObra";
import { dataCurta, deIso, diasDaObra, iniciosRapidos, isoDia, planoObra, proximoUtil } from "./planoObra";
import { precoProduto } from "./produtosVisita";
import { faltaMateriais, posDaInicial, resumoEcNegocio, textoResumoEc, type ResumoEcNeg } from "./inventario/ponteNegocios";
import { lerInventario } from "./inventario/loja";
import { faltaMateriaisReal, prontidaoDe, textoProntidaoReal, usarProntidao } from "./inventario/prontidaoReal";
import { faltaPorFalha, textoPorFalha } from "./real/inventarioReal";
import { lerVersao } from "./versaoPrototipo";
import { supervisorDeMedidas } from "./supervisoresMedidas";
import type { Inventario } from "./inventario/tipos";
import { assinadas, diasAdenda, faturasAdenda, nomeParcela, parcelasAdenda, primeiraPaga, type Adenda } from "./adendas";
import { ecDaAdenda, linhasDaEc, porEncomendarDe, totaisDaEc } from "./encomendasAjuste";
import { nomeDaParcela, parcelaDoArranquePorPagar, parcelasNoFinanceiro, type Parcela } from "./parcelas";
import { diasSemTrabalho, trabalhaNoDia, type ParteBarra } from "./partesBarra";

/* ------------------------------------------------------------------ a encomenda de cliente */
export interface LinhaEc {
  n: string; q: number; un: string;
  /** Material do modelo (com chave de stock) ou produto escolhido na visita. */
  de: "material" | "produto";
  k?: StockKey;
  /** Quanto o Inventário reservou do stock ao emitir e quanto faltava (foi ao fornecedor). O estado vivo lê-se no Inventário. */
  res: number; falta: number;
  /** Custo e preço por unidade (€, sem IVA): a estimativa de materiais do orçamento repartida pelas linhas; nos produtos, os do Catálogo. */
  custo: number; preco: number;
  /** Produto da visita: o id no Catálogo (o produto no Inventário faz-se a partir dele). */
  id?: string;
}
export interface EncCliente {
  /** EC-<id do negócio>: o mesmo número no Inventário. As das obras antigas do exemplo têm o número de antes ("EC 2026/001"). */
  n: string; estado: "emitida"; criada: string;
  linhas: LinhaEc[];
  /** O valor dos materiais e produtos na proposta (sem IVA). */
  valor: number;
  /** O custo das linhas (o que a empresa paga). */
  custo: number;
  /** A origem no Inventário ("CT 2026/<id>" ou "VD 2026/<id>"): a encomenda vive lá. Sem ela, é de uma obra antiga do exemplo (antes do Inventário novo). */
  ref?: string;
  /** Quem a emitiu (ao validar o pagamento) e quando. */
  emitida?: { por: string; q: string };
  /** F3 (28/10): numa organização real, a encomenda de cliente do CRM (client_contracts.id; n é o order_number). Vive nas Encomendas de
   *  cliente da Olyvia, não no Inventário de exemplo: a prontidão lê-se de lá (inventario/prontidaoReal.ts). */
  contrato?: string;
}
/** 21/10: uma encomenda de cliente de ajuste (EC-<id>-A1): os materiais novos de uma tarefa nova, de uma adenda ou mudados à mão
 *  depois da inicial (encomendasAjuste.ts). Vive no Inventário como a inicial; anulada se as tarefas dela saíram antes de alguma coisa sair. */
export interface EcAjuste extends EncCliente { motivo: string; anulada?: string;
  /** 21/10: a adenda que a originou (o número, "AD 2026/1027-1"): emitida quando o Financeiro validou o pagamento dessa adenda */
  adenda?: string }

/** Os fornecedores de exemplo (o real virá das Compras); o sugerido é pelo tipo de obra. */
export const FORNECEDORES = ["Cerâmica do Centro (exemplo)", "Sanitários do Tejo (exemplo)", "Madeiras e Cozinhas (exemplo)"];
export const fornecedorSugerido = (d: Negocio) => (d.linha === "coz" ? FORNECEDORES[2] : FORNECEDORES[0]);

/** A encomenda de cliente: os materiais do modelo (pelas medidas) e os produtos escolhidos na visita (menos os que o cliente fornece). */
/** O custo por unidade guarda 4 casas: os totais (custo × quantidade) batem com o orçamento ao cêntimo. */
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

/** A parte da estimativa de materiais (LINHAS.mat.partes) a que um material pertence, pelo nome. */
function parteDe(nome: string, partes: { d: string }[]): number {
  const s = normal(nome);
  const chave = /parede/.test(s) ? /parede/ : /pavimento/.test(s) ? /pavimento/ : /sanita|base de duche|louca|torneira/.test(s) ? /louca|torneira/ : /move|bancada/.test(s) ? /move|bancada/ : /cola|cimento/.test(s) ? /cola|pequeno/ : null;
  const i = chave ? partes.findIndex((p) => chave.test(normal(p.d))) : -1;
  return i >= 0 ? i : partes.findIndex((p) => /pequeno|cola/.test(normal(p.d)));
}

/** O custo e o preço por unidade dos materiais do modelo: a linha de materiais do orçamento (o que o cliente aceitou) repartida
 *  pelas partes da estimativa e, dentro de cada parte, em partes iguais pelos materiais que lhe pertencem. */
export function custosDosMateriais(d: Negocio, mats: { n: string; q: number }[]): { custo: number; preco: number }[] {
  const L = LINHAS[d.linha], partes = L.mat.partes ?? [];
  const linha = d.orc?.linhas.find((l) => l.t === "mat" && l.d === L.mat.d);
  const custoTot = linha && linha.t === "mat" ? linha.custo : L.mat.custo, precoTot = linha && linha.t === "mat" ? linha.preco : L.mat.preco;
  if (!partes.length) return mats.map((x) => ({ custo: r4(custoTot / mats.length / (x.q || 1)), preco: r4(precoTot / mats.length / (x.q || 1)) }));
  const idx = mats.map((x) => parteDe(x.n, partes));
  // as partes sem material nenhum (ex.: torneira e pequeno material sem linha própria) vão para as que têm, na proporção
  const usadas = partes.map((_, i) => idx.includes(i));
  const pesoUsado = partes.reduce((a, p, i) => a + (usadas[i] ? (p as { peso: number }).peso : 0), 0) || 1;
  return mats.map((x, j) => {
    const i = idx[j];
    if (i < 0) return { custo: 0, preco: 0 };
    const quota = (partes[i] as { peso: number }).peso / pesoUsado / idx.filter((y) => y === i).length;
    return { custo: r4((custoTot * quota) / (x.q || 1)), preco: r4((precoTot * quota) / (x.q || 1)) };
  });
}

export function gerarEncCliente(d: Negocio, S: Estado, n: string, quando: string): EncCliente {
  const mats = calcMats(d, S, false).filter((x) => x.q > 0);
  const prods = (d.visita.prod ?? []).filter((p) => !p.cliente && p.q > 0);
  const cm = custosDosMateriais(d, mats);
  const linhas: LinhaEc[] = [
    ...mats.map((x, j) => ({ n: x.n, q: r2(x.q), un: x.un, de: "material" as const, k: x.k, res: r2(x.res), falta: r2(x.falta), ...cm[j] })),
    // os produtos da visita compram-se para esta obra: não há stock deles
    ...prods.map((p) => ({ n: p.n, q: p.q, un: p.un, de: "produto" as const, res: 0, falta: p.q, custo: r2(p.custo), preco: r2(precoProduto(p) / (p.q || 1)), id: p.id })),
  ];
  const valor = linhas.reduce((a, x) => a + x.preco * x.q, 0), custo = linhas.reduce((a, x) => a + x.custo * x.q, 0);
  return { n, estado: "emitida", criada: quando, linhas, valor: r2(valor), custo: r2(custo) };
}

/* ------------------------------------------------------------------ 9/11: o fluxo novo da obra */
// Rúben (9/11, e de novo a 12/11: «a validação das medidas das obras e a validação do plano da obra só vêm depois do Financeiro»): proposta
// aceite → Financeiro (fatura e pagamento validado) → o supervisor retifica as medidas e as Operações validam e ajustam o plano (ao mesmo
// tempo) → contrato assinado → encomenda de cliente (e a fornecedor) e tudo recebido → início da obra. Se as medidas ou o plano mudarem o
// valor, uma adenda depois do contrato (o acerto). A venda direta não tem obra a medir nem contrato.
/** 19/11 (auditoria): o dia a partir do qual as medidas aceites vêm antes do plano e da encomenda de cliente (no ecrã e na base:
 *  20270123050000, fn_neg_medidas_aceites). As encomendas emitidas antes disso são do fluxo antigo. */
export const MEDIDAS_ANTES_DO_PLANO = "2026-11-19";
/** O dia (aaaa-mm-dd) de uma data do motor: «aaaa-mm-dd…» ou «dd/mm[ hh:mm]» (as lidas da base, deIso, e as do exemplo). As datas sem ano
 *  são de 2026 de setembro a dezembro (a Emylia começou em setembro de 2026) e de 2027 nos outros meses. «hoje …» não tem dia: null. */
export function diaDaData(q: string | null | undefined): string | null {
  if (!q) return null;
  const s = q.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(?:[a-zç]{3}\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/i.exec(s);
  if (!m) return null;
  const mes = +m[2], ano = m[3] ? +m[3] : mes >= 9 ? 2026 : 2027;
  return `${ano}-${String(mes).padStart(2, "0")}-${String(+m[1]).padStart(2, "0")}`;
}
/** 19/11 (auditoria): a encomenda de cliente é do fluxo antigo, de antes de as medidas aceites serem precisas: as obras antigas do exemplo
 *  (sem origem no Inventário nem contrato na base, o mesmo critério dos materiais: «encomenda sem ref») e as emitidas antes de
 *  MEDIDAS_ANTES_DO_PLANO. As do fluxo novo (emitidas no protótipo agora, ou pela base desde 19/11) não contam como medidas aceites. */
export function ecDoFluxoAntigo(d: Pick<Negocio, "obra">): boolean {
  const ec = d.obra.ec;
  if (!ec) return false;
  if (!ec.ref && !ec.contrato) return true;
  const dia = diaDaData(ec.emitida?.q ?? ec.criada);
  return !!dia && dia < MEDIDAS_ANTES_DO_PLANO;
}
/** As medidas retificadas pelo supervisor e aceites (o primeiro passo da Obra). A venda direta não tem obra a medir. 19/11 (auditoria): a
 *  encomenda de cliente só conta nos negócios do fluxo antigo (ecDoFluxoAntigo); antes contava qualquer uma e um plano aprovado sem as
 *  medidas deixava-as dadas como aceites. */
// 9/12: na obra importada (Operações à parte) as medidas são as do contrato: não há retificação a aceitar antes do plano
export const retificacaoAceite = (d: Negocio): boolean => !!d.f.retif_aceite || !!d.orc?.vendaDireta || !!d.opsIndependente || ecDoFluxoAntigo(d);
/** 19/11 (auditoria): quem vai medir ao local (d.f.supervisor_medidas): uma pessoa do RH, pelo id (o mesmo dos técnicos de obra, TECS, que
 *  o Hoje do técnico e a página Técnicos usam). Antes era um nome no campo «Responsável de obra» e ninguém era avisado. */
export const supervisorDasMedidas = (d: Pick<Negocio, "f">): { id: string; n: string } | null => {
  const id = d.f.supervisor_medidas;
  if (!id) return null;
  // 23/11 (M7): ou um supervisor/gestor de obra (supervisoresMedidas.ts, de neg_gestores_obra)
  return TECS.find((x) => x.id === id) ?? supervisorDeMedidas(id) ?? { id, n: "a pessoa escolhida" };
};
/** 19/11: as medidas que esperam por esta pessoa no local (o passo «Medir no local» do Hoje dela): escolhida para medir, com o pagamento
 *  validado e as medidas por aceitar. */
export const medicoesDe = (deals: readonly Negocio[], tec: string): Negocio[] =>
  deals.filter((d) => !d.anulado && !d.perdido && d.f.supervisor_medidas === tec && !d.f.retif_aceite && medidasEPlanoAbertos(d));
/** 19/11: o que falta para as medidas estarem aceites, numa frase (o aviso de «Aprovar o plano» sem elas). */
export function faltaMedirTexto(d: Pick<Negocio, "f">): string {
  const sup = supervisorDasMedidas(d);
  return sup ? `Falta ${sup.n} medir no local e aceitar as medidas no Estúdio das medidas. Depois, aprova-se o plano.`
    : "Falta escolher quem vai medir e aceitar as medidas no local. Depois, aprova-se o plano.";
}
/** O contrato assinado (na venda direta não há contrato). */
export const contratoAssinado = (d: Negocio): boolean => d.orc?.contrato === "assinado" || !!d.orc?.vendaDireta;
/** O plano aprovado pelas Operações (ou já em curso, ou concluído). */
/** 12/11 (Rúben): as medidas retificam-se depois do pagamento validado (de 10/11 a 12/11 foi com a proposta aceite). */
export const podeRetificar = (d: Negocio): boolean => medidasEPlanoAbertos(d);
export const planoAprovadoDe = (d: Negocio): boolean => ["aprovado", "em curso", "concluída"].includes(d.obra.plano?.estado ?? "");

/* ------------------------------------------------------------------ o plano da obra, a partir do orçamento */
/** O ofício de uma tarefa pelo nome (os planos e os serviços de antes, sem o perfil pelo id) → o tipo de técnico (TECS.sk).
 *  22/10: um ofício que não se reconhece fica "" (por atribuir); antes ia para o Montador. */
export function skDaTarefa(perfil: string, nome: string): string {
  const s = normal(`${perfil} ${nome}`);
  if (/demol|servente|entulho|remoc/.test(s)) return "Servente · demolição";
  if (/canaliz|louca|sanit|agua|esgoto|gas/.test(s)) return "Canalizador";
  if (/revest|ladril|pavim|ceram|azulej/.test(s)) return "Ladrilhador";
  if (/carpint|montag|montador|move/.test(s)) return "Montador";
  return "";
}

/** 22/10: o ofício de um serviço (o perfil do Catálogo pelo id): o id e o nome (Tarefa.sk). Sem perfil, o de antes pelo nome. */
export function oficioDoServico(S: Estado, s: Pick<Servico, "perfil" | "n"> & { perfilId?: string }): { perfilId: string; sk: string } {
  const C = custosDe(S), id = perfilIdDe(C, s), p = C.perfis.find((x) => x.id === id);
  if (p) return { perfilId: p.id, sk: p.n };
  const sk = skDaTarefa(s.perfil, s.n);
  return { perfilId: PERFIL_DO_SK[sk] ?? "", sk };
}
/** 22/10: os técnicos de um ofício: os do perfil (pelo id), ou os do mesmo nome nos planos de antes.
 *  30/10: um técnico do RH com vários ofícios conta em todos (tecnicosDoPerfil); antes só contava no primeiro. */
export const tecnicosDoOficio = (t: Pick<Tarefa, "sk"> & { perfilId?: string }) =>
  t.perfilId ? tecnicosDoPerfil(t.perfilId, TECS) : t.sk ? TECS.filter((x) => x.sk === t.sk) : [];
/** O técnico do ofício livre nesses dias (o primeiro; senão o primeiro do ofício; sem técnicos do ofício, ninguém: fica por atribuir). */
export function tecnicoDoOficio(t: Pick<Tarefa, "sk"> & { perfilId?: string }, p: Plano, dia: number, dur: number): string | null {
  const doOficio = tecnicosDoOficio(t);
  return (doOficio.find((x) => diaDeFerias(x, p, dia, dur) == null) ?? doOficio[0])?.id ?? null;
}
/** 22/10: as tarefas do plano sem técnico (o ofício não tem técnicos no RH): ficam por atribuir, com aviso. */
export const porAtribuir = (p: Plano): Tarefa[] => p.tasks.filter((t) => !t.tec && !(t.exec?.estado === "validada"));
/** 30/10: o plano ainda por aprovar que tem tarefas por atribuir (o ofício não tinha técnicos no RH quando se gerou): cada uma fica com um
 *  técnico do ofício que o RH já tem, o livre nesses dias. Os planos aprovados não mudam sozinhos. Devolve quantas tarefas ficaram atribuídas. */
export function atribuirPorAtribuir(p: Plano | null | undefined): number {
  if (!p || p.estado !== "por aprovar") return 0;
  let n = 0;
  for (const t of porAtribuir(p)) {
    const tec = tecnicoDoOficio(t, p, t.dia, t.dur);
    if (tec) { t.tec = tec; n++; }
  }
  return n;
}

/** As tarefas do plano do orçamento (planoObra.ts), em dias úteis, com um técnico do ofício (o que não está de férias).
 *  22/10: o ofício é o perfil do passo da receita (pelo id); sem técnico com esse perfil, a tarefa fica por atribuir (tec null). */
/** 27/11 (Rúben, obra Schroeder: «arranja a obra também sem técnicos, determinam isso depois»): o negócio em que o gestor escolhe os
 *  técnicos depois (f.tecnicos_depois = "Sim"). O plano nasce sem técnicos e a proposta não espera pela agenda deles. */
export const tecnicosDepois = (d: Pick<Negocio, "f">): boolean => d.f?.tecnicos_depois === "Sim";
/** 27/11 (Rúben: «tens de desbloquear a obrigatoriedade de materiais antes de arrancar»): a obra arranca com materiais ainda por receber
 *  (f.arrancar_sem_materiais = "Sim"); os que faltam ficam no plano como «por receber», nas tarefas que os usam. */
export const arrancarSemMateriais = (d: Pick<Negocio, "f">): boolean => d.f?.arrancar_sem_materiais === "Sim";

/** 30/11 (Ricardo: «vamos ter sempre de agrupar: se no mesmo sítio fazemos canalização, é igual seja para casa de banho ou cozinha;
 *  eletricidade igual»): num plano novo, dentro de cada fase, as tarefas do mesmo ofício ficam seguidas na lista (a eletricidade da casa
 *  de banho, a da cozinha e o quadro elétrico juntos; depois a canalização), pela ordem em que cada ofício começa. As datas não mudam
 *  (cada ofício já faz as suas tarefas umas a seguir às outras); só a ordem da lista (Tarefa.ordem), que o gestor pode mudar a arrastar.
 *  Uma fase em que nada muda de lugar fica sem ordem marcada. */
export const oficioDaTarefa = (t: Pick<Tarefa, "sk"> & { perfilId?: string }): string => t.perfilId || t.sk.trim().toLowerCase();
export function agruparPorOficio(p: Pick<Plano, "tasks">): void {
  const fases = [...new Set(p.tasks.map((t) => t.fase ?? 1))];
  for (const f of fases) {
    const L = p.tasks.map((t, i) => ({ t, i })).filter((x) => (x.t.fase ?? 1) === f && x.t.corrige == null).sort((a, b) => a.t.dia - b.t.dia || a.i - b.i);
    const primeiro = new Map<string, number>();
    L.forEach((x, k) => { const o = oficioDaTarefa(x.t); if (o && !primeiro.has(o)) primeiro.set(o, k); });
    const lugar = (x: (typeof L)[number], k: number) => { const o = oficioDaTarefa(x.t); return o ? primeiro.get(o)! : k; };
    const G = L.map((x, k) => ({ x, k })).sort((a, b) => lugar(a.x, a.k) - lugar(b.x, b.k) || a.k - b.k);
    if (G.every((g, k) => g.k === k)) continue;
    G.forEach((g, k) => { g.x.t.ordem = k; });
  }
}
export function planoDoOrcamento(d: Negocio, S: Estado): Plano {
  const C = custosDe(S);
  // 26/11 (etapa 5): o ofício de cada tarefa, igual para a lição e para a tarefa (a chave da lição tem de ser a mesma nos dois lados)
  const oficioDe = (t: Pick<TarefaPrevista, "perfilId" | "perfil" | "nome">) => t.perfilId ? { perfilId: t.perfilId, sk: C.perfis.find((x) => x.id === t.perfilId)?.n ?? t.perfil } : oficioDoServico(S, { perfil: t.perfil, n: t.nome });
  // 26/11 (etapa 5, Rúben: «a plataforma tem de aprender com tudo»): o plano nasce com as durações que as obras anteriores ensinaram
  let licoes: Aprendizagem["licoes"] | null = null;
  try { licoes = aprender(S.deals ?? [], d.id).licoes; } catch { licoes = null; }
  const ajustar: AjustarDias = (t, dias) => {
    if (!licoes?.size) return null;
    const of = oficioDe(t), r = diasComLicao(licoes, chaveLicao(t.chave === TAREFA_DEMOLICAO ? undefined : t.svc ?? t.chave, of.perfilId || of.sk, t.nome), dias);
    return r ? { dias: r.dias, razao: r.licao.razao, obras: r.licao.obras } : null;
  };
  // 11/12 (análise da gestora de obra): a base de duche antes do revestimento; as horas das tarefas que a gestora corrigiu (e as dos
  // rendimentos) fazem os dias. Primeiro gera-se como sempre e corrige-se numa cópia, para saber as horas; depois gera-se outra vez com
  // elas (os dias e a ordem mudam), e as correções ficam no plano a sério, depois das lições das outras obras.
  const gestora = analiseGestoraLigada();
  const faseDe = (t: Pick<TarefaPrevista, "nome">) => (gestora ? faseDaGestora(t.nome) as FaseObra | null : null);
  const montar = (P: ReturnType<typeof planoObra>) => {
    const plano: Plano = { tasks: [], estado: "por aprovar", dia: 0, origem: "orcamento", inicio: d.orc?.inicioObra };
    const chaves: string[] = [];
    // 26/10: as partes de um «MO Modelo» (uma por ofício) já vêm do plano do orçamento (ganttOrcamento.ts: partesPorOficio), cada uma
    // na sua fase e ao lado dos outros serviços: o plano da obra e o do orçamento têm as mesmas tarefas e os mesmos dias
    for (const t of [...P.tarefas].sort((a, b) => a.inicio - b.inicio)) {
      const dia = Math.floor(t.inicio), dur0 = Math.max(1, Math.ceil(t.inicio + t.dias - 1e-9) - dia);
      const sid = t.svc ?? t.chave;
      const of = oficioDe(t);
      const tec = tecnicosDepois(d) ? null : tecnicoDoOficio(of, plano, dia, dur0);
      plano.tasks.push({ nome: t.nome, svcs: t.chave === "demolicao" ? [] : [sid], dia, dur: dur0, sk: of.sk, ...(of.perfilId ? { perfilId: of.perfilId } : {}), h: r2(t.h), tec, fase: t.fase, ini: r2(t.inicio), dias: r2(t.dias),
        ...(t.aprendido ? { aprendido: t.aprendido } : {}) });
      chaves.push(t.chave);
    }
    return { plano, chaves };
  };
  let { plano, chaves } = montar(planoObra(d, S, undefined, ajustar, { faseDe }));
  if (gestora) try {
    const Cg = aplicarAnaliseGestora(structuredClone(plano), d, S);
    const horas = new Map(Cg.map((c) => [chaves[c.ti], { h: c.h, espera: c.espera }]));
    if (horas.size) ({ plano, chaves } = montar(planoObra(d, S, undefined, ajustar, { faseDe, horasDe: (t) => horas.get(t.chave) ?? null })));
  } catch { /* sem a análise, o plano de sempre */ }
  // 2/12 (Rúben: «tudo o que se altera no plano tem de ser aprendido, para a IA fazer planos a partir do contrato bem feitos»): as
  // microtarefas de cada serviço e a preparação antes da demolição, como os gestores as deixaram nas outras obras
  try { aplicarLicoesPlano(plano, S, aprenderPlanos(S.deals ?? [], S, d.id)); } catch { /* sem lições, o plano do Catálogo */ }
  // 11/12: as correções da gestora e os rendimentos (o do técnico, o da equipa dele, o da empresa ou o da gestora, a confirmar)
  if (gestora) try { aplicarAnaliseGestora(plano, d, S, undefined, (t) => ({ tec: t.tec, equipa: t.tec ? equipaDe(t.tec)?.id ?? null : null })); } catch { /* fica sem */ }
  // 9/11: com o dia de início, os técnicos livres (sem outra obra nesses dias, nem outra tarefa desta)
  if (plano.inicio && !tecnicosDepois(d)) escolherTecnicos(plano, ocupacaoDosTecnicos(S, d.id), escolhasDoNegocio(d.f ?? {}));
  agruparPorOficio(plano);
  return plano;
}

/* 9/11 (Rúben: «gerar logo o plano da obra com tudo direitinho, técnicos etc.»): o técnico de cada tarefa é o do ofício livre nesses dias:
   sem férias e sem outra obra (antes só se viam as férias). O plano da visita (planoDaVisita.ts) e o da obra usam esta mesma regra. */
/** Os dias (aaaa-mm-dd) em que cada técnico já está noutra obra (os planos dos outros negócios com datas reais e por acabar). */
/** 11/11 (Rúben: «no print, obra de 16 a 29 dez, não aparecia nada riscado»): o dia em que a obra de outro negócio começa, para a
 *  ocupação. Aprovar o plano grava o início no negócio (f.inicio), não no plano: antes só contava o plano com p.inicio e as obras aprovadas
 *  sem a data mexida à mão não ocupavam ninguém. */
const inicioDaOutra = (d: Pick<Negocio, "f" | "obra">): string | null => d.obra?.plano?.inicio || (d.f?.inicio && /^\d{4}-\d{2}-\d{2}/.test(d.f.inicio) ? d.f.inicio.slice(0, 10) : null);

/* 12/11 (Rúben: «a validação da obra está com as agendas todas lixadas, devia ter agendas disponíveis»). No testarh o plano de uma obra
   de 50 horas ficava com 46 dias úteis: cada técnico aparecia riscado quase todos os dias. Três causas:
   1. contavam os planos ainda «por aprovar» de outros negócios (um rascunho de 70 dias ocupava a equipa toda);
   2. qualquer tarefa ocupava o dia inteiro (20 minutos a montar um espelho tiravam o dia ao técnico);
   3. contavam as tarefas já feitas à espera de validação.
   Agora a agenda de cada técnico conta-se em HORAS por dia útil (HORAS_DIA): só as obras com o plano aprovado ou em curso, só as tarefas por
   fazer, mais os compromissos da agenda real (as visitas do CRM e as tarefas de obras fora dos negócios, definirAgendaExtra). O técnico
   está ocupado para uma tarefa quando as horas que já tem nesse dia mais as da tarefa passam o dia de trabalho. */
/** Os planos que reservam a agenda: aprovados ou em curso (a «concluída» já acabou). O «por aprovar» é um rascunho, exceto com o
 *  pagamento validado: 12/11 (Rúben: medidas e plano só depois do Financeiro) o cliente já pagou e a obra vai acontecer; o plano espera
 *  só pela validação das Operações e os técnicos ficam reservados. */
export const planoOcupa = (p: Pick<Plano, "estado"> | null | undefined, d?: { fin?: { pago?: boolean } }): boolean =>
  p?.estado === "aprovado" || p?.estado === "em curso" || (p?.estado === "por aprovar" && !!d?.fin?.pago);
/** A tarefa ainda ocupa o técnico (não está feita nem validada). */
const tarefaOcupa = (t: Pick<Tarefa, "tec" | "exec">): boolean => !!t.tec && t.exec?.estado !== "validada" && t.exec?.estado !== "feita";
/** As horas por dia de uma tarefa: as horas a dividir pelos dias (sem horas, o dia inteiro). */
// 3/12: com fases, as horas repartem-se só pelos dias de trabalho (os intervalos entre as fases não ocupam)
export const horasPorDia = (t: { h?: number; dur: number; partes?: readonly ParteBarra[] }): number => { const n = t.dur - diasSemTrabalho(t.dur, t.partes); return t.h != null && t.h > 0 && n > 0 ? Math.min(HORAS_DIA, t.h / n) : HORAS_DIA; };

/** Um compromisso da agenda real que não vem do plano de um negócio: uma visita do CRM ou uma tarefa de uma obra (rh_agenda_tecnicos). */
export interface CompromissoAgenda { tec: string; data: string; h: number; nome: string; tarefa: string;
  /** O número do negócio da obra: se o negócio está carregado, conta o plano dele (não se conta duas vezes). */ negocio?: number }
let agendaExtra: readonly CompromissoAgenda[] = [];
export function definirAgendaExtra(c: readonly CompromissoAgenda[] | null): void { agendaExtra = c ?? []; }
export const lerAgendaExtra = (): readonly CompromissoAgenda[] => agendaExtra;

/** O que um técnico tem num dia, fora desta obra: as horas e de onde vêm. */
export interface CargaDia { h: number; itens: { h: number; nome: string; tarefa: string; negocio?: Negocio }[] }
export type CargaTecnicos = Map<string, Map<string, CargaDia>>;

/** A agenda de cada técnico, dia a dia (aaaa-mm-dd), em horas, fora do negócio `exceto`. */
export function cargaDosTecnicos(S: Pick<Estado, "deals">, exceto?: number): CargaTecnicos {
  const out: CargaTecnicos = new Map();
  const juntar = (id: string, iso: string, h: number, nome: string, tarefa: string, negocio?: Negocio) => {
    const m = out.get(id) ?? new Map<string, CargaDia>();
    const c = m.get(iso) ?? { h: 0, itens: [] };
    c.h += h; c.itens.push({ h, nome, tarefa, ...(negocio ? { negocio } : {}) });
    m.set(iso, c); out.set(id, m);
  };
  const ids = new Set<number>();
  for (const d of S.deals ?? []) {
    ids.add(d.id);
    const p = d.obra?.plano;
    const ini = inicioDaOutra(d);
    if (d.id === exceto || d.perdido || !p || !planoOcupa(p, d) || !ini) continue;
    const fim = p.tasks.reduce((a, t) => Math.max(a, t.dia + t.dur), 0);
    if (!fim) continue;
    const ds = diasDaObra(deIso(ini), fim, p.trabalho);
    for (const t of p.tasks) {
      if (!t.tec || !tarefaOcupa(t)) continue;
      const h = horasPorDia(t);
      // 9/11: a equipa vem toda (ou nenhum membro): um membro numa obra ocupa a equipa inteira nesses dias
      for (const id of equipaDe(t.tec)?.membros ?? [t.tec])
        for (let k = t.dia; k < t.dia + t.dur && k < ds.length; k++) if (trabalhaNoDia(t, k)) juntar(id, isoDia(ds[k]), h, d.nome, t.nome, d as Negocio);
    }
  }
  for (const c of agendaExtra) if (c.negocio == null || (c.negocio !== exceto && !ids.has(c.negocio))) juntar(c.tec, c.data, c.h, c.nome, c.tarefa);
  return out;
}

/** 11/12 (desempenho, Operações): a carga dos técnicos fora de cada obra, para muitas obras de seguida. A lista das Operações pedia
 *  `cargaDosTecnicos(S, obra)` uma vez por obra, e cada vez refazia as datas de todas as obras (com ~150 obras, 2 a 2,5 s por desenho).
 *  Aqui as datas fazem-se uma vez; para cada obra só se refazem os dias em que ela entra. O resultado de cada obra tem os mesmos técnicos,
 *  dias, horas e itens (pela mesma ordem) que `cargaDosTecnicos(S, obra)`; só a ordem das chaves dos mapas pode ser outra. Só para ler. */
export function cargasSemCadaObra(S: Pick<Estado, "deals">): (exceto: number) => CargaTecnicos {
  const total = cargaDosTecnicos(S);
  // onde entra cada obra: técnico → dias
  const porObra = new Map<number, Map<string, Set<string>>>();
  for (const [id, m] of total) for (const [iso, c] of m) for (const it of c.itens) {
    if (!it.negocio) continue;
    const o = porObra.get(it.negocio.id) ?? new Map<string, Set<string>>();
    const dias = o.get(id) ?? new Set<string>();
    dias.add(iso); o.set(id, dias); porObra.set(it.negocio.id, o);
  }
  return (exceto) => {
    const minhas = porObra.get(exceto);
    if (!minhas) return total;
    const out: CargaTecnicos = new Map(total);
    for (const [id, dias] of minhas) {
      const m = new Map(total.get(id));
      for (const iso of dias) {
        const itens = m.get(iso)!.itens.filter((x) => x.negocio?.id !== exceto);
        if (!itens.length) { m.delete(iso); continue; }
        let h = 0;
        for (const x of itens) h += x.h;
        m.set(iso, { h, itens });
      }
      if (m.size) out.set(id, m); else out.delete(id);
    }
    return out;
  };
}

/** O dia está cheio (sem horas livres). */
export const diaCheio = (c: CargaDia | undefined): boolean => !!c && c.h >= HORAS_DIA - 0.01;

/** A ocupação dos técnicos: os dias CHEIOS de cada um (o conjunto, como antes) e as horas de cada dia (`carga`), para as tarefas que só
 *  ocupam parte do dia caberem ao lado das de outra obra. */
export class Ocupacao extends Map<string, Set<string>> {
  readonly carga: CargaTecnicos;
  constructor(carga: CargaTecnicos = new Map()) {
    super();
    this.carga = carga;
    for (const [id, m] of carga) this.set(id, new Set([...m].filter(([, c]) => diaCheio(c)).map(([iso]) => iso)));
  }
  /** As horas que o técnico já tem nesse dia (fora desta obra). */
  horas(id: string, iso: string): number { return this.carga.get(id)?.get(iso)?.h ?? 0; }
  /** O dia do técnico está cheio. */
  cheio(id: string, iso: string): boolean { return diaCheio(this.carga.get(id)?.get(iso)); }
}

/** Os dias (aaaa-mm-dd) em que cada técnico já está cheio noutra obra (Ocupacao: com as horas de cada dia). */
export function ocupacaoDosTecnicos(S: Pick<Estado, "deals">, exceto?: number): Ocupacao {
  return new Ocupacao(cargaDosTecnicos(S, exceto));
}

/** 11/11 (Rúben: «falta ver quando os técnicos estão ocupados»): cada dia diz em que obra está o técnico (a que lhe ocupa mais horas), para
 *  o Estúdio do plano mostrar a barra com o nome da obra. 12/11: só as obras que reservam a agenda (planoOcupa) e as tarefas por fazer. */
export function obrasDosTecnicos(S: Pick<Estado, "deals">, exceto?: number): Map<string, Map<string, Negocio>> {
  const out = new Map<string, Map<string, Negocio>>();
  for (const [id, m] of cargaDosTecnicos(S, exceto)) {
    const r = new Map<string, Negocio>();
    for (const [iso, c] of m) {
      const n = [...c.itens].filter((x) => x.negocio).sort((a, b) => b.h - a.h)[0]?.negocio;
      if (n) r.set(iso, n);
    }
    if (r.size) out.set(id, r);
  }
  return out;
}

/** 11/11: os dias (índices de `dias`) em que o técnico está fora desta obra, juntos em blocos seguidos: de férias (as do RH e as da ficha)
 *  ou noutra obra (com a obra). */
export interface BlocoFora { ini: number; fim: number; tipo: "ferias" | "obra"; obra?: Negocio;
  /** 12/11: só parte do dia está ocupada (ainda cabe trabalho desta obra): mostra-se mais leve e sem riscado */ parcial?: boolean }
export function blocosForaDaObra(tec: string, dias: readonly Date[], obras: Map<string, Map<string, Negocio>>, deFerias: (tec: string, iso: string) => boolean, cheio?: (tec: string, iso: string) => boolean): BlocoFora[] {
  const out: BlocoFora[] = [];
  dias.forEach((x, k) => {
    const iso = isoDia(x);
    const o = obras.get(tec)?.get(iso);
    const tipo = deFerias(tec, iso) ? "ferias" : o ? "obra" : null;
    if (!tipo) return;
    const parcial = tipo === "obra" && !!cheio && !cheio(tec, iso);
    const ult = out[out.length - 1];
    if (ult && ult.fim === k && ult.tipo === tipo && !!ult.parcial === parcial && (tipo === "ferias" || ult.obra?.id === o?.id)) ult.fim = k + 1;
    else out.push({ ini: k, fim: k + 1, tipo, ...(tipo === "obra" ? { obra: o } : {}), ...(parcial ? { parcial } : {}) });
  });
  return out;
}

/** 10/11 (Rúben: «dizer a obra onde está, com link para o estúdio dela»): a outra obra onde o técnico (ou alguém da equipa dele) está nos
 *  dias da tarefa; null se não houver (ou o plano não tiver data de início). */
export function obraQueOcupa(S: Pick<Estado, "deals">, tec: string, t: Pick<Tarefa, "dia" | "dur">, p: Plano, exceto: number): Negocio | null {
  const i0 = inicioDoPlano(p);
  if (!i0) return null;
  const meus = new Set(diasDaObra(i0, t.dia + t.dur, p.trabalho).slice(t.dia).map(isoDia));
  const alvo = new Set(equipaDe(tec)?.membros ?? [tec]);
  for (const d of S.deals ?? []) {
    const q = d.obra?.plano;
    const qi = inicioDaOutra(d);
    if (d.id === exceto || d.perdido || !q || !planoOcupa(q, d) || !qi) continue;
    const fim = q.tasks.reduce((a, x) => Math.max(a, x.dia + x.dur), 0);
    if (!fim) continue;
    const ds = diasDaObra(deIso(qi), fim, q.trabalho);
    for (const x of q.tasks) {
      if (!x.tec || !tarefaOcupa(x)) continue;
      if (!(equipaDe(x.tec)?.membros ?? [x.tec]).some((m) => alvo.has(m))) continue;
      for (let k = x.dia; k < x.dia + x.dur && k < ds.length; k++) if (trabalhaNoDia(x, k) && meus.has(isoDia(ds[k]))) return d;
    }
  }
  return null;
}

/**
 * Os técnicos das tarefas: o do ofício livre nesses dias, sem férias (as do RH) e sem outra obra (as outras obras e as tarefas deste
 * plano que já têm o técnico nesses dias). Sem nenhum livre, o primeiro do ofício (marcado como ocupado); sem ninguém do ofício, null.
 */
/** 9/11: o que o comercial escolheu no plano (Estúdio, visita, orçamento): o técnico de uma tarefa (pela chave) e a equipa da obra
 *  (os técnicos que se escolhem primeiro em cada ofício). Fica no negócio (f.plano_tecnicos, f.plano_equipa). */
export interface EscolhasEquipa { tecnicos?: Record<string, string>; equipa?: string[]; /** 9/11: as equipas (ids) que vêm a esta obra */ equipas?: string[] }
/** A chave de uma tarefa para as escolhas: a fase e o nome (não muda quando os dias mudam). */
export const chaveTarefa = (t: Pick<Tarefa, "nome" | "fase">) => `${t.fase ?? 0}:${t.nome}`;
/** Os campos do negócio onde as escolhas ficam (o valor vazio apaga). */
export const camposDasEscolhas = (e: EscolhasEquipa): [string, string][] => [
  ["plano_tecnicos", e.tecnicos && Object.keys(e.tecnicos).length ? JSON.stringify(e.tecnicos) : ""],
  ["plano_equipa", e.equipa?.length ? JSON.stringify(e.equipa) : ""],
  ["plano_equipas", e.equipas?.length ? JSON.stringify(e.equipas) : ""],
];
export function escolhasDoNegocio(f: Record<string, string | undefined>): EscolhasEquipa {
  const ler = <T,>(s: string | undefined): T | undefined => { try { return s ? JSON.parse(s) as T : undefined; } catch { return undefined; } };
  return { tecnicos: ler<Record<string, string>>(f.plano_tecnicos), equipa: ler<string[]>(f.plano_equipa), equipas: ler<string[]>(f.plano_equipas) };
}

type Extensao = Pick<Tarefa, "dia" | "dur"> & Partial<Pick<Tarefa, "ini" | "dias" | "h">>;
/** 10/11: onde a tarefa está no plano, em dias: o início a meio do dia e a duração reais (frações de dia, do plano do orçamento). Mudada
 *  de dia (adiar, arrastar, uma fase que anda), a tarefa leva a hora do início com ela; com a duração mudada à mão (os dias inteiros já
 *  não batem com a real), contam os dias inteiros. */
export function extensaoTarefa(t: Extensao): [number, number] {
  if (t.ini != null && t.dias != null) {
    const meio = t.ini - Math.floor(t.ini + 1e-9);
    if (Math.max(1, Math.ceil(meio + t.dias - 1e-9)) === t.dur) return [t.dia + meio, t.dia + meio + t.dias];
  }
  return [t.dia, t.dia + t.dur];
}
/** 10/11: duas tarefas ao mesmo tempo (as que só se tocam, uma acaba a meio do dia e a outra começa aí, não se sobrepõem). */
export const sobrepostas = (a: Extensao, b: Extensao) => { const [a0, a1] = extensaoTarefa(a), [b0, b1] = extensaoTarefa(b); return a0 < b1 - 1e-6 && b0 < a1 - 1e-6; };

/** Porque é que um técnico não está livre para uma tarefa (null: livre). */
const NOMES_DIAS = ["domingos", "segundas", "terças", "quartas", "quintas", "sextas", "sábados"];
/** «às quintas», «às segundas e quintas» (os dias em que um técnico pode vir a uma obra). */
export function diasQuePode(dias: readonly number[]): string {
  const L = [...dias].sort((a, b) => a - b).map((x) => NOMES_DIAS[x]);
  return "às " + (L.length > 1 ? `${L.slice(0, -1).join(", ")} e ${L[L.length - 1]}` : L[0] ?? "");
}

export function motivoOcupado(tecId: string, t: Extensao, plano: Plano, ocupados: Map<string, Set<string>>, outras: readonly (Extensao & Pick<Tarefa, "tec">)[] = []): string | null {
  const tec = TECS.find((x) => x.id === tecId);
  if (!tec) return null;
  if (diaDeFerias(tec, plano, t.dia, t.dur) != null) return "de férias";
  // 11/11: o plano sem data mexida à mão começa no primeiro início possível (como o Estúdio o mostra)
  const i0 = inicioDoPlano(plano);
  if (i0) {
    const ds = diasDaObra(i0, t.dia + t.dur, plano.trabalho);
    // 23/11 (revisão: «o Elvis só pode na quinta»): os dias da semana em que o técnico pode vir a esta obra
    const rs = plano.restricoes?.find((r) => r.tec === tecId);
    if (rs) for (let k = t.dia; k < t.dia + t.dur; k++) if (ds[k] && !rs.dias.includes(ds[k].getDay())) return `só pode ${diasQuePode(rs.dias)}`;
    const fora = ocupados.get(tecId);
    // 12/11: com as horas (Ocupacao), a tarefa cabe ao lado de outra obra enquanto o dia não passar das HORAS_DIA
    const carga = ocupados instanceof Ocupacao ? ocupados : null, h = horasPorDia(t);
    for (let k = t.dia; k < t.dia + t.dur; k++) {
      if (!ds[k] || !trabalhaNoDia(t, k)) continue;
      const iso = isoDia(ds[k]);
      if (carga ? carga.horas(tecId, iso) > 0 && carga.horas(tecId, iso) + h > HORAS_DIA + 0.01 : fora?.has(iso)) return "noutra obra";
    }
  }
  if (outras.some((o) => o.tec === tecId && sobrepostas(o, t))) return "noutra tarefa desta obra";
  return null;
}

/**
 * Os técnicos das tarefas: o escolhido à mão (se o houver); senão o do ofício livre nesses dias, primeiro os da equipa da obra, sem férias
 * e sem outra obra (as outras obras e as tarefas deste plano que já têm o técnico nesses dias). Sem nenhum livre, o primeiro do ofício
 * (marcado como ocupado); sem ninguém do ofício, null. Devolve os avisos (a tarefa → porque é que o técnico não está livre).
 */
export function escolherTecnicos(plano: Plano, ocupados: Map<string, Set<string>>, escolhas: EscolhasEquipa = {}): Map<Tarefa, string> {
  const avisos = new Map<Tarefa, string>();
  if (!plano.inicio) return avisos;
  const feitas: Tarefa[] = [];
  const equipa = escolhas.equipa ?? [];
  const vem = new Set(escolhas.equipas ?? []);
  // o técnico escolhido à mão que é de uma equipa traz a equipa
  for (const id of Object.values(escolhas.tecnicos ?? {})) { const e = equipaDe(id); if (e) vem.add(e.id); }
  for (const t of [...plano.tasks].sort((a, b) => a.dia - b.dia)) {
    if (t.exec?.estado === "validada") continue;
    const mao = escolhas.tecnicos?.[chaveTarefa(t)];
    if (mao && TECS.some((x) => x.id === mao)) {
      t.tec = mao;
      const m = motivoOcupado(mao, t, plano, ocupados, feitas);
      if (m) avisos.set(t, m);
      feitas.push(t);
      continue;
    }
    // 9/11: os técnicos isolados e os das equipas que já vêm a esta obra (a equipa vem toda, ou nenhum membro); os da equipa primeiro
    const todos = [...tecnicosDoOficio(t)];
    if (!todos.length) { t.tec = null; continue; }
    const podeVir = (id: string) => { const e = equipaDe(id); return !e || vem.has(e.id); };
    const doOficio = todos.filter((x) => podeVir(x.id))
      .sort((a, b) => Number(!(equipa.includes(a.id) || !!equipaDe(a.id))) - Number(!(equipa.includes(b.id) || !!equipaDe(b.id))));
    let livre = doOficio.find((x) => motivoOcupado(x.id, t, plano, ocupados, feitas) == null);
    // ninguém livre: uma equipa que tenha alguém do ofício livre vem toda
    if (!livre) {
      const daEquipa = todos.find((x) => !podeVir(x.id) && motivoOcupado(x.id, t, plano, ocupados, feitas) == null);
      if (daEquipa) { vem.add(equipaDe(daEquipa.id)!.id); livre = daEquipa; }
    }
    const escolhido = livre ?? doOficio[0] ?? todos[0];
    if (equipaDe(escolhido.id)) vem.add(equipaDe(escolhido.id)!.id);
    t.tec = escolhido.id;
    if (!livre) avisos.set(t, motivoOcupado(escolhido.id, t, plano, ocupados, feitas) ?? "ocupado");
    feitas.push(t);
  }
  return avisos;
}

/**
 * 10/11 (Rúben: «queremos certezas»): o plano da obra sem conflitos. A tarefa com o técnico noutra obra ou de férias (e sem outro do ofício
 * livre: escolherTecnicos já o tentou) adia-se até ele estar livre, com as que começam no mesmo dia ou depois (como o «Adiar»). As que
 * as Operações escolheram à mão ficam como estão (com o aviso). Devolve o que adiou (a tarefa e os dias úteis).
 */
export function resolverConflitos(plano: Plano, ocupados: Map<string, Set<string>>, escolhas: EscolhasEquipa = {}): { nome: string; dias: number }[] {
  const feitas: { nome: string; dias: number }[] = [];
  if (!plano.inicio) return feitas;
  const semSaida = new Set<Tarefa>();
  for (let volta = 0; volta < plano.tasks.length * 3; volta++) {
    const t = [...plano.tasks].sort((a, b) => a.dia - b.dia).find((x) => x.tec && !semSaida.has(x) && x.exec?.estado !== "validada"
      && !escolhas.tecnicos?.[chaveTarefa(x)] && motivoOcupado(x.tec, x, plano, ocupados) != null);
    if (!t) break;
    let nd = t.dia;
    while (motivoOcupado(t.tec!, { dia: nd, dur: t.dur, h: t.h }, plano, ocupados) != null && nd < t.dia + 60) nd++;
    if (nd >= t.dia + 60) { semSaida.add(t); continue; }
    const d0 = t.dia, dias = nd - d0;
    for (const x of plano.tasks) if (x === t || (x.dia >= d0 && x.exec?.estado !== "validada")) x.dia += dias;
    feitas.push({ nome: t.nome, dias });
  }
  return feitas;
}

/* ------------------------------------------------------------------ 12/11: a agenda da proposta
   Rúben: «o comercial não deve conseguir terminar a proposta/orçamento sem ter os técnicos disponíveis para a obra». Antes de enviar, a
   Olyvia faz o plano da obra no dia de início da proposta (o mesmo que a obra vai ter: planoDoOrcamento, com os técnicos livres de cada
   ofício) e vê se cada tarefa tem quem a faça nesses dias. Uma tarefa com técnicos do ofício, mas nenhum livre (outra obra, férias, ou o
   escolhido à mão ocupado), bloqueia o envio; a Olyvia procura o primeiro dia de início com todos livres. Um ofício sem ninguém no RH não
   depende do dia: fica um aviso (as Operações atribuem, ou é subempreitada). */
export interface AgendaProposta {
  /** O dia de início que se verificou (aaaa-mm-dd) e se foi escolhido (no orçamento ou no «Início previsto») ou é o de omissão. */
  inicio: string; escolhido: boolean;
  /** As tarefas sem ninguém livre do ofício nesses dias: a tarefa, quem seria e porquê. */
  ocupadas: { nome: string; tec: string; motivo: string }[];
  /** Os ofícios sem ninguém no RH (as tarefas ficam por atribuir). */
  semNinguem: string[];
  /** Os dias úteis da obra e o último dia. */
  dias: number; fim: Date | null;
}

/** O dia de início que a proposta tem: o do orçamento, senão o «Início previsto», senão a próxima segunda-feira (como no envio). */
export function inicioDaProposta(d: Negocio, hoje = new Date()): { iso: string; escolhido: boolean } {
  const h = isoDia(hoje);
  const ini = [d.orc?.inicioObra, d.f?.inicio_prev].find((x) => !!x && /^\d{4}-\d{2}-\d{2}$/.test(x) && x >= h);
  return ini ? { iso: isoDia(proximoUtil(deIso(ini))), escolhido: true } : { iso: isoDia(iniciosRapidos(hoje)[0].data), escolhido: false };
}

/** O plano da obra deste orçamento começando em `iso`, com os técnicos escolhidos e porque é que algum não está livre. */
export function agendaNoInicio(d: Negocio, S: Estado, iso: string, ocup = ocupacaoDosTecnicos(S, d.id)): AgendaProposta | null {
  if (!d.orc || tecnicosDepois(d)) return null;
  const dx = { ...d, orc: { ...d.orc, inicioObra: iso } } as Negocio;
  const plano = planoDoOrcamento(dx, S);
  if (!plano.tasks.length) return null;
  plano.inicio = iso;
  const avisos = escolherTecnicos(plano, ocup, escolhasDoNegocio(d.f ?? {}));
  const fim = plano.tasks.reduce((a, t) => Math.max(a, t.dia + t.dur), 0);
  const ds = diasDaObra(deIso(iso), Math.max(1, fim), plano.trabalho);
  return {
    inicio: iso, escolhido: true,
    ocupadas: plano.tasks.filter((t) => t.tec && avisos.has(t)).map((t) => ({ nome: t.nome, tec: t.tec!, motivo: avisos.get(t)! })),
    semNinguem: [...new Set(plano.tasks.filter((t) => !t.tec).map((t) => t.sk || "Por definir"))],
    dias: fim, fim: ds[Math.max(0, fim - 1)] ?? null,
  };
}

/** A agenda da proposta por enviar (null: não há o que verificar: enviada, aceite, venda direta, sem tarefas, ou uma adenda). */
export function agendaDaProposta(d: Negocio, S: Estado, hoje = new Date()): AgendaProposta | null {
  const o = d.orc;
  if (!o || o.enviada || o.aceite || o.vendaDireta || d.fase !== 3 || o.modelo?.startsWith("Adenda ")) return null;
  const { iso, escolhido } = inicioDaProposta(d, hoje);
  const A = agendaNoInicio(d, S, iso);
  return A ? { ...A, escolhido } : null;
}

/** O texto do bloqueio: quem não está livre, numa frase. */
export function textoAgenda(A: AgendaProposta): string {
  const nomes = A.ocupadas.slice(0, 3).map((x) => `${TECS.find((y) => y.id === x.tec)?.n ?? "o técnico"} ${x.motivo} (${x.nome})`);
  return `${A.escolhido ? "A começar" : "Sem início escolhido; a começar"} a ${dataCurta(deIso(A.inicio))}: ${nomes.join("; ")}${A.ocupadas.length > 3 ? ` e mais ${A.ocupadas.length - 3}` : ""}`;
}

/** Os próximos dias de início com todos os técnicos livres (até `n`, nas `semanas` seguintes), com o fim e a equipa, para escolher. */
export function iniciosLivres(d: Negocio, S: Estado, opts: { n?: number; semanas?: number; hoje?: Date; desde?: string } = {}): { iso: string; fim: Date | null; dias: number; tecs: string[] }[] {
  const hoje = opts.hoje ?? new Date(), n = opts.n ?? 3;
  const ocup = ocupacaoDosTecnicos(S, d.id);
  const out: { iso: string; fim: Date | null; dias: number; tecs: string[] }[] = [];
  const primeiro = opts.desde && opts.desde > isoDia(hoje) ? deIso(opts.desde) : proximoUtil(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + 1));
  for (const dia of diasDaObra(proximoUtil(primeiro), (opts.semanas ?? 10) * 5)) {
    const iso = isoDia(dia);
    const dx = { ...d, orc: { ...d.orc!, inicioObra: iso } } as Negocio;
    const plano = planoDoOrcamento(dx, S);
    if (!plano.tasks.length) break;
    plano.inicio = iso;
    const avisos = escolherTecnicos(plano, ocup, escolhasDoNegocio(d.f ?? {}));
    if (avisos.size) continue;
    const fim = plano.tasks.reduce((a, t) => Math.max(a, t.dia + t.dur), 0);
    out.push({ iso, fim: diasDaObra(dia, Math.max(1, fim))[Math.max(0, fim - 1)] ?? null, dias: fim, tecs: [...new Set(plano.tasks.map((t) => t.tec).filter((x): x is string => !!x))] });
    if (out.length >= n) break;
  }
  return out;
}

/** 10/11: o plano novo da obra (do orçamento), já sem conflitos de agenda (resolverConflitos). */
export function planoNovoDaObra(d: Negocio, S: Estado): { plano: Plano; adiadas: { nome: string; dias: number }[] } {
  const plano = planoDoOrcamento(d, S);
  const adiadas = plano.inicio ? resolverConflitos(plano, ocupacaoDosTecnicos(S, d.id), escolhasDoNegocio(d.f ?? {})) : [];
  return { plano, adiadas };
}

/** 12/11: os dias úteis de um plano (do primeiro ao último dia com tarefas). */
const diasDoPlano = (p: Plano): number => p.tasks.reduce((a, t) => Math.max(a, t.dia + t.dur), 0);
/** 12/11 (Rúben: «a validação da obra está com as agendas todas lixadas»): um plano por aprovar gerado com a agenda antiga (que contava os
 *  rascunhos e o dia inteiro por qualquer tarefa) ficou empurrado semanas. O plano refeito do orçamento com a agenda de hoje, no mesmo
 *  início, quando fica mais curto; null se não há o que ganhar (ou o plano já foi mexido à mão: aí as mudanças valem mais). */
export function planoComAgendaDeHoje(d: Negocio, S: Estado): { plano: Plano; dias: number; antes: number } | null {
  const p = d.obra?.plano;
  if (!p || p.estado !== "por aprovar" || p.origem !== "orcamento" || !d.orc || p.tasks.some((t) => t.nova || t.exec)) return null;
  const inicio = p.inicio ?? d.orc.inicioObra;
  if (!inicio) return null;
  const { plano } = planoNovoDaObra({ ...d, orc: { ...d.orc, inicioObra: inicio } } as Negocio, S);
  const dias = diasDoPlano(plano), antes = diasDoPlano(p);
  return plano.tasks.length && dias < antes ? { plano: { ...plano, inicio }, dias, antes } : null;
}

/** 26/10: mudou para ganttOrcamento.ts (o plano do orçamento já parte o «MO Modelo»). */
export { partesPorOficio } from "./ganttOrcamento";

/* ------------------------------------------------------------------ os passos, por trilho */
export type Trilho = "ec" | "plano" | "pag" | "obra";
export type EstadoPasso = "feito" | "agora" | "espera";
export interface PassoPrep {
  id: string; trilho: Trilho; t: string; sub: string; who: Papel | null; estado: EstadoPasso;
  /** A ação (A[act](id)) e o texto do botão, para quem é a vez. */
  act?: string; btn?: string;
  /** 21/10: o segundo argumento da ação (o número da adenda), quando o passo é de uma adenda: A[act](id, arg) */
  arg?: string;
}
// 15/10 (Ruben): o pagamento vem primeiro. 16/10: a encomenda de cliente emite-se sozinha com o pagamento validado; o plano aprova-se depois dele
export const TRILHOS: { k: Trilho; t: string }[] = [
  { k: "pag", t: "Pagamento" }, { k: "ec", t: "Materiais" }, { k: "plano", t: "Plano da obra" },
];
/** O plano espera pelo pagamento confirmado. */
export const SO_DEPOIS_DO_PAGAMENTO = "Depois de confirmado o pagamento.";
/** 19/11 (auditoria): o plano espera pelas medidas aceites no local. */
export const SO_DEPOIS_DAS_MEDIDAS = "Depois das medidas aceites no local.";
/** A encomenda de cliente nasce do pagamento validado (no Inventário novo). */
export const EC_NO_PAGAMENTO = "Emite-se com o pagamento validado, o plano aprovado e o contrato assinado.";

/* 13/11: numa organização real a encomenda de cliente (e a de cada adenda) é emitida pela base: fn_neg_emitir_ec_se_pronta, com o pagamento
 * da 1.ª prestação validado, o plano aprovado e o contrato assinado (a venda direta, no pagamento; a adenda, com o pagamento dela). As ações
 * «Emitir a encomenda de cliente» (A.emitirEc) e «Emitir a encomenda da adenda» (A.emitirEcsAdenda) aí não fazem nada (o motor não emite com a
 * ligação real), por isso não se mostram: fica o estado e uma frase a dizer que é automática. O Estado marca-se no motor (acoes, com a
 * ligação real); no protótipo e no exemplo fica tudo como antes (o botão faz a emissão simulada). */
const ESTADOS_EC_NO_SERVIDOR = new WeakSet<object>();
/** Marca o Estado de uma organização real (a encomenda de cliente emite-se na base). Chamado por acoes() com a ligação real. */
export const marcarEcNoServidor = (S: object): void => { ESTADOS_EC_NO_SERVIDOR.add(S); };
/** A encomenda de cliente deste Estado é emitida automaticamente pela base (organização real)? */
export const ecNoServidor = (S: object | null | undefined): boolean => !!S && ESTADOS_EC_NO_SERVIDOR.has(S);
/** A frase da encomenda de cliente por emitir, numa organização real. */
export const EC_AUTOMATICA = "A encomenda de cliente é emitida automaticamente quando o pagamento estiver validado, o plano aprovado e o contrato assinado.";
/** Idem, na venda direta (sem plano nem contrato). */
export const EC_AUTOMATICA_DIRETA = "A encomenda de cliente é emitida automaticamente quando o pagamento estiver validado.";
/** Numa organização real, com tudo pronto e a encomenda ainda por ler: é a base que a emite; aparece quando chegar ao Inventário. */
export const EC_AUTOMATICA_PRONTA = "O pagamento, o plano e o contrato estão prontos: a encomenda de cliente é emitida automaticamente e aparece aqui quando chegar ao Inventário.";
/** Idem, para a encomenda de uma adenda com o pagamento validado. */
export const EC_ADENDA_AUTOMATICA = "O pagamento da adenda está validado: a encomenda da adenda é emitida automaticamente e aparece aqui quando chegar ao Inventário.";
/** O que falta para arrancar, numa organização real, enquanto a encomenda de cliente não chega (não é uma ação de ninguém). */
export const FALTA_EC_AUTOMATICA = "a encomenda de cliente (emitida automaticamente)";
const faltaEcAdenda = (n: string, S?: object | null): string => (ecNoServidor(S) ? `a encomenda da adenda ${n} (emitida automaticamente)` : `emitir a encomenda da adenda ${n}`);

/** O que falta para arrancar a obra (vazio = pode arrancar): o pagamento, a encomenda de cliente, os materiais garantidos no Inventário
 *  (ponteNegocios.ts: faltaMateriais) e o plano aprovado. `db`: o Inventário já lido pelo ecrã (useInventario); sem ele, lê-se aqui.
 *  `S` (13/11): numa organização real (ecNoServidor) a encomenda de cliente e a das adendas são automáticas: diz-se que se espera por elas,
 *  em vez de «emitir» (uma ação que lá não existe). */
export function faltaParaArrancar(d: Negocio, db?: Inventario | null, S?: Estado | null): string[] {
  const p = d.obra.plano, F: string[] = [];
  // 9/12: obra importada (Operações à parte): só o plano aprovado segura o arranque
  if (d.opsIndependente) return !p || p.estado === "por aprovar" ? ["aprovar o plano"] : [];
  // 12/11 (Rúben: as medidas e o plano depois do Financeiro): primeiro o pagamento; depois, ao mesmo tempo, as medidas e o plano
  // (11/11: «em simultâneo»); com os dois, o contrato; assinado, a encomenda de cliente
  if (!d.fin.pago) F.push(d.fin.fatura ? "receber o pagamento" : "registar a fatura do ERP e receber o pagamento");
  else if (!d.obra.ec) {
    if (!retificacaoAceite(d)) F.push("retificar as medidas");
    else if (!planoAprovadoDe(d)) { /* «aprovar o plano» entra no fim, como antes */ }
    else if (!contratoAssinado(d)) F.push("assinar o contrato");
    // 16/11: a retificação por faturar ou por pagar segura a encomenda (o acerto e as adendas entram a seguir)
    else if (!acertoDoValorPendente(d) && !retificacaoPorPagar(d)) F.push(ecNoServidor(S) ? FALTA_EC_AUTOMATICA : "emitir a encomenda de cliente");
  }
  // 19/11 (auditoria): sem a permissão das encomendas a prontidão não se lê: diz-se isso (e a quem pedir), não «a ler»
  // 27/11: com «arrancar sem os materiais todos», os materiais por receber não seguram o arranque (ficam no plano, por receber)
  else if (arrancarSemMateriais(d)) { /* nada: a encomenda está emitida e o resto chega com a obra a andar */ }
  else if (usarProntidao(d.obra.ec)) { const fx = faltaPorFalha(d.obra.ec.contrato); F.push(...(fx.length ? fx : faltaMateriaisReal(prontidaoDe(d.obra.ec.contrato)))); }
  else if (d.obra.ec.ref) F.push(...faltaMateriais(resumoEcNegocio(db ?? lerInventario(), d.obra.ec.ref)));
  // 12/11: o valor que as medidas ou o plano mudaram acerta-se antes de arrancar (a adenda, ou seguir sem ela)
  if (acertoDoValorPendente(d)) F.push("enviar a retificação ao Financeiro (ou a nota de crédito)");
  // 21/10 (decisão B): as adendas assinadas antes do arranque também: o pagamento de cada uma e a encomenda dos materiais dela (como as
  // outras de ajuste, as encomendas a fornecedor dela não seguram o arranque: as tarefas esperam no plano). Com a obra a andar, não bloqueiam nada.
  // 21/10 (decisão C): basta a 1.ª parcela da adenda paga (e a encomenda dela emitida); as outras parcelas não seguram o arranque
  if (!p || p.estado === "por aprovar" || p.estado === "aprovado") for (const a of assinadas(d)) {
    if (!primeiraPaga(a)) F.push(faturasAdenda(a).length ? `receber o pagamento da 1.ª parcela da adenda ${a.n}` : `faturar a 1.ª parcela da adenda ${a.n} e receber o pagamento`);
    else if (d.obra.ec?.ref && !ecDaAdenda(d, a.n) && porEncomendarDe(d, a.n).length) F.push(faltaEcAdenda(a.n, S));
  }
  if (!p || p.estado === "por aprovar") F.push("aprovar o plano");
  return F;
}

/** 21/10: as tarefas de uma adenda no plano (as de antes de 21/10 só têm o número no nome). */
export const tarefasDaAdenda = (p: Plano, n: string): Tarefa[] => p.tasks.filter((t) => t.adenda === n || (!t.adenda && t.nome.endsWith(`(adenda ${n})`)));
/** A encomenda da adenda emite-se com o pagamento dela validado (decisão B, como no contrato). */
export const EC_ADENDA_NO_PAGAMENTO = "Emite-se quando o pagamento da 1.ª parcela da adenda for validado.";

/** Porque é que a encomenda de cliente ainda não saiu: o que falta, pela ordem (12/11: o pagamento, as medidas e o plano, o contrato); com
 *  tudo pronto e sem encomenda, é porque não chegou ao Inventário (emite-se de novo). 13/11: numa organização real (`S`, ecNoServidor) é a base
 *  que a emite: diz-se que é automática, sem mandar emitir. */
export function semEncomendaCliente(d: Negocio, S?: Estado | null): string {
  const direta = !!d.orc?.vendaDireta;
  if (ecNoServidor(S) && !d.fin.pago) return direta ? EC_AUTOMATICA_DIRETA : EC_AUTOMATICA;
  if (!d.fin.pago) return direta ? "A encomenda de cliente emite-se quando o pagamento for validado." : "A encomenda de cliente sai depois do pagamento validado, das medidas aceites, do plano aprovado e do contrato assinado.";
  if (!direta && !retificacaoAceite(d)) return "A encomenda de cliente sai depois das medidas aceites, do plano aprovado e do contrato assinado.";
  if (!direta && !planoAprovadoDe(d)) return "A encomenda de cliente sai depois do plano aprovado e do contrato assinado.";
  if (!contratoAssinado(d)) return "A encomenda de cliente sai depois do contrato assinado.";
  if (ecNoServidor(S)) return direta ? "O pagamento está validado: a encomenda de cliente é emitida automaticamente e aparece aqui quando chegar ao Inventário." : EC_AUTOMATICA_PRONTA;
  return "A encomenda de cliente não chegou ao Inventário: emita-a de novo no negócio.";
}

/** A frase dos materiais da obra: a encomenda de cliente e o estado dela no Inventário (as obras antigas do exemplo já os têm na obra). */
export function textoMateriais(d: Negocio, r: ResumoEcNeg | null, S?: Estado | null): string {
  if (!d.obra.ec) return semEncomendaCliente(d, S);
  if (usarProntidao(d.obra.ec)) return textoPorFalha(d.obra.ec.n, d.obra.ec.contrato) ?? textoProntidaoReal(d.obra.ec.n, prontidaoDe(d.obra.ec.contrato));
  if (!d.obra.ec.ref) return "Obra do exemplo: os materiais já estão na obra.";
  return r ? `Encomenda de cliente ${r.id}: ${textoResumoEc(r)}` : `Encomenda de cliente ${d.obra.ec.n} emitida.`;
}

/**
 * Os passos do contrato à obra, com o estado de cada um e de quem é a vez (os negócios com plano da obra).
 * `inv`: o estado da encomenda lido do Inventário (ponteNegocios.resumoEcNegocio). Só o cartão o passa; o Hoje não precisa dele
 * (o passo do Inventário é só de leitura: quem lá trabalha é o Armazém, no próprio Inventário).
 */
export function passosPreparacao(d: Negocio, S: Estado, inv?: ResumoEcNeg | null): PassoPrep[] {
  const ec = d.obra.ec, p = d.obra.plano;
  if (!p) return [];
  const L: PassoPrep[] = [];

  // a encomenda de cliente: nasce do pagamento validado, no Inventário novo
  // 13/11: numa organização real é a base que a emite (ecNoServidor): sem o botão «Emitir no Inventário» (lá não faz nada), à espera dela
  const auto = ecNoServidor(S);
  if (!ec) {
    const pronta = d.fin.pago && planoAprovadoDe(d) && contratoAssinado(d);
    L.push(auto
      ? { id: "ec", trilho: "ec", estado: "espera", who: null, t: "Encomenda de cliente", sub: pronta ? EC_AUTOMATICA_PRONTA : d.orc?.vendaDireta ? EC_AUTOMATICA_DIRETA : EC_AUTOMATICA }
      : pronta
      ? { id: "ec", trilho: "ec", estado: "agora", who: "financeiro", t: "Emitir a encomenda de cliente", sub: "O pagamento, o plano e o contrato estão prontos mas a encomenda não chegou ao Inventário. Emita-a de novo.", act: "emitirEc", btn: "Emitir no Inventário" }
      : { id: "ec", trilho: "ec", estado: "espera", who: null, t: "Encomenda de cliente", sub: EC_NO_PAGAMENTO });
  } else {
    // 30/10: a da base vem sem valor no negócio: soma-se das linhas (totaisDaEc); sem o documento lido, sem valor
    const nL = linhasDaEc(d, ec).length, { valor } = totaisDaEc(d, ec);
    L.push({ id: "ec", trilho: "ec", estado: "feito", who: ec.ref ? "financeiro" : null, t: `Encomenda de cliente ${ec.n}`,
      sub: `${ec.ref ? `Emitida ao validar o pagamento${ec.emitida ? ` · ${ec.emitida.q}` : ""}` : `De ${ec.criada}`} · ${nL} ${nL === 1 ? "linha" : "linhas"}${ec.contrato && !valor ? "" : ` · ${eur(valor)} € na proposta`}` });
    if (!ec.ref) L.push({ id: "ec-inv", trilho: "ec", estado: "feito", who: null, t: "Materiais na obra", sub: "Obra do exemplo, de antes do Inventário novo." });
    else if (inv !== undefined) L.push(!inv
      ? { id: "ec-inv", trilho: "ec", estado: "espera", who: null, t: "No Inventário", sub: "A encomenda ainda não está no Inventário (os dados de exemplo foram repostos): volta a ser emitida sozinha." }
      : { id: "ec-inv", trilho: "ec", estado: inv.pronta ? "feito" : "espera", who: null, t: inv.eliminada ? "Eliminada no Inventário" : `No Inventário: ${inv.rotulo.toLowerCase()}`, sub: textoResumoEc(inv) });
  }

  // 21/10 (decisão B): a encomenda de cada adenda assinada (com tarefas no plano), emitida só quando o pagamento dessa adenda é validado
  const ADS = assinadas(d).filter((a) => tarefasDaAdenda(p, a.n).length || ecDaAdenda(d, a.n));
  for (const a of ADS) {
    const ea = ecDaAdenda(d, a.n), pend = porEncomendarDe(d, a.n).length, t = `Encomenda da adenda ${a.n}`, id = "ec-ad-" + a.n;
    L.push(ea
      ? { id, trilho: "ec", estado: "feito", who: ea.adenda ? "financeiro" : null, t: `${t} · ${ea.n}`,
        sub: `${ea.adenda ? `Emitida ao validar o pagamento da adenda${ea.emitida ? ` · ${ea.emitida.q}` : ""}` : "Emitida ao assinar a adenda"} · ${ea.linhas.length} ${ea.linhas.length === 1 ? "linha" : "linhas"} · ${eur(ea.valor)} €` }
      : !pend ? { id, trilho: "ec", estado: "feito", who: null, t, sub: "Sem materiais a encomendar: só mão de obra." }
      : !primeiraPaga(a) ? { id, trilho: "ec", estado: "espera", who: null, t, sub: EC_ADENDA_NO_PAGAMENTO }
      : !ec?.ref ? { id, trilho: "ec", estado: "espera", who: null, t, sub: "O pagamento da adenda está validado: emite-se logo a seguir à encomenda de cliente inicial." }
      : auto ? { id, trilho: "ec", estado: "espera", who: null, t, sub: EC_ADENDA_AUTOMATICA }
      : { id, trilho: "ec", estado: "agora", who: "financeiro", t: `Emitir a encomenda da adenda ${a.n}`, sub: "O pagamento da adenda está validado mas a encomenda não chegou ao Inventário. Emita-a de novo.", act: "emitirEcsAdenda", btn: "Emitir no Inventário" });
  }

  // o plano
  const nc = conflitos(p).length, dias = p.tasks.length ? Math.max(...p.tasks.map((t) => t.dia + t.dur)) : 0;
  L.push({ id: "pl", trilho: "plano", estado: "feito", who: null, t: p.origem === "orcamento" ? "Plano gerado do orçamento" : "Plano da obra", sub: `${p.tasks.length} ${p.tasks.length === 1 ? "tarefa" : "tarefas"} · ${nfmt(dias)} dias úteis${p.inicio ? ` · início ${p.inicio.split("-").reverse().slice(0, 2).join("/")}` : ""}` });
  // 21/10: as tarefas de cada adenda assinada, juntas ao plano (no fim da fase de cada serviço); se o plano estava aprovado, volta a aprovação
  for (const a of ADS) {
    const k = tarefasDaAdenda(p, a.n).length, N = diasAdenda(a.linhas);
    if (k) L.push({ id: "pl-ad-" + a.n, trilho: "plano", estado: "feito", who: null, t: `Tarefas da adenda ${a.n} juntas ao plano · +${N} ${N === 1 ? "dia" : "dias"}`,
      sub: `${k} ${k === 1 ? "tarefa" : "tarefas"} no fim da fase de cada serviço.` });
  }
  // 9/11: o supervisor retifica as medidas no local (11/11: ao mesmo tempo que as Operações aprovam o plano). 12/11 (Rúben: «só vêm
  // depois do Financeiro»): os dois esperam pelo pagamento validado
  const abertos = medidasEPlanoAbertos(d), medidasOk = retificacaoAceite(d), sup = supervisorDasMedidas(d);
  // 16/11: a venda direta também retifica as medidas (depois do pagamento, como o caminho com contrato)
  // 19/11 (auditoria): o gestor da obra escolhe quem vai medir (a pessoa do RH, avisada no Hoje dela); essa pessoa mede e aceita no Estúdio
  // das medidas; só depois se aprova o plano
  L.push(medidasOk
    ? { id: "ret", trilho: "plano", estado: "feito", who: "operacoes", t: "Medidas retificadas e aceites", sub: d.f.retif_aceite ? `A ${d.f.retif_aceite.split("-").reverse().join("/")}${d.f.retif_por ? `, por ${d.f.retif_por}` : ""}.` : "" }
    : !abertos
    ? { id: "ret", trilho: "plano", estado: "espera", who: "operacoes", t: "Medir no local", sub: SO_DEPOIS_DO_PAGAMENTO }
    : !sup
    ? { id: "ret", trilho: "plano", estado: "agora", who: "operacoes", t: "Escolher quem vai medir", sub: "O gestor da obra escolhe o supervisor. Ele vê o pedido no Hoje dele, mede no local e aceita as medidas.", act: "abrirRetificacao", btn: "Escolher quem mede" }
    : { id: "ret", trilho: "plano", estado: "agora", who: "operacoes", t: `Medir no local · ${sup.n}`, sub: "Aceita as medidas no Estúdio das medidas. Depois, aprova-se o plano.", act: "abrirRetificacao", btn: "Abrir as medidas" });
  L.push(p.estado === "por aprovar" && !abertos
    ? { id: "pl-ok", trilho: "plano", estado: "espera", who: "operacoes", t: "Aprovar o plano", sub: SO_DEPOIS_DO_PAGAMENTO }
    : p.estado === "por aprovar" && !medidasOk
    ? { id: "pl-ok", trilho: "plano", estado: "espera", who: "operacoes", t: "Aprovar o plano", sub: SO_DEPOIS_DAS_MEDIDAS }
    : p.estado === "por aprovar"
    ? { id: "pl-ok", trilho: "plano", estado: "agora", who: "operacoes", t: nc ? "Resolver o conflito e aprovar o plano" : "Aprovar o plano", sub: nc ? `${nc} ${nc === 1 ? "técnico de férias" : "técnicos de férias"} numa tarefa.` : "Os técnicos recebem as tarefas na app.", act: "aprovarPlano", btn: "Aprovar o plano" }
    : { id: "pl-ok", trilho: "plano", estado: "feito", who: "operacoes", t: "Plano aprovado", sub: "Técnicos avisados." });
  // 16/11 (o fluxo em vigor): o contrato gera-se com a proposta aceite e assina-se ANTES do pagamento (a venda direta não tem)
  if (!d.orc?.vendaDireta) {
    const c = d.orc?.contrato;
    L.push(c === "assinado"
      ? { id: "ct", trilho: "plano", estado: "feito", who: "comercial", t: "Contrato assinado", sub: "" }
      : c === "enviado"
      ? { id: "ct", trilho: "plano", estado: "espera", who: null, t: "À espera da assinatura do contrato", sub: "No portal do cliente." }
      // 15/10: o cliente pediu alterações ao contrato no portal: o Jurídico revê; validado, o comercial envia a versão seguinte
      : d.orc?.contratoPedido
      ? { id: "ct", trilho: "plano", estado: "agora", who: "juridico", t: "O cliente pediu alterações ao contrato", sub: `Cláusulas: ${d.orc.contratoPedido.clausulas.map((x) => x.c.toLowerCase()).join(", ")}. O Jurídico revê e valida; depois o comercial envia a versão ${(d.orc.contratoVersoes?.length ?? 0) + 1}.`, act: "abrirRevisao", btn: "Rever o contrato" }
      : d.orc?.contratoRevisto
      ? { id: "ct", trilho: "plano", estado: "agora", who: "comercial", t: `Enviar o contrato (versão ${(d.orc.contratoVersoes?.length ?? 0) + 1})`, sub: `Revisto e validado pelo Jurídico (${d.orc.contratoRevisto.por}, ${d.orc.contratoRevisto.q}). Volta ao portal do cliente, por assinar.`, act: "enviarContrato", btn: "Enviar o contrato" }
      : { id: "ct", trilho: "plano", estado: "agora", who: "comercial", t: "Gerar e enviar o contrato", sub: "Com a proposta aceite: vai ao portal do cliente, por assinar. Assinado, segue o pagamento.", act: "enviarContrato", btn: "Gerar o contrato" });
  }
  // 16/11: a retificação que muda o valor volta ao Financeiro: se sobe, o comercial manda-a (a adenda do acerto, sem o cliente assinar) e
  // o Financeiro fatura-a e valida o pagamento; se baixa, o Financeiro regista a nota de crédito. A encomenda de cliente espera pela paga.
  const ac = d.f.acerto_valor;
  if (ac) L.push({ id: "ac", trilho: "plano", estado: "feito", who: ac === "nota de crédito" ? "financeiro" : "comercial",
    t: ac === "sem adenda" ? `Acerto do valor: sem acerto${d.f.acerto_sem_adenda_por ? ` (${d.f.acerto_sem_adenda_aprov === "ok" ? "aprovado por " : ""}${d.f.acerto_sem_adenda_por})` : ""}` : ac === "nota de crédito" ? `Nota de crédito ${d.f.nota_credito ?? ""}`.trim() : `Retificação ${ac} no Financeiro`, sub: "" });
  // 19/11 (auditoria): «Seguir sem adenda» com a margem abaixo do mínimo espera pela Direção
  else if (acertoDoValorPendente(d) && d.f.acerto_sem_adenda_aprov === "pedida") {
    const M = margemSemAdenda(d, S);
    L.push({ id: "ac", trilho: "plano", estado: "agora", who: "direcao", t: "Seguir sem adenda: aprovar a margem", sub: `${M ? `Sem adenda, a margem fica em ${pct(M.m)} com as medidas novas (mínimo ${S.cfg.min}%). ` : ""}${mudancasDeValor(d).join("; ")}.`, act: "aprovarSemAdenda", btn: "Aprovar sem adenda" });
  }
  else if (acertoDoValorPendente(d)) L.push(difDoAcerto(d, S) > 0.004
    ? { id: "ac", trilho: "plano", estado: "agora", who: "comercial", t: "O valor mudou: enviar a retificação ao Financeiro", sub: `${mudancasDeValor(d).join("; ")}.`, act: "adendaDoValor", btn: "Enviar ao Financeiro" }
    : { id: "ac", trilho: "plano", estado: "agora", who: "financeiro", t: "O valor baixou: registar a nota de crédito", sub: `${mudancasDeValor(d).join("; ")}. Emita-a no TOConline e registe o número no negócio.` });

  // o pagamento
  L.push(d.fin.fatura
    ? { id: "ft", trilho: "pag", estado: "feito", who: "financeiro", t: `Fatura ${d.fin.fatura.n}`, sub: `${d.fin.erp !== undefined ? "Emitida no TOConline" : "Emitida"} ${d.fin.fatura.q.startsWith("hoje") ? d.fin.fatura.q : "a " + d.fin.fatura.q}.` }
    // 19/10: na V2 a Olyvia não emite faturas: regista-se a do programa certificado no Financeiro do negócio (sem botão aqui)
    : lerVersao() !== "atual"
    ? { id: "ft", trilho: "pag", estado: "agora", who: "financeiro", t: "Registar a fatura", sub: "Emita-a no programa de faturação certificado e registe-a no Financeiro do negócio." }
    // 22/10: no V1 também não: emite-se no Eticadata e regista-se aqui o número (o botão abre o negócio, onde se escreve)
    : { id: "ft", trilho: "pag", estado: "agora", who: "financeiro", t: "Registar a fatura do ERP", sub: "Emita-a no TOConline e escreva o número na lista «Pagamentos».", act: "registarFaturaErp", btn: "Registar o número da fatura" });
  L.push(d.fin.pago
    ? { id: "pg", trilho: "pag", estado: "feito", who: "financeiro", t: `Pagamento validado`, sub: d.fin.recibo ? `Recibo ${d.fin.recibo.n}.` : "" }
    // 22/10: a fatura lida no Eticadata: o pagamento confirma-se lá (FaturaErp.tsx)
    : d.fin.fatura && d.fin.erp
    ? { id: "pg", trilho: "pag", estado: "agora", who: "financeiro", t: "À espera do pagamento", sub: `No TOConline: ${resumoErp(d.fin.erp)}. Quando for paga, o recibo é o do ERP e a encomenda de cliente vai para o Inventário.`, act: "validar", btn: "Ok, já foi paga" }
    : { id: "pg", trilho: "pag", estado: d.fin.fatura ? "agora" : "espera", who: "financeiro", t: "Validar o pagamento", sub: d.fin.fatura ? "Confirmar que o valor entrou. O recibo sai sozinho e a encomenda de cliente vai para o Inventário." : "Depois da fatura.", act: d.fin.fatura ? "validar" : undefined, btn: "Ok, já foi paga" });
  // 21/10: a 1.ª parcela de cada adenda assinada, com os mesmos dois passos do contrato (a fatura e o pagamento validado): é ela que
  // emite a encomenda dos materiais da adenda no Inventário. As parcelas seguintes ficam no Financeiro do negócio, como as do contrato.
  for (const a of assinadas(d)) L.push(...passosPagamentoAdenda(d, a));
  // 19/11 (Rúben): as parcelas do contrato a seguir à 1.ª, quando caem no Financeiro (a do arranque, com o contrato assinado (20/11);
  // a do fim, antes da entrega): a fatura e o pagamento validado, como a 1.ª
  for (const x of parcelasNoFinanceiro(S, d)) L.push(...passosDaParcela(x));

  // o arranque
  const F = faltaParaArrancar(d, undefined, S);
  const pa = !F.length ? parcelaDoArranquePorPagar(S, d) : null;
  L.push(p.estado === "em curso" || p.estado === "concluída"
    ? { id: "go", trilho: "obra", estado: "feito", who: "operacoes", t: p.estado === "concluída" ? "Obra concluída" : "Obra em curso", sub: "" }
    : F.length
      ? { id: "go", trilho: "obra", estado: "espera", who: "operacoes", t: "Arrancar a obra", sub: `Falta ${F.join(", ")}.` }
      : pa
      ? { id: "go", trilho: "obra", estado: "espera", who: "operacoes", t: "Arrancar a obra", sub: `À espera de ${nomeDaParcela(pa)} paga, no Financeiro.` }
      : { id: "go", trilho: "obra", estado: "agora", who: "operacoes", t: "Arrancar a obra", sub: "Está tudo pronto.", act: "arrancar", btn: "Arrancar a obra" });
  void S;
  return L;
}

/** 21/10: os passos do pagamento da 1.ª parcela de uma adenda assinada (ids "ft-ad-<n>" e "pg-ad-<n>"), como os do contrato. */
export function passosPagamentoAdenda(d: Negocio, a: Adenda): PassoPrep[] {
  const f0 = faturasAdenda(a).find((f) => f.i === 0), x = parcelasAdenda(d, a)[0], parc = nomeParcela(0);
  const id = a.n, mats = porEncomendarDe(d, a.n).length > 0 || !!ecDaAdenda(d, a.n);
  const ft: PassoPrep = f0
    ? { id: "ft-ad-" + id, trilho: "pag", estado: "feito", who: "financeiro", t: `Fatura ${f0.n} · adenda ${a.n} · ${parc}`, sub: `Registada ${f0.q.startsWith("hoje") ? f0.q : "a " + f0.q} · ${eur(f0.v)} €.` }
    // 19/11 (auditoria): a Olyvia não emite faturas (antes, na «Atual», inventava o número): emite-se no Eticadata e regista-se o número no
    // negócio, como as parcelas do contrato. O botão leva ao campo onde se escreve (abrirFaturaAdenda)
    : { id: "ft-ad-" + id, trilho: "pag", estado: "agora", who: "financeiro", t: `Registar a fatura da adenda ${a.n} · ${parc}`, sub: `${x ? eur(x.v) + " € com IVA · " : ""}Emita-a no TOConline e registe o número no negócio: vai ao portal do cliente.`, act: "abrirFaturaAdenda", arg: a.n, btn: "Registar a fatura" };
  const rc = f0?.recibo;
  const pg: PassoPrep = rc
    ? { id: "pg-ad-" + id, trilho: "pag", estado: "feito", who: "financeiro", t: `Pagamento validado · adenda ${a.n}`, sub: `Recibo ${rc.n}.` }
    : { id: "pg-ad-" + id, trilho: "pag", estado: f0 ? "agora" : "espera", who: "financeiro", t: `Validar o pagamento da adenda ${a.n} · ${parc}`,
      sub: !f0 ? "Depois da fatura." : `${f0.pag?.comprovativo ? `O cliente avisou no portal: ${f0.pag.comprovativo}. ` : ""}Confirmar que o valor da ${f0.n} entrou. O recibo sai sozinho${mats ? " e a encomenda dos materiais da adenda vai para o Inventário" : ""}.`,
      act: f0 ? "validarPagamentosAdenda" : undefined, arg: a.n, btn: "Validar o pagamento" };
  return [ft, pg];
}

/** 19/11: os passos de uma parcela do contrato a seguir à 1.ª (ids "ft-pr-<t>" e "pg-pr-<t>"): registar a fatura do Eticadata (no negócio,
 *  onde se escreve o número) e validar o pagamento («Ok, já foi paga»). */
export function passosDaParcela(x: Parcela): PassoPrep[] {
  const nome = nomeDaParcela(x), Nome = nome[0].toUpperCase() + nome.slice(1);
  const ft: PassoPrep = x.fatura
    ? { id: "ft-pr-" + x.id, trilho: "pag", estado: "feito", who: "financeiro", t: `Fatura ${x.fatura.numero} · ${nome}`, sub: `${eur(x.fatura.valor)} € · no portal do cliente.` }
    : { id: "ft-pr-" + x.id, trilho: "pag", estado: "agora", who: "financeiro", t: `Faturar ${nome}`, sub: `${eur(x.v)} € com IVA. Emita-a no TOConline e registe o número no negócio: vai ao portal do cliente.`, act: "abrir", btn: "Registar a fatura" };
  const pg: PassoPrep = x.paga
    ? { id: "pg-pr-" + x.id, trilho: "pag", estado: "feito", who: "financeiro", t: `${Nome} paga`, sub: x.fatura?.recibo ? `Recibo ${x.fatura.recibo}.` : "" }
    : { id: "pg-pr-" + x.id, trilho: "pag", estado: x.fatura ? "agora" : "espera", who: "financeiro", t: `Validar o pagamento · ${nome}`,
      sub: !x.fatura ? "Depois da fatura." : `Confirmar que o valor da ${x.fatura.numero} entrou.${x.momento === "arranque" ? " Paga, a obra pode arrancar." : x.momento === "fim" ? " Paga, há auto de receção." : ""}`,
      act: x.fatura ? "validarParcela" : undefined, arg: x.id, btn: "Ok, já foi paga" };
  return [ft, pg];
}

/** Os passos à espera de alguém (para o Hoje), pela ordem do circuito. */
export const passosAgora = (d: Negocio, S: Estado) => passosPreparacao(d, S).filter((x) => x.estado === "agora" && x.who);
/** "Direção" / "Sandra · Financeiro". */
export const quemE = (who: Papel | null) => (who ? PAPEIS[who].n : "");

/* ------------------------------------------------------------------ a entrega e o início */
/** As encomendas a fornecedor da encomenda de cliente (no Inventário) chegam no dia em que a obra começa (ou depois)? Pela data prometida no
 *  portal ou, sem ela, a prevista; a mais tarde das que estão por receber. Devolve as datas, o primeiro dia útil a seguir e as encomendas. */
export function entregaTarde(d: Negocio, db?: Inventario | null): { entrega: Date; inicio: Date; depois: Date; pos: string[] } | null {
  const ref = d.obra.ec?.ref, p = d.obra.plano;
  if (!ref || !p || p.estado === "em curso" || p.estado === "concluída") return null;
  const r = resumoEcNegocio(db ?? lerInventario(), ref);
  if (!r || r.eliminada) return null;
  const abertas = posDaInicial(r).filter((x) => x.fase !== "recebida" && x.fase !== "cancelada" && x.prevista);
  if (!abertas.length) return null;
  const inicio = inicioDoPlano(p);
  if (!inicio) return null;
  const entrega = deIso(abertas.map((x) => x.prevista).sort().at(-1)!);
  if (entrega < inicio) return null;
  const a = new Date(entrega); a.setDate(a.getDate() + 1);
  return { entrega, inicio, depois: proximoUtil(a), pos: abertas.map((x) => x.id) };
}

/* ------------------------------------------------------------------ as datas do plano */
/** O início do plano: o escolhido (ou o do orçamento), senão a próxima segunda-feira. Null nos planos antigos (dias de exemplo). */
export function inicioDoPlano(p: Plano, hoje = new Date()): Date | null {
  if (p.origem !== "orcamento") return null;
  return p.inicio ? deIso(p.inicio) : iniciosRapidos(hoje)[0].data;
}
/** O rótulo do dia `k` do plano: "seg, 19 out" (planos do orçamento) ou o dia de exemplo (DIAS). */
export function rotuloDia(p: Plano, k: number, hoje = new Date()): string {
  const i = inicioDoPlano(p, hoje);
  return i ? dataCurta(diasDaObra(i, k + 1, p.trabalho)[k]) : DIAS[k] ?? `dia ${k + 1}`;
}
/** Os técnicos que podem fazer a tarefa (do mesmo ofício), com se estão livres nesses dias. */
export function tecnicosPara(t: Tarefa, p: Plano): { id: string; n: string; livre: boolean; ferias: string | null }[] {
  return tecnicosDoOficio(t).map((x) => {
    const k = diaDeFerias(x, p, t.dia, t.dur);
    return { id: x.id, n: x.n, livre: k == null, ferias: k == null ? null : rotuloDia(p, k) };
  });
}
