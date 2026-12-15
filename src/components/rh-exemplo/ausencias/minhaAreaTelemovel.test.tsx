/**
 * «A minha área» no telemóvel (< 768 px): a lista de pedidos em cartões, o contador em duas colunas, o calendário um mês
 * de cada vez e os botões das folhas numa barra fixa no fundo. Só aspeto: os mesmos dados e os mesmos handlers.
 * `useIsMobile` é simulado (em jsdom o matchMedia dá sempre falso, por isso os outros testes continuam a ver a tabela).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

vi.mock("@/hooks/useTranslation", () => ({
  useTranslation: () => ({
    t: (chave: string, params?: Record<string, string | number>) => (params ? `${chave} ${JSON.stringify(params)}` : chave),
    language: "pt",
  }),
}));
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const ecra = vi.hoisted(() => ({ movel: true }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => ecra.movel }));

import { PedidosLista } from "@/components/rh-exemplo/ausencias/PedidosLista";
import { AusenciasContador } from "@/components/rh-exemplo/ausencias/AusenciasContador";
import { CalendarioAnual } from "@/components/rh-exemplo/ausencias/CalendarioAnual";
import { PedirAlteracaoSheet } from "@/components/rh-exemplo/ausencias/PedirAlteracaoSheet";
import { PedidoDetalheSheet } from "@/components/rh-exemplo/ausencias/PedidoDetalheSheet";
import { SEM_FERIADOS } from "@/components/rh-exemplo/lib/ausencias";
import type { AusenciaDia, AusenciaPedido, AusenciaSaldo, AusenciaTipo } from "@/components/rh-exemplo/tiposAusencias";

const TIPO = {
  id: "t1", organization_id: "o", codigo: "FER", nome: "Férias", descricao: null, categoria: "ferias", cor: "#7c3aed",
  remunerada: true, desconta_saldo: true, conta_minimo_legal: true, exige_aprovacao_chefia: true, exige_aprovacao_rh: true,
  exige_justificacao: false, justificacao_sensivel: false, permite_meio_dia: true, inclui_fim_de_semana: false,
  inclui_feriados: false, antecedencia_minima_dias: 0, unidade_apresentacao: "dia", activo: true,
} as unknown as AusenciaTipo;
const TIPOS = new Map([[TIPO.id, TIPO]]);

function pedido(sobre: Partial<AusenciaPedido> = {}): AusenciaPedido {
  return {
    id: "p1", organization_id: "o", pessoa_id: "x", tipo_id: "t1", vinculo_id: null, data_inicio: "2030-02-04",
    data_fim: "2030-02-08", meio_dia_inicio: false, meio_dia_fim: false, hora_inicio: null, hora_fim: null,
    dias_solicitados: 5, estado: "pendente_chefia", aprovador_chefia_pessoa_id: null, criado_por_pessoa_id: null,
    origem: "ficha", schedule_item_id: null, periodo_inicio: "2030-01-01", periodo_fim: "2030-12-31",
    created_at: "2030-01-10T10:00:00Z", substitui_pedido_id: null, ...sobre,
  } as AusenciaPedido;
}

beforeEach(() => {
  ecra.movel = true;
});

describe("Pedidos no telemóvel", () => {
  it("mostra cartões (tipo, datas, dias, estado) em vez da tabela, e «Abrir» com 44 px chama o mesmo handler", () => {
    const onAbrir = vi.fn();
    render(<PedidosLista pedidos={[pedido()]} tiposPorId={TIPOS} vazioTexto="vazio" onAbrir={onAbrir} />);
    expect(screen.queryByRole("table")).toBeNull();
    const cartao = screen.getByTestId("pedido-cartao-p1");
    expect(within(cartao).getByText("Férias")).toBeTruthy();
    expect(within(cartao).getByText("2030-02-04 → 2030-02-08")).toBeTruthy();
    expect(within(cartao).getByText("hr.ausencias.estado.pendente_chefia")).toBeTruthy();
    const abrir = within(cartao).getByRole("button", { name: "hr.ausencias.lista.abrir" });
    expect(abrir.className).toContain("min-h-11");
    fireEvent.click(abrir);
    expect(onAbrir).toHaveBeenCalledWith("p1");
  });

  it("no computador continua a ser a tabela", () => {
    ecra.movel = false;
    render(<PedidosLista pedidos={[pedido()]} tiposPorId={TIPOS} vazioTexto="vazio" onAbrir={vi.fn()} />);
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.queryByTestId("pedido-cartao-p1")).toBeNull();
  });
});

describe("Contador no telemóvel", () => {
  const SALDO: AusenciaSaldo = {
    pessoa_id: "x", organization_id: "o", tipo_id: "t1", periodo_inicio: "2030-01-01",
    adquiridos: 24, ajustes: 2, utilizados: 3, pendentes: 5, disponiveis: 16,
  };

  it("os quatro números ficam em 2 colunas (4 a partir de sm) e «ver ajustes» tem 44 px de toque", () => {
    const onVerAjustes = vi.fn();
    const { container } = render(
      <AusenciasContador saldos={[SALDO]} tiposPorId={TIPOS} periodoInicio="2030-01-01" recusado={false} onVerAjustes={onVerAjustes} />,
    );
    const dl = container.querySelector("dl");
    expect(dl?.className).toContain("grid-cols-2");
    expect(dl?.className).toContain("sm:grid-cols-4");
    const ver = screen.getByRole("button", { name: "hr.ausencias.contador.verAjustes" });
    expect(ver.className).toContain("h-11 w-11");
    expect(ver.className).toContain("sm:h-5 sm:w-5");
    fireEvent.click(ver);
    expect(onVerAjustes).toHaveBeenCalledWith("t1");
  });
});

describe("Calendário anual no telemóvel", () => {
  const DIA_MARCADO: AusenciaDia = {
    id: "d1", pedido_id: "p9", pessoa_id: "x", organization_id: "o", tipo_id: "t1", data: "2030-03-12", fraccao_dia: 1,
    conta_saldo: true, e_feriado: false, e_fim_semana: false, periodo_inicio: "2030-01-01", estado: "aprovado",
  } as AusenciaDia;

  function montar(extra: { onEscolherDiaLivre?: (iso: string) => void; onAbrirPedido?: (id: string) => void } = {}) {
    return render(
      <CalendarioAnual ano={2030} dias={[DIA_MARCADO]} tiposPorId={TIPOS} feriados={SEM_FERIADOS} {...extra} />,
    );
  }

  it("mostra um mês de cada vez, com setas de 44 px dentro do ano", () => {
    montar();
    // Fora do ano corrente começa em janeiro.
    expect(screen.getAllByRole("grid")).toHaveLength(1);
    expect(screen.getByRole("grid", { name: "janeiro 2030" })).toBeTruthy();
    const anterior = screen.getByRole("button", { name: "hr.ausencias.calendario.mesAnterior" });
    const seguinte = screen.getByRole("button", { name: "hr.ausencias.calendario.mesSeguinte" });
    expect(anterior.className).toContain("h-11 w-11");
    expect(seguinte.className).toContain("h-11 w-11");
    // aria-disabled (nao disabled nativo): o foco nao se perde ao chegar ao limite, e o clique nao faz nada.
    expect(anterior.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(anterior);
    expect(screen.getByRole("grid", { name: "janeiro 2030" })).toBeTruthy();
    fireEvent.click(seguinte);
    expect(screen.getByRole("grid", { name: "fevereiro 2030" })).toBeTruthy();
    expect(screen.getAllByRole("grid")).toHaveLength(1);
    for (let i = 0; i < 10; i += 1) fireEvent.click(seguinte);
    expect(screen.getByRole("grid", { name: "dezembro 2030" })).toBeTruthy();
    expect(seguinte.getAttribute("aria-disabled")).toBe("true");
    expect((seguinte as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(seguinte);
    expect(screen.getByRole("grid", { name: "dezembro 2030" })).toBeTruthy();
  });

  it("mostra as iniciais dos dias da semana pela locale (só no telemóvel)", () => {
    const { container } = montar();
    const fila = container.querySelector('[aria-hidden="true"].grid-cols-7');
    expect(fila?.children).toHaveLength(7);
    ecra.movel = false;
  });

  it("o teclado atravessa meses: 31/jan + seta direita mostra fevereiro e foca 01/fev", async () => {
    const { container } = montar({ onEscolherDiaLivre: vi.fn() });
    const ultimo = container.querySelector<HTMLButtonElement>('[data-iso="2030-01-31"]') as HTMLButtonElement;
    ultimo.focus();
    fireEvent.keyDown(ultimo, { key: "ArrowRight" });
    expect(screen.getByRole("grid", { name: "fevereiro 2030" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.getAttribute("data-iso")).toBe("2030-02-01"));
  });

  it("os dias têm 40 px e o toque num dia livre chama o mesmo handler, com a data", () => {
    const onEscolherDiaLivre = vi.fn();
    const { container } = montar({ onEscolherDiaLivre });
    fireEvent.click(screen.getByRole("button", { name: "hr.ausencias.calendario.mesSeguinte" }));
    const dia = container.querySelector<HTMLButtonElement>('[data-iso="2030-02-05"]');
    expect(dia).toBeTruthy();
    expect(dia?.className).toContain("h-10");
    fireEvent.click(dia as HTMLButtonElement);
    expect(onEscolherDiaLivre).toHaveBeenCalledWith("2030-02-05");
  });

  it("o toque num dia com ausência abre o pedido, como no computador", () => {
    const onAbrirPedido = vi.fn();
    const { container } = montar({ onAbrirPedido });
    const seguinte = screen.getByRole("button", { name: "hr.ausencias.calendario.mesSeguinte" });
    fireEvent.click(seguinte);
    fireEvent.click(seguinte);
    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-iso="2030-03-12"]') as HTMLButtonElement);
    expect(onAbrirPedido).toHaveBeenCalledWith("p9");
  });

  it("no computador mostra o ano inteiro (12 meses) sem setas", () => {
    ecra.movel = false;
    montar();
    expect(screen.getAllByRole("grid")).toHaveLength(12);
    expect(screen.queryByRole("button", { name: "hr.ausencias.calendario.mesSeguinte" })).toBeNull();
  });
});

describe("Folhas: barra de ações fixa no fundo", () => {
  it("«Pedir alteração» põe os mesmos dois botões numa barra sticky com a zona segura e 44 px", () => {
    const onFechar = vi.fn();
    render(
      <PedirAlteracaoSheet
        aberto
        onFechar={onFechar}
        pedidoOriginal={pedido({ estado: "aprovado" })}
        tipo={TIPO}
        saldos={[]}
        direitos={[]}
        feriados={SEM_FERIADOS}
        pessoaNome="Ana"
        saving={false}
        onPedir={vi.fn().mockResolvedValue(null)}
      />,
    );
    const submeter = screen.getByRole("button", { name: "hr.ausencias.alteracao.submeter" });
    const cancelar = screen.getByRole("button", { name: "common.cancel" });
    const barra = submeter.parentElement as HTMLElement;
    expect(cancelar.parentElement).toBe(barra);
    expect(barra.className).toContain("sticky");
    expect(barra.className).toContain("bottom-0");
    expect(barra.className).toContain("env(safe-area-inset-bottom)");
    expect(barra.className).toContain("[&>button]:min-h-11");
    // A partir de sm volta a ser a fila simples de antes.
    expect(barra.className).toContain("sm:static");
    fireEvent.click(cancelar);
    expect(onFechar).toHaveBeenCalled();
  });
});

describe("Detalhe do pedido: barra de decisões no telemóvel", () => {
  function montarDetalhe(permissoes: { pedirOutros: boolean }) {
    const onDecidirChefia = vi.fn().mockResolvedValue(null);
    render(
      <PedidoDetalheSheet
        pedido={pedido({ estado: "pendente_chefia" })}
        decisoes={[]}
        tipo={TIPO}
        pessoaNome="Ana"
        permissoes={{ aprovarChefia: true, aprovarRh: false, editarHistorico: false, verJustificacao: false, pedirOutros: permissoes.pedirOutros }}
        souOAutor={false}
        saving={false}
        onFechar={vi.fn()}
        onDecidirChefia={onDecidirChefia}
        onDecidirRh={vi.fn()}
        onCancelar={vi.fn()}
        onCorrigirAprovado={vi.fn()}
        onVerMotivo={vi.fn().mockResolvedValue(null)}
      />,
    );
    const aprovar = screen.getByRole("button", { name: "hr.ausencias.accao.aprovarComoChefia" });
    const barra = aprovar.parentElement?.parentElement as HTMLElement;
    return { aprovar, barra, onDecidirChefia, folha: screen.getByRole("dialog") };
  }

  it("com decisões e sem zona destrutiva: barra sticky com 44 px, a encostar ao fundo (sem padding de baixo)", async () => {
    const { aprovar, barra, onDecidirChefia, folha } = montarDetalhe({ pedirOutros: false });
    expect(screen.queryByRole("button", { name: "hr.ausencias.accao.cancelar" })).toBeNull();
    expect(barra.className).toContain("sticky");
    expect(barra.className).toContain("env(safe-area-inset-bottom)");
    expect(barra.className).toContain("[&_button]:min-h-11");
    expect(barra.contains(screen.getByRole("button", { name: "hr.ausencias.accao.recusar" }))).toBe(true);
    expect(folha.className).toContain("max-sm:pb-0");
    fireEvent.click(aprovar);
    await waitFor(() => expect(onDecidirChefia).toHaveBeenCalledWith({ pedidoId: "p1", resultado: "aprovado" }));
  });

  it("com zona destrutiva: a barra continua sticky, «Cancelar» fica fora dela e a folha mantém o padding", () => {
    const { barra, folha } = montarDetalhe({ pedirOutros: true });
    const cancelar = screen.getByRole("button", { name: "hr.ausencias.accao.cancelar" });
    expect(barra.className).toContain("sticky");
    expect(barra.contains(cancelar)).toBe(false);
    expect(folha.className).not.toContain("max-sm:pb-0");
  });
});
