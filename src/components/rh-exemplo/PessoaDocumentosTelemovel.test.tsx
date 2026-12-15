/**
 * «Os meus documentos» no telemóvel (< 768 px): cartões em vez da tabela de 7 colunas, com as MESMAS ações e handlers
 * (Ver conteúdo, Abrir ficheiro, Assinar, menu «Mais ações» de 44 px) e o diálogo do conteúdo em ecrã inteiro.
 * `useIsMobile` é simulado; o hook dos documentos também (aqui testa-se o ecrã, não a base).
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
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => true }));
vi.mock("@/components/rh-exemplo/InserirDocumentoDialog", () => ({ InserirDocumentoDialog: () => null }));
// O dialogo de anexar e simulado: so se regista o documento com que e aberto.
const anexar = vi.hoisted(() => ({ documentos: [] as Array<{ id: string } | null> }));
vi.mock("@/components/rh-exemplo/AnexarFicheiroDialog", () => ({
  AnexarFicheiroDialog: (props: { documento: { id: string } | null }) => {
    anexar.documentos.push(props.documento);
    return null;
  },
}));

const hook = vi.hoisted(() => ({ usar: vi.fn() }));
vi.mock("@/components/rh-exemplo/hooks/usePessoaDocumentos", () => ({ usePessoaDocumentos: hook.usar }));

import { PessoaDocumentosTab, type PermissoesDocumentosFicha } from "@/components/rh-exemplo/PessoaDocumentosTab";

const DOC = {
  id: "d1", pessoa_id: "p1", organization_id: "o", vinculo_id: null, modelo_id: "m1", tipo: "contrato", titulo: "Contrato A",
  estado: "a_aguardar_assinatura", ficheiro_caminho: "c.pdf", ficheiro_hash_sha256: "abc", ficheiro_anexado_em: null,
  emitido_em: "2026-10-01T10:00:00Z", emitido_por: "u", assinado_em: null, assinatura_origem: null,
  anulado_em: null, anulado_motivo: null,
};

const PERMISSOES: PermissoesDocumentosFicha = {
  view: false, viewOwn: true, edit: false, emitir: false, anular: true, conteudoView: false, modelosView: false,
};

function preparar(
  documentos: unknown[] = [DOC],
  permissoes: Partial<PermissoesDocumentosFicha> = {},
  souAPessoa = true,
) {
  const fns = {
    verConteudo: vi.fn().mockResolvedValue("<p>Texto do contrato</p>"),
    assinar: vi.fn().mockResolvedValue(null),
    obterUrlFicheiro: vi.fn().mockResolvedValue({ url: "https://x/y" }),
    registarAssinaturaExterna: vi.fn().mockResolvedValue(null),
  };
  hook.usar.mockReturnValue({
    documentos, modelos: [], loading: false, saving: false, recusado: false, recarregar: vi.fn(),
    emitir: vi.fn(), criarPorUpload: vi.fn(), anexarFicheiro: vi.fn(),
    anular: vi.fn(), ocultar: vi.fn(), repor: vi.fn(), listarOcultados: vi.fn().mockResolvedValue({ documentos: [], erro: null }),
    ...fns,
  });
  render(
    <PessoaDocumentosTab pessoaId="p1" organizationId="o" souAPessoa={souAPessoa} permissoes={{ ...PERMISSOES, ...permissoes }} />,
  );
  return fns;
}

/** A vista do RH no telemovel: anexar, confirmar a assinatura externa e o menu com anular/ocultar. */
const PERMISSOES_RH: Partial<PermissoesDocumentosFicha> = {
  view: true, edit: true, emitir: true, anular: true, ocultar: true, conteudoView: true,
};

function abrirMenu(cartao: HTMLElement) {
  fireEvent.keyDown(within(cartao).getByRole("button", { name: /hr\.documentos\.maisAccoesDe/ }), { key: "Enter" });
}

describe("Documentos no telemóvel", () => {
  it("mostra um cartão com título, tipo, datas e estado, sem tabela", () => {
    preparar();
    expect(screen.queryByRole("table")).toBeNull();
    const cartao = screen.getByTestId("documento-cartao-d1");
    expect(within(cartao).getByText("Contrato A")).toBeTruthy();
    expect(within(cartao).getByText("hr.tipoDocumentoRH.contrato")).toBeTruthy();
    expect(within(cartao).getByText("hr.estadoDocumentoRH.a_aguardar_assinatura")).toBeTruthy();
    expect(within(cartao).getByText(new Date(DOC.emitido_em).toLocaleDateString())).toBeTruthy();
  });

  it("as ações são as mesmas, com 44 px, e o menu «Mais ações» também", () => {
    preparar();
    const cartao = screen.getByTestId("documento-cartao-d1");
    for (const nome of ["hr.documentos.verConteudo", "hr.documentos.abrirFicheiro", "hr.documentos.assinar"]) {
      expect(within(cartao).getByRole("button", { name: nome }).className).toContain("min-h-11");
    }
    const mais = within(cartao).getByRole("button", { name: /hr\.documentos\.maisAccoesDe/ });
    expect(mais.className).toContain("h-11 w-11");
    expect(mais.id).toBe("documentos-mais-accoes-d1");
  });

  it("«Assinar» abre a mesma confirmação e chama o mesmo assinar", async () => {
    const { assinar } = preparar();
    fireEvent.click(screen.getByRole("button", { name: "hr.documentos.assinar" }));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("hr.documentos.confirmarAssinaturaTitulo")).toBeTruthy();
    fireEvent.click(within(dialogo).getByRole("button", { name: "hr.documentos.confirmarAssinatura" }));
    await waitFor(() => expect(assinar).toHaveBeenCalledWith("d1"));
  });

  it("«Ver conteúdo» pede o conteúdo e mostra-o num diálogo de ecrã inteiro", async () => {
    const { verConteudo } = preparar();
    fireEvent.click(screen.getByRole("button", { name: "hr.documentos.verConteudo" }));
    await waitFor(() => expect(verConteudo).toHaveBeenCalledWith("d1"));
    const dialogo = await screen.findByRole("dialog");
    expect(dialogo.className).toContain("h-[100dvh]");
    expect(dialogo.className).toContain("max-w-full");
    expect(await within(dialogo).findByText("Texto do contrato")).toBeTruthy();
  });

  describe("ações do RH nos cartões", () => {
    beforeEach(() => {
      anexar.documentos.length = 0;
    });

    it("«Anexar ficheiro» (44 px) abre o mesmo diálogo com este documento", () => {
      preparar([{ ...DOC, ficheiro_caminho: null, ficheiro_hash_sha256: null }], PERMISSOES_RH, false);
      const cartao = screen.getByTestId("documento-cartao-d1");
      const botao = within(cartao).getByRole("button", { name: "hr.documentos.anexarFicheiro" });
      expect(botao.className).toContain("min-h-11");
      fireEvent.click(botao);
      expect(anexar.documentos.at(-1)?.id).toBe("d1");
    });

    it("«Confirmar assinatura externa» abre a mesma confirmação e chama o mesmo registo", async () => {
      const { registarAssinaturaExterna } = preparar([DOC], PERMISSOES_RH, false);
      const cartao = screen.getByTestId("documento-cartao-d1");
      const botao = within(cartao).getByRole("button", { name: "hr.documentos.confirmarAssinaturaExterna" });
      expect(botao.className).toContain("min-h-11");
      fireEvent.click(botao);
      const dialogo = await screen.findByRole("dialog");
      expect(within(dialogo).getByText("hr.documentos.confirmarAssinaturaExternaTitulo")).toBeTruthy();
      fireEvent.click(within(dialogo).getByRole("button", { name: "hr.documentos.confirmarAssinaturaExterna" }));
      await waitFor(() => expect(registarAssinaturaExterna).toHaveBeenCalledWith("d1"));
    });

    it("o menu ⋯ de um documento por assinar tem «Anular documento», que abre o diálogo do motivo", async () => {
      preparar([DOC], PERMISSOES_RH, false);
      abrirMenu(screen.getByTestId("documento-cartao-d1"));
      const item = await screen.findByRole("menuitem", { name: "hr.documentos.anularDocumento" });
      expect(screen.queryByRole("menuitem", { name: "hr.documentos.ocultarDocumento" })).toBeNull();
      fireEvent.click(item);
      const dialogo = await screen.findByRole("alertdialog");
      expect(within(dialogo).getByText("hr.documentos.anular.titulo")).toBeTruthy();
      // Fecha: um Radix aberto deixa o corpo bloqueado para o teste seguinte.
      fireEvent.click(within(dialogo).getByRole("button", { name: "common.cancel" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    });

    it("o menu ⋯ de um documento assinado tem «Ocultar documento», que abre o diálogo do motivo", async () => {
      preparar([{ ...DOC, estado: "assinado", assinado_em: "2026-10-02T10:00:00Z" }], PERMISSOES_RH, false);
      abrirMenu(screen.getByTestId("documento-cartao-d1"));
      const item = await screen.findByRole("menuitem", { name: "hr.documentos.ocultarDocumento" });
      expect(screen.queryByRole("menuitem", { name: "hr.documentos.anularDocumento" })).toBeNull();
      fireEvent.click(item);
      const dialogo = await screen.findByRole("alertdialog");
      expect(within(dialogo).getByText("hr.documentos.ocultar.titulo")).toBeTruthy();
      // Fecha: um Radix aberto deixa o corpo bloqueado para o teste seguinte.
      fireEvent.click(within(dialogo).getByRole("button", { name: "common.cancel" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    });
  });
});
