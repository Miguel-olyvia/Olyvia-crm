// BMG-Services (fase 1): os grupos do «Onde» no formulário da ocorrência (só ordem e agrupamento para o ecrã; a escolha é livre) e as
// ocorrências por resolver no mesmo espaço/equipamento (das que a ficha do edifício já traz; sem leituras novas).
import { ROTULO_TIPO_ESPACO, type Equipamento, type Espaco, type OcorrenciaResumo } from "@/hooks/bmg/tipos";

export interface GrupoOpcoes { rotulo: string | null; opcoes: { value: string; label: string }[] }

const rotuloNivel = (n: number) => (n === 0 ? "Nível 0 · rés-do-chão" : n < 0 ? `Nível ${n} · cave` : `Nível ${n}`);

/** Os espaços (já ordenados) em grupos: por nível quando o têm; os outros pelo tipo. A ordem dos grupos segue a dos espaços. */
export function gruposEspacos(espacos: readonly Espaco[]): GrupoOpcoes[] {
  const mapa = new Map<string, GrupoOpcoes>();
  for (const s of espacos) {
    const chave = s.nivel != null ? `n${s.nivel}` : `t${s.tipo}`;
    const rotulo = s.nivel != null ? rotuloNivel(s.nivel) : ROTULO_TIPO_ESPACO[s.tipo] ?? s.tipo;
    if (!mapa.has(chave)) mapa.set(chave, { rotulo, opcoes: [] });
    mapa.get(chave)!.opcoes.push({ value: s.id, label: `${s.nome} · ${ROTULO_TIPO_ESPACO[s.tipo] ?? s.tipo}` });
  }
  return [...mapa.values()];
}

/** O equipamento: os do espaço escolhido primeiro (só ordem; a escolha é livre). */
export function gruposEquipamentos(equipamentos: readonly Equipamento[], espacoId: string): GrupoOpcoes[] {
  const op = (q: Equipamento) => ({ value: q.id, label: q.espaco_nome && q.espaco_id !== espacoId ? `${q.nome} · ${q.espaco_nome}` : q.nome });
  if (!espacoId) return [{ rotulo: null, opcoes: equipamentos.map(op) }];
  const aqui = equipamentos.filter((q) => q.espaco_id === espacoId), resto = equipamentos.filter((q) => q.espaco_id !== espacoId);
  if (!aqui.length) return [{ rotulo: null, opcoes: resto.map(op) }];
  return [{ rotulo: "Neste espaço", opcoes: aqui.map(op) }, ...(resto.length ? [{ rotulo: "Noutros espaços", opcoes: resto.map(op) }] : [])];
}

/** As ocorrências por resolver (das que a ficha traz) que tocam no espaço ou no equipamento, sem a que se está a editar. */
export function porResolverEm(ocorrencias: readonly OcorrenciaResumo[], campo: "espaco_id" | "equipamento_id", id: string, sem?: string): OcorrenciaResumo[] {
  if (!id) return [];
  return ocorrencias.filter((o) => o.estado !== "resolvida" && o[campo] === id && o.id !== sem);
}
