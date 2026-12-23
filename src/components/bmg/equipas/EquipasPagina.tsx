// BMG-Services (fase 4; distribuição de serviços a 18/12): Equipas (/edificios/equipas). Duas vistas (a escolha fica guardada):
//  - «Quadro» (QuadroDistribuicao): «Por atribuir» à esquerda e as pessoas à direita; arrastar atribui/troca/tira a pessoa de um
//    serviço (bmg_atribuir_servico), e o que se atribui aparece logo na agenda;
//  - «Cartões»: uma secção por empresa com o cartão de cada pessoa (bmg_ler_equipas): ofícios, mini-agenda da semana (bmg_ler_agenda),
//    carga, avisos (turno fora do horário do RH, turnos sobrepostos), horário do RH, edifícios com os papéis (afeta/substituta…)
//    e «terminar», os serviços por edifício (bmg_ler_servicos), telefone e certificação.
// Ações com bmg.equipas.editar (permissoes.editar do servidor): «Atribuir serviço» (assistente em 3 passos), «Papel no edifício»
// (a afetação, bmg_atribuir_pessoa: não cria serviços), terminar uma afetação e a certificação. As regras são do servidor.
// Empresas: na gestora (BMGest) a própria e as ligadas aos edifícios da carteira; nas outras só a própria.
// «Abrir ficha no RH» só nas pessoas da empresa ativa e com hr.pessoas.view (a ficha do RH abre na empresa ativa).
// 22/12 (acrescentos): horas de turnos sobre as do contrato do RH e a explicação da carga; selo «DEMO» no nome; nos Cartões, procurar
// pessoa e filtrar por empresa.
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Building2, CalendarRange, GraduationCap, KanbanSquare, LayoutGrid, Plus, Search, UserCog, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/frota/campos";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { useCarteira } from "@/hooks/bmg/useEdificios";
import { codigoBmg, mensagemBmg } from "@/hooks/bmg/rpcBmg";
import { useAgenda, useAtribuirPessoa, useEquipas, useGuardarCertificacao, useTerminarAtribuicao } from "@/hooks/bmg/useEquipas";
import { useServicos } from "@/hooks/bmg/useServicos";
import type { EdificioCarteira, OcorrenciaResumo } from "@/hooks/bmg/tipos";
import {
  ROTULO_FASE_CERT, ROTULO_FUNCAO, type AtribuicaoEdificio, type BlocoAgendaF4, type Certificacao, type FuncaoAtribuicao, type PessoaEquipa,
} from "@/hooks/bmg/tiposF4";
import type { AfetacaoServico, ServicoEquipa } from "@/hooks/bmg/tiposServicos";
import { Avatar, Carregando, Cabecalho, ChipEmpresa, EmPreparacao, ErroLeitura, PERM_BMG, Segmento, Selo, VazioIlustrado, fData, useTemBmg } from "../pecas";
import { DialogoAcao } from "../contratos/DialogoAcao";
import { NotaApoio } from "../contratos/pecasSemDados";
import { useOcorrenciasPorResolver } from "../agenda/useOcorrenciasPorResolver";
import { diasDaSemana } from "../agenda/regrasAgenda";
import { destinoServico, segundaDaSemana, textoHorario } from "./regrasEquipas";
import {
  CARGA_ALTA, TEXTO_CARGA, TEXTO_HORAS, agruparPorEdificio, alertasPessoa, chaveServico, diaLisboa, resumoSemana, separarEtiquetas, textoHorasTurnos, textoQuando,
  validacoesPessoa, type EmpresaEquipa,
} from "./regrasDistribuicao";
import { BotaoExplicacao, IconeTipo, MiniSemana, NomePessoa, ResumoValidacao } from "./pecasServico";
import { QuadroDistribuicao } from "./QuadroDistribuicao";
import { AssistenteServico } from "./AssistenteServico";
import "../edificio/ficha.css";

/** As empresas a mostrar: a ativa primeiro; na gestora, também as ligadas aos edifícios (sem repetir). */
export function empresasDasEquipas(ativa: EmpresaEquipa | null, gestora: boolean, ligadas: readonly { org_id: string; nome_curto: string }[]): EmpresaEquipa[] {
  const m = new Map<string, EmpresaEquipa>();
  if (ativa) m.set(ativa.id, ativa);
  if (gestora) for (const e of ligadas) if (!m.has(e.org_id)) m.set(e.org_id, { id: e.org_id, nome: e.nome_curto });
  return [...m.values()];
}

/** Os edifícios da carteira com a empresa ligada (ativa). */
export const edificiosDaEmpresa = (edificios: readonly EdificioCarteira[], org: string): EdificioCarteira[] =>
  edificios.filter((b) => (b.empresas ?? []).some((e) => e.org_id === org && e.ativa !== false));

const FUNCOES_ATRIBUIR: FuncaoAtribuicao[] = ["afeta", "substituta", "tecnico", "concierge", "supervisor", "outro"];
const TOM_FASE = { em_formacao: "neutral", formado: "info", acompanhado: "warn", autonomo: "ok" } as const;
const TOM_PAPEL: Partial<Record<string, "info" | "warn">> = { afeta: "info", substituta: "warn" };

type Vista = "quadro" | "cartoes";
const VISTAS = [
  { valor: "quadro", rotulo: "Quadro", icone: KanbanSquare },
  { valor: "cartoes", rotulo: "Cartões", icone: LayoutGrid },
] as const;
const CHAVE_VISTA = "bmg.equipas.vista";
function vistaGuardada(): Vista {
  try { return localStorage.getItem(CHAVE_VISTA) === "cartoes" ? "cartoes" : "quadro"; } catch { return "quadro"; }
}

function Kv({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return <div className="flex justify-between gap-3 text-sm"><b className="shrink-0 font-medium text-muted-foreground">{rotulo}</b><span className="min-w-0 text-right">{children}</span></div>;
}

type Dialogo =
  | { tipo: "atribuir"; p: PessoaEquipa }
  | { tipo: "terminar"; p: PessoaEquipa; a: AtribuicaoEdificio; edificio: string }
  | { tipo: "certificar"; p: PessoaEquipa };

const normalizar = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt");

/** 22/12: a pesquisa dos Cartões: nome (sem etiquetas), cargo, ofícios e edifícios da pessoa. */
export function pessoaCorresponde(p: Pick<PessoaEquipa, "nome" | "cargo" | "oficios" | "edificios">, pesquisa: string): boolean {
  const q = normalizar(pesquisa.trim());
  if (!q) return true;
  return normalizar([separarEtiquetas(p.nome).nome, p.cargo ?? "", ...(p.oficios ?? []), ...(p.edificios ?? []).map((e) => e.nome)].join(" ")).includes(q);
}

/** O que as secções e o quadro partilham (lido uma vez na página). */
interface Partilhado {
  servicos: readonly ServicoEquipa[];
  servicosOk: boolean;
  blocos: readonly BlocoAgendaF4[];
  dias: readonly string[];
  hoje: string;
  /** 23/12: a sessão pode abrir a ficha do edifício. */
  verEdificio: boolean;
  aoAtribuirServico: (p: PessoaEquipa, empresa: EmpresaEquipa) => void;
}

function SeccaoEmpresa({ empresa, ativa, abertasDe, verOcorrencias, podeAbrirRh, edificios, partilhado, pesquisa = "" }: {
  empresa: EmpresaEquipa;
  ativa: boolean;
  abertasDe: (pessoa: string) => number;
  verOcorrencias: boolean;
  podeAbrirRh: boolean;
  edificios: readonly EdificioCarteira[];
  partilhado: Partilhado;
  pesquisa?: string;
}) {
  const { dados, carregando, erro, recarregar } = useEquipas(empresa.id);
  const [dlg, setDlg] = useState<Dialogo | null>(null);
  const todasPessoas = dados?.pessoas ?? [];
  const pessoas = pesquisa.trim() ? todasPessoas.filter((p) => pessoaCorresponde(p, pesquisa)) : todasPessoas;
  const editar = !!dados?.permissoes?.editar;
  const ligados = edificiosDaEmpresa(edificios, empresa.id);
  const semAcesso = !!erro && codigoBmg(erro) === "BMG002";
  const porPessoa = useMemo(() => {
    const m = new Map<string, ServicoEquipa[]>();
    for (const s of partilhado.servicos) if (s.pessoa_id) { const l = m.get(s.pessoa_id) ?? []; l.push(s); m.set(s.pessoa_id, l); }
    return m;
  }, [partilhado.servicos]);
  return (
    <section aria-label={`Equipa ${empresa.nome}`} className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><ChipEmpresa nome={empresa.nome} /> {carregando || erro ? "" : `${pessoas.length}${pessoas.length !== todasPessoas.length ? ` de ${todasPessoas.length}` : ""} ${todasPessoas.length === 1 ? "pessoa" : "pessoas"}`}</h2>
      {semAcesso ? <p className="text-sm text-muted-foreground">{mensagemBmg(erro)}</p>
        : erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} />
        : carregando ? <Carregando /> : todasPessoas.length === 0 ? (
          <VazioIlustrado titulo="Sem pessoas ativas no RH desta empresa." />
        ) : pessoas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Ninguém desta empresa com esta pesquisa.</p>
        ) : (
          <div className="bmg-grade grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))]">
            {pessoas.map((p, i) => (
              <CartaoPessoa key={p.pessoa_id} p={p} i={i} empresa={empresa} ativa={ativa} editar={editar} podeAbrirRh={podeAbrirRh}
                abertas={verOcorrencias ? abertasDe(p.pessoa_id) : 0} servicos={porPessoa.get(p.pessoa_id) ?? []} partilhado={partilhado}
                aoDialogo={setDlg} />
            ))}
          </div>
        )}
      {dlg?.tipo === "atribuir" ? <DialogoAtribuir p={dlg.p} edificios={ligados} aoFechar={() => setDlg(null)} /> : null}
      {dlg?.tipo === "terminar" ? <DialogoTerminar p={dlg.p} a={dlg.a} edificio={dlg.edificio} aoFechar={() => setDlg(null)} /> : null}
      {dlg?.tipo === "certificar" ? <DialogoCertificacao p={dlg.p} aoFechar={() => setDlg(null)} /> : null}
    </section>
  );
}

function CartaoPessoa({ p, i, empresa, ativa, editar, podeAbrirRh, abertas: n, servicos, partilhado, aoDialogo }: {
  p: PessoaEquipa; i: number; empresa: EmpresaEquipa; ativa: boolean; editar: boolean; podeAbrirRh: boolean; abertas: number;
  servicos: readonly ServicoEquipa[]; partilhado: Partilhado; aoDialogo: (d: Dialogo) => void;
}) {
  const pct = Math.max(0, Math.min(100, Number(p.carga_pct) || 0));
  const horario = textoHorario(p.horario);
  const cert = p.certificacao;
  const resumo = useMemo(() => resumoSemana(partilhado.blocos, p.pessoa_id, partilhado.dias), [partilhado.blocos, partilhado.dias, p.pessoa_id]);
  const minutos = resumo.reduce((a, d) => a + d.minutos, 0);
  const horas = textoHorasTurnos(minutos, p.horas_semanais);
  const validacoes = useMemo(() => validacoesPessoa(partilhado.blocos, p.pessoa_id), [partilhado.blocos, p.pessoa_id]);
  const alertas = useMemo(() => alertasPessoa(p.horario, servicos), [p.horario, servicos]);
  const grupos = useMemo(() => agruparPorEdificio(servicos), [servicos]);
  return (
    <article className="bmg-cartao bmg-cascata flex flex-col gap-3 p-4" style={{ "--i": Math.min(i, 12) } as CSSProperties} data-testid="bmg-pessoa-equipa">
      <div className="flex items-center gap-3">
        <Avatar nome={p.nome} empresa={empresa.nome} tamanho={44} />
        <div className="min-w-0 flex-1"><h3 className="font-semibold"><NomePessoa nome={p.nome} /></h3><p className="truncate text-sm text-muted-foreground">{p.cargo ?? "—"}</p></div>
        <Button asChild size="icon" variant="ghost" className="h-9 w-9 flex-none">
          <Link to={`/edificios/agenda?pessoa=${encodeURIComponent(p.pessoa_id)}`} aria-label={`Ver ${p.nome} na agenda`} title="Ver na agenda">
            <CalendarRange className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
      </div>
      {p.oficios?.length ? <div className="flex flex-wrap gap-1">{p.oficios.map((o) => <span key={o} className="bmg-chip e-gest">{o}</span>)}</div> : null}
      <div className="space-y-2 rounded-xl border p-2.5" style={{ borderColor: "var(--bmg-line)" }}>
        <MiniSemana resumo={resumo} hoje={partilhado.hoje} />
        <ResumoValidacao v={validacoes} />
        <div className="bmg-carga">
          <span className="flex items-center gap-1">
            <span>{p.blocos_semana} {p.blocos_semana === 1 ? "tarefa" : "tarefas"} esta semana{horas ? ` · ${horas}` : ""}{n ? ` · ${n} ${n === 1 ? "ocorrência aberta" : "ocorrências abertas"}` : ""}</span>
            <BotaoExplicacao rotulo={`O que é a carga de ${p.nome}`} className="-my-1">
              <p>{TEXTO_CARGA}</p>
              <p className="mt-1.5">{TEXTO_HORAS}</p>
              <p className="mt-1.5 font-semibold tabular-nums">Carga {Math.round(pct)}%{horas ? ` · ${horas}` : ""}{p.horas_semanais ? "" : " · sem horas de contrato no RH"}.</p>
            </BotaoExplicacao>
          </span>
          <div className="bmg-carga-barra" role="img" aria-label={`Carga semanal ${pct} %`}><i className={pct >= CARGA_ALTA ? "alto" : undefined} style={{ width: `${pct}%` }} /></div>
        </div>
      </div>
      {alertas.length ? (
        <ul className="space-y-1" aria-label="Avisos">
          {alertas.map((a, k) => (
            <li key={k} className="flex items-start gap-1.5 rounded-lg px-2 py-1.5 text-xs" style={{ background: "var(--bmg-quente-f)", color: "var(--bmg-warn)" }}>
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden="true" />{a.texto}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="space-y-1">
        <Kv rotulo="Horário">{horario || "—"}{p.horas_semanais ? <span className="block text-xs text-muted-foreground">{p.horas_semanais} h por semana</span> : null}</Kv>
        <Kv rotulo="Edifícios atribuídos">
          {p.edificios?.length ? (
            <ul className="space-y-1">
              {p.edificios.map((e) => (
                <li key={e.edificio_id} className="flex flex-wrap items-center justify-end gap-1">
                  <Link className="font-medium underline-offset-2 hover:underline" to={`/edificios/${encodeURIComponent(e.edificio_id)}`}>{e.nome}</Link>
                  {(e.funcoes ?? []).map((f) => (TOM_PAPEL[f]
                    ? <Selo key={f} tom={TOM_PAPEL[f]!} className="text-[10.5px]">{ROTULO_FUNCAO[f] ?? f}</Selo>
                    : <span key={f} className="text-xs text-muted-foreground">· {ROTULO_FUNCAO[f] ?? f}</span>))}
                  {editar ? (e.atribuicoes ?? []).map((a) => (
                    <Button key={a.id} type="button" size="icon" variant="ghost" className="h-6 w-6 align-middle"
                      aria-label={`Terminar a função ${ROTULO_FUNCAO[a.funcao] ?? a.funcao} em ${e.nome}`} onClick={() => aoDialogo({ tipo: "terminar", p, a, edificio: e.nome })}>
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  )) : null}
                </li>
              ))}
            </ul>
          ) : "—"}
        </Kv>
        <Kv rotulo="Telefone">{p.telefone ? <a className="underline-offset-2 hover:underline" href={`tel:${p.telefone.replace(/\s+/g, "")}`}>{p.telefone}</a> : "—"}</Kv>
      </div>
      {partilhado.servicosOk ? (
        <div className="space-y-1.5" data-testid="bmg-servicos-pessoa">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Serviços <span className="tabular-nums">({servicos.length})</span></p>
          {grupos.length ? grupos.map((g) => (
            <div key={g.edificio_id}>
              <p className="flex items-center gap-1 text-xs font-semibold"><Building2 className="h-3 w-3 text-muted-foreground" aria-hidden="true" />{g.edificio_nome}</p>
              <ul className="mt-0.5 space-y-0.5">
                {g.servicos.map((s) => {
                  const destino = destinoServico(s, partilhado.verEdificio);
                  return (
                  <li key={chaveServico(s)} className="flex items-center gap-2 text-[12.5px]">
                    <IconeTipo tipo={s.tipo} tamanho={20} />
                    {destino
                      ? <Link to={destino} className="min-w-0 flex-1 truncate underline-offset-2 hover:underline focus-visible:underline" aria-label={`Abrir ${s.titulo}`} title={s.titulo}>{s.titulo}</Link>
                      : <span className="min-w-0 flex-1 truncate">{s.titulo}</span>}
                    <span className="flex-none text-[11px] text-muted-foreground">{textoQuando(s)}</span>
                    {s.atraso ? <i className="h-1.5 w-1.5 flex-none rounded-full bg-[color:var(--bmg-warn)]" title="em atraso" aria-label="em atraso" /> : null}
                  </li>
                  );
                })}
              </ul>
            </div>
          )) : <p className="text-xs text-muted-foreground">Ainda sem serviços atribuídos.</p>}
        </div>
      ) : null}
      {cert ? <BlocoCertificacao c={cert} /> : null}
      <div className="mt-auto flex flex-wrap gap-2">
        {editar ? <Button type="button" size="sm" className="gap-1.5" onClick={() => partilhado.aoAtribuirServico(p, empresa)}><Plus className="h-4 w-4" aria-hidden="true" />Atribuir serviço</Button> : null}
        {editar ? <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => aoDialogo({ tipo: "atribuir", p })}><UserCog className="h-4 w-4" aria-hidden="true" />Papel no edifício</Button> : null}
        {editar ? <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => aoDialogo({ tipo: "certificar", p })}><GraduationCap className="h-4 w-4" aria-hidden="true" />Certificação</Button> : null}
        {ativa && podeAbrirRh ? <Button asChild variant="outline" size="sm"><Link to={`/rh-exemplo/pessoas/${encodeURIComponent(p.pessoa_id)}`}>Abrir ficha no RH</Link></Button> : null}
      </div>
    </article>
  );
}

function BlocoCertificacao({ c }: { c: Certificacao }) {
  const testes = c.testes ?? [];
  const rp = c.roleplays ?? [];
  return (
    <div className="space-y-1 rounded-xl bg-muted/60 p-3 text-sm" data-testid="bmg-certificacao">
      <div className="flex flex-wrap items-center gap-2"><b>Certificação</b><Selo tom={TOM_FASE[c.fase] ?? "neutral"}>{ROTULO_FASE_CERT[c.fase] ?? c.fase}</Selo><span className="text-muted-foreground">dia {c.dias}</span></div>
      <p className="text-muted-foreground">
        Testes {testes.length ? testes.map((t) => `${t.modulo} ${t.nota ?? "—"} %`).join(" · ") : "—"} · roleplays {rp.filter(Boolean).length}/{rp.length} · execuções {c.execucoes}/{c.meta_execucoes}
        {c.recertificacao ? ` · recertificação a ${fData(c.recertificacao)}` : ""}
      </p>
    </div>
  );
}

function DialogoAtribuir({ p, edificios, aoFechar }: { p: PessoaEquipa; edificios: readonly EdificioCarteira[]; aoFechar: () => void }) {
  const atribuir = useAtribuirPessoa();
  const [f, setF] = useState({ edificio: "", funcao: "afeta" as FuncaoAtribuicao, desde: "", formado: "", notas: "" });
  const [erro, setErro] = useState<string>();
  const m = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  return (
    <DialogoAcao titulo={`Papel de ${p.nome} num edifício`} acao="Guardar papel" ocupado={atribuir.isPending} aoFechar={aoFechar}
      descricao="O papel (afeta, substituta, técnico…) diz quem é de cada edifício; não cria serviços na agenda — para isso use «Atribuir serviço». A empresa da pessoa tem de estar ligada ao edifício. Cada empresa tem no máximo uma afeta e uma substituta por edifício, e não podem ser a mesma pessoa."
      aoConfirmar={() => {
        if (!f.edificio) { setErro("Escolha o edifício."); throw new Error("validação"); }
        setErro(undefined);
        return atribuir.mutateAsync({ pessoa_id: p.pessoa_id, edificio_id: f.edificio, funcao: f.funcao, desde: f.desde || null, formado_em: f.formado || null, notas: f.notas.trim() || null });
      }}>
      <Campo rotulo="Edifício" erro={erro} largo ajuda={edificios.length ? undefined : "Nenhum edifício da carteira tem esta empresa ligada."}>
        {(x) => <NativeSelect {...x} value={f.edificio} onValueChange={(v) => m("edificio", v)} placeholder="Escolha o edifício"
          options={[...edificios].sort((a, b) => a.nome.localeCompare(b.nome, "pt")).map((b) => ({ value: b.id, label: b.nome }))} />}
      </Campo>
      <Campo rotulo="Função">{(x) => <NativeSelect {...x} value={f.funcao} onValueChange={(v) => m("funcao", v as FuncaoAtribuicao)} options={FUNCOES_ATRIBUIR.map((k) => ({ value: k, label: ROTULO_FUNCAO[k] }))} />}</Campo>
      <Campo rotulo="Desde" ajuda="Vazio = hoje.">{(x) => <Input {...x} type="date" value={f.desde} onChange={(e) => m("desde", e.target.value)} />}</Campo>
      <Campo rotulo="Formada neste edifício em">{(x) => <Input {...x} type="date" value={f.formado} onChange={(e) => m("formado", e.target.value)} />}</Campo>
      <Campo rotulo="Notas" largo>{(x) => <Textarea {...x} rows={2} maxLength={2000} value={f.notas} onChange={(e) => m("notas", e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function DialogoTerminar({ p, a, edificio, aoFechar }: { p: PessoaEquipa; a: AtribuicaoEdificio; edificio: string; aoFechar: () => void }) {
  const terminar = useTerminarAtribuicao();
  const [ate, setAte] = useState("");
  return (
    <DialogoAcao destrutiva titulo="Terminar a atribuição?" acao="Terminar" ocupado={terminar.isPending} aoFechar={aoFechar}
      descricao={<><p>{p.nome} · {ROTULO_FUNCAO[a.funcao] ?? a.funcao} em {edificio} (desde {fData(a.desde)}).</p><p>Se ainda não tiver começado, a atribuição é apagada.</p></>}
      aoConfirmar={() => terminar.mutateAsync({ id: a.id, ate: ate || null })}>
      <Campo rotulo="Último dia" ajuda="Vazio = ontem.">{(x) => <Input {...x} type="date" value={ate} onChange={(e) => setAte(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function DialogoCertificacao({ p, aoFechar }: { p: PessoaEquipa; aoFechar: () => void }) {
  const guardar = useGuardarCertificacao();
  const c = p.certificacao;
  const [inicio, setInicio] = useState(c?.inicio ?? "");
  const [testes, setTestes] = useState<{ modulo: string; nota: string }[]>((c?.testes ?? []).map((t) => ({ modulo: t.modulo, nota: t.nota == null ? "" : String(t.nota) })));
  const [rp, setRp] = useState<boolean[]>(c?.roleplays?.length ? [...c.roleplays] : []);
  const [exec, setExec] = useState(String(c?.execucoes ?? 0));
  const [meta, setMeta] = useState(String(c?.meta_execucoes ?? 4));
  const [recert, setRecert] = useState(c?.recertificacao ?? "");
  const [erro, setErro] = useState<string>();
  return (
    <DialogoAcao largo titulo={`Certificação de ${p.nome}`} acao="Guardar" ocupado={guardar.isPending} aoFechar={aoFechar}
      descricao="Formado a partir do dia 15, acompanhado a partir do dia 30 e autónomo a partir do dia 45, só com todos os testes ≥ 80 %, todos os roleplays feitos e as execuções da meta. A fase é calculada pelo servidor."
      aoConfirmar={() => {
        const ts = testes.filter((t) => t.modulo.trim());
        const notas = ts.map((t) => (t.nota.trim() === "" ? null : Number(t.nota.replace(",", "."))));
        if (notas.some((n) => n != null && (!Number.isFinite(n) || n < 0 || n > 100))) { setErro("As notas são de 0 a 100."); throw new Error("validação"); }
        const e = Number(exec), mt = Number(meta);
        if (!Number.isInteger(e) || e < 0 || !Number.isInteger(mt) || mt < 0) { setErro("Execuções e meta são números inteiros."); throw new Error("validação"); }
        setErro(undefined);
        return guardar.mutateAsync({
          pessoa_id: p.pessoa_id, inicio: inicio || null, testes: ts.map((t, i) => ({ modulo: t.modulo.trim(), nota: notas[i] ?? null })),
          roleplays: rp, execucoes: e, meta_execucoes: mt, recertificacao: recert || null,
        });
      }}>
      <Campo rotulo="Início" ajuda="Vazio = hoje.">{(x) => <Input {...x} type="date" value={inicio} onChange={(ev) => setInicio(ev.target.value)} />}</Campo>
      <Campo rotulo="Recertificação">{(x) => <Input {...x} type="date" value={recert} onChange={(ev) => setRecert(ev.target.value)} />}</Campo>
      <fieldset className="space-y-2 sm:col-span-2">
        <legend className="text-sm font-medium">Testes</legend>
        {testes.map((t, i) => (
          <div key={i} className="flex gap-2">
            <Input aria-label={`Módulo do teste ${i + 1}`} value={t.modulo} maxLength={100} onChange={(ev) => setTestes((l) => l.map((x, j) => (j === i ? { ...x, modulo: ev.target.value } : x)))} />
            <Input aria-label={`Nota do teste ${i + 1} (%)`} className="w-24" inputMode="decimal" value={t.nota} onChange={(ev) => setTestes((l) => l.map((x, j) => (j === i ? { ...x, nota: ev.target.value } : x)))} />
            <Button type="button" size="icon" variant="ghost" aria-label={`Tirar o teste ${i + 1}`} onClick={() => setTestes((l) => l.filter((_, j) => j !== i))}><X className="h-4 w-4" aria-hidden="true" /></Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => setTestes((l) => [...l, { modulo: "", nota: "" }])}>Acrescentar teste</Button>
      </fieldset>
      <fieldset className="space-y-2 sm:col-span-2">
        <legend className="text-sm font-medium">Roleplays</legend>
        <div className="flex flex-wrap gap-3">
          {rp.map((v, i) => (
            <label key={i} className="flex items-center gap-2 text-sm">
              <Checkbox checked={v} onCheckedChange={(c2) => setRp((l) => l.map((x, j) => (j === i ? c2 === true : x)))} />Roleplay {i + 1}
            </label>
          ))}
          <Button type="button" size="sm" variant="outline" onClick={() => setRp((l) => [...l, false])}>Acrescentar roleplay</Button>
        </div>
      </fieldset>
      <Campo rotulo="Execuções" erro={erro}>{(x) => <Input {...x} type="number" min={0} inputMode="numeric" value={exec} onChange={(ev) => setExec(ev.target.value)} />}</Campo>
      <Campo rotulo="Meta de execuções">{(x) => <Input {...x} type="number" min={0} inputMode="numeric" value={meta} onChange={(ev) => setMeta(ev.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

export function EquipasPagina() {
  const tem = useTemBmg();
  const { activeCompany } = useCompany();
  const { tipoNegocio } = useOrgContextoAtivo();
  const gestora = tipoNegocio === "gestao_fm";
  const orgEquipas = gestora ? null : activeCompany?.id ?? null;
  const verOcorrencias = tem(PERM_BMG.ocorrenciasVer);
  const { edificios, carregando } = useCarteira();
  const { ocorrencias } = useOcorrenciasPorResolver(verOcorrencias);
  const serv = useServicos(orgEquipas);
  const segunda = segundaDaSemana(0);
  const agenda = useAgenda(orgEquipas, segunda);
  const [vista, setVistaEstado] = useState<Vista>(vistaGuardada);
  const setVista = (v: Vista) => { setVistaEstado(v); try { localStorage.setItem(CHAVE_VISTA, v); } catch { /* sem armazenamento */ } };
  const [assistente, setAssistente] = useState<{ p: PessoaEquipa; empresa: EmpresaEquipa } | null>(null);
  const [pesquisaCartoes, setPesquisaCartoes] = useState("");
  const [empresaCartoes, setEmpresaCartoes] = useState("");

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Equipas"; return () => { document.title = antes; }; }, []);

  const empresas = useMemo(() => empresasDasEquipas(
    activeCompany ? { id: activeCompany.id, nome: activeCompany.name } : null, gestora, edificios.flatMap((b) => b.empresas ?? []),
  ), [activeCompany, gestora, edificios]);
  const abertas = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of ocorrencias as OcorrenciaResumo[]) if (o.responsavel_pessoa_id && o.estado !== "resolvida") m.set(o.responsavel_pessoa_id, (m.get(o.responsavel_pessoa_id) ?? 0) + 1);
    return m;
  }, [ocorrencias]);

  const dias = useMemo(() => (agenda.dados?.dias?.length === 7 ? agenda.dados.dias : diasDaSemana(0)), [agenda.dados]);
  const hoje = agenda.dados?.hoje ?? diaLisboa();
  const servicos = serv.dados?.servicos ?? [];
  const afetacoes: AfetacaoServico[] = serv.dados?.afetacoes ?? [];
  const partilhado: Partilhado = {
    servicos, servicosOk: !!serv.dados, blocos: agenda.dados?.blocos ?? [], dias, hoje, verEdificio: tem(PERM_BMG.edificiosVer),
    aoAtribuirServico: (p, empresa) => setAssistente({ p, empresa }),
  };
  const porAtribuir = servicos.filter((s) => !s.pessoa_id).length;
  /** O filtro de empresa dos Cartões só vale se a empresa ainda estiver na lista (ex.: depois de mudar de empresa ativa). */
  const empresaCartoesEf = empresas.some((e) => e.id === empresaCartoes) ? empresaCartoes : "";

  return (
    <div className="space-y-6" data-testid="bmg-equipas">
      <Cabecalho
        migalha="Pessoas do RH da Olyvia"
        titulo="Equipas"
        texto="Quem trabalha em cada empresa, em que edifícios, com que serviços e com que carga esta semana."
        acoes={<Segmento<Vista> rotulo="Mostrar equipas em" valor={vista} opcoes={VISTAS} aoMudar={setVista} />}
      />
      <NotaApoio icone={Users}>
        Fichas geridas no módulo RH da Olyvia: o horário e o telefone vêm de lá. Aqui distribuem-se os serviços (limpezas, turnos, revisões,
        inspeções, backlog e ocorrências) pelas pessoas: o que atribuir aparece logo na agenda.{porAtribuir ? ` ${porAtribuir} por atribuir.` : ""}
      </NotaApoio>
      {gestora && carregando ? <Carregando /> : null}
      {empresas.length === 0 ? <VazioIlustrado titulo="Sem empresa ativa." /> : vista === "quadro" ? (
        serv.emPreparacao ? <EmPreparacao texto="A distribuição de serviços ainda não está ligada à base de dados. Entretanto, use a vista Cartões." />
          : serv.erro ? <ErroLeitura erro={serv.erro} aoTentar={() => serv.recarregar()} />
          : serv.carregando && !serv.dados ? <Carregando texto="A carregar os serviços…" />
          : <QuadroDistribuicao empresas={empresas} servicos={servicos} orgEquipas={orgEquipas} blocos={partilhado.blocos} dias={dias} hoje={hoje}
              aoAtribuirServico={partilhado.aoAtribuirServico} verEdificio={partilhado.verEdificio} abertasDe={verOcorrencias ? (id) => abertas.get(id) ?? 0 : undefined} />
      ) : (
        <>
          <div className="bmg-painel flex flex-wrap items-center gap-2.5 p-2.5" role="toolbar" aria-label="Filtros das equipas">
            <label className="flex h-10 min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-input bg-background px-3 focus-within:border-[color:var(--bmg-a)] focus-within:shadow-[var(--bmg-halo)]" role="search">
              <Search className="h-4 w-4 flex-none text-muted-foreground" aria-hidden="true" />
              <span className="sr-only">Procurar pessoa</span>
              <input value={pesquisaCartoes} onChange={(e) => setPesquisaCartoes(e.target.value)} placeholder="Procurar pessoa, cargo, ofício ou edifício…" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none" />
              {pesquisaCartoes ? <button type="button" onClick={() => setPesquisaCartoes("")} aria-label="Limpar pesquisa" className="rounded p-0.5 text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" aria-hidden="true" /></button> : null}
            </label>
            {empresas.length > 1 ? (
              <div className="w-[170px]"><NativeSelect aria-label="Empresa" value={empresaCartoesEf} onValueChange={setEmpresaCartoes}
                options={[{ value: "", label: "Todas as empresas" }, ...empresas.map((e) => ({ value: e.id, label: e.nome }))]} /></div>
            ) : null}
          </div>
          {empresas.filter((e) => !empresaCartoesEf || e.id === empresaCartoesEf).map((e) => (
            <SeccaoEmpresa key={e.id} empresa={e} ativa={e.id === activeCompany?.id} abertasDe={(id) => abertas.get(id) ?? 0}
              verOcorrencias={verOcorrencias} podeAbrirRh={tem("hr.pessoas.view")} edificios={edificios} partilhado={partilhado} pesquisa={pesquisaCartoes} />
          ))}
        </>
      )}
      {assistente ? (
        <AssistenteServico pessoa={assistente.p} empresa={assistente.empresa} edificios={edificiosDaEmpresa(edificios, assistente.empresa.id)}
          servicos={servicos} afetacoes={afetacoes} servicosDisponiveis={!!serv.dados} orgEquipas={orgEquipas} blocos={partilhado.blocos}
          dias={dias} hoje={hoje} aoFechar={() => setAssistente(null)} />
      ) : null}
    </div>
  );
}

export default EquipasPagina;
