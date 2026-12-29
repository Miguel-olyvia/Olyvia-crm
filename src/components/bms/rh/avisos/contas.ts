// As contas dos painéis da página «Avisos e prazos». Puro.
export interface PeriodoDeSalario { cargo_id: string; salario_base: number | string; periodicidade: string; valido_de: string; valido_ate: string | null }

/** O salário de um cargo num dia: o último período que já começou e ainda não acabou. */
export function salarioNoDia<P extends PeriodoDeSalario>(periodos: readonly P[], cargoId: string, dia: string): P | null {
  return periodos.filter((p) => p.cargo_id === cargoId && p.valido_de <= dia && (p.valido_ate === null || p.valido_ate >= dia)).sort((a, b) => b.valido_de.localeCompare(a.valido_de))[0] ?? null;
}
/** O mínimo para as horas do cargo: a tempo parcial é proporcional às 40 horas. `null` = não se sabe. */
export function minimoDoCargo(salarioMinimo: number | null, horas: number | null): number | null {
  if (salarioMinimo === null) return null;
  return Math.round(salarioMinimo * (horas !== null && horas > 0 && horas < 40 ? horas / 40 : 1) * 100) / 100;
}

export interface Trabalho { pessoa_id: string; data: string; local_id: string | null; minutos: number }
export interface Extra { pessoa_id: string; data: string; minutos: number }
export interface Visita { pessoa_id: string; data: string; cliente: string; minutos: number }
export interface HorasDaPessoa { pessoa_id: string; normal: number; extra: number }
export interface HorasDoCliente { cliente: string; normal: number; extra: number; pessoas: HorasDaPessoa[] }
export const SEM_CLIENTE = "Sem cliente indicado";

/**
 * As horas de cada cliente, em minutos: o código 100 (normal) e o 200 (extra). O ponto diz o local. Quando não diz um cliente, contam
 * as visitas desse dia, até às horas do ponto. As extra repartem-se pelos clientes do dia, na proporção das horas.
 */
export function horasPorCliente(trabalho: readonly Trabalho[], extras: readonly Extra[], visitas: readonly Visita[], clienteDoLocal: ReadonlyMap<string, string>): HorasDoCliente[] {
  const dias = new Map<string, { pessoa: string; clientes: Map<string, number> }>();
  const dia = (pessoa: string, data: string) => {
    const chave = `${pessoa}|${data}`;
    const d = dias.get(chave) ?? { pessoa, clientes: new Map<string, number>() };
    dias.set(chave, d);
    return d.clientes;
  };
  const somar = (m: Map<string, number>, k: string, v: number) => { if (v > 0) m.set(k, (m.get(k) ?? 0) + v); };
  for (const t of trabalho) somar(dia(t.pessoa_id, t.data), (t.local_id && clienteDoLocal.get(t.local_id)) || SEM_CLIENTE, t.minutos);
  for (const v of visitas) {
    const m = dia(v.pessoa_id, v.data);
    const livre = Math.min(m.get(SEM_CLIENTE) ?? 0, v.minutos);
    if (livre <= 0) continue;
    m.set(SEM_CLIENTE, (m.get(SEM_CLIENTE) ?? 0) - livre);
    somar(m, v.cliente, livre);
  }
  const extraDoDia = new Map<string, number>();
  for (const e of extras) { dia(e.pessoa_id, e.data); somar(extraDoDia, `${e.pessoa_id}|${e.data}`, e.minutos); }

  const saida = new Map<string, Map<string, HorasDaPessoa>>();
  for (const [chave, d] of dias) {
    const extra = extraDoDia.get(chave) ?? 0;
    const total = [...d.clientes.values()].reduce((s, x) => s + x, 0);
    const partes = total > 0 ? [...d.clientes].filter(([, m]) => m > 0) : extra > 0 ? [[SEM_CLIENTE, 0] as [string, number]] : [];
    for (const [cliente, minutos] of partes) {
      const doExtra = total > 0 ? (extra * minutos) / total : extra;
      const pessoas = saida.get(cliente) ?? new Map<string, HorasDaPessoa>();
      const p = pessoas.get(d.pessoa) ?? { pessoa_id: d.pessoa, normal: 0, extra: 0 };
      p.normal += Math.max(0, minutos - doExtra);
      p.extra += doExtra;
      pessoas.set(d.pessoa, p);
      saida.set(cliente, pessoas);
    }
  }
  return [...saida].map(([cliente, pessoas]) => {
    const lista = [...pessoas.values()].map((p) => ({ ...p, normal: Math.round(p.normal), extra: Math.round(p.extra) }));
    return { cliente, pessoas: lista, normal: lista.reduce((s, p) => s + p.normal, 0), extra: lista.reduce((s, p) => s + p.extra, 0) };
  }).sort((a, b) => Number(a.cliente === SEM_CLIENTE) - Number(b.cliente === SEM_CLIENTE) || b.normal + b.extra - a.normal - a.extra);
}

export const NOMES_EQUIPAMENTO: Readonly<Record<string, string>> = { portatil: "Portátil", telemovel: "Telemóvel", viatura: "Viatura", ferramentas: "Ferramentas", fardamento: "Farda", outro: "Outro" };
/** Os emails de um texto, um por linha ou separados por vírgulas, sem repetidos. */
export function emailsDoTexto(texto: string): { emails: string[]; maus: string[] } {
  const partes = [...new Set(texto.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
  const bom = (x: string) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]{2,}$/.test(x);
  return { emails: partes.filter(bom), maus: partes.filter((x) => !bom(x)) };
}

export interface Pendentes { hora_extra: number; justificacao: number; alerta: number; desvio_a_validar: number; ausencia: number }
/** O que a lista do ponto ainda tem por decidir, só nos dias do período. */
export function contarPendentes(itens: readonly { tipo: string; data: string }[], de: string, ate: string): Omit<Pendentes, "ausencia"> {
  const n = (tipo: string) => itens.filter((i) => i.tipo === tipo && i.data >= de && i.data <= ate).length;
  return { hora_extra: n("hora_extra"), justificacao: n("justificacao"), alerta: n("alerta"), desvio_a_validar: n("desvio_a_validar") };
}
export function frasesDosPendentes(p: Pendentes): string[] {
  const f = (n: number, um: string, muitos: string) => (n === 0 ? [] : [n === 1 ? `1 ${um}` : `${n} ${muitos}`]);
  return [
    ...f(p.alerta, "dia com o ponto por esclarecer", "dias com o ponto por esclarecer"), ...f(p.desvio_a_validar, "dia por validar", "dias por validar"),
    ...f(p.hora_extra, "hora extra por decidir", "horas extra por decidir"), ...f(p.justificacao, "falta por justificar ou decidir", "faltas por justificar ou decidir"),
    ...f(p.ausencia, "pedido de ausência por decidir", "pedidos de ausência por decidir"),
  ];
}
