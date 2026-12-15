// «Toda a equipa › Mapa», modo Ano com «Todos»: o mapa de férias anual abre o MESMO detalhe do pedido (procurado no
// histórico carregado e, se não estiver lá, nos pendentes); sem o pedido carregado, manda para a lista de Pedidos.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { AusenciaDia, AusenciaPedido, AusenciaTipo } from "@/components/rh-exemplo/tiposAusencias";
import { OrganizacaoConteudo } from "./RhAusenciasOrganizacao";

const ANO = new Date().getFullYear();
// A primeira segunda-feira de março do ano corrente (dia útil, sem depender do dia de hoje).
const SEGUNDA = (() => {
  const d = new Date(Date.UTC(ANO, 2, 1, 12));
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
})();
const TERCA = `${SEGUNDA.slice(0, 8)}${String(Number(SEGUNDA.slice(8)) + 1).padStart(2, "0")}`;
const QUARTA = `${SEGUNDA.slice(0, 8)}${String(Number(SEGUNDA.slice(8)) + 2).padStart(2, "0")}`;

const FERIAS = { id: "tf", codigo: "FERIAS", nome: "Férias", categoria: "ferias", cor: "#7c3aed" } as AusenciaTipo;
const pedido = (id: string, pessoa_id: string, data: string, estado: AusenciaPedido["estado"], substitui_pedido_id: string | null = null): AusenciaPedido =>
  ({ id, organization_id: "o", pessoa_id, tipo_id: "tf", data_inicio: data, data_fim: data, dias_solicitados: 1, estado, aprovador_chefia_pessoa_id: null, substitui_pedido_id, origem: "ficha" }) as unknown as AusenciaPedido;
const dia = (pedido_id: string, pessoa_id: string, data: string, estado: AusenciaDia["estado"]): AusenciaDia =>
  ({ id: `${pedido_id}-${data}`, pedido_id, pessoa_id, organization_id: "o", tipo_id: "tf", data, fraccao_dia: 1, conta_saldo: true, e_feriado: false, e_fim_semana: false, periodo_inicio: `${ANO}-01-01`, estado }) as AusenciaDia;

const f = vi.hoisted(() => ({ dados: null as unknown }));

// Os campos de formulário (via CountrySelect → useCountries) importam o cliente Supabase, que exige o .env: aqui não se
// lê nada da base, por isso o cliente é um stub.
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useCountries", () => ({ useCountries: () => ({ countries: [], loading: false, error: null }) }));

vi.mock("@/components/rh-exemplo/hooks/useCompany", () => ({ useCompany: () => ({ activeCompany: { id: "o" }, isLoading: false }) }));
vi.mock("@/components/rh-exemplo/hooks/usePermissions", () => ({
  usePermissions: () => ({ hasPermission: (p: string) => p === "hr.ausencias.view" || p === "hr.ausencias.aprovar.chefia", loading: false }),
}));
vi.mock("@/components/rh-exemplo/hooks/usePessoas", () => ({
  usePessoas: () => ({
    pessoas: [
      { id: "ana", nome_completo: "Ana Silva", local_id: "sede", estado_registo: "activo", data_saida: null },
      { id: "rui", nome_completo: "Rui Matos", local_id: "sede", estado_registo: "activo", data_saida: null },
    ],
  }),
}));
vi.mock("@/components/rh-exemplo/hooks/useMinhaPessoa", () => ({ useMinhaPessoa: () => ({ pessoaId: null }) }));
vi.mock("@/components/rh-exemplo/hooks/useAusenciasTipos", () => ({
  useAusenciasTipos: () => ({ tipos: [FERIAS], activos: [FERIAS], porId: new Map([["tf", FERIAS]]), loading: false }),
}));
vi.mock("@/components/rh-exemplo/hooks/useFeriadosDaOrganizacao", () => ({
  useFeriadosDaOrganizacao: () => ({ feriados: { fixos: new Set(), recorrentes: new Set() }, erro: false, recusado: false }),
}));
vi.mock("@/components/rh-exemplo/hooks/useLocaisTrabalho", () => ({
  useLocaisTrabalho: () => ({ locais: [{ id: "sede", nome: "Sede" }], loading: false, semPermissao: false, error: null }),
}));
vi.mock("@/components/rh-exemplo/hooks/useAusenciasDaOrganizacao", () => ({ useAusenciasDaOrganizacao: () => f.dados }));
// O Select do Radix precisa de eventos de ponteiro que o jsdom não tem: um <select> nativo testa a mesma lógica.
vi.mock("@/components/rh-exemplo/form/Campos", async () => {
  const actual = await vi.importActual<typeof import("@/components/rh-exemplo/form/Campos")>("@/components/rh-exemplo/form/Campos");
  return {
    ...actual,
    CampoSelect: ({ id, label, valor, onChange, opcoes, vazioLabel }: { id: string; label: string; valor: string; onChange: (v: string) => void; opcoes: { value: string; label: string }[]; vazioLabel?: string }) => (
      <div>
        <label htmlFor={id}>{label}</label>
        <select id={id} value={valor} onChange={(e) => onChange(e.target.value)}>
          {vazioLabel && <option value="">{vazioLabel}</option>}
          {opcoes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
    ),
  };
});

beforeAll(() => {
  const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.scrollIntoView ??= () => undefined;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  f.dados = {
    // `pedidos` = o histórico (os 500 mais recentes); o pendente antigo «pr» só vem na consulta dos pendentes.
    pedidos: [pedido("pa", "ana", SEGUNDA, "aprovado")],
    pendentes: [pedido("pr", "rui", TERCA, "pendente_chefia")],
    decisoesPorPedido: new Map(),
    dias: [dia("pa", "ana", SEGUNDA, "aprovado"), dia("pr", "rui", TERCA, "pendente"), dia("px", "rui", QUARTA, "aprovado")],
    loading: false, recusado: false, erro: false, saving: false,
    recarregar: vi.fn(), decidirChefia: vi.fn(), decidirRh: vi.fn(), cancelar: vi.fn(), corrigirAprovado: vi.fn(), verMotivo: vi.fn(async () => null),
  };
});

function montarNoModoAno() {
  render(
    <LanguageProvider>
      <MemoryRouter initialEntries={["/rh-exemplo/ausencias?subtab=mapa"]}>
        <OrganizacaoConteudo tabParam="subtab" />
      </MemoryRouter>
    </LanguageProvider>,
  );
  fireEvent.change(screen.getByLabelText("Ver por"), { target: { value: "ano" } });
  return screen.getByRole("group", { name: new RegExp(`Mapa de férias de ${ANO}`) });
}

const dataCurta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** O bloco (botão) do pedido de uma pessoa que começa num dia. */
function celula(grelha: HTMLElement, nome: string, data: string): HTMLElement {
  const el = grelha.querySelector<HTMLElement>(`button[data-bloco][aria-label^="${nome} · Férias de ${dataCurta(data)} "]`);
  if (!el) throw new Error(`sem bloco de ${nome} em ${data}`);
  return el;
}

describe("Toda a equipa › Mapa, modo Ano com «Todos»", () => {
  it("mostra o mapa anual da equipa (e não doze mapas mensais)", async () => {
    const grelha = montarNoModoAno();
    expect(screen.getAllByRole("group", { name: /Mapa de férias de/ })).toHaveLength(1);
    expect(grelha.textContent).toMatch(/Sede.*Ana Silva.*Rui Matos/);
  });

  it("um pedido do histórico abre o detalhe de sempre", async () => {
    const grelha = montarNoModoAno();
    fireEvent.click(celula(grelha, "Ana Silva", SEGUNDA));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Ana Silva");
  });

  it("um pendente que não está no histórico abre-se a partir dos pendentes, com as ações de aprovação", async () => {
    const grelha = montarNoModoAno();
    fireEvent.click(celula(grelha, "Rui Matos", TERCA));
    const detalhe = await screen.findByRole("dialog");
    expect(detalhe).toHaveTextContent("Rui Matos");
    expect(within(detalhe).getAllByRole("button").length).toBeGreaterThan(1);
  });

  it("uma alteração por decidir fora do histórico mostra as datas do pedido original", async () => {
    const dados = f.dados as { pedidos: AusenciaPedido[]; pendentes: AusenciaPedido[] };
    dados.pendentes = [pedido("pr", "rui", TERCA, "pendente_chefia", "po")];
    // O original só vem com os pendentes (fora dos 500 mais recentes): passa ao detalhe só para mostrar.
    dados.pendentes.push(pedido("po", "rui", QUARTA, "pendente_rh"));
    const grelha = montarNoModoAno();
    fireEvent.click(celula(grelha, "Rui Matos", TERCA));
    const detalhe = await screen.findByRole("dialog");
    expect(detalhe).toHaveTextContent(`substitui o pedido de ${QUARTA} a ${QUARTA}`);
  });

  it("sem o pedido carregado: não abre nada e manda para a lista de Pedidos", async () => {
    const grelha = montarNoModoAno();
    fireEvent.click(celula(grelha, "Rui Matos", QUARTA));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const aviso = screen.getByRole("status");
    expect(aviso).toHaveTextContent("Pedido não carregado");
    const ligacao = within(aviso).getByRole("link", { name: "Abrir Pedidos" });
    expect(ligacao.getAttribute("href")).toContain("subtab=pedidos");
  });
});
