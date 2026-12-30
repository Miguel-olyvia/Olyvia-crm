// O portal de um técnico de fora (23/12/2026, migração 20270170800000). Não tem conta: abre a sua agenda com uma ligação secreta. O ecrã
// é o Pulse dos técnicos da casa; muda só de onde se lê e por onde se escreve: tudo passa por bmg_beta_parceiro_ver e _agir, que
// confirmam na base que o serviço é deste técnico.
import { supabase } from "@/integrations/supabase/client";
import { Portal, portalAberto, type Linha, type Resposta } from "./ligacaoPortal";

/** O que o portal do técnico não traz lê-se como vazio: é a base que decide não o mostrar. */
const SEM = { percursos: [], negocios: [], contratos: [], rotinas: [], pedidos: [], avaliacoes: [], alteracoes: [], faturas: [], como_pagar: null };
const falha = (message: string): Resposta => ({ data: null, error: { code: "PORTAL", message } });

export class PortalDoTecnico extends Portal {
  protected override async pedir(): Promise<Resposta> {
    const r = await this.rpc("bmg_beta_parceiro_ver", { p_codigo: this.codigo });
    return r.error ? r : { data: { ...SEM, ...(r.data as Linha) }, error: null };
  }
  override async planta(edificio: unknown): Promise<Resposta> { return await this.rpc("bmg_beta_parceiro_planta", { p_codigo: this.codigo, p_edificio: edificio }); }
  /** Uma foto só pede um caminho: não muda nada do que se vê. */
  override async agir(acao: string, dados: Linha): Promise<Resposta> {
    try { return await this.rpc("bmg_beta_parceiro_agir", { p_codigo: this.codigo, p_acao: acao, p_dados: dados }); } finally { if (acao !== "foto") this.esquecer(); }
  }
  private async so(campo: string): Promise<Resposta> { const r = await this.ler(); return r.error ? r : { data: (r.data as Linha)[campo], error: null }; }

  override async chamar(nome: string, a: Linha = {}): Promise<Resposta> {
    const tirar = (r: Resposta, c: string): Resposta => (r.error ? r : { data: (r.data as Linha | null)?.[c] ?? null, error: null });
    switch (nome) {
      case "bmg_beta_tecnicos": return this.so("tecnicos");
      case "bmg_beta_clientes_nomes": { const r = await this.so("clientes"), ids = a.p_ids as string[]; return r.error ? r : { data: (r.data as Linha[]).filter((c) => ids.includes(c.id as string)), error: null }; }
      case "bmg_beta_tarefa_recebida": return tirar(await this.agir("vista", { tarefa_id: a.p_tarefa }), "recebida_em");
      case "bmg_beta_tarefa_checkin": return tirar(await this.agir("comecar", { tarefa_id: a.p_tarefa, lat: a.p_lat, lng: a.p_lng }), "distancia_m");
      case "bmg_beta_tarefa_checkout":
      case "bmg_beta_tarefa_fechar": return this.agir("terminar", { tarefa_id: a.p_tarefa, notas: a.p_notas, fotos: a.p_fotos, resolvido: a.p_resolvido ?? null });
      case "bmg_beta_tarefa_passos": return await this.rpc("bmg_beta_parceiro_passos", { p_codigo: this.codigo, p_tarefa: a.p_tarefa });
      case "bmg_beta_tarefa_passo": return tirar(await this.rpc("bmg_beta_parceiro_passos", { p_codigo: this.codigo, p_tarefa: a.p_tarefa, p_passo: a.p_passo, p_feito: a.p_feito }), "feitos");
      case "bmg_beta_edificio_medidas": return { data: [], error: null };
      default: return falha(`A agenda do técnico não faz «${nome}».`);
    }
  }
}
export const abrirPortalDoTecnico = (codigo: string): PortalDoTecnico => new PortalDoTecnico(codigo, (n, a) => (supabase as any).rpc(n, a));
/** A agenda de um técnico de fora, se for ela que está aberta. */
export const tecnicoDeFora = (): PortalDoTecnico | null => { const p = portalAberto(); return p instanceof PortalDoTecnico ? p : null; };

/** Quantos dias antes de um serviço a base deixa ver o 3D e os equipamentos a quem é de fora. */
export const DIAS_DO_3D = 14;
/** O 3D deste serviço já abre a quem é de fora? O que ficou para trás e está por fazer conta sempre (a mesma regra de bmg_beta_parceiro_edificios). */
export const abre3DDeFora = (t: { estado: string; inicio_previsto: string }, agora: Date): boolean => t.estado === "em_curso" || Date.parse(t.inicio_previsto) < agora.getTime() + DIAS_DO_3D * 86_400_000;

/** O sítio onde carregar a próxima foto: quem não tem conta pede-o à base, que o autoriza por meia hora. */
export async function caminhoDaFotoDeFora(p: PortalDoTecnico, tarefaId: string): Promise<string> {
  const { data, error } = await p.agir("foto", { tarefa_id: tarefaId });
  if (error) throw error;
  const c = (data as { caminho?: string } | null)?.caminho;
  if (!c) throw new Error("A base não deu lugar para a foto.");
  return c;
}
