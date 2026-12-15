import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { AssistenteRh, type PerguntaAoAssistente } from "./AssistenteRh";
import { AssistenteRhMontagem } from "./AssistenteRhMontagem";
import { ErroAssistenteRh, type RespostaPergunta } from "./motor";
import { PERGUNTA_RESUMO } from "./instrucoes";

vi.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ language: "pt" }) }));
const sessao = vi.hoisted(() => ({ aoSair: null as null | (() => void) }));
vi.mock("@/lib/hr/assistenteRh/sessao", () => ({
  escutarFimDaSessao: (f: () => void) => {
    sessao.aoSair = f;
    return () => {
      sessao.aoSair = null;
    };
  },
}));

const RESUMO = `**Fora hoje**
- Ana Silva: férias.
**À espera de decisão**
- 1 ausência no RH: [Aprovações](/rh-exemplo/assiduidade-e-ausencias?dominio=ausencias&tab=aprovacoes).
**Contratos a terminar**
- Nada a assinalar.
**Variações do mês**
- Horas: +20 %. [site](https://exemplo.com)`;

function montar(perguntar: (p: PerguntaAoAssistente) => Promise<RespostaPergunta>, opcoes: { podeCustos?: boolean } = {}) {
  const navegar = vi.fn();
  render(
    <MemoryRouter>
      <AssistenteRh chaveSessao="teste:org-1:u-1" nome="Ana" podeCustos={opcoes.podeCustos ?? false} perguntar={perguntar} aoNavegar={navegar} />
    </MemoryRouter>,
  );
  return { navegar };
}

beforeEach(() => {
  window.sessionStorage.clear();
});

describe("Assistente do RH (UI)", () => {
  it("abre o painel e pede o resumo do dia, com os chips «Leu: …» das fontes", async () => {
    const perguntar = vi.fn(async (p: PerguntaAoAssistente) => {
      p.aoUsarFerramenta({ nome: "resumo_do_dia", fonte: "pessoas_ausencias_dias", estado: "a_ler" });
      return { texto: RESUMO, truncado: false, fontes: ["pessoas_ausencias_dias", "rpc_hr_contratos_a_terminar"] };
    });
    montar(perguntar);
    fireEvent.click(screen.getByRole("button", { name: "Assistente do RH" }));
    const painel = await screen.findByRole("dialog", { name: "Assistente do RH" });
    expect(perguntar).toHaveBeenCalledTimes(1);
    expect(perguntar.mock.calls[0][0].pergunta).toBe(PERGUNTA_RESUMO);
    expect(within(painel).getByText("Resumo do dia")).toBeInTheDocument();
    expect(await within(painel).findByText("Fora hoje")).toBeInTheDocument();
    expect(within(painel).getByText("Leu: pessoas_ausencias_dias")).toBeInTheDocument();
    expect(within(painel).getByText("Leu: rpc_hr_contratos_a_terminar")).toBeInTheDocument();
    expect(within(painel).getByText(/não aprova, não pede nem grava nada/)).toBeInTheDocument();
    // A ligação externa fica texto.
    expect(within(painel).queryByRole("link", { name: "site" })).toBeNull();
    expect(within(painel).getByText(/Horas: \+20 %\. site/)).toBeInTheDocument();
    // Fechar e voltar a abrir: o resumo não se pede outra vez nesta sessão.
    fireEvent.click(within(painel).getByRole("button", { name: "Fechar" }));
    fireEvent.click(screen.getByRole("button", { name: "Assistente do RH" }));
    await screen.findByRole("dialog");
    expect(perguntar).toHaveBeenCalledTimes(1);
  });

  it("a ligação da resposta navega pelo router (não recarrega)", async () => {
    const { navegar } = montar(async () => ({ texto: RESUMO, truncado: false, fontes: [] }));
    fireEvent.click(screen.getByRole("button", { name: "Assistente do RH" }));
    const ligacao = await screen.findByRole("link", { name: "Aprovações" });
    const evento = fireEvent.click(ligacao);
    expect(evento).toBe(false); // preventDefault
    expect(navegar).toHaveBeenCalledWith("/rh-exemplo/assiduidade-e-ausencias?dominio=ausencias&tab=aprovacoes");
  });

  it("pergunta sugerida envia a pergunta; a dos custos só com permissão e só escreve no campo", async () => {
    const perguntar = vi.fn(async (p: PerguntaAoAssistente) => ({ texto: `Resposta a: ${p.pergunta}`, truncado: false, fontes: [] }));
    montar(perguntar, { podeCustos: false });
    fireEvent.click(screen.getByRole("button", { name: "Assistente do RH" }));
    await screen.findByText(/Resposta a: Faz o resumo/);
    expect(screen.queryByRole("button", { name: /Quanto custa/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Quem está de férias na próxima semana?" }));
    await screen.findByText("Resposta a: Quem está de férias na próxima semana?");
    const segunda = perguntar.mock.calls[1][0];
    expect(segunda.tier).toBe("default");
    // O histórico leva a troca anterior (a pergunta escondida do resumo e a resposta).
    expect(segunda.historico).toEqual([
      { role: "user", content: PERGUNTA_RESUMO },
      { role: "assistant", content: expect.stringContaining("Resposta a: Faz o resumo") },
    ]);
  });

  it("com permissão dos custos a sugestão escreve «Quanto custa a equipa de » no campo", async () => {
    montar(async () => ({ texto: "ok", truncado: false, fontes: [] }), { podeCustos: true });
    fireEvent.click(screen.getByRole("button", { name: "Assistente do RH" }));
    fireEvent.click(await screen.findByRole("button", { name: "Quanto custa a equipa de…" }));
    expect(screen.getByLabelText("Pergunta ao Assistente do RH…")).toHaveValue("Quanto custa a equipa de ");
  });

  it("Esc fecha e devolve o foco ao botão", async () => {
    montar(async () => ({ texto: "ok", truncado: false, fontes: [] }));
    const botao = screen.getByRole("button", { name: "Assistente do RH" });
    fireEvent.click(botao);
    const painel = await screen.findByRole("dialog");
    expect(botao).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(within(painel).getByLabelText("Pergunta ao Assistente do RH…"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(botao).toHaveFocus());
  });

  it("mostra o erro traduzido (créditos) com o texto parcial", async () => {
    montar(async () => {
      throw new ErroAssistenteRh("sem_creditos", "HTTP 402", "Parte já escrita");
    });
    fireEvent.click(screen.getByRole("button", { name: "Assistente do RH" }));
    expect(await screen.findByText(/Acabaram os créditos de IA da empresa/)).toBeInTheDocument();
    expect(screen.getByText("Parte já escrita")).toBeInTheDocument();
    // S6: sem role=alert (guardada na sessão, não se reanuncia ao reabrir); a conversa é um registo (role=log).
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("log")).toBeInTheDocument();
  });

  it("Nova conversa limpa a conversa e oferece o resumo outra vez (sem o pedir sozinho)", async () => {
    const perguntar = vi.fn(async () => ({ texto: "Resumo X", truncado: false, fontes: [] }));
    montar(perguntar);
    fireEvent.click(screen.getByRole("button", { name: "Assistente do RH" }));
    await screen.findByText("Resumo X");
    fireEvent.click(screen.getByRole("button", { name: "Nova conversa" }));
    expect(screen.queryByText("Resumo X")).toBeNull();
    expect(perguntar).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Pedir o resumo do dia" }));
    await screen.findByText("Resumo X");
    expect(perguntar).toHaveBeenCalledTimes(2);
  });

  it("a conversa fica na sessão (sessionStorage) e volta ao remontar", async () => {
    const perguntar = vi.fn(async () => ({ texto: "Guardado", truncado: false, fontes: [] }));
    const { unmount } = render(
      <MemoryRouter>
        <AssistenteRh chaveSessao="teste:org-1:u-1" nome={null} podeCustos={false} perguntar={perguntar} aoNavegar={vi.fn()} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Assistente do RH" }));
    await screen.findByText("Guardado");
    unmount();
    render(
      <MemoryRouter>
        <AssistenteRh chaveSessao="teste:org-1:u-1" nome={null} podeCustos={false} perguntar={perguntar} aoNavegar={vi.fn()} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Assistente do RH" }));
    expect(await screen.findByText("Guardado")).toBeInTheDocument();
    expect(perguntar).toHaveBeenCalledTimes(1);
  });
});

function Onde() {
  return <span data-testid="onde">{useLocation().pathname}</span>;
}

describe("Assistente do RH · acessibilidade no telemóvel (S6)", () => {
  it("ecrã inteiro: aria-modal=true e o Tab não sai do painel", async () => {
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
    try {
      montar(async () => ({ texto: "ok", truncado: false, fontes: [] }));
      fireEvent.click(screen.getByRole("button", { name: "Assistente do RH" }));
      const painel = await screen.findByRole("dialog");
      expect(painel).toHaveAttribute("aria-modal", "true");
      const focaveis = painel.querySelectorAll<HTMLElement>("button:not([disabled]), textarea");
      const ultimo = focaveis[focaveis.length - 1];
      ultimo.focus();
      fireEvent.keyDown(ultimo, { key: "Tab" });
      expect(document.activeElement).toBe(focaveis[0]);
    } finally {
      window.matchMedia = original;
    }
  });

  it("computador: aria-modal=false", async () => {
    montar(async () => ({ texto: "ok", truncado: false, fontes: [] }));
    fireEvent.click(screen.getByRole("button", { name: "Assistente do RH" }));
    expect(await screen.findByRole("dialog")).toHaveAttribute("aria-modal", "false");
  });
});

describe("Assistente do RH · sair da sessão (S7)", () => {
  it("SIGNED_OUT apaga todas as conversas do assistente (e só essas), em qualquer página", async () => {
    window.sessionStorage.setItem("olyvia:rh-assistente:v1:org-1:u-1", "{}");
    window.sessionStorage.setItem("olyvia:rh-assistente:v1:org-2:u-1", "{}");
    window.sessionStorage.setItem("outra:coisa", "fica");
    render(
      <MemoryRouter initialEntries={["/negocios"]}>
        <AssistenteRhMontagem Componente={() => null} />
      </MemoryRouter>,
    );
    expect(sessao.aoSair).toBeTypeOf("function");
    act(() => sessao.aoSair?.());
    expect(window.sessionStorage.getItem("olyvia:rh-assistente:v1:org-1:u-1")).toBeNull();
    expect(window.sessionStorage.getItem("olyvia:rh-assistente:v1:org-2:u-1")).toBeNull();
    expect(window.sessionStorage.getItem("outra:coisa")).toBe("fica");
  });
});

describe("Assistente do RH · onde aparece", () => {
  const Falso = () => <button type="button">ASSISTENTE</button>;
  const em = (caminho: string) =>
    render(
      <MemoryRouter initialEntries={[caminho]}>
        <Routes>
          <Route path="*" element={<Onde />} />
        </Routes>
        <AssistenteRhMontagem Componente={Falso} />
      </MemoryRouter>,
    );

  it.each(["/rh-exemplo/pessoas", "/rh-exemplo/assiduidade-e-ausencias", "/rh-exemplo/processamento-salarial", "/rh-exemplo/pessoas/abc"])("aparece em %s", async (c) => {
    em(c);
    expect(await screen.findByText("ASSISTENTE")).toBeInTheDocument();
  });

  it.each(["/rh-exemplo/ausencias", "/rh-exemplo/assiduidade", "/rh-exemplo/documentos", "/rh-exemplo/meus-equipamentos", "/rh-exemplo/minhas-denuncias", "/rh-exemplo/portal-colaborador/tok", "/negocios"])(
    "não aparece em %s («A minha área», portal público, fora do RH)",
    async (c) => {
      em(c);
      await act(async () => undefined);
      expect(screen.getByTestId("onde")).toHaveTextContent(c);
      expect(screen.queryByText("ASSISTENTE")).toBeNull();
    },
  );
});
