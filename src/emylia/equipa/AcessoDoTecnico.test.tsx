// 10/12: a secção «Acesso à Olyvia» na janela do técnico: o estado lido (lerAcesso) e o próximo passo de cada estado.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AcessoDoTecnico } from "./AcessoDoTecnico";
import { diferencaDeEmail, lerAcesso, type FonteAcesso } from "./estadoAcessoTecnico";
import type { AcessoTecnico } from "./acessosTecnicos";
import type { ContaDaEquipa } from "./contasEquipa";

afterEach(cleanup);

const AGORA = new Date("2026-12-10T10:00:00Z");
const linha = (p: Partial<AcessoTecnico>): AcessoTecnico => ({
  pessoaId: "p1", nome: "Rui Pinto", email: "rui@exemplo.pt", tipo: "tecnico_fora", estado: "pendente",
  criadoEm: "2026-12-09T10:00:00Z", expiraEm: "2026-12-23T10:00:00Z", aceiteEm: null, ultimoAcesso: null, contaPropria: null, ...p,
});
const conta = (p: Partial<ContaDaEquipa> = {}): ContaDaEquipa => ({
  utilizadorId: "u1", email: "rui@exemplo.pt", ativa: true, funcaoId: "f-gestor", funcaoNome: "Gestor de obra",
  ultimoAcesso: null, podeMudarFuncao: true, podeDesativar: true, ...p,
});

describe("lerAcesso: os quatro estados", () => {
  it("sem linha: sem acesso", () => {
    const a = lerAcesso(null, null, AGORA);
    expect(a.estado).toBe("sem");
    expect(a.tipo).toBeNull();
  });

  it("técnico de fora: link por abrir = convite enviado; passado o prazo diz para mandar outro", () => {
    const a = lerAcesso(linha({}), null, AGORA);
    expect(a).toMatchObject({ estado: "convite", tipo: "fora", funcao: "Técnico de fora", linkPorAbrir: true, podeDesativar: true });
    expect(a.detalhe).toMatch(/vale até 23 de dezembro/);
    expect(lerAcesso(linha({ expiraEm: "2026-12-01T00:00:00Z" }), null, AGORA).detalhe).toMatch(/passou do prazo/);
  });

  it("técnico de fora: aceite = ativo; tirado = sem acesso (pode dar outro)", () => {
    expect(lerAcesso(linha({ estado: "ativo", ultimoAcesso: "2026-12-05T08:00:00Z" }), null, AGORA)).toMatchObject({ estado: "ativo", detalhe: "Entrou a 5 de dezembro." });
    const t = lerAcesso(linha({ estado: "tirado" }), null, AGORA);
    expect(t.estado).toBe("sem");
    expect(t.email).toBe("rui@exemplo.pt");
  });

  it("conta da empresa que nunca entrou = convite enviado; com a função da conta", () => {
    const a = lerAcesso(linha({ tipo: "conta", estado: "conta", expiraEm: null }), conta(), AGORA);
    expect(a).toMatchObject({ estado: "convite", tipo: "empresa", funcao: "Gestor de obra", funcaoId: "f-gestor", contaId: "u1", linkPorAbrir: false, podeMudarFuncao: true });
    const p = lerAcesso(linha({ tipo: "primeira_entrada", estado: "pendente" }), conta(), AGORA);
    expect(p.linkPorAbrir).toBe(true);
    expect(p.detalhe).toMatch(/primeira entrada por abrir/);
  });

  it("conta da empresa que já entrou = ativa; desativada = desativado (sem mudar a função)", () => {
    expect(lerAcesso(linha({ tipo: "conta", estado: "conta", ultimoAcesso: "2026-12-08T08:00:00Z" }), conta(), AGORA).estado).toBe("ativo");
    expect(lerAcesso(linha({ tipo: "primeira_entrada", estado: "ativo" }), conta(), AGORA).estado).toBe("ativo");
    const d = lerAcesso(linha({ tipo: "conta", estado: "conta" }), conta({ ativa: false }), AGORA);
    expect(d).toMatchObject({ estado: "desativado", podeMudarFuncao: false, podeDesativar: true });
  });
});

function fonte(p: Partial<FonteAcesso> = {}): FonteAcesso {
  return {
    aLer: false, erro: null, acesso: lerAcesso(null, null, AGORA), funcoes: [{ id: "f-gestor", nome: "Gestor de obra", codigo: "gestor" }, { id: "f-tec", nome: "Técnico de obra", codigo: "tec" }],
    podeDarConta: true, empresa: "Mudelar",
    darAcesso: vi.fn(async () => ({ ok: true as const, link: { url: "https://x.pt/acesso-tecnico/abc", primeira: false } })),
    novoLink: vi.fn(async () => ({ ok: true as const, link: { url: "https://x.pt/acesso-tecnico/novo", primeira: true } })),
    mudarFuncao: vi.fn(async () => ({ ok: true as const })), desativar: vi.fn(async () => ({ ok: true as const })),
    reativar: vi.fn(async () => ({ ok: true as const })), recarregar: vi.fn(), ...p,
  };
}

describe("diferencaDeEmail: o e-mail da ficha contra o de entrada", () => {
  it("sem acesso, sem e-mail na ficha ou o mesmo e-mail (maiúsculas à parte): nada a dizer", () => {
    expect(diferencaDeEmail(lerAcesso(null, null, AGORA), "outro@exemplo.pt")).toBeNull();
    expect(diferencaDeEmail(lerAcesso(linha({ estado: "ativo" }), null, AGORA), "")).toBeNull();
    expect(diferencaDeEmail(lerAcesso(linha({ estado: "ativo" }), null, AGORA), " Rui@Exemplo.PT ")).toBeNull();
  });
  it("diferente: mostra os dois e o que fazer (técnico de fora: tirar e dar outra vez; conta: Utilizadores e perfis)", () => {
    const f = diferencaDeEmail(lerAcesso(linha({ estado: "ativo" }), null, AGORA), "novo@exemplo.pt");
    expect(f).toMatchObject({ ficha: "novo@exemplo.pt", entra: "rui@exemplo.pt" });
    expect(f?.comoResolver).toMatch(/tire o acesso e dê-o outra vez/);
    const c = diferencaDeEmail(lerAcesso(linha({ tipo: "conta", estado: "conta" }), conta(), AGORA), "novo@exemplo.pt");
    expect(c?.comoResolver).toMatch(/Utilizadores e perfis/);
  });
});

describe("a secção na janela do técnico", () => {
  it("sem e-mail na ficha: diz para o pôr primeiro, «Dar acesso» desligado e «Pôr o e-mail» leva ao campo", () => {
    const f = fonte(), ir = vi.fn();
    render(<AcessoDoTecnico fonte={f} nome="Rui Pinto" emailFicha="" irParaEmail={ir} />);
    expect(screen.getByText(/ponha primeiro o e-mail de Rui na ficha/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Dar acesso a Rui/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Pôr o e-mail" }));
    expect(ir).toHaveBeenCalled();
  });

  it("com o e-mail escrito mas por gravar: pede para gravar primeiro", () => {
    render(<AcessoDoTecnico fonte={fonte()} nome="Rui Pinto" emailFicha="rui@exemplo.pt" emailPorGravar irParaEmail={() => {}} />);
    expect(screen.getByText(/Grave a ficha primeiro/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Dar acesso a Rui/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("com e-mail na ficha: «Dar acesso» usa esse e-mail sem o pedir; cria com a função escolhida e mostra o link", async () => {
    const f = fonte();
    render(<AcessoDoTecnico fonte={f} nome="Rui Pinto" emailFicha=" rui@exemplo.pt " />);
    expect(screen.getByText("Sem acesso")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Dar acesso a Rui/ }));
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("rui@exemplo.pt")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Função"), { target: { value: "f-tec" } });
    expect(screen.getByText(/Fica com a conta da empresa/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Criar o acesso/ }));
    await waitFor(() => expect(f.darAcesso).toHaveBeenCalledWith({ email: "rui@exemplo.pt", funcaoId: "f-tec" }));
    expect(await screen.findByLabelText("O link do acesso")).toBeTruthy();
  });

  it("dentro do formulário da janela, criar o acesso não grava a ficha", async () => {
    const f = fonte();
    const gravar = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(<form onSubmit={gravar}><AcessoDoTecnico fonte={f} nome="Rui Pinto" emailFicha="rui@exemplo.pt" /></form>);
    fireEvent.click(screen.getByRole("button", { name: /Dar acesso/ }));
    fireEvent.click(screen.getByRole("button", { name: /Criar o acesso/ }));
    await waitFor(() => expect(f.darAcesso).toHaveBeenCalledWith({ email: "rui@exemplo.pt", funcaoId: "" }));
    expect(gravar).not.toHaveBeenCalled();
  });

  it("e-mail da ficha diferente do de entrada: avisa e não troca o login", () => {
    const f = fonte({ acesso: lerAcesso(linha({ tipo: "conta", estado: "conta", ultimoAcesso: "2026-12-08T08:00:00Z" }), conta(), AGORA) });
    render(<AcessoDoTecnico fonte={f} nome="Rui Pinto" emailFicha="novo@exemplo.pt" />);
    const nota = screen.getByRole("note");
    expect(nota.textContent).toMatch(/novo@exemplo\.pt/);
    expect(nota.textContent).toMatch(/Entra com: rui@exemplo\.pt/);
    expect(f.mudarFuncao).not.toHaveBeenCalled();
  });

  it("convite enviado: o próximo passo é mandar outro link; mudar a função pede «Guardar a função»", async () => {
    const f = fonte({ acesso: lerAcesso(linha({ tipo: "primeira_entrada", estado: "pendente" }), conta(), AGORA) });
    render(<AcessoDoTecnico fonte={f} nome="Rui Pinto" emailFicha="rui@exemplo.pt" />);
    expect(screen.getByText("Convite enviado")).toBeTruthy();
    expect(screen.queryByRole("note")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Mandar outro link/ }));
    await waitFor(() => expect(f.novoLink).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText("Mudar a função"), { target: { value: "f-tec" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar a função" }));
    await waitFor(() => expect(f.mudarFuncao).toHaveBeenCalledWith("f-tec"));
  });

  it("ativo (técnico de fora): tirar o acesso pede confirmação", async () => {
    const f = fonte({ acesso: lerAcesso(linha({ estado: "ativo" }), null, AGORA) });
    render(<AcessoDoTecnico fonte={f} nome="Rui Pinto" emailFicha="rui@exemplo.pt" />);
    expect(screen.getByText("Ativo")).toBeTruthy();
    expect(screen.queryByLabelText("Mudar a função")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Tirar o acesso/ }));
    expect(f.desativar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sim, tirar o acesso" }));
    await waitFor(() => expect(f.desativar).toHaveBeenCalled());
  });

  it("desativado: o próximo passo é reativar; o erro da base aparece", async () => {
    const f = fonte({
      acesso: lerAcesso(linha({ tipo: "conta", estado: "conta" }), conta({ ativa: false }), AGORA),
      reativar: vi.fn(async () => ({ ok: false as const, erro: "A sua conta não pode gerir esta pessoa." })),
    });
    render(<AcessoDoTecnico fonte={f} nome="Rui Pinto" emailFicha="rui@exemplo.pt" />);
    expect(screen.getByText("Desativado")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Reativar a conta/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/não pode gerir/);
  });

  it("todos os botões têm pelo menos 44 px (min-h-11)", () => {
    const { unmount } = render(<AcessoDoTecnico fonte={fonte({ acesso: lerAcesso(linha({ tipo: "conta", estado: "conta" }), conta(), AGORA) })} nome="Rui Pinto" emailFicha="rui@exemplo.pt" />);
    for (const b of screen.getAllByRole("button")) expect(b.className).toMatch(/min-h-11|h-11/);
    unmount();
    render(<AcessoDoTecnico fonte={fonte()} nome="Rui Pinto" emailFicha="" irParaEmail={() => {}} />);
    for (const b of screen.getAllByRole("button")) expect(b.className).toMatch(/min-h-11|h-11/);
  });
});
