// BMG-Services (fase 1): os espaços do edifício. A leitura vem com a ficha (bmg_ler_edificio → espacos); aqui as escritas
// (bmg_guardar_espaco, bmg_apagar_espaco) e a ordem dos espaços.
import { rpcBmg } from "./rpcBmg";
import { useEscritaBmg } from "./escritaBmg";
import { ordemEspaco, type Espaco, type TipoEspaco } from "./tipos";

export type DadosGuardarEspaco = Partial<{ id: string; edificio_id: string; nome: string; tipo: TipoEspaco; nivel: number | null; notas: string | null }>;

export const useGuardarEspaco = () =>
  useEscritaBmg((d: DadosGuardarEspaco) => rpcBmg<string>("bmg_guardar_espaco", { p_dados: d }), {
    ok: (_r, v) => (v.id ? "Espaço guardado." : "Espaço criado."),
  });

export const useApagarEspaco = () =>
  useEscritaBmg((id: string) => rpcBmg<void>("bmg_apagar_espaco", { p_id: id }), {
    ok: "Espaço apagado. Os registos que o usavam ficaram «Sem espaço».",
  });

/** Os espaços pela ordem do protótipo. */
export const espacosOrdenados = (l: readonly Espaco[]): Espaco[] => [...l].sort((a, b) => ordemEspaco(a) - ordemEspaco(b) || a.nome.localeCompare(b.nome, "pt"));
