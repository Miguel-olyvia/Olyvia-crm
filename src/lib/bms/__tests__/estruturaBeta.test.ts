// BMLar Beta: as regras da estrutura nova (tipos, sigla, empresa sugerida) e o menu por módulos (só nas empresas Beta).
import { describe, expect, it } from "vitest";
import { empresaSugerida, numeroOuNulo, ouNulo, siglaDoNome, FASES } from "@/lib/bms/tipos";
import { menuSections, topLevelItems } from "@/components/sidebar/menuConfig";
import { rotaBloqueada, seccaoNoMapa, topoNoMapa } from "@/components/sidebar/modulosMenu";

const MAE = {
  crm: false, catalogo: false, "rh-exemplo": false, "equipas-obra": false, tecnicos: false,
  bmg_crm: true, bmg_catalogo: true, bmg_rh: true, bmg_tecnicos: true, bmg_overview: true, bmg_edificios_trabalho: false, bmg_estetica: true,
  dashboard: false, cerebro: false, inventory: false, home: false,
};
const FILHA = { ...MAE, bmg_crm: false, bmg_catalogo: false, bmg_edificios_trabalho: true };
const MUDELAR = {};
const GRUPO_BMLAR_RAFAEL = { crm: true, bmg_edificios: true, tecnicos: true };

describe("tipos da estrutura", () => {
  it("sigla a partir do nome curto", () => {
    expect(siglaDoNome("Sede Lisboa")).toBe("SEDE");
    expect(siglaDoNome("Armazém Norte")).toBe("ARMAZEM");
    expect(siglaDoNome("  Edifício Avenida 24")).toBe("EDIFICIO");
    expect(siglaDoNome("")).toBe("");
  });
  it("empresa sugerida pelo tipo de ativo", () => {
    const empresas = [
      { id: "clean", tipoNegocio: "limpeza" },
      { id: "bm24", tipoNegocio: "manutencao" },
      { id: "conc", tipoNegocio: "concierge" },
    ];
    expect(empresaSugerida("equipamento", empresas)).toBe("bm24");
    expect(empresaSugerida("espaco", empresas)).toBe("clean");
    expect(empresaSugerida("posto", empresas)).toBe("conc");
    expect(empresaSugerida("posto", [])).toBe("");
  });
  it("números e textos vazios", () => {
    expect(numeroOuNulo("12,5")).toBe(12.5);
    expect(numeroOuNulo("")).toBeNull();
    expect(numeroOuNulo("abc")).toBeNull();
    expect(ouNulo("  ")).toBeNull();
    expect(ouNulo(" a ")).toBe("a");
  });
  it("as fases seguem o fluxo da especificação", () => {
    expect(FASES.map((f) => f.id)).toEqual(["lead", "qualificacao", "orcamento", "proposta", "contrato", "levantamento", "em_servico"]);
  });
});

describe("menu das empresas Beta", () => {
  const seccoes = (mapa: Record<string, boolean>) => menuSections.filter((s) => seccaoNoMapa(s, mapa)).map((s) => s.id);
  const topo = (mapa: Record<string, boolean>) => topLevelItems.filter((t) => topoNoMapa(t, mapa)).map((t) => t.id);

  it("a BMG Services vê o CRM, o Catálogo e o RH novos, e não os da Mudelar", () => {
    const s = seccoes(MAE);
    expect(s).toEqual(expect.arrayContaining(["bmg-crm", "bmg-catalogo", "bmg-rh"]));
    expect(s).not.toContain("crm");
    expect(s).not.toContain("catalogo");
    expect(s).not.toContain("rh-exemplo");
    expect(topo(MAE)).toEqual(expect.arrayContaining(["bmg-tecnicos", "bmg-overview"]));
    // 18/12: o «Hoje» da Mudelar sai do menu das empresas Beta (home desligado); o /home abre os Pedidos ou a Agenda (InicioBeta)
    expect(topo(MAE)).not.toContain("home");
    expect(topo(MAE)).not.toContain("bmg-edificios");
    expect(topo(MAE)).not.toContain("equipas-obra");
  });
  it("uma subempresa não vende: sem CRM nem Catálogo, com Edifícios onde trabalham", () => {
    expect(seccoes(FILHA)).not.toContain("bmg-crm");
    expect(seccoes(FILHA)).not.toContain("bmg-catalogo");
    expect(seccoes(FILHA)).toContain("bmg-rh");
    expect(topo(FILHA)).toEqual(expect.arrayContaining(["bmg-tecnicos", "bmg-overview", "bmg-edificios"]));
  });
  it("a Mudelar e o Grupo BMLar do Rafael não veem nada do Beta", () => {
    for (const mapa of [MUDELAR, GRUPO_BMLAR_RAFAEL]) {
      expect(seccoes(mapa).filter((id) => id.startsWith("bmg-"))).toEqual([]);
      expect(topo(mapa).filter((id) => id.startsWith("bmg-"))).toEqual([]);
    }
  });
  it("as rotas abrem por qualquer entrada ligada", () => {
    expect(rotaBloqueada("/bmg/edificios/123", MAE)).toBeNull();
    expect(rotaBloqueada("/bmg/edificios/123", FILHA)).toBeNull();
    expect(rotaBloqueada("/bmg/pipeline", FILHA)).not.toBeNull();
    // 24/12: o RH abre todo nas quatro empresas, com os ecrãs a que só se chega por botões
    for (const r of ["pessoas/1", "centros", "organizacao", "documentos/modelos", "processamento-salarial", "denuncias", "admissao/configuracao", "contratos/configuracao", "assiduidade-e-ausencias", "custos"])
      for (const mapa of [MAE, FILHA]) expect(rotaBloqueada(`/rh-exemplo/${r}`, mapa)).toBeNull();
    expect(rotaBloqueada("/bmg/cobrancas", MAE)).toBeNull();
    expect(rotaBloqueada("/bmg/cobrancas", FILHA)).not.toBeNull();
    expect(rotaBloqueada("/catalogo/servicos", MAE)).toBeNull();
    expect(rotaBloqueada("/bmg/servicos", MAE)).toBeNull();
    expect(rotaBloqueada("/bmg/servicos", FILHA)).not.toBeNull();
    expect(rotaBloqueada("/catalogo/produtos", MAE)).not.toBeNull();
    expect(rotaBloqueada("/equipas-obra", MAE)).toBeNull();
    // 18/12: o Overview do Beta é /bmg/overview (o ecrã «Técnicos» da Mudelar, /tecnicos, fica fechado nas empresas Beta).
    expect(rotaBloqueada("/bmg/overview", FILHA)).toBeNull();
    expect(rotaBloqueada("/tecnicos", FILHA)).not.toBeNull();
    // A operação: Pedidos e Tarefas só na mãe; Agenda nas quatro; Pulse nas subempresas (os técnicos são delas).
    expect(rotaBloqueada("/bmg/pedidos", MAE)).toBeNull();
    expect(rotaBloqueada("/bmg/tarefas", MAE)).toBeNull();
    expect(rotaBloqueada("/bmg/pedidos", FILHA)).not.toBeNull();
    expect(rotaBloqueada("/bmg/tarefas", FILHA)).not.toBeNull();
    expect(rotaBloqueada("/bmg/agenda", MAE)).toBeNull();
    expect(rotaBloqueada("/bmg/agenda", FILHA)).toBeNull();
    expect(rotaBloqueada("/bmg/pulse", FILHA)).toBeNull();
    expect(rotaBloqueada("/bmg/pulse", MAE)).not.toBeNull();
    expect(rotaBloqueada("/cerebro", MAE)).not.toBeNull();
  });
});
