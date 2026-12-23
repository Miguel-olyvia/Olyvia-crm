// BMG-Services (fase 1): a ficha do edifício fiel ao protótipo: herói (tipo · zona · ano, chips, Street View/mapa com coordenadas,
// números em vidro), separadores com contador, painel «O que se passa hoje», painel do espaço com as ações pelas permissões,
// Corte clicável, Ocorrências com a linha do tempo, Manutenção com saúde e estado legal, e os Espaços dentro de Dados.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FichaEdificio as Ficha, OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { FichaEdificio, separadorDoEndereco } from "./FichaEdificio";

const estado = vi.hoisted(() => ({ ficha: null as unknown, perms: ["bmg.manutencao.ver"] as string[] }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" }, companies: [] }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: (p: string) => estado.perms.includes(p) }) }));
vi.mock("@/hooks/bmg/useEdificios", () => ({
  useEdificio: () => ({ ficha: estado.ficha, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
  useGuardarEdificio: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useLigarEmpresa: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDesligarEmpresa: () => ({ mutate: vi.fn() }),
}));
// sem WebGL nos testes: a maquete mostra a reserva (o corte)
vi.mock("@/components/bmg/maquete/MaqueteSegura", () => ({ MaqueteSegura: ({ alternativa }: { alternativa: React.ReactNode }) => <div data-testid="reserva-3d">{alternativa}</div> }));

const hoje = new Date();
const dia = (d: number) => { const x = new Date(hoje); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };

const oc = (p: Partial<OcorrenciaResumo>): OcorrenciaResumo => ({
  id: "oc", numero: "OC-1", edificio_id: "e1", edificio_nome: "República 50", organization_id: "o2", empresa: "BM24", espaco_id: "p3", espaco_nome: "Piso 3",
  equipamento_id: null, equipamento_nome: null, titulo: "Elevador parado", descricao: null, tipo: "corretiva", prioridade: "alta", estado: "aberta", origem: "equipa",
  responsavel_pessoa_id: "pp1", responsavel_nome: "Rui Costa", criada_em: new Date(Date.now() - 3600e3).toISOString(), resolvida_em: null, sla_horas: 4,
  sla_limite: new Date(Date.now() + 3 * 3600e3).toISOString(), fora_contrato: false, orcamento_extra: null, estimativa: null, material_n: 0,
  pode_editar: true, pode_executar: true, pode_aprovar: false,
  reportado_por_nome: null, reportado_por_fracao: null, reportado_por_contacto: null, detetada_em: null, categoria: null,
  afeta_residentes: false, risco_seguranca: false, edificio_parado: false, acesso: null, acesso_notas: null, fotos_n: 0, ...p,
});

const fichaBase = (): Ficha => ({
  edificio: {
    id: "e1", organization_id: "o1", dono_nome_curto: "BMGest", nome: "República 50", morada: "Av. da República 50, Lisboa", zona: "Avenidas Novas",
    lat: 38.74, lng: -9.14, tipo: "Escritórios corporate", nivel: "Premium", modelo: "corporate", estado: "ativo", concierge: false,
    admin_nome: "Atlântida Seguros", contacto_nome: "Helena Marques", telefone: "210000000", gestor_pessoa_id: "g1", gestor_nome: "Carolina Mendes",
    notas: null, foto_url: null, servicos: ["manutencao", "limpeza"],
    maquete: { pisos: 8, caves: 2, fracoes_por_piso: 4, estilo: "pombalino", cobertura: "plana", cor: "#f1d3a8", largura: null, profundidade: null, altura_piso: null, ano: 1972, fachadas: null },
  },
  empresas: [{ org_id: "o1", nome_curto: "BMGest", papel: "gestor" }, { org_id: "o2", nome_curto: "BM24", papel: "manutencao" }],
  espacos: [
    { id: "p3", nome: "Piso 3", tipo: "piso", nivel: 3, notas: "Escritórios da seguradora" },
    { id: "rc", nome: "Hall", tipo: "rc", nivel: 0, notas: null },
    { id: "el", nome: "Caixa do elevador", tipo: "elevador", nivel: null, notas: null },
  ],
  equipamentos: [
    { id: "q1", organization_id: "o2", empresa: "BM24", espaco_id: "el", espaco_nome: "Caixa do elevador", nome: "Elevador A", tipo: "elevador", marca: "Otis",
      ultima_revisao: dia(-120), proxima_revisao: dia(-3), estado: "operacional", tecnico_pessoa_id: "t1", tecnico_nome: "Ana Lopes", visitas_ano: 12,
      subcontratado: false, custo_visita: null, notas: null, pode_editar: true },
    { id: "q2", organization_id: "o2", empresa: "BM24", espaco_id: "p3", espaco_nome: "Piso 3", nome: "AVAC piso 3", tipo: "avac", marca: null,
      ultima_revisao: null, proxima_revisao: dia(5), estado: "operacional", tecnico_pessoa_id: "t2", tecnico_nome: "Bruno Sá", visitas_ano: null,
      subcontratado: false, custo_visita: null, notas: null, pode_editar: false },
  ],
  inspecoes: [
    { id: "i1", organization_id: "o2", empresa: "BM24", tipo: "Elevadores (IPO)", equipamento_id: "q1", equipamento_nome: "Elevador A", entidade_inspetora: "EIO", ultima: null, validade: dia(-2), tecnico_pessoa_id: null, tecnico_nome: null, notas: null, pode_editar: true },
    { id: "i2", organization_id: "o2", empresa: "BM24", tipo: "Extintores", equipamento_id: null, equipamento_nome: null, entidade_inspetora: null, ultima: null, validade: dia(30), tecnico_pessoa_id: null, tecnico_nome: null, notas: null, pode_editar: true },
    { id: "i3", organization_id: "o2", empresa: "BM24", tipo: "Instalação de gás", equipamento_id: null, equipamento_nome: null, entidade_inspetora: null, ultima: null, validade: dia(200), tecnico_pessoa_id: null, tecnico_nome: null, notas: null, pode_editar: true },
  ],
  ocorrencias: [oc({ id: "a1" }), oc({ id: "a2", titulo: "Lâmpada fundida", prioridade: "baixa", espaco_id: "rc", espaco_nome: "Hall", responsavel_nome: null, responsavel_pessoa_id: null }), oc({ id: "r1", titulo: "Antiga", estado: "resolvida", resolvida_em: new Date().toISOString() })],
  ocorrencias_total: 3,
  permissoes: {
    editar_edificio: true, gerir_empresas: true, editar_espacos: true, criar_ocorrencia: true, orgs_criar_ocorrencia: ["o1"], editar_manutencao: true,
    orgs_editar_manutencao: ["o2"], aprovar_estimativa: false, ver_custos: false,
  },
});

const Onde = () => { const l = useLocation(); return <output data-testid="onde">{l.pathname + l.search}</output>; };
const onde = () => screen.getByTestId("onde").textContent;
const desenhar = (url = "/edificios/e1") => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={[url]}>
      <Onde />
      <Routes><Route path="/edificios/:id" element={<div className="bmg-mod"><FichaEdificio /></div>} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => { estado.ficha = fichaBase(); estado.perms = ["bmg.manutencao.ver"]; });
afterEach(cleanup);

describe("FichaEdificio", () => {
  it("herói: tipo · zona · ano, nome, chips, Street View/mapa, Hoje e números em vidro", () => {
    desenhar();
    expect(screen.getByText("Escritórios corporate · Avenidas Novas · construído em 1972")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "República 50" })).toBeTruthy();
    expect(screen.getByText("Premium")).toBeTruthy();
    expect(screen.getByText("Corporate")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Ver na rua \(Street View\)/ }).getAttribute("href")).toContain("map_action=pano");
    expect(screen.getByRole("link", { name: /Ver no mapa/ }).getAttribute("href")).toContain("query=38.74,-9.14");
    expect(screen.getByText("Hoje: 2 ocorrências abertas · 1 revisão em atraso")).toBeTruthy();
    expect(screen.getByText("8 + r/c")).toBeTruthy();
    expect(screen.getByText("32")).toBeTruthy();
    expect(screen.getByText("Carolina Mendes")).toBeTruthy();
    expect(screen.queryByText(/Material debitado/)).toBeNull();
  });

  it("sem coordenadas não há Street View nem mapa", () => {
    const f = fichaBase(); f.edificio.lat = null; f.edificio.lng = null; estado.ficha = f;
    desenhar();
    expect(screen.queryByRole("link", { name: /Street View/ })).toBeNull();
  });

  it("separadores da fase 1 com contador e «espacos» antigo leva a Dados", () => {
    desenhar();
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    // fase 5: «Fotografias 360°» sempre (o servidor decide quem altera); «Relatório mensal» só com bmg.relatorio.ver/publicar.
    expect(tabs).toEqual(["Maquete 3D", "Corte", "Ocorrências2(2 por resolver)", "Manutenção2(2, com revisões em atraso)", "Fotografias 360°", "Dados"]);
    expect(separadorDoEndereco("espacos")).toBe("dados");
    expect(separadorDoEndereco("xyz")).toBe("maquete");
  });

  it("«Relatório mensal» aparece com bmg.relatorio.ver ou bmg.relatorio.publicar", () => {
    for (const p of ["bmg.relatorio.ver", "bmg.relatorio.publicar"]) {
      estado.perms = ["bmg.manutencao.ver", p];
      desenhar();
      expect(screen.getByRole("tab", { name: "Relatório mensal" })).toBeTruthy();
      cleanup();
    }
    expect(separadorDoEndereco("relatorio")).toBe("relatorio");
    expect(separadorDoEndereco("fotos")).toBe("fotos");
  });

  it("«O que se passa hoje» e o painel do espaço com as ações e «Hoje neste espaço»", () => {
    desenhar();
    const resumo = screen.getByRole("complementary", { name: "Resumo do edifício" });
    expect(within(resumo).getByText("2 equipamentos")).toBeTruthy();
    expect(within(resumo).getByText("1 a precisar de atenção")).toBeTruthy();
    expect(within(resumo).getByText("Atlântida Seguros")).toBeTruthy();
    fireEvent.click(within(resumo).getByRole("button", { name: /Elevador parado/ }));
    const painel = screen.getByTestId("bmg-painel-espaco");
    expect(within(painel).getByRole("heading", { name: "Piso 3" })).toBeTruthy();
    expect(within(painel).getByText("Piso · nível 3")).toBeTruthy();
    expect(within(painel).getByRole("button", { name: /Nova ocorrência aqui/ })).toBeTruthy();
    expect(within(painel).getByRole("button", { name: /Novo equipamento/ })).toBeTruthy();
    expect(within(painel).getByRole("button", { name: /Espaço e notas/ })).toBeTruthy();
    expect(within(painel).getByText("Rui Costa")).toBeTruthy();
    expect(within(painel).getByText("Bruno Sá")).toBeTruthy();
    fireEvent.click(within(painel).getByRole("button", { name: "Fechar painel do espaço" }));
    expect(screen.queryByTestId("bmg-painel-espaco")).toBeNull();
  });

  it("sem permissões, o painel do espaço não mostra as ações", () => {
    const f = fichaBase();
    f.permissoes = { ...f.permissoes, criar_ocorrencia: false, editar_espacos: false, editar_manutencao: false, orgs_editar_manutencao: [] };
    estado.ficha = f;
    desenhar();
    fireEvent.click(within(screen.getByRole("list", { name: "Espaços do edifício" })).getByRole("button", { name: /^Piso 3/ }));
    const painel = screen.getByTestId("bmg-painel-espaco");
    expect(within(painel).queryByRole("button", { name: /Nova ocorrência aqui/ })).toBeNull();
    expect(within(painel).queryByRole("button", { name: /Novo equipamento/ })).toBeNull();
    expect(within(painel).queryByRole("button", { name: /Espaço e notas/ })).toBeNull();
  });

  it("Corte: espaços clicáveis e pinos das ocorrências", () => {
    desenhar("/edificios/e1?separador=corte");
    const corte = screen.getByTestId("bmg-corte");
    expect(within(corte).getByRole("button", { name: "Piso 3, 1 ocorrência aberta" })).toBeTruthy();
    expect(within(corte).getByRole("button", { name: /Ocorrência: Elevador parado/ })).toBeTruthy();
    fireEvent.click(within(corte).getByRole("button", { name: "Hall, 1 ocorrência aberta" }));
    expect(within(screen.getByTestId("bmg-painel-espaco")).getByRole("heading", { name: "Hall" })).toBeTruthy();
  });

  it("Ocorrências: cabeçalho SLA, linha do tempo das por resolver e a tabela", () => {
    desenhar("/edificios/e1?separador=ocorrencias");
    expect(screen.getByText("2 por resolver · prazo de resposta pelo SLA do contrato")).toBeTruthy();
    const tl = screen.getByRole("list", { name: /Ocorrências por resolver/ });
    expect(within(tl).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("button", { name: /Nova ocorrência/ })).toBeTruthy();
  });

  it("Manutenção: grelha de saúde e estado legal das inspeções", () => {
    desenhar("/edificios/e1?separador=manutencao");
    expect(screen.getByText("2 equipamentos · 1 com revisão em atraso")).toBeTruthy();
    const grelha = screen.getByRole("list", { name: "Saúde dos equipamentos" });
    expect(within(grelha).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("Fora de prazo")).toBeTruthy();
    expect(screen.getByText("A marcar")).toBeTruthy();
    expect(screen.getByText("Em dia")).toBeTruthy();
  });

  it("Dados: os Espaços com os registos ligados", () => {
    desenhar("/edificios/e1?separador=dados");
    expect(screen.getByRole("heading", { name: "Espaços" })).toBeTruthy();
    expect(screen.getByText("Registos ligados")).toBeTruthy();
  });
});

describe("FichaEdificio: o item pedido pelas Equipas (?item=)", () => {
  for (const [nome, item] of [["revisão (equipamento)", "q1"], ["inspeção com equipamento", "i1"]] as const) {
    it(`${nome}: abre a ficha do equipamento; fechar limpa o endereço e não reabre`, async () => {
      desenhar(`/edificios/e1?separador=manutencao&item=${item}`);
      const folha = await screen.findByTestId("bmg-ficha-equipamento");
      expect(within(folha).getByRole("heading", { name: "Elevador A" })).toBeTruthy();
      fireEvent.keyDown(folha, { key: "Escape" });
      await waitFor(() => expect(screen.queryByTestId("bmg-ficha-equipamento")).toBeNull());
      expect(onde()).toBe("/edificios/e1?separador=manutencao");
    });
  }

  it("inspeção sem equipamento (ou com um que já não existe): destaca a linha certa e não abre nada", () => {
    const f = fichaBase(); f.inspecoes[2]!.equipamento_id = "apagado"; estado.ficha = f;
    for (const [item, texto] of [["i2", "Extintores"], ["i3", "Instalação de gás"]] as const) {
      desenhar(`/edificios/e1?separador=manutencao&item=${item}`);
      const marcadas = document.querySelectorAll(".bmg-item-destacado");
      expect(marcadas).toHaveLength(1);
      expect(marcadas[0]!.textContent).toContain(texto);
      expect(screen.queryByTestId("bmg-ficha-equipamento")).toBeNull();
      cleanup();
    }
  });

  it("item inexistente: fica o separador; mudar de separador limpa o item", () => {
    desenhar("/edificios/e1?separador=manutencao&item=nada");
    expect(screen.getByText("Manutenção preventiva")).toBeTruthy();
    expect(document.querySelector(".bmg-item-destacado")).toBeNull();
    expect(screen.queryByTestId("bmg-ficha-equipamento")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Dados" }));
    expect(onde()).toBe("/edificios/e1?separador=dados");
  });
});
