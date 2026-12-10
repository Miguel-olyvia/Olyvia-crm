/**
 * Ler o contrato anexado com IA e pre-preencher o «Novo contrato» (10/12):
 *  1. `AnexarContratoAssinadoDialog` so avisa (`aoFicheiroAnexado`) depois de o anexo ficar feito, e so com PDF; sem a prop
 *     o fluxo e o mesmo de sempre (e o que o separador Documentos usa);
 *  2. o separador mostra «A ler o contrato…», preenche o rascunho, mostra o aviso com o que veio do PDF e desfaz;
 *  3. nada se grava sozinho, e uma leitura falhada so da um aviso (o anexo ficou feito).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";

vi.mock("@/contexts/CompanyContext", async () => (await import("@/test/rhExemploProviders")).moduloCompanyFalso());
vi.mock("@/contexts/PermissionsContext", async () => (await import("@/test/rhExemploProviders")).moduloPermissoesFalso());
vi.mock("@/integrations/supabase/client", async () => (await import("@/test/rhExemploProviders")).moduloSupabaseFalso());
vi.mock("@/hooks/useTranslation", () => ({
  useTranslation: () => ({
    t: (chave: string, p?: Record<string, string | number>) => (p ? `${chave}:${JSON.stringify(p)}` : chave),
    language: "pt",
  }),
}));
const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: { error: toastError, success: vi.fn() } }));

// O atalho real precisa de usePessoaDocumentos (a base); aqui so interessa o aviso de «anexado».
const { anexado } = vi.hoisted(() => ({
  anexado: { ficheiro: null as File | null, tipo: "contrato" as string, vinculoId: null as string | null },
}));
vi.mock("@/components/rh-exemplo/contrato/ContratoAtalhosDocumentos", () => ({
  ContratoAtalhosDocumentos: (props: { aoContratoAnexado?: (f: File, tipo: string, v: string | null) => void }) =>
    props.aoContratoAnexado ? (
      <button type="button" onClick={() => props.aoContratoAnexado?.(anexado.ficheiro as File, anexado.tipo, anexado.vinculoId)}>
        simular-anexo
      </button>
    ) : null,
}));

const { leitura } = vi.hoisted(() => ({
  leitura: { resolver: null as null | ((r: unknown) => void), chamadas: 0 },
}));
vi.mock("@/lib/hr/lerContratoPdf", async (original) => ({
  ...(await original<typeof import("@/lib/hr/lerContratoPdf")>()),
  lerContratoPdf: vi.fn(() => {
    leitura.chamadas += 1;
    return new Promise((resolve) => {
      leitura.resolver = resolve;
    });
  }),
}));

import { renderRh as render, reporRhTeste } from "@/test/rhExemploProviders";
import { AnexarContratoAssinadoDialog } from "@/components/rh-exemplo/AnexarContratoAssinadoDialog";
import { PessoaContratoTab } from "@/components/rh-exemplo/PessoaContratoTab";
import type { PessoaVinculo } from "@/components/rh-exemplo/tipos";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  reporRhTeste();
  toastError.mockClear();
  leitura.resolver = null;
  leitura.chamadas = 0;
  anexado.ficheiro = new File(["%PDF-1.4"], "contrato.pdf", { type: "application/pdf" });
  anexado.tipo = "contrato";
  anexado.vinculoId = null;
});

const PDF = () => new File(["%PDF-1.4"], "contrato.pdf", { type: "application/pdf" });
const JPG = () => new File(["x"], "contrato.jpg", { type: "image/jpeg" });

async function anexarPeloDialogo(opcoes: { ficheiro: File; aoFicheiroAnexado?: (f: File, tipo: string) => void; erroAnexo?: string | null }) {
  const criarPorUpload = vi.fn().mockResolvedValue({ documentoId: "doc-1", erro: null });
  const anexarFicheiro = vi.fn().mockResolvedValue(opcoes.erroAnexo ?? null);
  render(
    <AnexarContratoAssinadoDialog
      open onOpenChange={() => {}} pessoaId="p1" organizationId="org" criarPorUpload={criarPorUpload}
      anexarFicheiro={anexarFicheiro} saving={false} aoFicheiroAnexado={opcoes.aoFicheiroAnexado}
    />,
  );
  fireEvent.change(document.getElementById("hr-documentos-upload-titulo")!, { target: { value: "Contrato" } });
  fireEvent.click(screen.getByRole("button", { name: "hr.documentos.anexarContratoAssinado" }));
  await waitFor(() => expect(document.querySelector('input[type="file"]')).not.toBeNull());
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [opcoes.ficheiro] } });
  fireEvent.click(screen.getByRole("button", { name: "hr.documentos.anexar" }));
  await waitFor(() => expect(anexarFicheiro).toHaveBeenCalledTimes(1));
  return anexarFicheiro;
}

describe("AnexarContratoAssinadoDialog: aoFicheiroAnexado", () => {
  it("avisa depois de anexar um PDF, com o ficheiro e o tipo", async () => {
    const aviso = vi.fn();
    const ficheiro = PDF();
    const anexar = await anexarPeloDialogo({ ficheiro, aoFicheiroAnexado: aviso });
    expect(anexar).toHaveBeenCalledWith("doc-1", ficheiro);
    await waitFor(() => expect(aviso).toHaveBeenCalledWith(ficheiro, "contrato", null));
  });

  it("nao avisa se o anexo falhou, nem se o ficheiro nao e PDF", async () => {
    const aviso = vi.fn();
    await anexarPeloDialogo({ ficheiro: PDF(), aoFicheiroAnexado: aviso, erroAnexo: "falhou" });
    expect(aviso).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith("falhou");
  });

  it("nao avisa com uma imagem", async () => {
    const aviso = vi.fn();
    await anexarPeloDialogo({ ficheiro: JPG(), aoFicheiroAnexado: aviso });
    expect(aviso).not.toHaveBeenCalled();
  });

  it("sem a prop o anexo faz-se igual (o separador Documentos)", async () => {
    const ficheiro = PDF();
    const anexar = await anexarPeloDialogo({ ficheiro });
    expect(anexar).toHaveBeenCalledWith("doc-1", ficheiro);
  });
});

const VINCULO = {
  id: "v1", pessoa_id: "p1", organization_id: "org", tipo_contrato: "sem_termo", regime: "tempo_inteiro", regime_contratual: "individual",
  horas_periodo: 40, data_inicio: "2024-01-01", data_fim: null, data_antiguidade: null, motivo_termo: null, periodo_experimental_ate: null,
  entidade_legal_org_id: null, estado: "activo", tipo_trabalho: null, horas_frequencia: "semanal", horas_semanais_equivalentes: 40,
  tempo_trabalho_pct: null, dias_uteis: null, politica_feriados: "nao_laboral", horas_anuais_maximas: null, horas_semanais_maximas: null,
  periodo_experimental_dias: null, categoria_funcao: null, periodo_experimental_origem: null, categoria_profissional: null,
  renovavel: null, isencao_horario: false, formacao_inicio: null, formacao_fim: null,
} as unknown as PessoaVinculo;

function montarTab(podeEditar = true, vinculos: PessoaVinculo[] = []) {
  const onGuardarVinculo = vi.fn().mockResolvedValue(null);
  render(
    <PessoaContratoTab
      pessoaId="p1" organizationId="org" vinculos={vinculos} retribuicao={null} podeEditar={podeEditar} podeVerRetribuicao={false}
      podeEditarRetribuicao={false} podeCorrigirRetribuicao={false} cargo={null} periodosDosCargos={[]} podeCorrigirHoras={false}
      podeAnexarContratoAssinado vinculosOpcoesDocumento={[]} saving={false} onGuardarVinculo={onGuardarVinculo}
    />,
  );
  return onGuardarVinculo;
}

const valor = (id: string) => (document.getElementById(id) as HTMLInputElement).value;

describe("PessoaContratoTab: pre-preencher o «Novo contrato» com o PDF", () => {
  it("le, preenche, mostra o que veio do PDF e desfaz -- sem gravar nada", async () => {
    const onGuardarVinculo = montarTab();
    fireEvent.change(document.getElementById("hr-contrato-categoria-profissional")!, { target: { value: "Escrito a mao" } });

    fireEvent.click(screen.getByRole("button", { name: "simular-anexo" }));
    await waitFor(() => expect(screen.getByText("hr.contrato.lerPdf.aLer")).toBeInTheDocument());
    expect(screen.getByText("hr.contrato.lerPdf.aLer").closest('[role="status"]')).not.toBeNull();

    await act(async () => {
      leitura.resolver?.({
        ok: true,
        campos: {
          tipo_contrato: "termo_certo", data_inicio: "2026-01-01", data_fim: "2026-06-30", motivo_termo: "Acréscimo de atividade",
          categoria_profissional: "Do PDF", horas_periodo: 40, horas_frequencia: "semanal", periodo_experimental_dias: 30,
          tipo_trabalho: "inventado",
        },
        avisos: ["Não encontrei a categoria da função."],
      });
    });

    expect(screen.getByText("hr.contrato.lerPdf.preenchidosTitulo", { selector: "p" })).toBeInTheDocument();
    expect(valor("hr-contrato-data-inicio")).toBe("2026-01-01");
    expect(valor("hr-contrato-data-fim")).toBe("2026-06-30");
    expect(valor("hr-contrato-duracao-meses")).toBe("6");
    expect(valor("hr-contrato-motivo-termo")).toBe("Acréscimo de atividade");
    expect(valor("hr-contrato-horas-periodo")).toBe("40");
    // o experimental liga-se para os dias se verem
    expect(valor("hr-contrato-periodo-experimental-dias")).toBe("30");
    // o que a pessoa escreveu fica
    expect(valor("hr-contrato-categoria-profissional")).toBe("Escrito a mao");
    expect(screen.getByText(/hr\.contrato\.lerPdf\.mantidos/)).toBeInTheDocument();
    expect(screen.getByText("Não encontrei a categoria da função.")).toBeInTheDocument();
    // as marcas «lido do PDF» nos campos
    expect(screen.getByTestId("marcas-lido-do-pdf").textContent).toContain("#hr-contrato-data-inicio");
    expect(onGuardarVinculo).not.toHaveBeenCalled();

    // uma edicao feita depois da leitura sobrevive ao «Desfazer»
    fireEvent.change(document.getElementById("hr-contrato-motivo-termo")!, { target: { value: "Editado depois" } });
    fireEvent.click(screen.getByRole("button", { name: "hr.contrato.lerPdf.desfazerAria" }));
    expect(valor("hr-contrato-data-inicio")).toBe("");
    expect(valor("hr-contrato-motivo-termo")).toBe("Editado depois");
    expect(valor("hr-contrato-categoria-profissional")).toBe("Escrito a mao");
    expect(document.getElementById("hr-contrato-periodo-experimental-dias")).toBeNull();
    expect(screen.queryByText("hr.contrato.lerPdf.preenchidosTitulo", { selector: "p" })).not.toBeInTheDocument();
    expect(onGuardarVinculo).not.toHaveBeenCalled();
  });

  it("uma leitura falhada so da um aviso amigavel e nao mexe no formulario", async () => {
    montarTab();
    fireEvent.click(screen.getByRole("button", { name: "simular-anexo" }));
    await waitFor(() => expect(leitura.resolver).not.toBeNull());
    await act(async () => {
      leitura.resolver?.({ ok: false, codigo: "ocupado" });
    });
    expect(toastError).toHaveBeenCalledWith("hr.contrato.lerPdf.erro.ocupado");
    expect(screen.queryByText("hr.contrato.lerPdf.aLer")).not.toBeInTheDocument();
    expect(valor("hr-contrato-data-inicio")).toBe("");
  });

  it("um documento que nao e o contrato (ex.: aditamento) nao se le", async () => {
    anexado.tipo = "adenda";
    montarTab();
    fireEvent.click(screen.getByRole("button", { name: "simular-anexo" }));
    await act(async () => {});
    expect(leitura.chamadas).toBe(0);
  });

  it("com contrato em vigor e o PDF ligado a outro contrato: lido, nao aplicado", async () => {
    anexado.vinculoId = "outro";
    montarTab(true, [VINCULO]);
    fireEvent.click(screen.getByRole("button", { name: "simular-anexo" }));
    await waitFor(() => expect(leitura.resolver).not.toBeNull());
    await act(async () => {
      leitura.resolver?.({ ok: true, campos: { motivo_termo: "Do PDF" }, avisos: [] });
    });
    expect(screen.getByText("hr.contrato.lerPdf.naoAplicadoTitulo", { selector: "p" })).toBeInTheDocument();
    expect(valor("hr-contrato-motivo-termo")).toBe("");
    expect(screen.queryByRole("button", { name: "hr.contrato.lerPdf.desfazerAria" })).not.toBeInTheDocument();
  });

  it("com contrato em vigor e o PDF ligado a esse contrato: aplica ao rascunho (sem gravar)", async () => {
    anexado.vinculoId = "v1";
    const onGuardarVinculo = montarTab(true, [VINCULO]);
    fireEvent.click(screen.getByRole("button", { name: "simular-anexo" }));
    await waitFor(() => expect(leitura.resolver).not.toBeNull());
    await act(async () => {
      leitura.resolver?.({ ok: true, campos: { motivo_termo: "Do PDF", horas_periodo: 20, horas_frequencia: "semanal" }, avisos: [] });
    });
    expect(valor("hr-contrato-motivo-termo")).toBe("Do PDF");
    // as horas de um contrato existente nao se escrevem aqui
    expect(valor("hr-contrato-horas-periodo")).toBe("40");
    expect(onGuardarVinculo).not.toHaveBeenCalled();
  });

  it("a regiao de estado fica sempre montada (so muda o conteudo)", async () => {
    montarTab();
    const regiao = () => document.querySelectorAll('[role="status"][aria-live="polite"]')[0];
    const antes = regiao();
    expect(antes).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "simular-anexo" }));
    await waitFor(() => expect(screen.getByText("hr.contrato.lerPdf.aLer")).toBeInTheDocument());
    expect(regiao()).toBe(antes);
  });

  it("sem permissao para editar o contrato nao se pede a leitura", () => {
    montarTab(false);
    expect(screen.queryByRole("button", { name: "simular-anexo" })).not.toBeInTheDocument();
  });
});
