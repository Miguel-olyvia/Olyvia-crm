// O mapa de férias anual da equipa: um bloco por pedido, agrupa por centro, destaca dias com 2+ pessoas distintas do
// mesmo centro fora, abre o pedido no clique e no teclado, e diz para abrir na lista de Pedidos quando o pedido não
// está carregado.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { AusenciaDia, AusenciaTipo } from "@/components/rh-exemplo/tiposAusencias";
import { MapaFeriasAnual, type MapaFeriasAnualProps, type PessoaDoMapa } from "./MapaFeriasAnual";

vi.mock("@/components/rh-exemplo/hooks/useLocaisTrabalho", () => ({
  useLocaisTrabalho: () => ({ locais: [], loading: false, semPermissao: false, error: null }),
}));

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
});

const FERIAS = { id: "tf", codigo: "FERIAS", nome: "Férias", categoria: "ferias", cor: "#7c3aed" } as AusenciaTipo;

const pessoa = (id: string, nome_completo: string, local_id: string | null, extra: Partial<PessoaDoMapa> = {}): PessoaDoMapa => ({
  id, nome_completo, local_id, estado_registo: "activo", data_saida: null, ...extra,
});

const PESSOAS = [
  pessoa("ana", "Ana Silva", "sede"),
  pessoa("rui", "Rui Matos", "sede"),
  pessoa("eva", "Eva Lopes", "porto"),
  pessoa("ze", "Zé Sem Centro", null),
  pessoa("velho", "Saiu Há Muito", "sede", { estado_registo: "arquivado", data_saida: "2025-03-01" }),
];
const CENTROS = [{ id: "sede", nome: "Sede · Lisboa" }, { id: "porto", nome: "Porto" }];

let n = 0;
const dia = (pessoa_id: string, data: string, pedido_id: string, estado: AusenciaDia["estado"] = "aprovado"): AusenciaDia =>
  ({ id: `d${++n}`, pedido_id, pessoa_id, organization_id: "o", tipo_id: "tf", data, fraccao_dia: 1, conta_saldo: true, e_feriado: false, e_fim_semana: false, periodo_inicio: "2027-01-01", estado }) as AusenciaDia;

const DIAS = [
  // Segunda 02/08: Ana (aprovado) + Rui (por decidir) na Sede → sobreposição que depende de um pedido por decidir.
  dia("ana", "2027-08-02", "pa"),
  dia("rui", "2027-08-02", "pr", "pendente"),
  // Terça 03/08: Ana duas vezes (aprovado + alteração por decidir) e Eva no Porto → nenhuma sobreposição.
  dia("ana", "2027-08-03", "pa"),
  dia("ana", "2027-08-03", "pa2", "pendente"),
  dia("eva", "2027-08-03", "pe"),
  // Sábado 07/08: dois na Sede, mas não é dia útil.
  dia("ana", "2027-08-07", "pa"),
  dia("rui", "2027-08-07", "pr", "pendente"),
];

function montar(p: Partial<MapaFeriasAnualProps> & { centros?: MapaFeriasAnualProps["centros"] } = {}) {
  const onAbrirPedido = p.onAbrirPedido ?? vi.fn(() => true);
  render(
    <LanguageProvider>
      <MemoryRouter>
        <MapaFeriasAnual
          ano={2027}
          hoje="2027-08-02"
          pessoas={PESSOAS}
          centros={CENTROS}
          dias={DIAS}
          tiposPorId={new Map([["tf", FERIAS]])}
          feriados={{ fixos: new Set(), recorrentes: new Set() }}
          ligacaoPedidos="?subtab=pedidos"
          {...p}
          onAbrirPedido={onAbrirPedido}
        />
      </MemoryRouter>
    </LanguageProvider>,
  );
  return { onAbrirPedido };
}

const mapa = () => screen.getByRole("group", { name: /Mapa de férias de 2027/ });
const blocos = () => [...mapa().querySelectorAll<HTMLElement>("[data-bloco]")];
function bloco(nome: RegExp): HTMLElement {
  const certos = blocos().filter((el) => nome.test(el.getAttribute("aria-label") ?? ""));
  expect(certos).toHaveLength(1);
  const el = certos[0] as HTMLElement;
  expect(el).toHaveAccessibleName(nome);
  return el;
}
/** O texto das linhas por ordem: cabeçalhos dos grupos («Fora no dia») e pessoas. */
const linhas = () =>
  [...mapa().querySelectorAll<HTMLElement>("[data-fora-no-dia], [data-pessoa]")].map((el) => el.textContent ?? "");
const foco = () => document.activeElement as HTMLElement;
const tecla = (key: string, extra: Partial<KeyboardEventInit> = {}) => fireEvent.keyDown(foco(), { key, ...extra });

describe("MapaFeriasAnual", () => {
  it("agrupa as pessoas por centro (Sem centro no fim) e não esconde ninguém activo", () => {
    montar();
    const lista = linhas();
    expect(lista[0]).toMatch(/^Porto/);
    expect(lista[1]).toContain("Eva Lopes");
    expect(lista[2]).toMatch(/^Sede · Lisboa/);
    expect(lista.slice(3, 5).join("|")).toMatch(/Ana Silva.*\|.*Rui Matos/);
    expect(lista[5]).toMatch(/^Sem centro/);
    expect(lista[6]).toContain("Zé Sem Centro");
    expect(lista.join("|")).not.toContain("Saiu Há Muito");
    expect(within(mapa()).getByRole("group", { name: "Sede · Lisboa" })).toBeInTheDocument();
  });

  it("um bloco por pedido (não um elemento por dia), com os meses por cima", () => {
    montar();
    expect(within(mapa()).getAllByText(/^(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)$/i)).toHaveLength(12);
    // Ana: 02/08 e 03/08 do mesmo pedido (o aprovado ganha à alteração por decidir; o sábado não conta) = um bloco.
    expect(blocos()).toHaveLength(3);
    const ana = bloco(/^Ana Silva · Férias de 02\/08\/2027 a 03\/08\/2027 · dias úteis: 2 · aprovado/);
    expect(ana.tagName).toBe("BUTTON");
    expect(ana.style.left).not.toBe("");
    expect(ana.style.width).not.toBe("");
    // Poucos elementos: nada de 365 células por linha.
    expect(mapa().querySelectorAll("*").length).toBeLessThan(400);
  });

  it("destaca as sobreposições de 2+ pessoas DISTINTAS do mesmo centro, só leitura e com resumo", () => {
    montar();
    const sede = mapa().querySelector<HTMLElement>('[data-fora-no-dia="sede"]') as HTMLElement;
    const troco = sede.querySelector<HTMLElement>('[data-sobreposicao="por-decidir"]');
    expect(troco).toHaveAttribute("title", "02/08/2027: 2 fora (1 por decidir) · sobreposição no centro");
    expect(within(sede).getByText("Dias com sobreposição neste centro: 1")).toBeInTheDocument();
    // A linha «Fora no dia» não recebe foco nem é interativa.
    expect(sede.querySelector("[tabindex], button")).toBeNull();
    // A Ana conta uma vez no dia 03/08 (duas linhas), e a Eva é de outro centro.
    expect(sede.querySelector('[title="03/08/2027: 1 fora"]')).not.toBeNull();
    const porto = mapa().querySelector<HTMLElement>('[data-fora-no-dia="porto"]') as HTMLElement;
    expect(porto.querySelector('[title="03/08/2027: 1 fora"]')).not.toHaveAttribute("data-sobreposicao");
    // Sábado: não é dia útil, não conta.
    expect(mapa().querySelector('[title^="07/08/2027"]')).toBeNull();
    // O bloco da pessoa diz quantos dias se sobrepõem no centro.
    const ana = bloco(/^Ana Silva · .* · dias com sobreposição no centro: 1$/);
    expect(ana).toHaveAttribute("data-sobreposicao", "sim");
    expect(bloco(/^Eva Lopes/)).not.toHaveAttribute("data-sobreposicao");
  });

  it("o resumo conta só o que está carregado: fora hoje, este mês e dias com sobreposição", () => {
    montar();
    const resumo = screen.getByLabelText("Resumo do mapa");
    expect(within(resumo).getByText("Fora hoje").nextElementSibling).toHaveTextContent("2");
    expect(within(resumo).getByText("Com ausências este mês").nextElementSibling).toHaveTextContent("3");
    expect(within(resumo).getByText("Dias com sobreposição").nextElementSibling).toHaveTextContent("1");
    expect(screen.getByText(/Não há regra de cobertura mínima/)).toBeInTheDocument();
    expect(screen.queryByText(/tipo filtrado/)).not.toBeInTheDocument();
  });

  it("com o filtro Tipo activo, diz que as contagens e sobreposições são do tipo filtrado", () => {
    montar({ tipoFiltrado: "Férias" });
    const resumo = screen.getByLabelText("Resumo do mapa");
    expect(within(resumo).getByText("Dias com sobreposição (do tipo filtrado)")).toBeInTheDocument();
    expect(screen.getByText("Os números e as sobreposições referem-se só ao tipo filtrado: Férias.")).toBeInTheDocument();
  });

  it("clicar num bloco abre o pedido", () => {
    const { onAbrirPedido } = montar();
    fireEvent.click(bloco(/^Rui Matos · Férias de 02\/08\/2027 a 02\/08\/2027 · .* · pendente/));
    expect(onAbrirPedido).toHaveBeenCalledWith("pr");
    fireEvent.click(mapa());
    expect(onAbrirPedido).toHaveBeenCalledTimes(1);
  });

  it("pedido não carregado: diz para o abrir na lista de Pedidos, com a ligação", () => {
    montar({ onAbrirPedido: vi.fn(() => false) });
    fireEvent.click(bloco(/^Ana Silva · /));
    const aviso = screen.getByRole("status");
    expect(aviso).toHaveTextContent("Pedido não carregado — abra-o na lista de Pedidos.");
    expect(within(aviso).getByRole("link", { name: "Abrir Pedidos" })).toHaveAttribute("href", "/?subtab=pedidos");
  });

  it("teclado: uma só paragem entre blocos; setas mudam de bloco e de pessoa, Enter/Espaço abrem", () => {
    const { onAbrirPedido } = montar({ dias: [...DIAS, dia("ana", "2027-09-06", "pz"), dia("ana", "2027-01-04", "py")] });
    const paragens = () => mapa().querySelectorAll('[tabindex="0"]');
    expect(paragens()).toHaveLength(1);
    // Começa no primeiro bloco que acaba hoje ou depois: Eva (Porto vem primeiro).
    (paragens()[0] as HTMLElement).focus();
    expect(foco()).toHaveAccessibleName(/^Eva Lopes · /);
    tecla("ArrowDown");
    expect(foco()).toHaveAccessibleName(/^Ana Silva · Férias de 02\/08\/2027/);
    tecla("ArrowRight");
    expect(foco()).toHaveAccessibleName(/^Ana Silva · Férias de 06\/09\/2027/);
    tecla("ArrowRight"); // já é o último da Ana: fica.
    expect(foco()).toHaveAccessibleName(/^Ana Silva · Férias de 06\/09\/2027/);
    tecla("Home");
    expect(foco()).toHaveAccessibleName(/^Ana Silva · Férias de 04\/01\/2027/);
    tecla("End");
    expect(foco()).toHaveAccessibleName(/^Ana Silva · Férias de 06\/09\/2027/);
    tecla("ArrowLeft");
    expect(foco()).toHaveAccessibleName(/^Ana Silva · Férias de 02\/08\/2027/);
    tecla("ArrowDown");
    expect(foco()).toHaveAccessibleName(/^Rui Matos · /);
    // O Zé (Sem centro) não tem blocos: salta-se, e não há mais ninguém abaixo.
    tecla("ArrowDown");
    expect(foco()).toHaveAccessibleName(/^Rui Matos · /);
    tecla("Home", { ctrlKey: true });
    expect(foco()).toHaveAccessibleName(/^Eva Lopes · /);
    tecla("End", { ctrlKey: true });
    expect(foco()).toHaveAccessibleName(/^Rui Matos · /);
    tecla("Enter");
    expect(onAbrirPedido).toHaveBeenLastCalledWith("pr");
    tecla("ArrowUp");
    tecla(" ");
    expect(onAbrirPedido).toHaveBeenLastCalledWith("pa");
    expect(paragens()).toHaveLength(1);
    expect(paragens()[0]).toBe(foco());
  });

  it("sem acesso aos centros: uma só lista com toda a gente, sem sobreposições, e di-lo", () => {
    montar({ centros: null });
    const lista = linhas();
    expect(lista[0]).toMatch(/^Toda a equipa/);
    expect(lista).toHaveLength(5);
    expect(mapa().querySelector("[data-sobreposicao]")).toBeNull();
    expect(screen.getByText(/Sem acesso aos centros de trabalho/)).toBeInTheDocument();
    expect(screen.queryByText("Dias com sobreposição")).not.toBeInTheDocument();
  });

  it("quem tem dias no ano aparece mesmo arquivado ou fora da lista de pessoas", () => {
    montar({ dias: [...DIAS, dia("velho", "2027-02-01", "pv"), dia("desconhecido", "2027-02-02", "px")] });
    const lista = linhas().join("|");
    expect(lista).toContain("Saiu Há Muito");
    expect(lista).toContain("—");
  });
});
