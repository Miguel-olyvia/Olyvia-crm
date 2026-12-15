import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Invocar, PedidoRh } from "@/components/rh-exemplo/assistente/motor";
import type { LeiturasRh } from "@/lib/hr/assistenteRh/leituras";

const permissoes = vi.hoisted(() => ({ activas: new Set<string>(), loading: false }));
vi.mock("@/components/rh-exemplo/hooks/usePermissions", () => ({
  usePermissions: () => ({
    hasPermission: (p: string) => permissoes.activas.has(p),
    hasAnyPermission: (l: string[]) => l.some((p) => permissoes.activas.has(p)),
    permissions: [...permissoes.activas],
    loading: permissoes.loading,
  }),
}));
vi.mock("@/components/rh-exemplo/hooks/useCompany", () => ({ useCompany: () => ({ activeCompany: { id: "org-1", name: "Org" }, companies: [], isLoading: false, semOrganizacao: false }) }));
vi.mock("@/lib/hr/assistenteRh/edge", () => ({ invocarAssistenteRh: vi.fn(), primeiroNomeDaSessao: async () => ({ id: "u-1", nome: "Ana" }) }));
vi.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ language: "pt" }) }));

import { PERMISSOES_RH } from "@/components/sidebar/menuConfig";
import AssistenteRhReal, { PERMISSOES_ASSISTENTE } from "./AssistenteRhReal";

const leituras = {} as LeiturasRh;

async function montar(invocar: Invocar) {
  render(
    <MemoryRouter>
      <AssistenteRhReal invocar={invocar} leituras={leituras} />
    </MemoryRouter>,
  );
  await act(async () => undefined);
}

beforeEach(() => {
  window.sessionStorage.clear();
  permissoes.activas = new Set();
});

describe("AssistenteRhReal", () => {
  it("B1: a lista é a constante PERMISSOES_RH inteira (16 códigos, a mesma da Edge), sem a exclusão do menu", () => {
    const todas = Object.values(PERMISSOES_RH).flat();
    expect([...PERMISSOES_ASSISTENTE].sort()).toEqual([...new Set(todas)].sort());
    expect(PERMISSOES_ASSISTENTE).toHaveLength(16);
    expect(PERMISSOES_ASSISTENTE).toEqual(expect.arrayContaining(["hr.pessoas.convite.enviar", "hr.onboarding.approve"]));
    expect(PERMISSOES_ASSISTENTE).not.toContain("hr.module.access");
  });

  it.each(Object.values(PERMISSOES_RH).flat())("B1: só com %s o botão aparece", async (perm) => {
    permissoes.activas = new Set([perm]);
    await montar(vi.fn());
    expect(screen.getByRole("button", { name: "Assistente do RH" })).toBeInTheDocument();
  });

  it("sem nenhuma permissão de gestão do RH não aparece (as de «A minha área» não chegam)", async () => {
    permissoes.activas = new Set(["hr.ausencias.view.own", "hr.assiduidade.picar", "hr.pessoas.vinculos.view"]);
    await montar(vi.fn());
    expect(screen.queryByRole("button", { name: "Assistente do RH" })).toBeNull();
  });

  it("com uma permissão de PERMISSOES_RH: pede o resumo à Edge com as ferramentas do perfil (sem custo) e as flags reais", async () => {
    permissoes.activas = new Set(["hr.ausencias.view", "hr.pessoas.vinculos.view"]);
    const corpos: PedidoRh[] = [];
    const invocar: Invocar = vi.fn(async (_n, { body }) => {
      corpos.push(body as PedidoRh);
      return { data: { tipo: "texto", text: "**Fora hoje**\n- Nada a assinalar." }, error: null };
    });
    await montar(invocar);
    fireEvent.click(screen.getByRole("button", { name: "Assistente do RH" }));
    expect(await screen.findByText("Nada a assinalar.")).toBeInTheDocument();
    expect(invocar).toHaveBeenCalledWith("rh-assistente-ai", expect.anything());
    const nomes = corpos[0].tools.map((t) => t.name);
    expect(nomes).toEqual(["resumo_do_dia", "fora_no_periodo", "pedidos_por_decidir", "contratos_a_terminar", "periodos_experimentais", "saldos_ferias"]);
    expect(nomes).not.toContain("custo");
    expect(corpos[0].flags).toMatchObject({ pode_custos: false, pode_ausencias: true, pode_contratos: true, pode_processamento: false });
    expect(corpos[0].org).toBe("org-1");
    expect(corpos[0].sistema).toContain("Ana");
  });
});
