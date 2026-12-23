// BMG-Services (CRM → Pessoas, fase 2, fatia B): as escritas do ecrã «Pessoas» das empresas BMG (migração 20270169100000):
// bmg_guardar_pessoa, bmg_ligar_pessoa, bmg_desligar_pessoa, bmg_registar_contacto e bmg_apagar_pessoa. Depois de cada uma volta a
// ler tudo o que o módulo leu na empresa ativa (as pessoas e também a lead/edifício que a ligação toca). O sucesso vai num toast; os
// erros mostram-se dentro do formulário/ficha (o texto do servidor, ou o das regras BMG170/BMG171), sem toast.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { useOrgAtiva } from "@/hooks/bmg/escritaBmg";
import { ErroBmg, chaveBmg, codigoBmg, invalidarBmg, lerTodas, mensagemBmg, opcoesLeitura, rpcBmg, type Pagina } from "@/hooks/bmg/rpcBmg";
import type { EdificioCarteira } from "@/hooks/bmg/tipos";
import type { LeadsLidas } from "@/hooks/bmg/tiposF2";
import { PERM_BMG } from "../pecas";
import type { CanalRegisto, Influencia, Papel, PessoaBmg } from "./pessoasBmg";
import { chavePar, type DuplicadosLidos, type JuntarPessoas, type ParLido, type ResultadoJuntar } from "./duplicados";

/** A permissão das Leads de edifícios (bmg_ler_leads exige-a). */
export const PERM_COMERCIAL = "bmg.comercial.ver";
/** Editar leads: ligar pessoas a leads (bmg_contacto_alvo exige-a). */
export const PERM_COMERCIAL_EDITAR = "bmg.comercial.editar";

/* ------------------------------------------------------------------ contrato ------------------------------------------------------------------ */

export interface DadosPessoa {
  nome?: string;
  email?: string;
  telefone?: string;
  entidade?: string;
  cargo?: string;
  notas?: string;
}
export interface Alvo { oportunidade_id?: string; edificio_id?: string }
export interface DadosLigar extends Alvo { papel?: Papel; influencia?: Influencia | null; nota?: string | null }
export interface GuardarPessoa extends DadosPessoa { id?: string; organization_id?: string; ligar?: DadosLigar }
export interface ResultadoLigar {
  ok: boolean;
  ligacao_id: string;
  criada: boolean;
  contacto_id: string;
  tipo: "lead" | "edificio";
  alvo_id: string;
  papel: Papel;
  influencia: Influencia | null;
  nota: string | null;
  papel_efetivo: Papel;
  origens: string[];
}
export interface ResultadoGuardarPessoa { ok: boolean; id: string; criada: boolean; ligacao: ResultadoLigar | null }
export interface RegistarContacto extends Alvo {
  contacto_id: string;
  canal: CanalRegisto;
  em: string;
  resumo: string;
  proximo_passo?: string;
  proximo_em?: string;
}

/** O dia (AAAA-MM-DD) de um instante em Europe/Lisbon (vive em diaLisboa.ts, puro; reexportado aqui). */
export { diaLisboa } from "./diaLisboa";

/** Os canais de um contacto registado (bmg_contacto_registos.canal). */
export const CANAIS: readonly { k: CanalRegisto; rotulo: string }[] = [
  { k: "telefone", rotulo: "Telefone" }, { k: "email", rotulo: "Email" }, { k: "reuniao", rotulo: "Reunião" },
  { k: "visita", rotulo: "Visita" }, { k: "whatsapp", rotulo: "WhatsApp" }, { k: "outro", rotulo: "Outro" },
];

const doisDig = (n: number) => String(n).padStart(2, "0");
/** «AAAA-MM-DDTHH:MM» na hora local (o valor de um input datetime-local). */
export const paraLocal = (d: Date) =>
  `${d.getFullYear()}-${doisDig(d.getMonth() + 1)}-${doisDig(d.getDate())}T${doisDig(d.getHours())}:${doisDig(d.getMinutes())}`;

/* ------------------------------------------------------------------ erros ------------------------------------------------------------------ */

/** BMG171 (email duplicado): o id da pessoa que já existe (vem no DETAIL do erro). */
/** O DETAIL (um id) de um erro com este código, ou null. */
export function idDoErro(e: unknown, codigo: string): string | null {
  if (codigoBmg(e) !== codigo) return null;
  const o = e instanceof ErroBmg ? e.original : e;
  const d = o && typeof o === "object" ? (o as { details?: unknown }).details : null;
  return typeof d === "string" && d.trim() ? d.trim() : null;
}
export const idDuplicado = (e: unknown) => idDoErro(e, "BMG171");

/** O texto do erro de uma escrita das pessoas: a regra do ecrã para BMG171 (com «Abrir»); o resto, o texto do servidor. */
export function mensagemPessoa(e: unknown): string {
  switch (codigoBmg(e)) {
    case "BMG171": return "Já existe uma pessoa com este email.";
    default: return mensagemBmg(e); // BMG170 incluído: o servidor diz porquê (email, telefone ou nome)
  }
}

/* ------------------------------------------------------------------ escritas ------------------------------------------------------------------ */

function useEscritaPessoas<V, R>(chamar: (v: V) => Promise<R>, ok: (r: R, v: V) => string | null, comDuplicados = false) {
  const qc = useQueryClient();
  const org = useOrgAtiva();
  return useMutation<R, unknown, V>({
    mutationFn: chamar,
    onSuccess: (r, v) => {
      const t = ok(r, v);
      if (t) toast({ title: "Pessoas", description: t });
    },
    // também depois de um erro: um desligar em dois passos pode ter feito o primeiro
    onSettled: async () => {
      await invalidarBmg(qc, org);
      // a janela dos duplicados só passa ao par seguinte com os pares novos já lidos
      if (comDuplicados) await qc.refetchQueries({ queryKey: chaveDuplicados(org) }, { cancelRefetch: false });
    },
  });
}

export const useGuardarPessoa = () =>
  useEscritaPessoas((p: GuardarPessoa) => rpcBmg<ResultadoGuardarPessoa>("bmg_guardar_pessoa", { p_dados: p }),
    (r) => (r.criada ? "Pessoa criada." : "Pessoa guardada."));

export const useLigarPessoa = () =>
  useEscritaPessoas((p: DadosLigar & { contacto_id: string }) => rpcBmg<ResultadoLigar>("bmg_ligar_pessoa", { p_dados: p }),
    (r) => (r.criada ? "Pessoa ligada." : "Ligação guardada."));

/** O que se desliga de um par pessoa ↔ alvo: a ligação feita aqui (manual) e/ou a cópia da lead ganha. */
export interface Desligar { manual: string | null; ganha: string | null }

/**
 * Desliga o par: a manual e a cópia da lead ganha, uma de cada vez. Se a segunda falhar depois de a primeira ter saído, o erro diz
 * exatamente o que ficou feito (e a leitura volta a fazer-se na mesma).
 */
export const useDesligarPessoa = () =>
  useEscritaPessoas(async (d: Desligar) => {
    const ids = [d.manual, d.ganha].filter((x): x is string => !!x);
    let removida = false;
    for (let i = 0; i < ids.length; i += 1) {
      try {
        const r = await rpcBmg<{ ok: boolean; pessoa_removida: boolean }>("bmg_desligar_pessoa", { p_ligacao: ids[i] });
        removida = removida || !!r?.pessoa_removida;
      } catch (e) {
        if (i === 0) throw e;
        throw new Error(`Saiu a ligação feita aqui, mas não a que veio da lead ganha: ${mensagemBmg(e)}`);
      }
    }
    return { n: ids.length, removida };
  }, (r) => {
    const base = r.n > 1 ? "Saíram as duas ligações (a feita aqui e a que veio da lead ganha)." : "Ligação retirada.";
    return r.removida ? `${base} A pessoa ficou sem nada e saiu.` : base;
  });

export const useRegistarContacto = () =>
  useEscritaPessoas((p: RegistarContacto) => rpcBmg<{ ok: boolean; id: string }>("bmg_registar_contacto", { p_dados: p }),
    () => "Contacto registado.");

export const useApagarPessoa = () =>
  useEscritaPessoas((id: string) => rpcBmg<{ ok: boolean }>("bmg_apagar_pessoa", { p_id: id }), () => "Pessoa apagada.");

/* ------------------------------------------------------------------ duplicados ------------------------------------------------------------------ */

/**
 * Fora da raiz «bmg» de propósito: quem escreve espera por tudo o que invalidarBmg volta a ler, e esta leitura (compara todas as
 * pessoas entre si) não pode atrasar nem fazer falhar as outras escritas. Volta a ler-se quando as pessoas mudam (useDuplicados).
 */
export const chaveDuplicados = (org: string | null | undefined) => ["bmg-duplicados", org ?? null] as const;

/** Tira já da leitura os pares tratados (se a leitura seguinte falhar, não voltam a ser sugeridos). */
function useTirarPares() {
  const qc = useQueryClient();
  const org = useOrgAtiva();
  return (tratado: (p: ParLido) => boolean) =>
    qc.setQueryData<DuplicadosLidos>(chaveDuplicados(org), (d) => (d ? { ...d, pares: (d.pares ?? []).filter((p) => !tratado(p)) } : d));
}

/** `aoJuntar` corre assim que o servidor confirma, antes de as pessoas voltarem a ler. */
export function useJuntarPessoas(aoJuntar: (fica: string, sai: string) => void) {
  const tirar = useTirarPares();
  return useEscritaPessoas((p: JuntarPessoas) => rpcBmg<ResultadoJuntar>("bmg_juntar_pessoas", { p_dados: p }), (_r, v) => {
    aoJuntar(v.fica_id, v.sai_id);
    tirar((p) => p.a === v.sai_id || p.b === v.sai_id);
    return "Pessoas juntadas.";
  }, true);
}

export function useMarcarDistintas() {
  const tirar = useTirarPares();
  return useEscritaPessoas((p: { p_a: string; p_b: string }) => rpcBmg<{ ok: boolean }>("bmg_marcar_pessoas_distintas", p), (_r, v) => {
    tirar((p) => chavePar(p.a, p.b) === chavePar(v.p_a, v.p_b));
    return "Ficam como pessoas diferentes.";
  }, true);
}

/* ------------------------------------------------------------------ alvos para ligar ------------------------------------------------------------------ */

export interface OpcaoAlvo { id: string; nome: string }

/**
 * Os edifícios (bmg_ler_carteira) e as leads (bmg_ler_leads) a que se pode ligar uma pessoa, com as MESMAS chaves de cache da
 * Carteira e das Leads de edifícios. Só se pedem com o formulário aberto e a quem pode ler e editar cada um.
 */
export function usePermLigar() {
  const org = useOrgAtiva();
  const { hasPermission, loading } = usePermissions();
  const pode = (p: string) => !loading && hasPermission(p);
  return {
    podeLeads: !!org && pode(PERM_COMERCIAL) && pode(PERM_COMERCIAL_EDITAR),
    podeEdificios: !!org && pode(PERM_BMG.edificiosVer) && pode(PERM_BMG.edificiosEditar),
  };
}

/**
 * `orgAlvo`: só os alvos desta empresa (a da pessoa; numa pessoa nova, a empresa ativa) — leads pela empresa da lead, edifícios pela
 * empresa dona (organization_id da carteira). A ligação exige a mesma empresa nos dois (BMG174).
 */
export function useAlvosLigacao(ativo: boolean, orgAlvo: string | null | undefined) {
  const org = useOrgAtiva();
  const perm = usePermLigar();
  const podeLeads = ativo && perm.podeLeads;
  const podeEdificios = ativo && perm.podeEdificios;
  const leads = useQuery({
    queryKey: chaveBmg(org, "leads", {}),
    enabled: podeLeads,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<LeadsLidas>("bmg_ler_leads", { p_org: org, p_filtros: {} }),
  });
  const carteira = useQuery({
    queryKey: chaveBmg(org, "carteira"),
    enabled: podeEdificios,
    ...opcoesLeitura,
    queryFn: async () => {
      const { itens, total } = await lerTodas<EdificioCarteira>((limite, offset) =>
        rpcBmg<Pagina<EdificioCarteira>>("bmg_ler_carteira", { p_org: org, p_limite: limite, p_offset: offset }));
      return { itens, total };
    },
  });
  const daEmpresa = (o: string | null | undefined) => !!orgAlvo && o === orgAlvo;
  const opLeads: OpcaoAlvo[] = podeLeads
    ? (leads.data?.leads ?? []).filter((l) => daEmpresa(l.organization_id)).map((l) => ({ id: l.id, nome: [l.numero, l.nome].filter(Boolean).join(" · ") }))
    : [];
  const opEdificios: OpcaoAlvo[] = podeEdificios
    ? (carteira.data?.itens ?? []).filter((e) => daEmpresa(e.organization_id)).map((e) => ({ id: e.id, nome: e.nome }))
    : [];
  return {
    leads: opLeads,
    edificios: opEdificios,
    podeLeads,
    podeEdificios,
    carregando: (podeLeads && leads.isLoading) || (podeEdificios && carteira.isLoading),
  };
}

/* ------------------------------------------------------------------ convidar para o portal (fatia E) ------------------------------------------------------------------ */

export interface ResultadoConvitePessoa {
  contacto_id: string;
  utilizador_id: string;
  email: string;
  estado: string;
  edificios: string[];
  pode_aprovar: boolean;
  telefone_ignorado: boolean;
  convite_por_enviar: boolean;
}

/** Passo 1: o acesso ao portal com os dados da pessoa (nome/email/telefone vêm dela no servidor). */
export function useCriarAcessoPessoa() {
  const qc = useQueryClient();
  const org = useOrgAtiva();
  return useMutation<ResultadoConvitePessoa, unknown, { contacto: string; edificios: string[]; pode_aprovar: boolean }>({
    mutationFn: (v) => rpcBmg<ResultadoConvitePessoa>("bmg_convidar_pessoa_portal", {
      p_contacto: v.contacto, p_dados: { edificios: v.edificios, pode_aprovar: v.pode_aprovar },
    }),
    // as pessoas e os acessos do portal (todas as leituras BMG da empresa)
    onSettled: () => { void invalidarBmg(qc, org); },
  });
}

/** Quando se pode convidar: sem acesso em vigor (nenhum, ou revogado). */
export const podeConvidar = (p: PessoaBmg) => !p.portal || p.portal.estado === "revogado";

/** Telefone que o portal aceita para o código SMS: 9 a 20 dígitos (a regra de bmg_op_tel_portal / BMG073). */
export const telefonePortal = (t: string | null | undefined) => { const n = (t ?? "").replace(/\D/g, "").length; return n >= 9 && n <= 20; };

/**
 * Num BMG072, o acesso a que se pode reenviar o convite (o DETAIL), ou null. A RPC tem dois BMG072:
 *  · «Esta pessoa já tem acesso ao portal (<estado>): …» — o acesso é da própria pessoa: só se oferece reenviar se o estado for
 *    «convidado» (ativo/suspenso geram-se no Portal do cliente);
 *  · «Já existe um acesso ao portal com o email …: gira-o no Portal do cliente.» — o acesso é de outra entrada: nunca se oferece.
 * Distingue-se pelo texto do servidor (o código é o mesmo).
 */
export function acessoParaReenviar(e: unknown): string | null {
  const id = idDoErro(e, "BMG072");
  if (!id) return null;
  const msg = e instanceof Error ? e.message : "";
  return /já tem acesso ao portal \(convidado\)/i.test(msg) && !/gira-o no Portal do cliente/i.test(msg) ? id : null;
}
