// As pessoas dos recursos humanos ligadas ao terreno (23/12/2026): o que falta a cada uma para receber serviços, e onde se resolve.
// Regras puras, com testes.
export interface PessoaDaCasa {
  id: string; nome: string; empresa_id: string; empresa: string; /** Está na BMG Services, e não numa das empresas que fazem os serviços. */ na_mae: boolean;
  cargo: string | null; cargo_tecnico: boolean; /** AAAA-MM-DD */ saida: string | null; /** Aparece quando se escolhe quem vai. */ recebe: boolean;
  conta: boolean; /** Veio de um fornecedor: o contrato, o preço e a ligação tratam-se na ficha dele. */ fornecedor: boolean;
  oficios: string[]; /** Os que já vêm com a função: mudam-se na função. */ oficios_da_funcao: string[];
  zona: string | null; telefone: string | null; email: string | null; custo: boolean; horario: boolean; pode_editar: boolean;
}
/** `empresas`: aquelas de que se podem ver as fichas. Das outras não se sabe nada, nem se diz que estão vazias. */
export interface Pessoal { empresas: string[]; pessoas: PessoaDaCasa[] }
export type IdFalta = "empresa" | "saiu" | "funcao" | "conta" | "custo" | "horario" | "oficios" | "zona";
export interface Falta { id: IdFalta; /** Sem isto não recebe serviços. */ impede: boolean; curto: string; porque: string; /** Onde se resolve, no RH da empresa da pessoa; sem ele, resolve-se aqui. */ rh?: string; botao: string }

export function faltas(p: PessoaDaCasa, hoje: string): Falta[] {
  const ficha = `/rh-exemplo/pessoas/${p.id}`, l: Falta[] = [];
  if (p.saida && p.saida < hoje) return [{ id: "saiu", impede: true, curto: "Já saiu", porque: "A data de saída já passou. Se voltou, abre-lhe um contrato novo.", rh: `${ficha}?tab=contratos`, botao: "Abrir contratos" }];
  if (p.na_mae) l.push({ id: "empresa", impede: true, curto: "Está na BMG Services", porque: "Os serviços são feitos pelas outras três empresas. A ficha tem de estar numa delas.", rh: ficha, botao: "Abrir a ficha" });
  if (!p.cargo_tecnico) l.push({ id: "funcao", impede: true, curto: "Sem função de técnico", porque: p.cargo ? `A função «${p.cargo}» não está marcada como técnica. Liga «técnico» nessa função, ou dá-lhe outra.` : "Ainda não tem função. Dá-lhe uma que esteja marcada como técnica.",
    rh: p.cargo ? "/rh-exemplo/pessoas?tab=cargos" : `${ficha}?tab=laborais`, botao: p.cargo ? "Abrir funções" : "Dar uma função" });
  if (!p.fornecedor) {
    if (!p.conta) l.push({ id: "conta", impede: false, curto: "Sem conta", porque: "Sem conta não vê a agenda, não faz check-in e não marca o ponto.", rh: ficha, botao: "Criar o acesso" });
    if (!p.custo) l.push({ id: "custo", impede: false, curto: "Sem custo por hora", porque: "Sem o custo não se sabe quanto se ganha nos serviços que faz.", rh: `${ficha}?tab=custo`, botao: "Pôr a retribuição" });
    if (!p.horario) l.push({ id: "horario", impede: false, curto: "Sem horário", porque: "Sem horário não se sabe quem está atrasado.", rh: `${ficha}?tab=planeamento`, botao: "Pôr o horário" });
  }
  if (!p.oficios.length) l.push({ id: "oficios", impede: false, curto: "Sem especialidades", porque: "Servem para sugerir a pessoa certa para cada serviço.", botao: "" });
  if (!p.zona?.trim()) l.push({ id: "zona", impede: false, curto: "Sem zona", porque: "Serve para escolher quem está mais perto.", botao: "" });
  return l;
}
export type EstadoPessoa = "pronta" | "falta" | "fora";
/** `fora`: não recebe serviços e nem é técnica (quem trabalha no escritório). Não é um erro. */
export function estadoDaPessoa(p: PessoaDaCasa, hoje: string): EstadoPessoa {
  const l = faltas(p, hoje);
  if (!l.length) return "pronta";
  if (!p.recebe && (!p.cargo_tecnico || l[0]!.id === "saiu")) return "fora";
  return "falta";
}

export interface EmpresaComPessoas { id: string; nome: string; naMae: boolean; pessoas: PessoaDaCasa[]; /** Os que não são técnicos. */ fora: PessoaDaCasa[]; prontas: number }
export function porEmpresas(l: readonly PessoaDaCasa[], empresas: readonly { id: string; nome: string }[], hoje: string): EmpresaComPessoas[] {
  const m = new Map<string, EmpresaComPessoas>(empresas.map((e) => [e.id, { id: e.id, nome: e.nome, naMae: false, pessoas: [], fora: [], prontas: 0 }]));
  for (const p of l) {
    // da BMG Services só interessa quem tem função de técnico: está no sítio errado
    if (p.na_mae && !p.cargo_tecnico) continue;
    const g = m.get(p.empresa_id) ?? { id: p.empresa_id, nome: p.empresa, naMae: p.na_mae, pessoas: [], fora: [], prontas: 0 }, e = estadoDaPessoa(p, hoje);
    m.set(p.empresa_id, g);
    if (e === "fora") g.fora.push(p); else g.pessoas.push(p);
    if (e === "pronta") g.prontas++;
  }
  return [...m.values()].filter((g) => !g.naMae || g.pessoas.length);
}
/** As especialidades que já se usam na empresa, para escolher em vez de escrever. */
export const oficiosDaEmpresa = (l: readonly PessoaDaCasa[], empresa: string): string[] => {
  const m = new Map<string, string>();
  for (const p of l) if (p.empresa_id === empresa) for (const o of p.oficios) if (!m.has(o.toLowerCase())) m.set(o.toLowerCase(), o);
  return [...m.values()].sort((a, b) => a.localeCompare(b, "pt"));
};
export function juntarOficio(l: readonly string[], novo: string): string[] {
  const novos = novo.split(",").map((x) => x.trim()).filter(Boolean), out = [...l];
  for (const n of novos) if (!out.some((x) => x.toLowerCase() === n.toLowerCase())) out.push(n);
  return out;
}

/** Um serviço marcado cujo técnico, entretanto, ficou ausente ou saiu. */
export interface SemQuemVa { tarefa_id: string; titulo: string; edificio_id: string; inicio_previsto: string; pessoa_id: string; tecnico_nome: string | null; motivo: "ausente" | "saiu" }
