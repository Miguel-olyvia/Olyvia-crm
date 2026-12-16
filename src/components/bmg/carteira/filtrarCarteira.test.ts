// BMG-Services (fase 1): os filtros da Carteira de edifícios.
import { describe, expect, it, vi } from "vitest";
import type { EdificioCarteira } from "@/hooks/bmg/tipos";
import { filtrarCarteira } from "./CarteiraEdificios";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

describe("filtrarCarteira", () => {
  const ed = (p: Partial<EdificioCarteira>): EdificioCarteira => ({
    id: "x", nome: "X", morada: null, zona: null, lat: null, lng: null, tipo: null, nivel: null, modelo: null, estado: "ativo",
    organization_id: "o", foto_url: null, empresas: [], servicos: [], ocorrencias_abertas: { total: 0, urgente: 0, alta: 0 }, maquete: null, ...p,
  });
  it("só com ocorrências, por serviço e por texto", () => {
    const l = [
      ed({ id: "a", nome: "Alfa", zona: "Campo de Ourique", servicos: ["limpeza"], ocorrencias_abertas: { total: 2, urgente: 0, alta: 1 } }),
      ed({ id: "b", nome: "Beta", servicos: ["manutencao"] }),
    ];
    const f = { kpi: "todos" as const, servico: "todos" as const, empresa: "todas", texto: "" };
    expect(filtrarCarteira(l, { ...f, kpi: "abertas" }).map((b) => b.id)).toEqual(["a"]);
    expect(filtrarCarteira(l, { ...f, servico: "manutencao" }).map((b) => b.id)).toEqual(["b"]);
    expect(filtrarCarteira(l, { ...f, texto: "ourique" }).map((b) => b.id)).toEqual(["a"]);
  });
});
