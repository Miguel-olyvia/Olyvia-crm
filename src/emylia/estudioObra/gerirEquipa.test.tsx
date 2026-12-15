// 14/12 (Rúben: «ao clicar no pencil na equipa devia aparecer para criar novos users ou adicionar já existentes, mas num popup bonito»):
// a janela da equipa (GerirEquipa) e as regras dela (equipa/gerirEquipa.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const criarPessoa = vi.fn(async (_p: unknown) => ({ id: "rh-novo", falhas: [] }));
const hrRpc = vi.fn(async (nome: string, _a?: unknown) => (nome === "rh_ler_oficios_pessoa"
  ? { data: { oficios: [{ id: "sk-gas", nome: "Técnico de gás" }], cargo: { nome: "Subempreiteiro" } }, error: null }
  : { data: null, error: null }));
const PESSOAS = [
  { id: "p-tec-hn", nome_completo: "Hugo Neves", telefone_trabalho: "924 806 113", email_trabalho: "hugo@obra.pt", estado_registo: "activo", data_saida: null, cargo: "Ladrilhador", estadoAcesso: "ativo" },
  { id: "rh-ana", nome_completo: "Ana Contabilista", telefone_trabalho: null, email_trabalho: null, estado_registo: "activo", data_saida: null, cargo: "Contabilista", estadoAcesso: "semConta" },
];
vi.mock("@/hooks/usePessoas", () => ({ usePessoas: () => ({ pessoas: PESSOAS, loading: false, error: null, criarPessoa }) }));
vi.mock("@/hooks/useCargos", () => ({ useCargos: () => ({ cargos: [{ id: "c-sub", nome: "Subempreiteiro", activo: true, tecnico_obra: true }], oficios: [], isLoading: false }) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "org-1" } }), useCompanyOpcional: () => ({ activeCompany: { id: "org-1" } }) }));
vi.mock("@/lib/hr/hrDb", () => {
  const consulta = { select: () => consulta, eq: () => consulta, update: () => consulta, maybeSingle: async () => ({ data: null, error: null }) };
  return { hrRpc: (n: string, a: unknown) => hrRpc(n, a), hrFrom: () => consulta, exigirLinhasGravadas: (r: unknown) => r };
});
vi.mock("@/components/utilizadores-perfis/hooks/useAcessoDoTecnico", () => ({ default: () => null }));
vi.mock("@/components/hr/NovaPessoaDialogo", () => ({ NovaPessoaDialogo: ({ open }: { open: boolean }) => (open ? <div role="dialog" aria-label="Ficha completa" /> : null) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(async () => ({ data: "sk-novo", error: null })) } }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { TECS } from "../motor";
import { definirEquipasObra, lerEquipasObra, type EquipaObra } from "../equipa/equipasObra";
import { juntarNaEquipa, procurarCandidatos, tirarDaEquipa, type Candidato } from "../equipa/gerirEquipa";
import type { FichaTecnico } from "../equipa/tecnicos";
import GerirEquipa from "./GerirEquipa";

const eq = (id: string) => lerEquipasObra().find((e) => e.id === id)!;
const INICIAIS = TECS.length;

beforeEach(() => {
  window.localStorage.clear();
  criarPessoa.mockClear(); hrRpc.mockClear();
  // Marco (canalizador) na Assimporgás; Sérgio noutra equipa; os outros técnicos de exemplo sem equipa
  definirEquipasObra([
    { id: "eq-a", nome: "Assimporgás", membros: ["ma"], ativa: true },
    { id: "eq-b", nome: "Equipa do Sérgio", membros: ["sf", "hn"], ativa: true, chefias: { sf: ["hn"] } },
  ], "local");
});
afterEach(() => { cleanup(); TECS.splice(INICIAIS); });

function abrir(over: Partial<Parameters<typeof GerirEquipa>[0]> = {}) {
  const fechar = vi.fn();
  const aoMudarTecnico = vi.fn((t: FichaTecnico) => { if (!TECS.some((x) => x.id === t.id)) TECS.push(t); });
  render(<GerirEquipa equipaId="eq-a" fechar={fechar} oficios={[{ id: "gas", n: "Técnico de gás" }, { id: "canalizador", n: "Canalizador" }]}
    diasOcupados={(id) => (id === "js" ? 2 : 0)} aoMudarTecnico={aoMudarTecnico} {...over} />);
  return { fechar, aoMudarTecnico, janela: () => screen.getByRole("dialog") };
}

describe("as regras da janela da equipa", () => {
  const L: EquipaObra[] = [
    { id: "a", nome: "A", membros: ["x"], ativa: true },
    { id: "b", nome: "B", membros: ["y", "z"], ativa: true, chefias: { y: ["z"] } },
  ];
  it("juntar quem está noutra equipa tira-o de lá (e das chefias); juntar duas vezes não repete", () => {
    const R = juntarNaEquipa(L, "a", "y");
    expect(R[0].membros).toEqual(["x", "y"]);
    expect(R[1].membros).toEqual(["z"]);
    expect(R[1].chefias).toBeUndefined();
    expect(juntarNaEquipa(R, "a", "y")[0].membros).toEqual(["x", "y"]);
  });
  it("tirar só mexe nesta equipa", () => {
    const R = tirarDaEquipa(L, "b", "z");
    expect(R[1].membros).toEqual(["y"]);
    expect(R[1].chefias).toBeUndefined();
    expect(R[0]).toBe(L[0]);
  });
  it("procura pelo nome sem acentos, pelo ofício e pelo telefone; as pessoas que não são técnicos só aparecem quando se escreve", () => {
    const C: Candidato[] = [
      { id: "1", nome: "João Silva", oficios: ["Servente"], tecnico: true, equipa: { id: "b", nome: "B" }, diasOcupados: 0 },
      { id: "2", nome: "Rui Alves", oficios: ["Técnico de gás"], tecnico: true, equipa: null, diasOcupados: 3, tel: "913 552 071" },
      { id: "3", nome: "Ana Sousa", oficios: ["Canalizador"], tecnico: true, equipa: null, diasOcupados: 0 },
      { id: "4", nome: "Joana RH", oficios: [], tecnico: false, equipa: null, diasOcupados: 0, cargo: "Contabilista" },
    ];
    // sem pesquisa: só técnicos; sem equipa e livres primeiro
    expect(procurarCandidatos(C, "").map((c) => c.id)).toEqual(["3", "2", "1"]);
    expect(procurarCandidatos(C, "joao").map((c) => c.id)).toEqual(["1"]);
    expect(procurarCandidatos(C, "gas").map((c) => c.id)).toEqual(["2"]);
    expect(procurarCandidatos(C, "913552").map((c) => c.id)).toEqual(["2"]);
    expect(procurarCandidatos(C, "jo").map((c) => c.id)).toEqual(["1", "4"]);
  });
});

describe("a janela da equipa", () => {
  it("abre na equipa: quem está, com os ofícios em etiquetas, e as duas formas de juntar", () => {
    const { janela } = abrir();
    expect(within(janela()).getByRole("heading", { name: "Assimporgás" })).toBeTruthy();
    const marco = within(janela()).getByText("Marco Antunes").closest("li")!;
    expect(within(marco).getByText("Canalizador")).toBeTruthy();
    expect(within(marco).getByText("Livre nos dias desta obra")).toBeTruthy();
    expect(within(janela()).getByRole("button", { name: "Juntar quem já existe" })).toBeTruthy();
    expect(within(janela()).getByRole("button", { name: "Criar novo" })).toBeTruthy();
  });

  it("ao abrir, o foco vai para a primeira ação (não para o X)", () => {
    abrir();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Juntar quem já existe" }));
  });

  it("os ofícios vêm dos perfis do Catálogo (nomes com « · » ficam inteiros), com maiúscula e no máximo 4 à vista", () => {
    const fichas = TECS as FichaTecnico[];
    fichas.push({ ...fichas.find((x) => x.id === "ma")!, id: "t-muitos", n: "Gil Muitos", perfis: ["pladur", "a1", "a2", "a3", "a4"], perfilId: "pladur" });
    definirEquipasObra([{ id: "eq-a", nome: "Assimporgás", membros: ["ma", "t-muitos"], ativa: true }], "local");
    abrir({ oficios: [{ id: "pladur", n: "Pladurista · tetos e divisórias" }, { id: "a1", n: "técnico de som" }, { id: "a2", n: "B" }, { id: "a3", n: "C" }, { id: "a4", n: "D" }] });
    const gil = within(screen.getByText("Gil Muitos").closest("li")!).getByRole("list", { name: "Ofícios" });
    expect([...gil.querySelectorAll("li")].map((x) => x.textContent)).toEqual(["B", "C", "D", "Pladurista · tetos e divisórias", "+1"]);
  });

  it("tirar alguém pede confirmação e só depois grava", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Tirar Marco Antunes da equipa" }));
    expect(eq("eq-a").membros).toEqual(["ma"]);
    const conf = screen.getByRole("group", { name: "Confirmar: tirar Marco Antunes" });
    fireEvent.click(within(conf).getByRole("button", { name: "Tirar da equipa" }));
    await waitFor(() => expect(eq("eq-a").membros).toEqual([]));
  });

  it("«Juntar quem já existe»: o foco vai para a pesquisa e um toque junta quem não tem equipa", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Juntar quem já existe" }));
    const busca = screen.getByRole("searchbox", { name: /Procurar/ });
    expect(document.activeElement).toBe(busca);
    // o João está ocupado 2 dias nesta obra: diz-se
    expect(within(screen.getByText("João Silva").closest("li")!).getByText("Ocupado 2 dias desta obra")).toBeTruthy();
    fireEvent.change(busca, { target: { value: "joao" } });
    fireEvent.click(screen.getByRole("button", { name: "Juntar João Silva" }));
    await waitFor(() => expect(eq("eq-a").membros).toEqual(["ma", "js"]));
    expect(screen.getByRole("status").textContent).toMatch(/Na equipa: João Silva/);
  });

  it("quem está noutra equipa passa para esta só depois de confirmar; sai de lá", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Juntar quem já existe" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "sergio" } });
    const linha = screen.getByText("Sérgio Faria").closest("li")!;
    expect(within(linha).getByText("Na Equipa do Sérgio")).toBeTruthy();
    fireEvent.click(within(linha).getByRole("button", { name: "Juntar Sérgio Faria" }));
    expect(eq("eq-a").membros).toEqual(["ma"]);
    fireEvent.click(within(linha).getByRole("button", { name: "Passar para a Assimporgás" }));
    await waitFor(() => expect(eq("eq-a").membros).toEqual(["ma", "sf"]));
    expect(eq("eq-b").membros).toEqual(["hn"]);
  });

  it("procura pelo telefone e pelas pessoas do RH; quem não é técnico de obra não se junta (abre-se no RH)", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Juntar quem já existe" }));
    expect(screen.queryByText("Ana Contabilista")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "924 806" } });
    const hugo = screen.getByText("Hugo Neves").closest("li")!;
    expect(within(hugo).getByText("Tem conta")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ana" } });
    const ana = screen.getByText("Ana Contabilista").closest("li")!;
    expect(within(ana).queryByRole("button", { name: /Juntar/ })).toBeNull();
    expect(within(ana).getByRole("link", { name: "Abrir no RH" }).getAttribute("href")).toBe("/rh-exemplo/pessoas/rh-ana");
  });

  it("«Criar novo»: nome, ofícios e telefone; cria no RH só com o núcleo, sem convite, junta à equipa e abre a ficha", async () => {
    const { aoMudarTecnico } = abrir();
    fireEvent.click(screen.getByRole("button", { name: "Criar novo" }));
    const nome = screen.getByRole("textbox", { name: "Nome" });
    expect(document.activeElement).toBe(nome);
    const criar = screen.getByRole("button", { name: "Criar e juntar" }) as HTMLButtonElement;
    fireEvent.change(nome, { target: { value: "Elias Garcia" } });
    expect(criar.disabled).toBe(true); // falta o ofício
    fireEvent.click(screen.getByRole("button", { name: "Técnico de gás" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Telefone/ }), { target: { value: "912 000 111" } });
    fireEvent.click(criar);
    await waitFor(() => expect(eq("eq-a").membros).toEqual(["ma", "rh-novo"]));
    const nucleo = (criarPessoa.mock.calls[0][0] as { nucleo: Record<string, unknown>; acesso: { enviar_convite: boolean } });
    expect(nucleo.nucleo).toMatchObject({ primeiro_nome: "Elias", apelido: "Garcia", cargo_id: "c-sub", telefone_trabalho: "912 000 111" });
    expect(nucleo.acesso.enviar_convite).toBe(false);
    expect(hrRpc).toHaveBeenCalledWith("rh_guardar_oficios_pessoa", { p_org: "org-1", p_pessoa: "rh-novo", p_skills: ["sk-gas"] });
    expect(aoMudarTecnico).toHaveBeenCalledWith(expect.objectContaining({ id: "rh-novo", n: "Elias Garcia", sk: "Técnico de gás" }));
    // a seguir, a ficha dele (onde se põe o e-mail e se dá acesso)
    expect(await screen.findByRole("heading", { name: "Elias Garcia" })).toBeTruthy();
  });

  it("«Ficha completa do RH» abre a ficha toda", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Criar novo" }));
    fireEvent.click(screen.getByRole("button", { name: "Ficha completa do RH" }));
    expect(await screen.findByRole("dialog", { name: "Ficha completa" })).toBeTruthy();
  });

  it("o lápis de uma pessoa abre-a na mesma janela; a seta volta à equipa", () => {
    abrir({ pessoa: "ma" });
    expect(screen.getByRole("heading", { name: "Marco Antunes" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Voltar à Assimporgás" }));
    expect(screen.getByRole("heading", { name: "Assimporgás" })).toBeTruthy();
  });

  it("fecha com o X e com Esc", () => {
    const a = abrir();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(a.fechar).toHaveBeenCalledTimes(1);
    cleanup();
    const b = abrir();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(b.fechar).toHaveBeenCalledTimes(1);
  });

  it("mudar o nome e desfazer a equipa", async () => {
    const { fechar } = abrir();
    fireEvent.click(screen.getByRole("button", { name: "Mudar o nome" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Nome da equipa" }), { target: { value: "Assimporgás, Lda" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(eq("eq-a").nome).toBe("Assimporgás, Lda"));
    fireEvent.click(screen.getByRole("button", { name: "Desfazer a equipa" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Confirmar: desfazer a equipa" })).getByRole("button", { name: "Desfazer a equipa" }));
    await waitFor(() => expect(eq("eq-a").ativa).toBe(false));
    expect(fechar).toHaveBeenCalled();
  });
});

import { acoes } from "../motor";
import type { Ctx } from "../pecas";
import { obraDeExemplo } from "./exemploObra";
import { EquipasNaObra } from "./EquipasNaObra";

describe("o cartão da equipa no separador Equipa", () => {
  function montar() {
    const { S, d } = obraDeExemplo();
    const A = acoes(S, () => {}, (fn) => fn());
    A.role("operacoes");
    const ctx = { S, A, run: (fn: () => void) => fn(), go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
    render(<EquipasNaObra ctx={ctx} d={d} />);
  }
  it("o lápis da equipa abre a janela da equipa", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Gerir a Assimporgás: quem está, juntar ou criar" }));
    const j = await screen.findByRole("dialog");
    expect(within(j).getByRole("heading", { name: "Assimporgás" })).toBeTruthy();
    expect(within(j).getByRole("button", { name: "Juntar quem já existe" })).toBeTruthy();
  });
  it("o lápis do chip abre essa pessoa na mesma janela", async () => {
    montar();
    // 14/12: a linha da equipa abre-se primeiro (os membros estão dentro)
    fireEvent.click(screen.getByRole("button", { name: /^Assimporgás, 1 pessoa\./ }));
    fireEvent.click(await screen.findByRole("button", { name: "Editar o nome e as funções de Marco Antunes" }));
    const j = await screen.findByRole("dialog");
    expect(within(j).getByRole("heading", { name: "Marco Antunes" })).toBeTruthy();
    expect(within(j).getByRole("button", { name: "Voltar à Assimporgás" })).toBeTruthy();
  });
});
