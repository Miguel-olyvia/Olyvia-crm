// Do contrato ao trabalho (22/12/2026): com a avença ativa, propõe-se logo o plano pelo que há em cada edifício: limpar os espaços,
// cuidar de cada equipamento, ter alguém nos postos. O supervisor tira o que não quer e confirma. Regras puras, com testes.
import type { Ativo, Edificio, Servico } from "@/lib/bms/tipos";
import type { Frequencia, Rotina } from "@/lib/bms/tiposOperacao";

export interface RotinaProposta {
  chave: string; edificio_id: string; ativo_id: string | null; servico: Servico; nome: string; frequencia: Frequencia; dias_semana: number[]; hora_inicio: string; duracao_min: number; data_inicio: string;
}
const M2_POR_HORA = 250, DIAS_UTEIS = [1, 2, 3, 4, 5];
const maisDias = (dia: string, n: number): string => new Date(Date.parse(`${dia}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** O dia útil seguinte (ou o próprio). */
const util = (dia: string): string => { const d = new Date(`${dia}T00:00:00Z`).getUTCDay(); return d === 0 ? maisDias(dia, 1) : d === 6 ? maisDias(dia, 2) : dia; };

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
      out.push({ chave: `l:${e.id}`, edificio_id: e.id, ativo_id: null, servico: "limpeza", nome: `Limpeza diária: ${e.nome}`, frequencia: "diaria", dias_semana: DIAS_UTEIS, hora_inicio: "07:00", duracao_min: min, data_inicio: util(d.hoje) });
    }
    for (const a of meus) {
      if (a.tipo === "equipamento" && !tem("manutencao", a.id)) {
        // seis por dia, de hora e meia em hora e meia, a partir do dia útil seguinte
        let dia = util(maisDias(d.hoje, 1));
        for (let i = 0; i < Math.floor(n / 6); i++) dia = util(maisDias(dia, 1));
        const min = 8 * 60 + 30 + (n % 6) * 90;
        out.push({ chave: `m:${a.id}`, edificio_id: e.id, ativo_id: a.id, servico: "manutencao", nome: `Manutenção: ${a.nome}`, frequencia: "trimestral", dias_semana: [], hora_inicio: `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`, duracao_min: 60, data_inicio: dia });
        n++;
      }
      if (a.tipo === "posto" && !tem("concierge", a.id)) out.push({ chave: `p:${a.id}`, edificio_id: e.id, ativo_id: a.id, servico: "concierge", nome: `Posto: ${a.nome}`, frequencia: "diaria", dias_semana: DIAS_UTEIS, hora_inicio: "08:00", duracao_min: 480, data_inicio: util(d.hoje) });
    }
  }
  return out;
}

/** Os mesmos trabalhos, juntos por edifício e serviço: é assim que se confirmam. */
export interface GrupoPlano { chave: string; edificio_id: string; servico: Servico; rotinas: RotinaProposta[] }
export function agruparPlano(l: readonly RotinaProposta[]): GrupoPlano[] {
  const m = new Map<string, GrupoPlano>();
  for (const r of l) { const k = `${r.edificio_id}|${r.servico}`, g = m.get(k); if (g) g.rotinas.push(r); else m.set(k, { chave: k, edificio_id: r.edificio_id, servico: r.servico, rotinas: [r] }); }
  return [...m.values()];
}
