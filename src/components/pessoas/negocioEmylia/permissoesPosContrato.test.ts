import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor, act } from "@testing-library/react";
import { seed } from "@/emylia/motor";

const m = vi.hoisted(() => ({ ler: vi.fn(), definir: vi.fn(), chamadas: [] as { nome: string; args: unknown }[] }));
vi.mock("@/emylia/permissoesReais", () => ({ CODIGOS_NEGOCIOS: ["negocios.validar_pagamento"] }));
// a leitura é fn_cat_pode(org, código) (3/11: a função com que o servidor decide), uma chamada por código: `m.ler` devolve o conjunto
// concedido, ou null para uma leitura que falha
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (nome: string, args: { p_org: string; p_perm: string }) => {
      // 04/12: a base sem fn_cat_pode_varios (o pedido só): volta a um pedido por código
      if (nome === "fn_cat_pode_varios") return { data: null, error: { code: "PGRST202", message: "sem a função" } };
      m.chamadas.push({ nome, args });
      const concedidas = (await m.ler()) as Set<string> | null;
      return concedidas === null ? { data: null, error: { message: "falhou" } } : { data: concedidas.has(args.p_perm), error: null };
    },
  },
}));
vi.mock("@/emylia/permissoes", () => ({ definirPermissoesReais: m.definir }));

import { podeNoPosContrato, usePermissoesPosContrato } from "./permissoesPosContrato";

afterEach(() => { cleanup(); vi.clearAllMocks(); m.chamadas.length = 0; });

describe("podeNoPosContrato", () => {
  it("enquanto as permissões da base se leem, não se grava", () => {
    expect(podeNoPosContrato(true, { k: "a-ler" })).toEqual({ gravar: false, aLer: true, falhou: false });
  });
  it("uma leitura que FALHOU não dá gravar (não vale por «sem permissões»)", () => {
    expect(podeNoPosContrato(true, { k: "falhou" })).toEqual({ gravar: false, aLer: false, falhou: true });
  });
  it("sem pessoas.edit na ficha não se grava, mesmo com permissões lidas", () => {
    expect(podeNoPosContrato(false, { k: "lidas", codigos: new Set(["negocios.registar_fatura"]) })).toEqual({ gravar: false, aLer: false, falhou: false });
  });
  it("com as duas coisas grava", () => {
    expect(podeNoPosContrato(true, { k: "lidas", codigos: new Set() })).toEqual({ gravar: true, aLer: false, falhou: false });
  });
});

describe("usePermissoesPosContrato", () => {
  it("lê as permissões, passa-as ao motor e só então deixa gravar", async () => {
    m.ler.mockResolvedValue(new Set(["negocios.validar_pagamento"]));
    const { result } = renderHook(() => usePermissoesPosContrato("org-1", null, true));
    expect(result.current.aLer).toBe(true);
    expect(result.current.gravar).toBe(false);
    await waitFor(() => expect(result.current.gravar).toBe(true));
    expect(m.definir).toHaveBeenCalledWith({ codigos: new Set(["negocios.validar_pagamento"]), simular: false });
  });
  it("3/11: lê com fn_cat_pode (o perfil, o Papel no Negócio e o admin do sistema, como o servidor), e não com fn_neg_tem_permissao_org", async () => {
    m.ler.mockResolvedValue(new Set());
    const { result } = renderHook(() => usePermissoesPosContrato("org-1", null, true));
    await waitFor(() => expect(result.current.gravar).toBe(true));
    expect(m.chamadas).toEqual([{ nome: "fn_cat_pode", args: { p_org: "org-1", p_perm: "negocios.validar_pagamento" } }]);
  });
  it("uma leitura que falha diz-se, não deixa gravar, e repetir lê outra vez", async () => {
    m.ler.mockResolvedValueOnce(null).mockResolvedValueOnce(new Set());
    const { result } = renderHook(() => usePermissoesPosContrato("org-1", null, true));
    await waitFor(() => expect(result.current.falhou).toBe(true));
    expect(result.current.gravar).toBe(false);
    act(() => result.current.repetir());
    await waitFor(() => expect(result.current.gravar).toBe(true));
    expect(m.ler).toHaveBeenCalledTimes(2);
  });
  it("o papel da Emylia fixa-se num efeito, e o motor não recebe permissões inventadas enquanto não há leitura", async () => {
    m.ler.mockResolvedValue(null);
    const S = seed();
    S.role = "comercial";
    renderHook(() => usePermissoesPosContrato("org-1", S, true));
    expect(S.role).toBe("direcao");
    expect(m.definir).toHaveBeenCalledWith({ codigos: new Set(), simular: false });
  });
});
