// Do contrato ao trabalho (22/12/2026): com a avença ativa, propõe-se logo o plano pelo que há em cada edifício: limpar os espaços,
// cuidar de cada equipamento, ter alguém nos postos. O supervisor tira o que não quer e confirma. Regras puras, com testes.
import { diaUtil } from "@/lib/bms/feriados";
import type { Ativo, Edificio, Servico } from "@/lib/bms/tipos";
import type { Frequencia, Rotina } from "@/lib/bms/tiposOperacao";
import { PAUSA_ALMOCO, lerDitos, textoFrequencia } from "../percurso/orcamento/contas";
import type { ItemProposta, LinhaProposta } from "../percurso/regrasPercurso";
import { descreverDuracao, usaDiasDaSemana } from "./regrasContratos";

export interface RotinaProposta {
  chave: string; edificio_id: string; ativo_id: string | null; servico: Servico; nome: string; frequencia: Frequencia; dias_semana: number[]; hora_inicio: string; duracao_min: number; data_inicio: string; descricao?: string;
  /** O que é feito por pessoas diferentes confirma-se à parte: cada turno e cada posto tem o seu técnico. */ pessoa?: string;
  /** `false`: nos feriados não se marca ninguém (migração 20270191100000). */ feriados?: boolean; /** A pausa para almoço, em minutos. */ pausa_min?: number;
}
const M2_POR_HORA = 250, DIAS_UTEIS = [1, 2, 3, 4, 5];
const maisDias = (dia: string, n: number): string => new Date(Date.parse(`${dia}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * O que falta para os ativos do contrato terem trabalho marcado. Os equipamentos espalham-se pelos dias úteis seguintes, a horas
 * diferentes, para não caírem todos no mesmo dia. O que já tem rotina ativa não se propõe outra vez.
 */
export function proporPlano(d: { edificios: readonly Pick<Edificio, "id" | "nome">[]; ativos: readonly Pick<Ativo, "id" | "edificio_id" | "tipo" | "nome" | "area_m2" | "incluido_contrato">[]; rotinas: readonly Pick<Rotina, "edificio_id" | "ativo_id" | "servico" | "ativa">[]; hoje: string }): RotinaProposta[] {
  const vivas = d.rotinas.filter((r) => r.ativa), out: RotinaProposta[] = [];
  let n = 0;
  for (const e of d.edificios) {
    const meus = d.ativos.filter((a) => a.edificio_id === e.id && a.incluido_contrato), espacos = meus.filter((a) => a.tipo === "espaco");
    const daqui = vivas.filter((r) => r.edificio_id === e.id), tem = (s: Servico, ativo: string) => daqui.some((r) => r.servico === s && (r.ativo_id === ativo || r.ativo_id === null));
    const porLimpar = espacos.filter((a) => !tem("limpeza", a.id));
    if (porLimpar.length) {
      const m2 = porLimpar.reduce((s, a) => s + (Number(a.area_m2) || 20), 0), min = Math.min(480, Math.max(30, Math.ceil(((m2 / M2_POR_HORA) * 60) / 30) * 30));
      out.push({ chave: `l:${e.id}`, edificio_id: e.id, ativo_id: null, servico: "limpeza", nome: `Limpeza diária: ${e.nome}`, frequencia: "diaria", dias_semana: DIAS_UTEIS, hora_inicio: "07:00", duracao_min: min, data_inicio: diaUtil(d.hoje) });
    }
    for (const a of meus) {
      if (a.tipo === "equipamento" && !tem("manutencao", a.id)) {
        // seis por dia, de hora e meia em hora e meia, a partir do dia útil seguinte
        let dia = diaUtil(maisDias(d.hoje, 1));
        for (let i = 0; i < Math.floor(n / 6); i++) dia = diaUtil(maisDias(dia, 1));
        const min = 8 * 60 + 30 + (n % 6) * 90;
        out.push({ chave: `m:${a.id}`, edificio_id: e.id, ativo_id: a.id, servico: "manutencao", nome: `Manutenção: ${a.nome}`, frequencia: "trimestral", dias_semana: [], hora_inicio: `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`, duracao_min: 60, data_inicio: dia });
        n++;
      }
      if (a.tipo === "posto" && !tem("concierge", a.id)) out.push({ chave: `p:${a.id}`, edificio_id: e.id, ativo_id: a.id, servico: "concierge", nome: `Posto: ${a.nome}`, frequencia: "diaria", dias_semana: DIAS_UTEIS, hora_inicio: "08:00", duracao_min: 480, data_inicio: diaUtil(d.hoje) });
    }
  }
  return out;
}

const relogio = (min: number): string => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const emMinutos = (h: string | null | undefined, padrao: number): number => { const m = /^(\d{1,2}):(\d{2})/.exec(h ?? ""); return m ? Number(m[1]) * 60 + Number(m[2]) : padrao; };
const TURNO = 480, curto = (t: string, n: number): string => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
const diasDe = (i: ItemProposta): number[] => (!i.freq || !usaDiasDaSemana(i.freq) ? [] : i.dias.length ? [...i.dias].sort((a, b) => a - b) : i.freq === "diaria" ? DIAS_UTEIS : [1]);

/**
 * O plano que o cliente assinou: as rotinas de cada linha do contrato, com os dias e as horas combinados. A limpeza que se faz à mesma hora é
 * uma visita só; mais de oito horas reparte-se por pessoas; cada equipamento e cada pessoa num posto têm a sua rotina.
 * Devolve também o que o contrato já trata (mesmo sem rotina), para não se propor outra coisa por cima.
 */
export function rotinasDoContrato(d: { contratoId: string; linhas: readonly LinhaProposta[]; edificio: Pick<Edificio, "id" | "nome">; ativos: readonly Pick<Ativo, "id" | "edificio_id" | "nome">[]; rotinas: readonly JaMarcada[]; inicio: string }): { rotinas: RotinaProposta[]; /** As que já existem para o mesmo trabalho, mas noutros dias ou a outra hora. */ diferentes: number; tratados: Pick<Rotina, "edificio_id" | "ativo_id" | "servico" | "ativa">[] } {
  const vivas = d.rotinas.filter((r) => r.ativa), out: RotinaProposta[] = [], tratados: Pick<Rotina, "edificio_id" | "ativo_id" | "servico" | "ativa">[] = [], onde = new Map(d.ativos.map((a) => [a.id, a]));
  const inicio = diaUtil(d.inicio), casa = (ativo: string | null | undefined) => (ativo && onde.get(ativo)?.edificio_id) || d.edificio.id;
  let n = 0;
  for (const l of d.linhas) {
    const itens = l.itens ?? [], servico = l.servico;
    if (!itens.length) continue;
    // um ativo que já não existe não pode levar rotina: o trabalho fica no edifício
    const dele = (i: ItemProposta) => (i.ativos ?? []).filter((a) => onde.has(a));
    if (servico === "limpeza") tratados.push({ edificio_id: d.edificio.id, ativo_id: null, servico, ativa: true });
    else for (const a of itens.flatMap(dele)) tratados.push({ edificio_id: casa(a), ativo_id: a, servico, ativa: true });
    const comRotina = itens.filter((i) => i.freq);
    if (servico === "limpeza") {
      const visitas = new Map<string, ItemProposta[]>();
      for (const i of comRotina) { const k = `${i.freq}|${diasDe(i).join("")}|${relogio(emMinutos(i.hora, 420))}`; visitas.set(k, [...(visitas.get(k) ?? []), i]); }
      for (const [k, v] of visitas) {
        const i = v[0]!, total = v.reduce((s, x) => s + (x.min ?? Math.max(5, Math.ceil(((x.m2 ?? 20) / M2_POR_HORA) * 60))), 0), pessoas = Math.max(1, Math.ceil(total / TURNO)), nomes = v.map((x) => x.nome);
        for (let p = 0; p < pessoas; p++) out.push({
          chave: `cl:${k}:${p}`, edificio_id: d.edificio.id, ativo_id: null, servico, nome: curto(`Limpeza: ${nomes.length <= 3 ? nomes.join(", ") : d.edificio.nome}${pessoas > 1 ? ` (${p + 1} de ${pessoas})` : ""}`, 200),
          descricao: curto(v.map((x) => [x.nome, x.detalhe].filter(Boolean).join(", ")).join("\n"), 2000),
          frequencia: i.freq!, dias_semana: diasDe(i), hora_inicio: relogio(emMinutos(i.hora, 420)), duracao_min: Math.min(1440, Math.max(5, Math.ceil(total / pessoas / 5) * 5)), data_inicio: inicio, pessoa: `${p}`,
        });
      }
    } else if (servico === "manutencao") {
      for (const [k, i] of comRotina.entries()) {
        const ids = dele(i), cada: (string | null)[] = ids.length ? ids : [null], min = Math.min(1440, Math.max(5, Math.round((i.min ?? 60 * i.qtd) / (ids.length || 1)))), certo = usaDiasDaSemana(i.freq!);
        for (const a of cada) {
          // as que são de longe a longe espalham-se: seis por dia, de hora e meia em hora e meia, a partir do dia útil seguinte
          let dia = inicio;
          if (!certo) { dia = diaUtil(maisDias(d.inicio, 1)); for (let x = 0; x < Math.floor(n / 6); x++) dia = diaUtil(maisDias(dia, 1)); }
          out.push({ chave: `cm:${k}:${a ?? ""}`, edificio_id: casa(a), ativo_id: a, servico, nome: curto(`Manutenção: ${(cada.length > 1 && a && onde.get(a)?.nome) || i.nome}`, 200), ...(i.detalhe ? { descricao: curto(i.detalhe, 2000) } : {}), frequencia: i.freq!, dias_semana: diasDe(i), hora_inicio: certo ? relogio(emMinutos(i.hora, 540)) : relogio(510 + (n % 6) * 90), duracao_min: min, data_inicio: dia });
          if (!certo) n++;
        }
      }
    } else {
      for (const [k, i] of comRotina.entries()) {
        const ids = dele(i), min = Math.min(1440, i.min ?? TURNO), turnos = min > 600 ? Math.ceil(min / TURNO) : 1, comeca = emMinutos(i.hora, TURNO), ditos = lerDitos(i.detalhe), dura = Math.ceil(min / turnos / 5) * 5, dias = diasDe(i);
        for (let p = 0; p < Math.max(1, i.qtd); p++) {
          const a = ids[p] ?? (ids.length === 1 ? ids[0]! : null);
          for (let t = 0; t < turnos; t++) {
            // um turno que passa da meia-noite é já do dia seguinte
            const ini = comeca + t * dura, salto = Math.floor(ini / 1440);
            out.push({
              chave: `cp:${k}:${p}:${t}`, edificio_id: casa(a), ativo_id: a, servico, nome: curto(`Posto: ${i.nome}${i.qtd > 1 ? ` ${p + 1}` : ""}${turnos > 1 ? ` (turno ${t + 1} de ${turnos})` : ""}`, 200), ...(i.detalhe ? { descricao: curto(i.detalhe, 2000) } : {}),
              frequencia: i.freq!, dias_semana: salto ? dias.map((x) => ((x - 1 + salto) % 7) + 1).sort((x, y) => x - y) : dias, hora_inicio: relogio(ini), duracao_min: Math.min(dura, min - t * dura), data_inicio: maisDias(inicio, salto), pessoa: `${k}:${p}:${t}`,
              ...(ditos.feriados === false ? { feriados: false } : {}), ...(ditos.almoco === false && t === 0 ? { pausa_min: ditos.pausa ?? PAUSA_ALMOCO } : {}),
            });
          }
        }
      }
    }
  }
  return { ...descontar(out, vivas), tratados };
}

type JaMarcada = Pick<Rotina, "id" | "edificio_id" | "ativo_id" | "servico" | "ativa" | "contrato_id" | "frequencia" | "dias_semana" | "hora_inicio" | "feriados">;
/**
 * O que já está marcado não se propõe outra vez, rotina a rotina: criar só uma parte do plano, ou renovar com mais trabalho, deixa à vista o que
 * falta. Primeiro casam-se as iguais; a que a equipa mudou conta como feita, mas diz-se que difere do contrato.
 */
function descontar(propostas: readonly RotinaProposta[], vivas: readonly JaMarcada[]): { rotinas: RotinaProposta[]; diferentes: number } {
  const livres = new Set(vivas), feitas = new Set<RotinaProposta>();
  const lugar = (p: RotinaProposta, r: JaMarcada) => r.edificio_id === p.edificio_id && r.servico === p.servico && r.ativo_id === p.ativo_id;
  const igual = (p: RotinaProposta, r: JaMarcada) => r.frequencia === p.frequencia && (r.feriados === undefined || p.servico !== "concierge" || r.feriados === (p.feriados ?? true)) && (!usaDiasDaSemana(p.frequencia) || (emMinutos(r.hora_inicio, -1) === emMinutos(p.hora_inicio, -2) && [...(r.dias_semana ?? [])].sort((a, b) => a - b).join("") === p.dias_semana.join("")));
  let diferentes = 0;
  for (const certas of [true, false]) for (const p of propostas) {
    if (feitas.has(p)) continue;
    const r = [...livres].find((x) => lugar(p, x) && (!certas || igual(p, x)));
    if (r) { livres.delete(r); feitas.add(p); if (!certas) diferentes++; }
  }
  // uma rotina do edifício inteiro trata de todos os ativos desse serviço
  const geral = (p: RotinaProposta) => p.ativo_id !== null && vivas.some((r) => r.edificio_id === p.edificio_id && r.servico === p.servico && r.ativo_id === null);
  return { rotinas: propostas.filter((p) => !feitas.has(p) && !geral(p)), diferentes };
}

/** Os mesmos trabalhos, juntos por edifício e serviço: é assim que se confirmam. */
export interface GrupoPlano { chave: string; edificio_id: string; servico: Servico; rotinas: RotinaProposta[]; /** Há no edifício, mas o contrato não o inclui: o serviço todo, ou só estes ativos de um serviço contratado. Só entra se a equipa o escolher. */ extra?: "servico" | "lista" }
export function agruparPlano(l: readonly RotinaProposta[]): GrupoPlano[] {
  const m = new Map<string, GrupoPlano>();
  for (const r of l) { const k = `${r.edificio_id}|${r.servico}${r.pessoa ? `|${r.pessoa}` : ""}`, g = m.get(k); if (g) g.rotinas.push(r); else m.set(k, { chave: k, edificio_id: r.edificio_id, servico: r.servico, rotinas: [r] }); }
  return [...m.values()];
}

/** Junta o que ficou combinado ao que se propõe pelo edifício. O que o contrato não inclui fica à parte: ninguém trabalha de graça por distração.
 *  Um contrato em papel não diz os serviços: aí propõe-se tudo. */
export function gruposDoContrato(d: { linhas: readonly { servico: Servico }[] | null | undefined; /** As linhas dizem cada área, equipamento e posto, e sabe-se o edifício. */ detalhado: boolean; combinadas: readonly RotinaProposta[]; propostas: readonly RotinaProposta[] }): GrupoPlano[] {
  const pagos = d.linhas?.length ? new Set(d.linhas.map((l) => l.servico)) : null, fora = (r: RotinaProposta) => !!pagos && (d.detalhado || !pagos.has(r.servico));
  return [...agruparPlano([...d.combinadas, ...d.propostas.filter((r) => !fora(r))]), ...agruparPlano(d.propostas.filter(fora)).map((g) => ({ ...g, chave: `${g.chave}|extra`, extra: pagos!.has(g.servico) ? "lista" as const : "servico" as const }))];
}

const cadaVez = (r: RotinaProposta): string => textoFrequencia(r.frequencia, r.dias_semana);
const minuscula = (t: string): string => t.replace(/^./, (c) => c.toLowerCase());
/** O que se vai marcar neste grupo, numa frase. */
export function fraseDoGrupo(g: GrupoPlano): string {
  const l = g.rotinas, r = l[0]!, iguais = new Set(l.map(cadaVez)).size === 1;
  if (g.servico === "manutencao") return `${l.length === 1 ? "1 equipamento" : `${l.length} equipamentos`}, ${iguais ? minuscula(cadaVez(r)) : "cada um com a sua rotina"}.`;
  if (g.servico === "concierge") { const [a, b] = [emMinutos(r.hora_inicio, 0), r.duracao_min]; return `${l.length === 1 ? r.nome.replace(/^Posto: /, "") : `${l.length} postos`}. ${cadaVez(r)}, ${b === 1440 ? "24 horas" : `das ${relogio(a)} às ${relogio(a + b)}`}${r.pausa_min ? ", com pausa para almoço" : ""}${r.feriados === false ? ", exceto feriados" : ""}.`; }
  if (l.length === 1) return `${r.pessoa && / \(\d+ de \d+\)$/.test(r.nome) ? `Pessoa ${r.nome.match(/\((.+)\)$/)![1]}. ` : ""}${cadaVez(r)}, às ${r.hora_inicio.slice(0, 5)}. ${descreverDuracao(r.duracao_min)} de cada vez.`;
  return `${l.length} rotinas: ${l.slice(0, 3).map((x) => `${minuscula(cadaVez(x))} às ${x.hora_inicio.slice(0, 5)}`).join("; ")}${l.length > 3 ? "…" : "."}`;
}
