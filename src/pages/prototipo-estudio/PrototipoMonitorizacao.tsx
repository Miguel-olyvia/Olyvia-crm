// 14/12: a área de monitorização com dados de exemplo, sem conta e sem ligar o registo em nenhuma empresa (/prototipo/monitorizacao).
// Serve para a ver e mostrar (também no telemóvel) antes de a empresa decidir ligar o registo. Nada vai à base.
import Monitorizacao, { FonteMonitorizacao, type FonteMon } from "@/pages/Monitorizacao";

const PESSOAS = [
  { id: "p1", nome: "Ana Exemplo" }, { id: "p2", nome: "Bruno Exemplo" }, { id: "p3", nome: "Carla Exemplo" }, { id: "p4", nome: "Diogo Exemplo" },
];
const PAGINAS = ["/home", "/negocios?vista=operacoes", "/negocios", "/cerebro", "/controlo-gestao", "/catalogo/servicos", "/pessoas", "/equipas-obra"];

interface Visita { entrada: string; user: string; pagina: string; entrou: number; segundos: number; dispositivo: string; login: boolean }

/** Três dias de uso inventado, sempre igual (semente fixa), a acabar agora. */
function gerar(): Visita[] {
  let x = 7;
  const rnd = () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
  const agora = Date.now();
  const l: Visita[] = [];
  for (let e = 0; e < 22; e++) {
    const p = PESSOAS[e % PESSOAS.length];
    let t = agora - Math.floor(rnd() * 3 * 86_400_000) - 20 * 60_000;
    if (e < 3) t = agora - (e + 1) * 6 * 60_000 - 8 * 60_000; // três entradas recentes («agora na Olyvia»)
    const tel = rnd() < 0.3;
    const n = 2 + Math.floor(rnd() * 6);
    for (let i = 0; i < n; i++) {
      const s = 15 + Math.floor(rnd() * 420);
      l.push({ entrada: `e${e}`, user: p.id, pagina: PAGINAS[Math.floor(rnd() * PAGINAS.length)], entrou: t, segundos: s, dispositivo: tel ? "telemovel" : "desktop", login: i === 0 && rnd() < 0.5 });
      t += s * 1000 + 20_000;
    }
  }
  return l;
}

const V = gerar();
const nome = (id: string) => PESSOAS.find((p) => p.id === id)?.nome ?? "Sem nome";
const iso = (t: number) => new Date(t).toISOString();
const pagina = <T,>(l: T[], a: Record<string, unknown>) => {
  const o = Number(a.p_offset) || 0; const n = Number(a.p_limite) || 50;
  return l.slice(o, o + n).map((r) => ({ ...r, total: l.length }));
};
let ligado = true;

const fonte: FonteMon = async (nomeRpc, a) => {
  await new Promise((r) => setTimeout(r, 150));
  const desde = Date.parse(String(a.p_desde)); const ate = Date.parse(String(a.p_ate));
  const per = V.filter((v) => v.entrou >= desde && v.entrou < ate && (!a.p_user || v.user === a.p_user));
  const porEntrada = new Map<string, Visita[]>();
  for (const v of per) porEntrada.set(v.entrada, [...(porEntrada.get(v.entrada) ?? []), v]);
  const entradas = [...porEntrada.entries()].map(([id, vs]) => ({
    entrada: id, user_id: vs[0].user, nome: nome(vs[0].user), empresa: "Empresa de exemplo",
    inicio: iso(Math.min(...vs.map((v) => v.entrou))), fim: iso(Math.max(...vs.map((v) => v.entrou + v.segundos * 1000))),
    segundos: vs.reduce((s, v) => s + v.segundos, 0), paginas: vs.length,
    dispositivo: vs.some((v) => v.dispositivo === "telemovel") ? "telemovel" : "desktop", login: vs.some((v) => v.login),
  })).sort((x, y) => y.inicio.localeCompare(x.inicio));
  const recente = (f: string) => Date.parse(f) >= Date.now() - 5 * 60_000;
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);

  switch (nomeRpc) {
    case "mon_resumo": return { error: null, data: {
      entradas: entradas.length, pessoas: new Set(per.map((v) => v.user)).size,
      tempo_medio: entradas.length ? Math.round(entradas.reduce((s, e) => s + e.segundos, 0) / entradas.length) : 0,
      tempo_total: entradas.reduce((s, e) => s + e.segundos, 0), visitas: per.length,
      telemovel: entradas.filter((e) => e.dispositivo === "telemovel").length,
      entradas_hoje: new Set(V.filter((v) => v.entrou >= hoje.getTime()).map((v) => v.entrada)).size,
      agora: new Set(entradas.filter((e) => recente(e.fim)).map((e) => e.user_id)).size,
      empresas: [{ id: "exemplo", nome: "Empresa de exemplo", ligado }], pessoas_lista: PESSOAS,
    } };
    case "mon_entradas": return { error: null, data: pagina(a.p_agora ? entradas.filter((e) => recente(e.fim)) : entradas, a) };
    case "mon_pessoas": {
      const l = PESSOAS.map((p) => {
        const es = entradas.filter((e) => e.user_id === p.id);
        const vs = per.filter((v) => v.user === p.id);
        return { user_id: p.id, nome: p.nome, entradas: es.length, segundos: vs.reduce((s, v) => s + v.segundos, 0),
          paginas: new Set(vs.map((v) => v.pagina)).size, ultima: es[0]?.fim ?? iso(Date.now()), telemovel: es.filter((e) => e.dispositivo === "telemovel").length };
      }).filter((p) => p.entradas > 0).sort((x, y) => y.segundos - x.segundos);
      return { error: null, data: pagina(l, a) };
    }
    case "mon_paginas": {
      const m = new Map<string, Visita[]>();
      for (const v of per) m.set(v.pagina, [...(m.get(v.pagina) ?? []), v]);
      const l = [...m.entries()].map(([pg, vs]) => {
        const s = vs.reduce((t, v) => t + v.segundos, 0);
        return { pagina: pg, visitas: vs.length, pessoas: new Set(vs.map((v) => v.user)).size, segundos: s, media: Math.round(s / vs.length) };
      }).sort((x, y) => y.segundos - x.segundos);
      return { error: null, data: pagina(l, a) };
    }
    case "mon_sessao": return { error: null, data: V.filter((v) => v.entrada === a.p_entrada).map((v) => ({ pagina: v.pagina, entrou: iso(v.entrou), segundos: v.segundos, dispositivo: v.dispositivo, login: v.login })) };
    case "mon_ligar": ligado = !!a.p_ligado; return { error: null, data: { ligado } };
    default: return { error: { message: `sem exemplo para ${nomeRpc}` }, data: null };
  }
};

export default function PrototipoMonitorizacao() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <p className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-950">Protótipo com dados de exemplo: nada aqui vem da base nem é gravado.</p>
      <FonteMonitorizacao.Provider value={fonte}>
        <Monitorizacao />
      </FonteMonitorizacao.Provider>
    </div>
  );
}
