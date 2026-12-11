// 25/11 (plano «Obra Viva», etapa 3b): os agentes no servidor, com a Olyvia fechada. A Edge Function agentes-obra entra com a conta robô
// «Olyvia (agentes)» (o papel das Operações, criada pelo Rúben) e corre isto de 15 em 15 minutos, por organização. Monta o estado como a
// página dos Negócios o monta (as mesmas leituras: o Catálogo e os técnicos, as equipas, a agenda do RH, as visitas, os negócios com a
// obra, as encomendas de cliente), corre a mesma volta dos agentes (VigiaAgentes.voltaDosAgentes: vistos, prazo, aplicar) e grava só as
// obras que mudaram, pela mesma função (obra_guardar_negocio). Antes de gravar, relê a obra: se alguém lhe mexeu entretanto (o técnico,
// o gestor), não grava e fica para a volta seguinte. Nada vai para clientes: os rascunhos do Agente do Cliente ficam à espera de quem envia.
import type { SupabaseClient } from "@supabase/supabase-js";
import { acertarDiaDasObras, acoes, definirRelogioReal, seed, TECS, type Estado, type Negocio } from "../motor";
import { semEstruturaDeExemplo } from "../v2/custosModelo";
import { carregarCatalogo } from "../real/carregarCatalogo";
import { carregarCamposConfig } from "../real/camposConfig";
import { aplicarCompromissos, carregarAgendaReal, carregarVisitasCrm } from "../real/agendaReal";
import { definirEncomendasReais, lerEncomendasReais } from "../real/encomendaReal";
import { garantirServicosDosNegocios } from "../real/negocioReal";
import { gravarObra, idsServico, lerNegocios, lerObras, negocioParaOEcra } from "../real/negocioBase";
import { obraDaBase, paraObra } from "../real/obraReal";
import { marcaObra } from "../real/sincronizarNegocios";
import { refNegocio } from "../inventario/ponteNegocios";
import { carregarEquipasObra } from "../equipa/equipasObra";
import { voltaDosAgentes } from "./VigiaAgentes";
import { decisoesAEsperar, horaEmLisboa, propostasDosAgentes } from "./agentes";
import { ocupacaoDosTecnicos } from "../preparacaoObra";
import { gravarConhecimento, itensDoConhecimento } from "../conhecimentoOlyvia";
import { publicarVistas } from "../real/vistaCliente";

export interface ResumoAgentes { org: string; obras: number; aplicadas: number; gravadas: number; adiadas: number; erros: string[]; /** 26/11: itens gravados na base de conhecimento */ conhecimento?: number;
  /** 26/11 (recomendação 5): avisos no sino aos gestores */ avisos?: number }

/** Uma volta dos agentes numa organização, com o cliente da base já com a sessão da conta robô. */
/** 26/11: quem é o gestor desta obra, pelo nome: o «Responsável de obra» (f.responsavel) e quem mede (f.supervisor_medidas, do RH). */
export function gestoresDaObra(d: Pick<Negocio, "f">): string[] {
  const out = new Set<string>();
  const resp = (d.f?.responsavel ?? "").trim();
  if (resp) out.add(resp);
  const sup = d.f?.supervisor_medidas ? TECS.find((x) => x.id === d.f.supervisor_medidas)?.n : null;
  if (sup) out.add(sup.trim());
  return [...out];
}

/** 27/11: quantas obras vê cada volta do servidor (o limite de processamento da função do Supabase). */
export const OBRAS_POR_VOLTA = 8;

export async function correrAgentesServidor(sb: SupabaseClient, org: string, agora = new Date()): Promise<ResumoAgentes> {
  const erros: string[] = [];
  definirRelogioReal(true);
  const S: Estado = semEstruturaDeExemplo(seed()); // 02/12: sem a estrutura de exemplo
  S.deals = []; S.clientes = []; S.deal = null;
  S.role = "operacoes";
  // o Catálogo (os serviços e os técnicos do RH), como a página: sem ele não se mexe em nada
  const cat = await carregarCatalogo(sb, org, S, { tolerante: true, leve: true });
  if (cat.erro) return { org, obras: 0, aplicadas: 0, gravadas: 0, adiadas: 0, erros: [`Catálogo: ${cat.erro}`] };
  await carregarEquipasObra(sb, org).catch(() => undefined);
  try { await carregarCamposConfig(sb, org, S, {}); } catch (e) { erros.push(`Campos: ${(e as Error).message}`); }
  const ag = await carregarAgendaReal(sb, org, agora);
  if (ag.erro) erros.push(`Agenda do RH: ${ag.erro}`);
  const vc = await carregarVisitasCrm(sb, org, agora);
  if (vc.erro) erros.push(`Visitas: ${vc.erro}`);
  const ids = idsServico(cat.M.ids.servico);
  const lidos = await lerNegocios(sb, org, ids, S.campos, { semSugestoes: true });
  // a obra como veio da base (antes de acertar o dia de hoje): é com isto que se compara antes de gravar
  const daBase = new Map(lidos.map((n) => [n.id, marcaObra({ obra: n.obra ?? null } as unknown as Negocio)]));
  S.deals = lidos.map(negocioParaOEcra);
  acertarDiaDasObras(S.deals);
  garantirServicosDosNegocios(S, S.deals);
  aplicarCompromissos(TECS, new Set(S.deals.map((d) => d.id)), agora);
  const ativas = S.deals.filter((d) => d.obra.plano && (d.obra.plano.estado === "em curso" || d.obra.plano.estado === "aprovado") && !d.perdido).map((d) => d.id).sort((a, b) => a - b);
  const obras = ativas.length;
  // 27/11 (com 30 obras em curso a função passou o limite do Supabase: WORKER_RESOURCE_LIMIT): cada volta trata um grupo de
  // OBRAS_POR_VOLTA obras, à vez (de 15 em 15 min: cada obra é vista de hora a hora com 30 obras). A página (VigiaAgentes) vê todas.
  const grupos = Math.max(1, Math.ceil(obras / OBRAS_POR_VOLTA)), vez = Math.floor(agora.getTime() / (15 * 60_000)) % grupos;
  const so = new Set(ativas.slice(vez * OBRAS_POR_VOLTA, (vez + 1) * OBRAS_POR_VOLTA));
  // as encomendas de cliente emitidas (o Agente dos Materiais). 04/12 (Rúben: «sinto que a plataforma está lenta»): só as das obras
  // desta volta; antes liam-se as cerca de 30 de cada vez (meio segundo cada uma na base), para tratar 8.
  const pares = lidos.flatMap((n) => {
    const d = S.deals.find((x) => x.id === n.linhas.negocio.numero);
    return n.ec?.emitida_em && d && so.has(d.id) ? [{ ref: refNegocio(d), contrato: n.ec.contract_id }] : [];
  });
  try { const r = await lerEncomendasReais(sb, org, pares); definirEncomendasReais(r.mapa); if (r.erros.length) erros.push(`Encomendas: ${r.erros[0]}`); }
  catch (e) { erros.push(`Encomendas: ${(e as Error).message}`); }

  const porNumero = new Map(lidos.map((n) => [n.linhas.negocio.numero, n]));
  const antes = new Map(S.deals.map((d) => [d.id, marcaObra(d)]));
  const A = acoes(S, () => {}, (fn) => fn());
  const aplicadas = voltaDosAgentes({ S, A, run: (fn) => fn() }, agora, so);

  // gravar só as obras que mudaram, e só se a base ainda tem o que se leu
  const mudadas = S.deals.filter((d) => marcaObra(d) !== antes.get(d.id));
  let gravadas = 0, adiadas = 0;
  const publicar = new Map<number, { id: string }>();
  if (mudadas.length) {
    const naBase = await lerObras(sb, org);
    for (const d of mudadas) {
      const n = porNumero.get(d.id);
      if (!n || n.docsCrm || n.podeGravar === false) continue;
      const agoraNaBase = naBase?.get(n.id);
      if (naBase && agoraNaBase !== undefined && marcaObra({ obra: obraDaBase(agoraNaBase) } as Negocio) !== daBase.get(n.id)) { adiadas++; continue; }
      try { await gravarObra(sb, org, n.id, paraObra(d, agora)); gravadas++; publicar.set(d.id, { id: n.id }); }
      catch (e) { erros.push(`Obra ${d.id}: ${(e as Error).message}`); }
    }
  }
  // 26/11 (recomendação 4): o portal do cliente das obras gravadas (um aviso que saiu sozinho chega ao cliente sem ninguém abrir a Olyvia)
  if (publicar.size) {
    try { const e = await publicarVistas(sb, org, S, publicar, new Map()); erros.push(...e.map((x) => `Portal ${x}`)); }
    catch (e) { erros.push(`Portal: ${(e as Error).message}`); }
  }
  // 26/11 (recomendação 5): decisões à espera há mais de meio dia avisam no sino quem planeia obras (das 8h às 20h; uma vez por conjunto)
  let avisos = 0, porAvisar = 0, semPermissaoAviso = false;
  const h = horaEmLisboa(agora);
  if (h >= 8 && h < 20) {
    for (const d of S.deals) {
      const p = d.obra?.plano;
      if (!p || d.perdido || (p.estado !== "em curso" && p.estado !== "aprovado")) continue;
      if (!so.has(d.id)) continue;
      let L: ReturnType<typeof propostasDosAgentes> = [];
      try { L = decisoesAEsperar(propostasDosAgentes(d, S, ocupacaoDosTecnicos(S, d.id)), d.obra.agentes, agora); } catch { L = []; }
      if (!L.length) continue;
      // só o gestor desta obra: o «Responsável de obra» e quem mede (pelo nome); sem eles, o aviso fica na fita e nas Operações
      const nomes = gestoresDaObra(d);
      if (!nomes.length) continue;
      const chave = `agentes:${d.id}:${L.map((x) => x.id).sort().join(",")}`.slice(0, 300);
      const titulo = `${d.nome}: ${L.length} ${L.length === 1 ? "decisão à espera" : "decisões à espera"} há mais de meio dia`;
      const mensagem = `${L.slice(0, 3).map((x) => x.titulo).join(" · ")}${L.length > 3 ? " …" : ""}. Decida no Estúdio da obra, ou diga à Olyvia «o que se passa na obra ${d.id}?».`;
      // 11/12: sem permissão para avisar (a conta robô não a tem), as outras obras desta volta também não teriam: não se pede outra vez
      if (semPermissaoAviso) { porAvisar++; continue; }
      try {
        const { data, error } = await sb.rpc("olyvia_avisar_gestores" as never, { p_org: org, p_numero: d.id, p_chave: chave, p_titulo: titulo, p_mensagem: mensagem, p_nomes: nomes } as never);
        if (error) {
          erros.push(`Aviso ao gestor (${d.id}): ${error.message}`);
          if ((error as { code?: string }).code === "42501") semPermissaoAviso = true;
        } else avisos += Number(data ?? 0);
      } catch (e) { erros.push(`Aviso ao gestor (${d.id}): ${(e as Error).message}`); }
    }
    if (porAvisar) erros.push(`Aviso ao gestor: mais ${porAvisar} ${porAvisar === 1 ? "obra" : "obras"} por avisar, sem permissão`);
  }
  // 26/11: a base de conhecimento da Olyvia (o chat e a voz leem-na de qualquer página), já com o que os agentes fizeram nesta volta
  let conhecimento = 0;
  // 27/11: só as obras desta volta, sem apagar as outras (a página grava a base inteira)
  try { conhecimento = await gravarConhecimento(sb, org, itensDoConhecimento(S, agora, "servidor", so), false); }
  catch (e) { erros.push(`Base de conhecimento: ${(e as Error).message}`); }
  return { org, obras, aplicadas, gravadas, adiadas, erros, conhecimento, avisos };
}
