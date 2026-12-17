// BMG-Services (fase 1): o formulário novo da ocorrência (3 secções + resumo ao vivo). As regras são as de sempre: empresa só de
// orgs_criar_ocorrencia (escolhida sozinha quando há uma), responsável e equipamento mudam com a empresa, título obrigatório ≤ 200,
// SLA inteiro 1–720 (atalhos calculam o limite desde o registo), extra ≥ 0 com vírgula, editar não muda edifício/empresa e a
// ocorrência de outra empresa abre só para leitura.
// 20270166300000: categoria/impacto/deteção/quem reportou/acesso (criar envia só o preenchido; editar só o que mudou — o contacto não
// alterado nunca vai), validações iguais aos CHECKs e a fila de fotografias que carrega depois do registo.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { FichaEdificio as Ficha, OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { FormOcorrencia } from "./FormOcorrencia";
import { formatarExtra, textoLimite } from "./form/formatos";

const estado = vi.hoisted(() => ({
  ficha: null as unknown,
  criar: vi.fn(async () => "nova-id"),
  editar: vi.fn(async (_v: { id: string; dados: Record<string, unknown> }) => undefined),
  carregar: vi.fn(async (_v: { ocorrencia: string; fotos: { ficheiro: File; legenda?: string | null }[]; prefixo?: string }) => ({ carregadas: 1, falhas: [], falhadas: [] })),
  ordem: [] as string[],
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" }, companies: [] }) }));
vi.mock("@/hooks/bmg/useEdificios", () => ({
  useCarteira: () => ({ edificios: [{ id: "e1", nome: "República 50" }], total: 1, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
  useEdificio: (id: string | null) => ({ ficha: id ? estado.ficha : null, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
}));
vi.mock("@/hooks/bmg/useFotos", async (original) => ({ ...(await original<object>()), useUrlsAssinados: () => ({}) }));
vi.mock("@/hooks/bmg/useOcorrencias", async (original) => ({
  ...(await original<object>()),
  useOcorrencia: () => ({ detalhe: null, carregando: false, emPreparacao: false, erro: null }),
  useCarregarFotosOcorrencia: () => ({ mutateAsync: estado.carregar, isPending: false }),
  useApagarFotoOcorrencia: () => ({ mutate: vi.fn(), isPending: false }),
  usePessoasResumo: (org: string | null) => ({
    pessoas: org === "o2" ? [{ id: "pp1", nome: "Rui Costa", cargo: "Técnico de manutenção" }, { id: "pp2", nome: "Ana Lopes", cargo: null }]
      : org === "o3" ? [{ id: "pp9", nome: "Marta Dias", cargo: "Chefe de equipa" }] : [],
    carregando: false,
  }),
  useCriarOcorrencia: () => ({ mutateAsync: estado.criar, isPending: false }),
  useEditarOcorrencia: () => ({ mutateAsync: estado.editar, isPending: false }),
}));

// o Popover (Radix) e a lista (cmdk) precisam disto no jsdom
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= function scrollIntoView() {};
  Element.prototype.hasPointerCapture ??= () => false;
});

const oc = (p: Partial<OcorrenciaResumo> = {}): OcorrenciaResumo => ({
  id: "oc1", numero: "OC-7", edificio_id: "e1", edificio_nome: "República 50", organization_id: "o2", empresa: "BM24", espaco_id: "p3", espaco_nome: "Piso 3",
  equipamento_id: null, equipamento_nome: null, titulo: "Elevador parado", descricao: null, tipo: "corretiva", prioridade: "alta", estado: "aberta", origem: "equipa",
  responsavel_pessoa_id: "pp1", responsavel_nome: "Rui Costa", criada_em: new Date(2026, 11, 17, 8, 0).toISOString(), resolvida_em: null, sla_horas: 4,
  sla_limite: new Date(2026, 11, 17, 12, 0).toISOString(), fora_contrato: false, orcamento_extra: null, estimativa: null, material_n: 0,
  pode_editar: true, pode_executar: true, pode_aprovar: false,
  reportado_por_nome: null, reportado_por_fracao: null, reportado_por_contacto: null, detetada_em: null, categoria: null,
  afeta_residentes: false, risco_seguranca: false, edificio_parado: false, acesso: null, acesso_notas: null, fotos_n: 0, ...p,
});

const fichaBase = (orgs: string[] = ["o2"]): Ficha => ({
  edificio: {
    id: "e1", organization_id: "o1", dono_nome_curto: "BMGest", nome: "República 50", morada: "Av. da República 50, Lisboa", zona: "Avenidas Novas",
    lat: null, lng: null, tipo: null, nivel: "Premium", modelo: null, estado: "ativo", concierge: false, admin_nome: null, contacto_nome: null, telefone: null,
    gestor_pessoa_id: null, gestor_nome: null, notas: null, foto_url: null, servicos: ["manutencao"], maquete: null,
  },
  empresas: [{ org_id: "o1", nome_curto: "BMGest", papel: "gestor" }, { org_id: "o2", nome_curto: "BM24", papel: "manutencao" }, { org_id: "o3", nome_curto: "BMClean", papel: "limpeza" }],
  espacos: [
    { id: "p3", nome: "Piso 3", tipo: "piso", nivel: 3, notas: null },
    { id: "rc", nome: "Hall", tipo: "rc", nivel: 0, notas: null },
    { id: "mq", nome: "Casa das máquinas", tipo: "maquinas", nivel: null, notas: null },
  ],
  equipamentos: [
    { id: "q1", organization_id: "o2", empresa: "BM24", espaco_id: "p3", espaco_nome: "Piso 3", nome: "AVAC piso 3", tipo: "avac", marca: "Daikin",
      ultima_revisao: "2026-06-01", proxima_revisao: "2026-12-01", estado: "avariado", tecnico_pessoa_id: null, tecnico_nome: "Bruno Sá", visitas_ano: null,
      subcontratado: false, custo_visita: null, notas: null, pode_editar: true },
    { id: "q9", organization_id: "o3", empresa: "BMClean", espaco_id: "rc", espaco_nome: "Hall", nome: "Máquina de lavar", tipo: "outro", marca: null,
      ultima_revisao: null, proxima_revisao: null, estado: "operacional", tecnico_pessoa_id: null, tecnico_nome: null, visitas_ano: null,
      subcontratado: false, custo_visita: null, notas: null, pode_editar: true },
  ],
  inspecoes: [],
  ocorrencias: [oc({ id: "a1", titulo: "Infiltração no teto", equipamento_id: "q1" }), oc({ id: "r1", titulo: "Antiga", estado: "resolvida", espaco_id: "rc" })],
  ocorrencias_total: 2,
  permissoes: {
    editar_edificio: true, gerir_empresas: true, editar_espacos: true, criar_ocorrencia: true, orgs_criar_ocorrencia: orgs, editar_manutencao: true,
    orgs_editar_manutencao: [], aprovar_estimativa: false, ver_custos: false,
  },
});

const AGORA = new Date(2026, 11, 17, 10, 0);
/** Os testes que percorrem o formulário inteiro demoram mais com a suite toda em paralelo. */
const LONGO = 30_000;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA);
  estado.ficha = fichaBase();
  estado.criar.mockClear();
  estado.editar.mockClear();
  estado.carregar.mockClear();
  estado.ordem = [];
  estado.criar.mockImplementation(async () => { estado.ordem.push("criar"); return "nova-id"; });
  estado.carregar.mockImplementation(async (v) => { estado.ordem.push("carregar"); return { carregadas: v.fotos.length, falhas: [], falhadas: [] }; });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
afterAll(() => vi.useRealTimers());

const dialogo = () => screen.getByRole("dialog");
const grupo = (nome: string) => within(dialogo()).getByRole("radiogroup", { name: nome });
const radio = (g: string, nome: RegExp | string) => within(grupo(g)).getByRole("radio", { name: nome });

describe("formatos", () => {
  it("limite e extra", () => {
    const agora = AGORA.getTime();
    expect(textoLimite(new Date(2026, 11, 17, 14, 0), agora)).toBe("hoje às 14:00");
    expect(textoLimite(new Date(2026, 11, 18, 10, 0), agora)).toBe("amanhã às 10:00");
    expect(textoLimite(new Date(2027, 0, 30, 9, 5), agora)).toBe("30/01/2027 às 09:05");
    expect(formatarExtra("12,5")).toBe("12,50");
    expect(formatarExtra("-3")).toBe("-3");
    expect(formatarExtra("abc")).toBe("abc");
  });
});

describe("FormOcorrencia · criar", () => {
  it("três secções, resumo, empresa única escolhida; tipo, prioridade, SLA e validação do título", async () => {
    const aoGravar = vi.fn(), aoFechar = vi.fn();
    render(<FormOcorrencia edificioId="e1" aoFechar={aoFechar} aoGravar={aoGravar} />);
    expect(within(dialogo()).getByRole("heading", { name: "Nova ocorrência" })).toBeTruthy();
    for (const s of ["O que se passa", "Onde", "Quem trata e prazos"]) expect(within(dialogo()).getByRole("region", { name: new RegExp(s) })).toBeTruthy();
    const resumo = within(dialogo()).getByRole("complementary", { name: "Resumo da ocorrência" });
    expect(within(resumo).getByText("Nova")).toBeTruthy();
    expect(within(resumo).getByText("República 50")).toBeTruthy();
    // sem combo do edifício (veio da ficha): o cartão com a morada
    expect(within(dialogo()).queryByLabelText("Edifício")).toBeNull();
    expect(within(dialogo()).getByText("Av. da República 50, Lisboa · Avenidas Novas")).toBeTruthy();

    // a única empresa de orgs_criar_ocorrencia fica escolhida
    await waitFor(() => expect(radio("Empresa responsável", "BM24").getAttribute("aria-checked")).toBe("true"));
    expect(within(resumo).getByText("BM24")).toBeTruthy();

    // tipo em cartões: Corretiva mostra os 4 passos e o aviso
    expect(radio("Tipo", /Pedido/).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(radio("Tipo", /Corretiva/));
    expect(radio("Tipo", /Corretiva/).getAttribute("aria-checked")).toBe("true");
    const passos = within(screen.getByTestId("oc-passos-corretiva")).getAllByRole("listitem").map((l) => l.textContent);
    expect(passos).toEqual(["Estimativa", "Aprovação do cliente", "Execução", "Resolvida"]);
    expect(screen.getByText("Uma corretiva só arranca com a estimativa de custo aprovada pelo cliente.")).toBeTruthy();

    // prioridade: setas mudam a escolha (radiogroup)
    expect(radio("Prioridade", /Média/).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(radio("Prioridade", /Média/), { key: "ArrowLeft" });
    expect(radio("Prioridade", /Alta/).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(radio("Origem", "Telefone"));

    // SLA: o atalho de 24 h preenche o campo e calcula o limite desde agora
    fireEvent.click(radio("Prazo de resposta (SLA)", "24 h"));
    expect((within(dialogo()).getByLabelText("SLA (horas)") as HTMLInputElement).value).toBe("24");
    expect(screen.getByTestId("oc-limite-sla").textContent).toBe("amanhã às 10:00");
    expect(within(resumo).getByText("limite: amanhã às 10:00")).toBeTruthy();
    expect(within(resumo).getAllByText("Faltam 24 h").length).toBeGreaterThan(0);
    fireEvent.click(radio("Prazo de resposta (SLA)", "Sem SLA"));
    expect((within(dialogo()).getByLabelText("SLA (horas)") as HTMLInputElement).value).toBe("");
    fireEvent.click(radio("Prazo de resposta (SLA)", "4 h"));
    expect(screen.getByTestId("oc-limite-sla").textContent).toBe("hoje às 14:00");

    // título obrigatório: não grava, anuncia o erro e põe o foco no título
    const titulo = within(dialogo()).getByLabelText("Título") as HTMLInputElement;
    expect(titulo.maxLength).toBe(200);
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Registar ocorrência" }));
    expect(await within(dialogo()).findByRole("alert")).toHaveTextContent("O título é obrigatório.");
    expect(titulo.getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(titulo));
    expect(estado.criar).not.toHaveBeenCalled();

    fireEvent.change(titulo, { target: { value: "  Elevador A parado  " } });
    expect(within(dialogo()).getByText(/21\/200$/)).toBeTruthy();
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Registar ocorrência" }));
    await waitFor(() => expect(estado.criar).toHaveBeenCalledTimes(1));
    expect(estado.criar).toHaveBeenCalledWith({
      titulo: "Elevador A parado", descricao: null, tipo: "corretiva", prioridade: "alta", origem: "telefone", espaco_id: null, equipamento_id: null,
      responsavel_pessoa_id: null, sla_horas: 4, fora_contrato: false, orcamento_extra: 0, edificio_id: "e1", organization_id: "o2",
    });
    await waitFor(() => expect(aoGravar).toHaveBeenCalledWith("nova-id"));
    expect(aoFechar).toHaveBeenCalled();
  }, LONGO);

  it("SLA fora de 1–720 e extra negativo não gravam; extra com vírgula formata ao sair e grava em número", async () => {
    render(<FormOcorrencia edificioId="e1" aoFechar={vi.fn()} />);
    fireEvent.change(within(dialogo()).getByLabelText("Título"), { target: { value: "Fuga de água" } });
    fireEvent.change(within(dialogo()).getByLabelText("SLA (horas)"), { target: { value: "721" } });
    fireEvent.click(within(dialogo()).getByRole("switch", { name: /Fora do contrato/ }));
    const extra = within(dialogo()).getByLabelText("Orçamento do extra (€)") as HTMLInputElement;
    fireEvent.change(extra, { target: { value: "-1" } });
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Registar ocorrência" }));
    expect(await within(dialogo()).findByText("Entre 1 e 720 horas.")).toBeTruthy();
    expect(within(dialogo()).getByText("Um valor igual ou maior que zero.")).toBeTruthy();
    expect(within(dialogo()).getByText("Há 2 campos por corrigir.")).toBeTruthy();
    expect(estado.criar).not.toHaveBeenCalled();

    fireEvent.change(within(dialogo()).getByLabelText("SLA (horas)"), { target: { value: "48" } });
    fireEvent.change(extra, { target: { value: "12,5" } });
    fireEvent.blur(extra);
    expect(extra.value).toBe("12,50");
    expect(within(dialogo()).getByRole("complementary", { name: "Resumo da ocorrência" })).toHaveTextContent(/extra de 12,50\s€/);
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Registar ocorrência" }));
    await waitFor(() => expect(estado.criar).toHaveBeenCalledTimes(1));
    expect(estado.criar).toHaveBeenCalledWith(expect.objectContaining({ sla_horas: 48, fora_contrato: true, orcamento_extra: 12.5 }));
  }, LONGO);

  it("empresa, responsável e equipamento: a lista muda com a empresa; espaço por nível; avisos e estado do equipamento", async () => {
    estado.ficha = fichaBase(["o2", "o3"]);
    render(<FormOcorrencia edificioId="e1" espacoId="p3" aoFechar={vi.fn()} />);
    // duas empresas: nenhuma escolhida, equipamento e responsável à espera
    expect(within(grupo("Empresa responsável")).getAllByRole("radio").map((r) => r.textContent)).toEqual(["BM24", "BMClean"]);
    expect((within(dialogo()).getByLabelText("Equipamento") as HTMLSelectElement).disabled).toBe(true);
    expect((within(dialogo()).getByRole("combobox", { name: "Responsável" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Registar ocorrência" }));
    expect(await within(dialogo()).findByText("Escolha a empresa responsável.")).toBeTruthy();

    // espaço agrupado por nível; os sem nível pelo tipo
    const espaco = within(dialogo()).getByLabelText("Espaço") as HTMLSelectElement;
    expect([...espaco.querySelectorAll("optgroup")].map((g) => g.label)).toEqual(["Casa das máquinas", "Nível 3", "Nível 0 · rés-do-chão"]);
    expect(espaco.value).toBe("p3");

    fireEvent.click(radio("Empresa responsável", "BM24"));
    const equip = within(dialogo()).getByLabelText("Equipamento") as HTMLSelectElement;
    expect([...equip.options].map((o) => o.textContent)).toEqual(["Nenhum", "AVAC piso 3"]);
    fireEvent.change(equip, { target: { value: "q1" } });
    const cartao = screen.getByTestId("oc-cartao-equipamento");
    expect(cartao).toHaveTextContent("Avariado");
    expect(cartao).toHaveTextContent("Próxima revisão 01/12/2026 · em atraso");
    expect(within(dialogo()).getByText("Este equipamento já tem 1 ocorrência por resolver.")).toBeTruthy();
    expect(within(dialogo()).getByText("Este espaço já tem 1 ocorrência por resolver.")).toBeTruthy();

    // responsável: lista pesquisável com cargo; escolher aparece no resumo
    fireEvent.click(within(dialogo()).getByRole("combobox", { name: "Responsável" }));
    fireEvent.click(await screen.findByRole("option", { name: /Rui Costa/ }));
    const resumo = within(dialogo()).getByRole("complementary", { name: "Resumo da ocorrência" });
    await waitFor(() => expect(resumo).toHaveTextContent("Rui Costa · Técnico de manutenção"));

    // mudar de empresa limpa o responsável e o equipamento (são da empresa)
    fireEvent.click(radio("Empresa responsável", "BMClean"));
    expect(resumo).toHaveTextContent("Por atribuir");
    expect((within(dialogo()).getByLabelText("Equipamento") as HTMLSelectElement).value).toBe("");
    expect([...(within(dialogo()).getByLabelText("Equipamento") as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(["Nenhum", "Máquina de lavar · Hall"]);
  }, LONGO);

  it("vindo da página Ocorrências: escolhe-se o edifício; sem permissão no edifício não regista", () => {
    estado.ficha = fichaBase([]);
    render(<FormOcorrencia aoFechar={vi.fn()} />);
    const edificio = within(dialogo()).getByLabelText("Edifício") as HTMLSelectElement;
    expect(within(dialogo()).getByText("Escolha primeiro o edifício.")).toBeTruthy();
    fireEvent.change(edificio, { target: { value: "e1" } });
    expect(within(dialogo()).getByText("Sem permissão para abrir ocorrências neste edifício.")).toBeTruthy();
    expect((within(dialogo()).getByRole("button", { name: "Registar ocorrência" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("FormOcorrencia · editar", () => {
  it("edita sem mudar edifício/empresa; o SLA do resumo é o da ocorrência (estadoSla)", async () => {
    render(<FormOcorrencia ocorrencia={oc()} aoFechar={vi.fn()} />);
    expect(within(dialogo()).getByRole("heading", { name: "Ocorrência OC-7" })).toBeTruthy();
    expect(within(dialogo()).queryByLabelText("Edifício")).toBeNull();
    expect(within(dialogo()).queryByRole("radiogroup", { name: "Empresa responsável" })).toBeNull();
    expect(within(dialogo()).getByText("não muda ao editar")).toBeTruthy();
    const resumo = within(dialogo()).getByRole("complementary", { name: "Resumo da ocorrência" });
    expect(within(resumo).getByText("OC-7")).toBeTruthy();
    expect(within(resumo).getAllByText("Faltam 2 h").length).toBeGreaterThan(0);
    expect(within(resumo).getByText("limite: hoje às 12:00")).toBeTruthy();
    // mudar o SLA conta desde o registo (08:00), como no servidor
    fireEvent.click(radio("Prazo de resposta (SLA)", "8 h"));
    expect(screen.getByTestId("oc-limite-sla").textContent).toBe("hoje às 16:00");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(estado.editar).toHaveBeenCalledTimes(1));
    const arg = estado.editar.mock.calls[0]![0];
    expect(arg.id).toBe("oc1");
    expect(arg.dados).toEqual({
      titulo: "Elevador parado", descricao: null, tipo: "corretiva", prioridade: "alta", origem: "equipa", espaco_id: "p3", equipamento_id: null,
      responsavel_pessoa_id: "pp1", sla_horas: 8, fora_contrato: false, orcamento_extra: 0,
    });
    expect(arg.dados).not.toHaveProperty("organization_id");
    expect(arg.dados).not.toHaveProperty("edificio_id");
  }, LONGO);

  it("ocorrência de outra empresa: só leitura, tudo desativado, sem Guardar", () => {
    render(<FormOcorrencia ocorrencia={oc({ pode_editar: false, pode_executar: false })} aoFechar={vi.fn()} />);
    expect(within(dialogo()).getByText(/Só leitura: esta ocorrência é de outra empresa\. Pode consultar, mas não gravar\./)).toBeTruthy();
    expect((within(dialogo()).getByLabelText("Título") as HTMLInputElement).disabled).toBe(true);
    expect((within(dialogo()).getByLabelText("Descrição") as HTMLTextAreaElement).disabled).toBe(true);
    for (const g of ["Tipo", "Prioridade", "Origem", "Prazo de resposta (SLA)"]) {
      for (const r of within(grupo(g)).getAllByRole("radio")) expect((r as HTMLButtonElement).disabled).toBe(true);
    }
    expect((within(dialogo()).getByRole("combobox", { name: "Responsável" }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(dialogo()).getByRole("switch", { name: /Fora do contrato/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialogo()).queryByRole("button", { name: "Guardar" })).toBeNull();
    expect(within(dialogo()).getByRole("button", { name: "Fechar" })).toBeTruthy();
  });

  it("técnico (só executar): aviso de execução na ficha e só leitura", () => {
    render(<FormOcorrencia ocorrencia={oc({ pode_editar: false, pode_executar: true })} aoFechar={vi.fn()} />);
    expect(within(dialogo()).getByText(/A execução \(iniciar, concluir, material e notas\) faz-se na ficha da ocorrência\./)).toBeTruthy();
    expect(within(dialogo()).queryByRole("button", { name: "Guardar" })).toBeNull();
  });
});

const foto = (nome: string, tipo = "image/png") => new File([new Uint8Array([1, 2, 3])], nome, { type: tipo });

describe("FormOcorrencia · detalhe e fotografias (20270166300000)", () => {
  it("criar: categoria, impacto, deteção, quem reportou e acesso; fotografias em fila carregam depois do registo", async () => {
    const aoGravar = vi.fn(), aoFechar = vi.fn();
    render(<FormOcorrencia edificioId="e1" aoFechar={aoFechar} aoGravar={aoGravar} />);
    expect(within(dialogo()).getByRole("region", { name: /Fotografias/ })).toBeTruthy();
    await waitFor(() => expect(radio("Empresa responsável", "BM24").getAttribute("aria-checked")).toBe("true"));
    fireEvent.change(within(dialogo()).getByLabelText("Título"), { target: { value: "Fuga no 3.º" } });

    fireEvent.click(radio("Categoria", "Canalização"));
    const resumo = within(dialogo()).getByRole("complementary", { name: "Resumo da ocorrência" });
    expect(screen.getByTestId("oc-resumo-categoria")).toHaveTextContent("Canalização");
    const risco = screen.getByTestId("oc-impacto-risco_seguranca");
    expect(risco.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(risco);
    expect(risco.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("oc-resumo-impacto")).toHaveTextContent("Risco de segurança");

    const detetada = within(dialogo()).getByLabelText("Detetada em") as HTMLInputElement;
    expect(detetada.value).toBe("");
    expect(detetada.max).toBe("2026-12-17T10:00");
    fireEvent.change(detetada, { target: { value: "2026-12-17T07:30" } });
    fireEvent.change(within(dialogo()).getByLabelText("Nome"), { target: { value: " Maria Silva " } });
    fireEvent.change(within(dialogo()).getByLabelText("Fração"), { target: { value: "3.º Esq." } });
    fireEvent.change(within(dialogo()).getByLabelText("Contacto"), { target: { value: "912345678" } });
    fireEvent.click(radio("Acesso ao local", "Chave na portaria"));
    fireEvent.change(within(dialogo()).getByLabelText("Notas de acesso"), { target: { value: "Chave n.º 4" } });

    // fotografias: ficam em fila (um ficheiro recusado pelo tipo não entra)
    fireEvent.change(screen.getByTestId("oc-fotos-input"), { target: { files: [foto("a.png"), foto("b.jpg", "image/jpeg"), foto("c.gif", "image/gif")] } });
    const fila = within(dialogo()).getByRole("list", { name: "Fotografias por carregar" });
    expect(within(fila).getAllByRole("listitem")).toHaveLength(2);
    expect(within(dialogo()).getByText("Carregam depois de a ocorrência ser registada.")).toBeTruthy();
    expect(screen.getByTestId("oc-resumo-fotos")).toHaveTextContent("2 fotografias");
    fireEvent.change(within(dialogo()).getByLabelText("Legenda da fotografia 1 por carregar"), { target: { value: "Teto do hall" } });
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Tirar b.jpg da lista" }));
    expect(screen.getByTestId("oc-resumo-fotos")).toHaveTextContent("1 fotografia");
    expect(estado.carregar).not.toHaveBeenCalled();
    expect(resumo).toBeTruthy();

    fireEvent.click(within(dialogo()).getByRole("button", { name: "Registar ocorrência" }));
    await waitFor(() => expect(estado.carregar).toHaveBeenCalledTimes(1));
    expect(estado.criar).toHaveBeenCalledWith(expect.objectContaining({
      categoria: "canalizacao", risco_seguranca: true, detetada_em: new Date(2026, 11, 17, 7, 30).toISOString(),
      reportado_por_nome: "Maria Silva", reportado_por_fracao: "3.º Esq.", reportado_por_contacto: "912345678",
      acesso: "chave_portaria", acesso_notas: "Chave n.º 4",
    }));
    const dados = (estado.criar.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(dados).not.toHaveProperty("afeta_residentes");
    expect(dados).not.toHaveProperty("edificio_parado");
    // só depois do registo, com o id devolvido
    expect(estado.ordem).toEqual(["criar", "carregar"]);
    const arg = estado.carregar.mock.calls[0]![0];
    expect(arg.ocorrencia).toBe("nova-id");
    expect(arg.fotos.map((x) => [x.ficheiro.name, x.legenda])).toEqual([["a.png", "Teto do hall"]]);
    await waitFor(() => expect(aoGravar).toHaveBeenCalledWith("nova-id"));
    expect(aoFechar).toHaveBeenCalled();
  }, LONGO);

  it("validações iguais aos CHECKs: comprimentos e data de deteção (futuro, mais de um ano)", async () => {
    render(<FormOcorrencia edificioId="e1" aoFechar={vi.fn()} />);
    fireEvent.change(within(dialogo()).getByLabelText("Título"), { target: { value: "Ruído" } });
    fireEvent.change(within(dialogo()).getByLabelText("Nome"), { target: { value: "x".repeat(121) } });
    fireEvent.change(within(dialogo()).getByLabelText("Fração"), { target: { value: "y".repeat(41) } });
    fireEvent.change(within(dialogo()).getByLabelText("Contacto"), { target: { value: "9".repeat(121) } });
    fireEvent.change(within(dialogo()).getByLabelText("Notas de acesso"), { target: { value: "n".repeat(501) } });
    const detetada = within(dialogo()).getByLabelText("Detetada em");
    fireEvent.change(detetada, { target: { value: "2026-12-18T09:00" } });
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Registar ocorrência" }));
    expect(await within(dialogo()).findByText("Não pode ser no futuro.")).toBeTruthy();
    expect(within(dialogo()).getByText("No máximo 40 caracteres.")).toBeTruthy();
    expect(within(dialogo()).getAllByText("No máximo 120 caracteres.")).toHaveLength(2);
    expect(within(dialogo()).getByText("No máximo 500 caracteres.")).toBeTruthy();
    expect(within(dialogo()).getByText("Há 5 campos por corrigir.")).toBeTruthy();
    expect(estado.criar).not.toHaveBeenCalled();

    fireEvent.change(detetada, { target: { value: "2025-12-17T09:59" } });
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Registar ocorrência" }));
    expect(await within(dialogo()).findByText("No máximo um ano antes do registo da ocorrência.")).toBeTruthy();
    expect(estado.criar).not.toHaveBeenCalled();
  }, LONGO);

  it("editar: só envia os campos de detalhe que mudaram — o contacto não alterado não vai", async () => {
    const o = oc({
      categoria: "elevador", reportado_por_nome: "Porteiro", reportado_por_contacto: "213000000", afeta_residentes: true,
      detetada_em: new Date(2026, 11, 17, 7, 15, 42).toISOString(), acesso: "livre",
    });
    render(<FormOcorrencia ocorrencia={o} aoFechar={vi.fn()} />);
    expect((within(dialogo()).getByLabelText("Contacto") as HTMLInputElement).value).toBe("213000000");
    expect((within(dialogo()).getByLabelText("Detetada em") as HTMLInputElement).value).toBe("2026-12-17T07:15");
    expect(radio("Categoria", "Elevador").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(radio("Categoria", "Elétrica"));
    fireEvent.click(screen.getByTestId("oc-impacto-afeta_residentes"));
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Limpar o acesso" }));
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(estado.editar).toHaveBeenCalledTimes(1));
    const { dados } = estado.editar.mock.calls[0]![0];
    expect(dados).toMatchObject({ categoria: "eletrica", afeta_residentes: false, acesso: null });
    for (const k of ["reportado_por_contacto", "reportado_por_nome", "reportado_por_fracao", "detetada_em", "risco_seguranca", "edificio_parado", "acesso_notas"]) {
      expect(dados).not.toHaveProperty(k);
    }
    expect(estado.carregar).not.toHaveBeenCalled();
  }, LONGO);

  it("editar: apagar o contacto envia null; o técnico (só executar) não grava mas carrega fotografias já", async () => {
    render(<FormOcorrencia ocorrencia={oc({ reportado_por_contacto: "213000000" })} aoFechar={vi.fn()} />);
    fireEvent.change(within(dialogo()).getByLabelText("Contacto"), { target: { value: "  " } });
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(estado.editar).toHaveBeenCalledTimes(1));
    expect(estado.editar.mock.calls[0]![0].dados).toMatchObject({ reportado_por_contacto: null });
    cleanup();

    render(<FormOcorrencia ocorrencia={oc({ pode_editar: false, pode_executar: true })} aoFechar={vi.fn()} />);
    expect(within(dialogo()).queryByRole("button", { name: "Guardar" })).toBeNull();
    fireEvent.change(screen.getByTestId("oc-fotos-input"), { target: { files: [foto("d.webp", "image/webp")] } });
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Carregar 1 fotografia" }));
    await waitFor(() => expect(estado.carregar).toHaveBeenCalledTimes(1));
    expect(estado.carregar.mock.calls[0]![0].ocorrencia).toBe("oc1");
    await waitFor(() => expect(within(dialogo()).queryByRole("list", { name: "Fotografias por carregar" })).toBeNull());
  }, LONGO);

  it("ocorrência de outra empresa: o contacto fica reservado e não há escolha de fotografias", () => {
    render(<FormOcorrencia ocorrencia={oc({ pode_editar: false, pode_executar: false })} aoFechar={vi.fn()} />);
    const contacto = within(dialogo()).getByLabelText("Contacto") as HTMLInputElement;
    expect(contacto.disabled).toBe(true);
    expect(within(dialogo()).getByText("O contacto só é visível para quem executa ou edita a ocorrência.")).toBeTruthy();
    expect(screen.queryByTestId("oc-fotos-input")).toBeNull();
    expect(within(dialogo()).queryByRole("button", { name: "Escolher fotografias" })).toBeNull();
  });
});
