/**
 * As condições do contrato de uma admissão, tal como a janela «Enviar contrato» as pede. Puro: tipos, valores por omissão e o que
 * falta preencher. A base volta a verificar tudo (`rpc_hr_contrato_guardar`) e recusa enviar um contrato com espaços em branco.
 */
export type TipoContratoAdmissao = "termo_certo" | "sem_termo";
export const DIAS_CONTRATO = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"] as const;

export interface CargoContrato { id: string; nome: string; funcoes: string | null; salario: number | null; periodicidade: string | null }
export interface ModeloContrato { id: string; nome: string; contrato_tipo: TipoContratoAdmissao }
export const CAMPOS_EMPRESA = ["designacao", "sede", "nipc", "capital_social", "representante", "representante_qualidade", "seguradora", "apolice", "local_assinatura"] as const;
export type CampoEmpresa = (typeof CAMPOS_EMPRESA)[number];
export type EmpresaContrato = Partial<Record<CampoEmpresa | "motivo_termo", string | null>>;

export interface DadosContrato {
  pessoa_id: string;
  pode_guardar: boolean;
  pode_empresa: boolean;
  dados: {
    cargo_id: string | null; funcoes: string | null; tipo_contrato: TipoContratoAdmissao | null; data_inicio: string | null; meses: number | null; motivo_termo: string | null;
    experimental_dias: number | null; horas_semanais: number | null; dias: string[] | null; local: string | null; duodecimos_pct: number | null; subsidio_modo: string | null;
  };
  cargos: CargoContrato[];
  modelos: ModeloContrato[];
  empresa: EmpresaContrato | null;
  empresa_nome: string | null;
  por_assinar: boolean;
}

/** O que está escrito no ecrã: tudo texto, para um campo a meio nunca virar número errado. */
export interface CondicoesContrato {
  cargo_id: string; funcoes: string; tipo_contrato: TipoContratoAdmissao; data_inicio: string; meses: string; motivo_termo: string; experimental_dias: string;
  horas_semanais: string; dias: string[]; local: string; duodecimos_pct: string; subsidio_modo: string;
}
export type CampoCondicao = keyof CondicoesContrato;

const texto = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const numero = (v: string): number => (v.trim() === "" ? NaN : Number(v.trim().replace(",", ".")));

export function condicoesIniciais(d: DadosContrato): CondicoesContrato {
  const x = d.dados;
  const cargo = d.cargos.find((c) => c.id === x.cargo_id);
  const tipo = x.tipo_contrato ?? "termo_certo";
  return {
    cargo_id: cargo ? cargo.id : "", funcoes: x.funcoes ?? cargo?.funcoes ?? "", tipo_contrato: tipo, data_inicio: texto(x.data_inicio), meses: texto(x.meses ?? 6),
    motivo_termo: x.motivo_termo ?? d.empresa?.motivo_termo ?? "", experimental_dias: texto(x.experimental_dias ?? 30), horas_semanais: texto(x.horas_semanais ?? 40).replace(".", ","),
    dias: x.dias?.length ? x.dias : ["seg", "ter", "qua", "qui", "sex"], local: x.local ?? "", duodecimos_pct: texto(x.duodecimos_pct), subsidio_modo: x.subsidio_modo ?? "",
  };
}

/** O período experimental mais longo que a lei deixa para este contrato. */
export function experimentalMaximo(c: Pick<CondicoesContrato, "tipo_contrato" | "meses">): number {
  if (c.tipo_contrato === "sem_termo") return 240;
  return numero(c.meses) >= 6 ? 30 : 15;
}

/** Muda um campo e acerta os que dependem dele: as tarefas seguem o cargo e o período experimental segue a duração. */
export function mudarCondicao<K extends CampoCondicao>(c: CondicoesContrato, campo: K, valor: CondicoesContrato[K], cargos: readonly CargoContrato[]): CondicoesContrato {
  const novo = { ...c, [campo]: valor };
  if (campo === "cargo_id") {
    const antes = cargos.find((x) => x.id === c.cargo_id)?.funcoes ?? "";
    // Tarefas escritas à mão não se perdem ao trocar de cargo.
    if (c.funcoes.trim() === "" || c.funcoes.trim() === antes.trim()) novo.funcoes = cargos.find((x) => x.id === valor)?.funcoes ?? "";
  }
  if (campo === "tipo_contrato" || campo === "meses") {
    const max = experimentalMaximo(novo);
    const dias = numero(c.experimental_dias);
    if (dias > max) novo.experimental_dias = String(max);
    else if (dias === 15 && max >= 30) novo.experimental_dias = "30";
  }
  return novo;
}

/** Os campos por preencher ou com um valor que a base recusava. */
export function errosDasCondicoes(c: CondicoesContrato, cargos: readonly CargoContrato[]): CampoCondicao[] {
  const erros: CampoCondicao[] = [];
  const cargo = cargos.find((x) => x.id === c.cargo_id);
  const horas = numero(c.horas_semanais);
  const meses = numero(c.meses);
  const exp = numero(c.experimental_dias);
  if (!cargo || !(Number(cargo.salario) > 0) || cargo.periodicidade !== "mensal") erros.push("cargo_id");
  if (c.funcoes.trim() === "") erros.push("funcoes");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.data_inicio)) erros.push("data_inicio");
  if (c.tipo_contrato === "termo_certo") {
    if (!Number.isInteger(meses) || meses < 1 || meses > 24) erros.push("meses");
    if (c.motivo_termo.trim() === "") erros.push("motivo_termo");
  }
  if (!Number.isInteger(exp) || exp < 0 || exp > experimentalMaximo(c)) erros.push("experimental_dias");
  if (!(horas > 0 && horas <= 40)) erros.push("horas_semanais");
  if (c.dias.length < 1 || c.dias.length > 6 || horas / c.dias.length > 12) erros.push("dias");
  if (c.local.trim() === "") erros.push("local");
  if (!["0", "50", "100"].includes(c.duodecimos_pct)) erros.push("duodecimos_pct");
  return erros;
}

export function paraGuardar(c: CondicoesContrato): Record<string, unknown> {
  const termo = c.tipo_contrato === "termo_certo";
  return {
    ...c, funcoes: c.funcoes.trim(), local: c.local.trim(), motivo_termo: termo ? c.motivo_termo.trim() : null, meses: termo ? numero(c.meses) : null,
    experimental_dias: numero(c.experimental_dias), horas_semanais: numero(c.horas_semanais), duodecimos_pct: numero(c.duodecimos_pct), subsidio_modo: c.subsidio_modo || null,
  };
}

/** Os dados da empresa que têm de estar no contrato (o capital social é o único que pode faltar). */
export function faltaNaEmpresa(e: EmpresaContrato | null): CampoEmpresa[] {
  return CAMPOS_EMPRESA.filter((k) => k !== "capital_social" && (k === "nipc" ? !/^\d{9}$/.test((e?.nipc ?? "").replace(/\s/g, "")) : (e?.[k] ?? "").trim() === ""));
}

/** Os códigos que a base devolve em `falta` e que têm texto próprio; os outros são campos do modelo que ficavam em branco. */
export const FALTAS_CONHECIDAS = ["empresa", "nascimento", "nacionalidade", "estado_civil", "morada", "documento", "nif", "cargo", "tarefas", "vinculo", "data_fim", "motivo", "experimental",
  "horario", "local", "retribuicao", "salario_cargo", "tipo"] as const;
/** As que se preenchem na ficha da pessoa, não nesta janela. */
export const FALTAS_DA_FICHA: readonly string[] = ["nascimento", "nacionalidade", "estado_civil", "morada", "documento", "nif"];
