// BMG-Services (20270166300000): a ficha da ocorrência mostra os campos de detalhe (o contacto só quando o servidor o manda) e a
// galeria das fotografias (ver em grande; remover só com pode_apagar; carregar só com pode_executar).
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { DetalheOcorrencia, OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { FichaOcorrencia } from "./FichaOcorrencia";

const estado = vi.hoisted(() => ({ detalhe: null as unknown, apagar: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o2", name: "BM24" }, companies: [] }) }));
vi.mock("@/hooks/bmg/useFotos", async (original) => ({
  ...(await original<object>()),
  useUrlsAssinados: (c: string[]) => Object.fromEntries(c.map((x) => [x, `https://assinado/${x}`])),
}));
vi.mock("@/hooks/bmg/useOcorrencias", async (original) => ({
  ...(await original<object>()),
  useOcorrencia: () => ({ detalhe: estado.detalhe, carregando: false, emPreparacao: false, erro: null }),
  useApagarFotoOcorrencia: () => ({ mutate: estado.apagar, isPending: false }),
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.hasPointerCapture ??= () => false;
});
afterEach(() => { cleanup(); estado.apagar.mockClear(); });

const oc = (p: Partial<OcorrenciaResumo> = {}): OcorrenciaResumo => ({
  id: "oc1", numero: "OC-7", edificio_id: "e1", edificio_nome: "República 50", organization_id: "o2", empresa: "BM24", espaco_id: null, espaco_nome: null,
  equipamento_id: null, equipamento_nome: null, titulo: "Fuga de água", descricao: null, tipo: "pedido", prioridade: "alta", estado: "aberta", origem: "telefone",
  responsavel_pessoa_id: null, responsavel_nome: null, criada_em: "2026-12-17T08:00:00Z", resolvida_em: null, sla_horas: null, sla_limite: null,
  fora_contrato: false, orcamento_extra: null, estimativa: null, material_n: 0, pode_editar: true, pode_executar: true, pode_aprovar: false,
  reportado_por_nome: "Maria Silva", reportado_por_fracao: "3.º Esq.", reportado_por_contacto: "912345678", detetada_em: "2026-12-17T07:30:00Z",
  categoria: "canalizacao", afeta_residentes: true, risco_seguranca: true, edificio_parado: false, acesso: "chave_portaria", acesso_notas: "Chave n.º 4",
  fotos_n: 2, ...p,
});

const det = (o: OcorrenciaResumo, apagar = [true, false]): DetalheOcorrencia => ({
  ocorrencia: o, estimativas: [], material: [], eventos: [], fotos_bucket: "bmg-fotos", fotos_prefixo: `oc/${o.id}/`,
  fotos: [
    { id: "f1", caminho: "oc/oc1/a.jpg", bytes: 10, mime: "image/jpeg", legenda: "Teto do hall", criada_em: "2026-12-17T09:00:00Z", criada_por_nome: "Rui", pode_apagar: apagar[0]! },
    { id: "f2", caminho: "oc/oc1/b.jpg", bytes: 10, mime: "image/jpeg", legenda: null, criada_em: "2026-12-17T09:05:00Z", criada_por_nome: "Ana", pode_apagar: apagar[1]! },
  ],
});

const desenhar = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><FichaOcorrencia id="oc1" verCustos={false} aoFechar={vi.fn()} /></MemoryRouter>
  </QueryClientProvider>,
);

describe("FichaOcorrencia · detalhe e fotografias", () => {
  it("mostra categoria, impacto, deteção, quem reportou, contacto e acesso; galeria com remover só onde pode_apagar", () => {
    estado.detalhe = det(oc());
    desenhar();
    expect(screen.getByText("Canalização")).toBeTruthy();
    expect(screen.getByText("Afeta residentes")).toBeTruthy();
    expect(screen.getByText("Risco de segurança")).toBeTruthy();
    expect(screen.getByText("Maria Silva · 3.º Esq.")).toBeTruthy();
    expect(screen.getByText("Contacto de quem reportou")).toBeTruthy();
    expect(screen.getByText("912345678")).toBeTruthy();
    expect(screen.getByText(/Chave na portaria/)).toHaveTextContent("Chave na portaria · Chave n.º 4");
    expect(screen.getByText("Fotografias (2)")).toBeTruthy();

    const galeria = screen.getByRole("list", { name: "Fotografias guardadas" });
    const imgs = within(galeria).getAllByRole("img");
    expect(imgs.map((i) => i.getAttribute("src"))).toEqual(["https://assinado/oc/oc1/a.jpg", "https://assinado/oc/oc1/b.jpg"]);
    expect(imgs.every((i) => i.getAttribute("width") && i.getAttribute("height"))).toBe(true);
    expect(within(galeria).getAllByRole("button", { name: /^Remover a fotografia/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Escolher fotografias" })).toBeTruthy();

    // remover pede confirmação
    fireEvent.click(within(galeria).getByRole("button", { name: "Remover a fotografia Teto do hall" }));
    fireEvent.click(screen.getByRole("button", { name: "Remover" }));
    expect(estado.apagar).toHaveBeenCalledWith("f1", expect.anything());
  });

  it("ver em grande; sem contacto quando o servidor não o manda; outra empresa não carrega", () => {
    estado.detalhe = det(oc({ reportado_por_contacto: null, pode_editar: false, pode_executar: false }), [false, false]);
    desenhar();
    expect(screen.queryByText("Contacto de quem reportou")).toBeNull();
    expect(screen.queryByRole("button", { name: "Escolher fotografias" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remover a fotografia/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ver em grande: Teto do hall" }));
    const vista = screen.getByRole("dialog", { name: "Teto do hall" });
    expect(within(vista).getByRole("img").getAttribute("src")).toBe("https://assinado/oc/oc1/a.jpg");
    fireEvent.click(within(vista).getByRole("button", { name: /Seguinte/ }));
    expect(screen.getByRole("dialog", { name: "Fotografia 2 de 2" })).toBeTruthy();
  });
});
