// P4: as leituras e as escritas das licenças. Os nomes dos argumentos p_* batem EXACTAMENTE com a migration 20270132400000. Cliente tolerante: uma RPC por
// aplicar é «indisponivel», uma recusa (42501) é «recusado» (nunca um defeito), só um defeito vai para o registo de erros. Um código ATV (regra do registo)
// devolve ok:false com o texto traduzido e, no ATV67, o campo do formulário; o motivo da base sem a chave que o abre.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const m = vi.hoisted(() => ({ rpc: vi.fn(), captura: vi.fn() }));
vi.mock("@/lib/hr/hrDb", () => ({ hrRpc: (...a: unknown[]) => m.rpc(...a) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "org-1" } }) }));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: (...a: unknown[]) => m.captura(...a) }));
vi.mock("@/utils/friendlyError", () => ({ getLocalizedFallback: (k: string) => `T:${k}` }));

import { CHAVE_ATIVOS } from "./useAtivos";
import { CHAVE_LICENCAS, useLicencaLida, useLicencas, useLicencasOpcoes } from "./useLicencas";
import { useLicencaMutacoes } from "./useLicencaMutacoes";
import { CHAVE_POR_DEVOLVER } from "@/hooks/hr/chavesEquipamentos";

const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;

const LISTA = {
  licencas: [{ id: "l1", produto: "Microsoft 365", modelo: "por_utilizador", periodicidade: "anual", estado: "ativa", lugares_contratados: 4, em_uso: 1, livres: 3, custo_unitario: 132, moeda: "EUR" }],
  total: 1, truncado: false, pode_ver_custos: true, pode_editar: true, pode_ver_fornecedores: true,
};

beforeEach(() => {
  cliente.clear();
  m.rpc.mockReset();
  m.captura.mockReset();
  m.rpc.mockResolvedValue({ data: { id: "l1" }, error: null });
});

describe("useLicencas", () => {
  it("chama rpc_licencas_listar com a organização e o pedido das canceladas, e lê a resposta", async () => {
    m.rpc.mockResolvedValue({ data: LISTA, error: null });
    const { result } = renderHook(() => useLicencas({ incluirCanceladas: false, enabled: true }), { wrapper: envolver });
    expect(result.current.estado).toBe("a_carregar");
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(m.rpc).toHaveBeenCalledWith("rpc_licencas_listar", { p_organization_id: "org-1", p_incluir_canceladas: false });
    expect(result.current.dados?.licencas[0]).toMatchObject({ id: "l1", produto: "Microsoft 365", livres: 3, custoUnitario: 132 });
    expect(result.current.dados?.podeVerCustos).toBe(true);
  });

  it("não pede nada com enabled falso", () => {
    renderHook(() => useLicencas({ incluirCanceladas: false, enabled: false }), { wrapper: envolver });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("42501 é «recusado» e a RPC por aplicar (PGRST202) é «indisponivel», sem registo de defeito", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "insufficient_privilege" } });
    const a = renderHook(() => useLicencas({ incluirCanceladas: false, enabled: true }), { wrapper: envolver });
    await waitFor(() => expect(a.result.current.estado).toBe("recusado"));
    cliente.clear();
    m.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    const b = renderHook(() => useLicencas({ incluirCanceladas: true, enabled: true }), { wrapper: envolver });
    await waitFor(() => expect(b.result.current.estado).toBe("indisponivel"));
    expect(m.captura).not.toHaveBeenCalled();
  });

  it("um defeito é «erro» e vai para o registo de erros", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const { result } = renderHook(() => useLicencas({ incluirCanceladas: false, enabled: true }), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("erro"));
    expect(result.current.mensagem).toBe("T:ativos.lic.erroLer");
    expect(m.captura).toHaveBeenCalledTimes(1);
  });
});

describe("useLicencaLida", () => {
  it("chama rpc_licenca_ler com o id e a organização; sem id não pede nada", async () => {
    m.rpc.mockResolvedValue({ data: { id: "l1", produto: "X", modelo: "por_uso", periodicidade: "mensal", estado: "ativa", lugares: [] }, error: null });
    const { result } = renderHook(() => useLicencaLida("l1"), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(m.rpc).toHaveBeenCalledWith("rpc_licenca_ler", { p_id: "l1", p_organization_id: "org-1" });
    expect(result.current.licenca?.produto).toBe("X");
    m.rpc.mockClear();
    renderHook(() => useLicencaLida(null), { wrapper: envolver });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("um ATV66 (a licença já não existe) é «erro» sem registo de defeito", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV66", details: "Licença não encontrada." } });
    const { result } = renderHook(() => useLicencaLida("l9"), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("erro"));
    expect(m.captura).not.toHaveBeenCalled();
  });
});

describe("useLicencasOpcoes", () => {
  it("lê as pessoas, os dispositivos, os responsáveis e as empresas do grupo só quando ligado; a recusa deixa as opções por preencher", async () => {
    m.rpc.mockResolvedValue({ data: { pessoas: [{ id: "p1", nome: "Ana" }], dispositivos: [], responsaveis: [], empresas_grupo: [{ id: "o1", nome: "BMGest" }] }, error: null });
    const desligado = renderHook(() => useLicencasOpcoes(false), { wrapper: envolver });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(desligado.result.current.opcoes).toBeNull();
    const { result } = renderHook(() => useLicencasOpcoes(true), { wrapper: envolver });
    await waitFor(() => expect(result.current.opcoes).not.toBeNull());
    expect(m.rpc).toHaveBeenCalledWith("rpc_licencas_opcoes", { p_organization_id: "org-1" });
    expect(result.current.opcoes?.empresasGrupo).toEqual([{ id: "o1", nome: "BMGest" }]);
    cliente.clear();
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "insufficient_privilege" } });
    const recusada = renderHook(() => useLicencasOpcoes(true), { wrapper: envolver });
    await waitFor(() => expect(recusada.result.current.falhou).toBe(true));
    expect(recusada.result.current.opcoes).toBeNull();
    expect(m.captura).not.toHaveBeenCalled();
  });
});

describe("useLicencaMutacoes", () => {
  it("gravar (criar) chama rpc_licenca_gravar com p_id nulo e p_dados; refaz as licenças", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    const { result } = renderHook(() => useLicencaMutacoes(), { wrapper: envolver });
    const r = await result.current.gravar(null, { produto: "Runway", modelo: "conta_empresa", periodicidade: "mensal" });
    expect(m.rpc).toHaveBeenCalledWith("rpc_licenca_gravar", { p_id: null, p_organization_id: "org-1", p_dados: { produto: "Runway", modelo: "conta_empresa", periodicidade: "mensal" } });
    expect(r).toEqual({ ok: true, id: "l1" });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: [CHAVE_LICENCAS] });
  });

  it("gravar (alterar) leva o id; atribuir, fechar, cancelar e refaturar chamam a RPC certa com os p_* da migration", async () => {
    const { result } = renderHook(() => useLicencaMutacoes(), { wrapper: envolver });
    await result.current.gravar("l1", { notas: null });
    expect(m.rpc).toHaveBeenLastCalledWith("rpc_licenca_gravar", { p_id: "l1", p_organization_id: "org-1", p_dados: { notas: null } });
    await result.current.atribuirLugar("l1", { pessoaId: "p1", ativoId: null, desde: "2026-11-30" });
    expect(m.rpc).toHaveBeenLastCalledWith("rpc_licenca_lugar_atribuir", { p_licenca_id: "l1", p_organization_id: "org-1", p_pessoa_id: "p1", p_ativo_id: null, p_desde: "2026-11-30" });
    await result.current.fecharLugar("g1", { data: "2026-11-30", motivo: "reatribuido", novaPessoaId: "p2" });
    expect(m.rpc).toHaveBeenLastCalledWith("rpc_licenca_lugar_fechar", { p_lugar_id: "g1", p_organization_id: "org-1", p_data: "2026-11-30", p_motivo: "reatribuido", p_nova_pessoa_id: "p2" });
    await result.current.cancelar("l1", "2026-11-30");
    expect(m.rpc).toHaveBeenLastCalledWith("rpc_licenca_cancelar", { p_id: "l1", p_organization_id: "org-1", p_data: "2026-11-30" });
    await result.current.gravarRefaturacao("l1", [{ org_destino_id: "o1", percentagem: 25 }]);
    expect(m.rpc).toHaveBeenLastCalledWith("rpc_licenca_refaturacao_gravar", { p_id: "l1", p_organization_id: "org-1", p_destinos: [{ org_destino_id: "o1", percentagem: 25 }] });
  });

  it("uma escrita bem sucedida refaz também o detalhe do ativo (as licenças do dispositivo) e as saídas por devolver", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    const { result } = renderHook(() => useLicencaMutacoes(), { wrapper: envolver });
    await result.current.fecharLugar("g1", { data: "2026-11-30", motivo: "libertado", novaPessoaId: null });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: [CHAVE_ATIVOS] });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: [CHAVE_POR_DEVOLVER, "org-1"] });
  });

  it("um ATV67 devolve o campo do formulário e o motivo da base sem a chave que o abre; os outros usam o texto próprio do código", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV67", details: "lugares_contratados: há 3 lugares em uso. Liberte lugares antes de baixar." } });
    const { result } = renderHook(() => useLicencaMutacoes(), { wrapper: envolver });
    const r = await result.current.gravar("l1", { lugares_contratados: 2 });
    expect(r).toMatchObject({ ok: false, codigo: "ATV67", campo: "lugares", mensagem: "há 3 lugares em uso. Liberte lugares antes de baixar." });
    expect(m.captura).not.toHaveBeenCalled();
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV68", details: "Não há lugares livres nesta licença." } });
    const s = await result.current.atribuirLugar("l1", { pessoaId: "p1", ativoId: null, desde: null });
    expect(s).toMatchObject({ ok: false, codigo: "ATV68", mensagem: "T:ativos.erro.ATV68" });
  });

  it("uma licença que mudou entretanto (ATV66, ATV68, ATV70, ATV71) refaz a lista sozinha", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV71", details: "Este lugar já estava fechado." } });
    const { result } = renderHook(() => useLicencaMutacoes(), { wrapper: envolver });
    await result.current.fecharLugar("g1", { data: "2026-11-30", motivo: "libertado", novaPessoaId: null });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: [CHAVE_LICENCAS] });
  });

  it("uma recusa (42501) diz que não tem permissão, e um erro desconhecido vai para o registo e diz o texto genérico", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "insufficient_privilege" } });
    const { result } = renderHook(() => useLicencaMutacoes(), { wrapper: envolver });
    expect(await result.current.cancelar("l1", null)).toMatchObject({ ok: false, mensagem: "T:ativos.erro.semPermissao" });
    expect(m.captura).not.toHaveBeenCalled();
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    expect(await result.current.cancelar("l1", null)).toMatchObject({ ok: false, mensagem: "T:ativos.erro.generico" });
    expect(m.captura).toHaveBeenCalledTimes(1);
  });
});
