// P6: «Documentos e fotos» no detalhe de um ativo, de uma licença e de uma linha. Lista, envia, abre e remove. Quem só vê não tem o formulário; quem não vê custos não
// tem a fatura nem o contrato (a base nem os manda); o envio e o resultado anunciam-se; os erros da Edge Function aparecem traduzidos.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { AnexoPatrimonio } from "./lib/anexos";

const m = vi.hoisted(() => ({
  enviar: vi.fn(), descartarEnvio: vi.fn(), limparErros: vi.fn(), ver: vi.fn(), remover: vi.fn(),
  envios: {} as Record<string, { tipo: string; nome: string; fase: string; progresso: number; codigoErro: string | null }>,
}));
vi.mock("@/hooks/ativos/useAnexarPatrimonio", () => ({
  useAnexarPatrimonio: () => ({ envios: m.envios, enviar: m.enviar, descartarEnvio: m.descartarEnvio, limparErros: m.limparErros }),
}));
vi.mock("@/hooks/ativos/useAnexosPatrimonio", () => ({ useAnexosPatrimonio: () => ({ ver: m.ver, remover: m.remover }) }));

import { AnexosPatrimonioSecao } from "./AnexosPatrimonioSecao";

const FATURA: AnexoPatrimonio = { id: "f1", tipo: "fatura", nomeOriginal: "fatura-2026.pdf", mime: "application/pdf", tamanho: 204800, criadoEm: "2026-11-02T10:00:00Z" };
const FOTO: AnexoPatrimonio = { id: "p1", tipo: "foto", nomeOriginal: "frente.jpg", mime: "image/jpeg", tamanho: 1572864, criadoEm: "2026-11-03T10:00:00Z" };

interface Opcoes { alvo?: "ativo" | "licenca" | "linha"; anexos?: AnexoPatrimonio[] | null; podeEditar?: boolean; podeVerCustos?: boolean }
const arvore = ({ alvo = "ativo", anexos = [FATURA, FOTO], podeEditar = true, podeVerCustos = true }: Opcoes = {}, alvoId = "a1") => (
  <LanguageProvider>
    <AnexosPatrimonioSecao alvo={alvo} alvoId={alvoId} anexos={anexos} podeEditar={podeEditar} podeVerCustos={podeVerCustos} />
  </LanguageProvider>
);
function abrir(opcoes: Opcoes = {}) {
  return render(arvore(opcoes));
}
const ficheiro = (nome = "termo.pdf", tipo = "application/pdf") => new File([new Uint8Array(500)], nome, { type: tipo });
const escolher = (f: File) => fireEvent.change(screen.getByLabelText(/Ficheiro/), { target: { files: [f] } });

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.enviar.mockReset().mockResolvedValue({ ok: true, codigo: null, anexo: FOTO });
  m.descartarEnvio.mockReset();
  m.limparErros.mockReset();
  m.ver.mockReset().mockResolvedValue({ ok: true, codigo: null });
  m.remover.mockReset().mockResolvedValue({ ok: true, codigo: null });
  for (const k of Object.keys(m.envios)) delete m.envios[k];
});
afterEach(cleanup);

describe("AnexosPatrimonioSecao", () => {
  it("não mostra nada se a base não mandou a lista (base antiga ou sem acesso): nada de promessas vazias", () => {
    const { container } = abrir({ anexos: null });
    expect(container).toBeEmptyDOMElement();
  });

  it("lista os documentos com o tipo, o nome, o tamanho e a data, cada um com «Abrir» e «Remover» próprios", () => {
    abrir();
    expect(screen.getByRole("heading", { name: "Documentos e fotos" })).toBeInTheDocument();
    const itens = screen.getAllByRole("listitem");
    expect(itens).toHaveLength(2);
    expect(within(itens[0]).getByText("Fatura")).toBeInTheDocument();
    expect(within(itens[0]).getByText(/fatura-2026\.pdf/)).toBeInTheDocument();
    expect(within(itens[0]).getByText(/200 KB/)).toBeInTheDocument();
    expect(within(itens[1]).getByText("Fotografia")).toBeInTheDocument();
    expect(within(itens[1]).getByText(/1,5 MB/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir fatura-2026.pdf" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remover frente.jpg" })).toBeInTheDocument();
  });

  it("sem documentos diz que ainda não há, e quem não edita não tem o formulário nem o «Remover»", () => {
    abrir({ anexos: [], podeEditar: false });
    expect(screen.getByText("Ainda não há documentos nem fotos.")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Ficheiro/)).not.toBeInTheDocument();
    cleanup();
    abrir({ podeEditar: false });
    expect(screen.queryByRole("button", { name: /^Remover/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Abrir/ })).toHaveLength(2);
  });

  it("os tipos oferecidos: um ativo tem os nove a quem vê custos e sem fatura nem contrato a quem não vê; uma licença só fatura, contrato e outro", () => {
    abrir();
    const select = screen.getByLabelText("Tipo de documento") as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(["fatura", "contrato", "termo", "apolice", "participacao", "auto_abate", "garantia", "foto", "outro"]);
    cleanup();
    abrir({ podeVerCustos: false });
    expect([...(screen.getByLabelText("Tipo de documento") as HTMLSelectElement).options].map((o) => o.value)).not.toEqual(expect.arrayContaining(["fatura"]));
    expect([...(screen.getByLabelText("Tipo de documento") as HTMLSelectElement).options].map((o) => o.value)).toContain("participacao");
    cleanup();
    abrir({ alvo: "licenca", anexos: [] });
    expect([...(screen.getByLabelText("Tipo de documento") as HTMLSelectElement).options].map((o) => o.value)).toEqual(["fatura", "contrato", "outro"]);
  });

  it("o campo do ficheiro tem etiqueta própria com os formatos e o limite, e aceita só os formatos que a Edge Function aceita", () => {
    abrir();
    const campo = screen.getByLabelText(/Ficheiro/) as HTMLInputElement;
    expect(campo.type).toBe("file");
    expect(campo.accept).toBe("application/pdf,image/jpeg,image/png,image/webp");
    expect(screen.getByText(/PDF, JPG, PNG ou WebP, até 15 MB/)).toBeInTheDocument();
  });

  it("enviar: escolhe o tipo e o ficheiro, carrega em «Enviar documento» e envia ao alvo; depois anuncia o resultado", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Tipo de documento"), { target: { value: "termo" } });
    const f = ficheiro();
    escolher(f);
    fireEvent.click(screen.getByRole("button", { name: "Enviar documento" }));
    await waitFor(() => expect(m.enviar).toHaveBeenCalledTimes(1));
    expect(m.enviar).toHaveBeenCalledWith("ativo", "a1", "termo", f);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("termo.pdf enviado."));
  });

  it("sem ficheiro escolhido não envia e diz porquê", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Enviar documento" }));
    expect(m.enviar).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Escolha um ficheiro.");
  });

  it("uma recusa do envio mostra o erro traduzido (nunca o código) e deixa tentar de novo", async () => {
    m.enviar.mockResolvedValue({ ok: false, codigo: "anexo_formato_invalido", anexo: null });
    abrir();
    escolher(ficheiro("a.gif", "image/gif"));
    fireEvent.click(screen.getByRole("button", { name: "Enviar documento" }));
    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent(/não é um PDF nem uma imagem/);
    expect(alerta).not.toHaveTextContent("anexo_formato_invalido");
    expect(screen.getByRole("button", { name: "Enviar documento" })).not.toBeDisabled();
  });

  it("uma recusa por permissão diz «sem permissão», e um erro desconhecido cai no texto geral", async () => {
    m.enviar.mockResolvedValueOnce({ ok: false, codigo: "sem_permissao", anexo: null });
    abrir();
    escolher(ficheiro());
    fireEvent.click(screen.getByRole("button", { name: "Enviar documento" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/permissão/);
    m.enviar.mockResolvedValueOnce({ ok: false, codigo: "qualquer_coisa", anexo: null });
    fireEvent.click(screen.getByRole("button", { name: "Enviar documento" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/Não foi possível enviar/));
  });

  it("enquanto envia, o botão fica desligado (um envio de cada vez) e o estado anuncia-se", async () => {
    let acabar: (v: unknown) => void = () => undefined;
    m.enviar.mockReturnValue(new Promise((r) => { acabar = r; }));
    abrir();
    escolher(ficheiro());
    fireEvent.click(screen.getByRole("button", { name: "Enviar documento" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /A enviar/ })).toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: /A enviar/ }));
    expect(m.enviar).toHaveBeenCalledTimes(1);
    acabar({ ok: true, codigo: null, anexo: FOTO });
    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar documento" })).not.toBeDisabled());
  });

  it("abrir pede o URL assinado à Edge Function (nunca há ligação directa ao ficheiro) e um erro diz-se", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Abrir fatura-2026.pdf" }));
    await waitFor(() => expect(m.ver).toHaveBeenCalledWith("f1"));
    expect(document.querySelector("a[href*='storage']")).toBeNull();
    m.ver.mockResolvedValueOnce({ ok: false, codigo: "sem_permissao" });
    fireEvent.click(screen.getByRole("button", { name: "Abrir frente.jpg" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/permissão/);
  });

  it("remover pede confirmação (duas etapas), e só depois chama a Edge Function; cancelar não chama", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Remover frente.jpg" }));
    expect(m.remover).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar remoção de frente.jpg" }));
    expect(m.remover).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Remover frente.jpg" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remover frente.jpg" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar remoção de frente.jpg" }));
    await waitFor(() => expect(m.remover).toHaveBeenCalledWith("p1"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Documento removido."));
  });

  it("remover a participação de um ativo desativado é recusado pela base e o ecrã diz porquê", async () => {
    m.remover.mockResolvedValue({ ok: false, codigo: "anexo_ativo_desativado" });
    abrir({ anexos: [{ ...FOTO, id: "pp", tipo: "participacao", nomeOriginal: "participacao.pdf" }] });
    fireEvent.click(screen.getByRole("button", { name: "Remover participacao.pdf" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar remoção de participacao.pdf" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/já está desativado/);
  });

  it("um envio em erro (de uma sessão anterior do hook) mostra-se e pode descartar-se", () => {
    m.envios["e1"] = { tipo: "foto", nome: "velha.jpg", fase: "erro", progresso: 0, codigoErro: "anexo_demasiado_grande" };
    abrir();
    expect(screen.getByRole("alert")).toHaveTextContent(/mais de 15 MB/);
    fireEvent.click(screen.getByRole("button", { name: /Dispensar/ }));
    expect(m.descartarEnvio).toHaveBeenCalledWith("e1");
  });

  it("escolher outro ficheiro limpa o erro antigo (o do ecrã e o que o hook guardou), e um envio que correu também", async () => {
    m.enviar.mockResolvedValueOnce({ ok: false, codigo: "anexo_formato_invalido", anexo: null });
    abrir();
    escolher(ficheiro("a.gif", "image/gif"));
    fireEvent.click(screen.getByRole("button", { name: "Enviar documento" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    m.limparErros.mockClear();
    escolher(ficheiro("b.pdf"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(m.limparErros).toHaveBeenCalledTimes(1);
    m.limparErros.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Enviar documento" }));
    await waitFor(() => expect(m.enviar).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(m.limparErros).toHaveBeenCalled());
  });

  it("depois de remover, o foco vai para o título da secção (o botão que se carregou desaparece)", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Remover frente.jpg" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar remoção de frente.jpg" }));
    await waitFor(() => expect(m.remover).toHaveBeenCalledWith("p1"));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Documentos e fotos" })).toHaveFocus());
  });

  it("se a remoção falha, o foco volta ao botão «Remover» desse documento", async () => {
    m.remover.mockResolvedValue({ ok: false, codigo: "sem_permissao" });
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Remover frente.jpg" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar remoção de frente.jpg" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/permissão/);
    await waitFor(() => expect(screen.getByRole("button", { name: "Remover frente.jpg" })).toHaveFocus());
  });

  it("ao abrir a confirmação o foco passa a «Confirmar», e ao cancelar volta a «Remover»", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Remover frente.jpg" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Confirmar remoção de frente.jpg" })).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "Cancelar remoção de frente.jpg" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Remover frente.jpg" })).toHaveFocus());
  });

  it("trocar de ativo sem desmontar não leva o ficheiro escolhido para o outro (a secção recomeça por alvo)", () => {
    const { rerender } = abrir();
    const f = ficheiro();
    escolher(f);
    expect((screen.getByLabelText(/Ficheiro/) as HTMLInputElement).files).toHaveLength(1);
    rerender(arvore({}, "a2"));
    expect((screen.getByLabelText(/Ficheiro/) as HTMLInputElement).files).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Enviar documento" }));
    expect(m.enviar).not.toHaveBeenCalled();
  });

  it("se a permissão de custos desaparece, o tipo escolhido que era de custos reajusta-se a um que ainda se oferece", () => {
    const { rerender } = abrir();
    fireEvent.change(screen.getByLabelText("Tipo de documento"), { target: { value: "fatura" } });
    expect((screen.getByLabelText("Tipo de documento") as HTMLSelectElement).value).toBe("fatura");
    rerender(arvore({ podeVerCustos: false }));
    const select = screen.getByLabelText("Tipo de documento") as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).not.toContain("fatura");
    expect(select.value).toBe("outro");
  });

  it("há um só aviso de estado, sempre montado: o «enviado» e o «removido» substituem-se um ao outro", async () => {
    abrir();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    escolher(ficheiro());
    fireEvent.click(screen.getByRole("button", { name: "Enviar documento" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("termo.pdf enviado."));
    fireEvent.click(screen.getByRole("button", { name: "Remover frente.jpg" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar remoção de frente.jpg" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Documento removido."));
    expect(screen.getByRole("status")).not.toHaveTextContent("enviado");
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it("o progresso mostra-se numa barra (progress) e a percentagem não vai para o aviso que o leitor de ecrã lê", async () => {
    m.envios["e1"] = { tipo: "foto", nome: "termo.pdf", fase: "a_enviar", progresso: 37, codigoErro: null };
    m.enviar.mockReturnValue(new Promise(() => undefined));
    abrir();
    escolher(ficheiro());
    fireEvent.click(screen.getByRole("button", { name: "Enviar documento" }));
    const barra = await screen.findByRole("progressbar");
    expect(barra).toHaveAttribute("value", "37");
    expect(barra).toHaveAccessibleName(/termo\.pdf/);
    expect(screen.getByRole("status")).toHaveTextContent("A enviar…");
    expect(screen.getByRole("status")).not.toHaveTextContent("37");
  });

  it("o tamanho e a data seguem a língua: em inglês o ponto decimal e o mês abreviado", () => {
    window.localStorage.setItem("language", "en");
    abrir();
    const itens = screen.getAllByRole("listitem");
    expect(within(itens[1]).getByText(/1\.5 MB/)).toBeInTheDocument();
    expect(within(itens[1]).getByText(/3 Nov 2026/)).toBeInTheDocument();
  });

  it("em português a vírgula decimal e dd/mm/aaaa", () => {
    abrir();
    const itens = screen.getAllByRole("listitem");
    expect(within(itens[0]).getByText(/02\/11\/2026/)).toBeInTheDocument();
  });
});
