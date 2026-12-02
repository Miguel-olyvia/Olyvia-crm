// 2/12 (Rúben, 1050: «a eletricidade é do Pedro, mas há microtarefas que vai ser a equipa do Rafa a fazer: temos de poder associar um
// ou vários técnicos da equipa do Rafa, e não só o Rafa»; «no Gantt, à esquerda, identificar a equipa e o nome dos técnicos»).
// As opções de «quem faz» arrumadas pelas equipas (cada responsável com os técnicos dele por baixo e «Toda a equipa de …»), e o rótulo
// de quem faz pelas equipas.
import { TECS } from "../motor";
import { arvoreDaEquipa, chefeDe, equipaDe, equipasAtivas, grupoDe, tecnicosDe, useEquipasObra } from "./equipasObra";

const nomeDe = (id: string) => TECS.find((x) => x.id === id)?.n ?? "Pessoa que já não está na equipa";
export const primeiroNome = (id: string) => nomeDe(id).split(" ")[0];

/** O nome da equipa: o que tem, ou as pessoas dela («Equipa Edson e Rafael»; as equipas do testarh não têm nome). */
export function nomeDaEquipa(e: { nome?: string; membros: readonly string[] }): string {
  if (e.nome?.trim()) return e.nome.trim();
  const L = e.membros.map(primeiroNome);
  return `Equipa ${L.length > 1 ? `${L.slice(0, -1).join(", ")} e ${L[L.length - 1]}` : L.join("")}`;
}

/** O valor de uma opção «Toda a equipa de …» (o responsável). */
export const GRUPO = "grp:";
/** Os técnicos de uma opção escolhida: um técnico, ou o responsável e os técnicos dele. */
export const tecsDaOpcao = (v: string): string[] => (v.startsWith(GRUPO) ? grupoDe(v.slice(GRUPO.length)) : v ? [v] : []);
/** A opção que corresponde a uma lista de técnicos (um técnico, uma equipa inteira) ou null (outra mistura). */
export function opcaoDe(tecs: readonly string[]): string | null {
  if (!tecs.length) return "";
  if (tecs.length === 1) return tecs[0];
  const ch = chefeDe(tecs[0]) ?? tecs[0], G = grupoDe(ch);
  return G.length === tecs.length && G.every((x) => tecs.includes(x)) ? GRUPO + ch : null;
}

/** As opções de um <select> de quem faz, pelas equipas. `fora`: os que não se mostram (já escolhidos, o técnico da tarefa). */
export function OpcoesTecnicos({ fora = [], grupos = true }: { fora?: readonly string[]; grupos?: boolean }) {
  useEquipasObra();
  const vistos = new Set<string>();
  const E = equipasAtivas();
  const sem = TECS.filter((x) => !E.some((e) => e.membros.includes(x.id)) && !fora.includes(x.id));
  return (
    <>
      {E.map((e) => {
        const L = arvoreDaEquipa(e).flatMap((c) => {
          const out: JSX.Element[] = [];
          if (grupos && c.tecnicos.length) out.push(<option key={`g${c.id}`} value={GRUPO + c.id}>Toda a equipa de {primeiroNome(c.id)} ({c.tecnicos.length + 1} pessoas)</option>);
          else if (grupos && !Object.keys(e.chefias ?? {}).length && e.membros.length > 1 && c.id === e.membros[0]) out.push(<option key={`g${c.id}`} value={GRUPO + c.id}>Toda a {nomeDaEquipa(e)} ({e.membros.length} pessoas)</option>);
          for (const [x, sub] of [[c.id, false], ...c.tecnicos.map((y) => [y, true] as const)] as const) {
            if (vistos.has(x) || fora.includes(x)) continue;
            vistos.add(x);
            out.push(<option key={x} value={x}>{sub ? "   " : ""}{nomeDe(x)}</option>);
          }
          return out;
        });
        return L.length ? <optgroup key={e.id} label={nomeDaEquipa(e)}>{L}</optgroup> : null;
      })}
      {sem.length > 0 && <optgroup label="Sem equipa">{sem.map((x) => <option key={x.id} value={x.id}>{x.n}</option>)}</optgroup>}
    </>
  );
}

/** Quem faz, pelas equipas: «Equipa B · Rafael: Rafael, João · Pedro». Sem equipa, só os nomes. */
export function quemPorEquipas(tecs: readonly string[], nome: (id: string) => string = primeiroNome): string {
  const grupos = new Map<string, string[]>();
  for (const x of tecs) {
    const e = equipaDe(x), ch = chefeDe(x) ?? (tecnicosDe(x).length ? x : "");
    const k = e ? `${e.id}|${ch}` : `-|${x}`;
    grupos.set(k, [...(grupos.get(k) ?? []), x]);
  }
  return [...grupos.entries()].map(([k, L]) => {
    const [eid, ch] = k.split("|");
    const e = eid !== "-" ? equipasAtivas().find((q) => q.id === eid) : null;
    const nomes = L.map(nome).join(", ");
    if (!e) return nomes;
    const rot = ch && !(L.length === 1 && L[0] === ch) ? `${nomeDaEquipa(e)} · ${nome(ch)}` : nomeDaEquipa(e);
    return `${rot}: ${nomes}`;
  }).join(" · ");
}
