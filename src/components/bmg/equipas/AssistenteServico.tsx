// BMG-Services (18/12): «Atribuir serviço» a uma pessoa (Equipas), num painel lateral em 3 passos:
//  1. o edifício (só os ligados à empresa da pessoa);
//  2. o tipo e o serviço: um existente sem pessoa ou com outra pessoa (troca), ou «Novo» (limpeza: tarefa, espaço, frequência, última
//     vez; turno: dia, horas, validade; backlog: intervenção, prioridade, data prevista). Revisão e inspeção: só os existentes (criar
//     equipamento ou inspeção faz-se na ficha do edifício);
//  3. o resumo com a semana como vai aparecer na agenda e os avisos (fora do horário do RH, dia de folga, turnos sobrepostos).
// Gravar: bmg_atribuir_servico (existente) ou as RPC que já existem (bmg_guardar_tarefa_limpeza / _turno / _backlog) com a pessoa.
// O servidor decide (empresa, permissões, sobreposição de turnos): o erro dele aparece num toast e o painel fica aberto.
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowLeft, ArrowRight, Building2, Check, ExternalLink, Plus, Search, Sparkles, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/frota/campos";
import { CampoDuracao } from "../CampoDuracao";
import { erroDuracao, textoDuracao } from "../duracao";
import { useEdificio } from "@/hooks/bmg/useEdificios";
import { espacosOrdenados } from "@/hooks/bmg/useEspacos";
import { useGuardarTarefaLimpeza } from "@/hooks/bmg/useLimpeza";
import { useGuardarTurno } from "@/hooks/bmg/useConcierge";
import { useGuardarBacklog } from "@/hooks/bmg/useFm";
import { useAtribuirServico } from "@/hooks/bmg/useServicos";
import { ROTULO_PRIORIDADE, type EdificioCarteira, type Prioridade } from "@/hooks/bmg/tipos";
import { DIAS_SEMANA, ROTULO_FUNCAO, type BlocoAgendaF4, type PessoaEquipa } from "@/hooks/bmg/tiposF4";
import { ROTULO_TIPO_SERVICO, type AfetacaoServico, type ServicoEquipa, type TipoServico } from "@/hooks/bmg/tiposServicos";
import { cn } from "@/lib/utils";
import { Avatar, ChipEmpresa } from "../pecas";
import {
  afetaDoEdificio, chaveServico, diaDeFolga, diaSemanaCurto, previsaoSemana, proximaLimpezaNova, textoQuando, tiposNovos, turnoForaDoHorario,
  turnosSobrepostos, type EmpresaEquipa, type ItemPrevisao,
} from "./regrasDistribuicao";
import { CorpoServico, GrelhaPrevisao, IconeTipo } from "./pecasServico";

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const ORDEM: TipoServico[] = ["limpeza", "turno", "revisao", "inspecao", "backlog", "ocorrencia"];

type Escolha = { modo: "existente"; chave: string } | { modo: "novo" } | null;

export interface AssistenteServicoProps {
  pessoa: PessoaEquipa;
  empresa: EmpresaEquipa;
  /** Os edifícios da carteira com a empresa da pessoa ligada. */
  edificios: readonly EdificioCarteira[];
  servicos: readonly ServicoEquipa[];
  afetacoes: readonly AfetacaoServico[];
  /** bmg_ler_servicos respondeu (sem ele só se podem criar serviços novos). */
  servicosDisponiveis: boolean;
  orgEquipas: string | null;
  blocos: readonly BlocoAgendaF4[];
  dias: readonly string[];
  hoje: string;
  aoFechar: () => void;
}

export function AssistenteServico(props: AssistenteServicoProps) {
  return (
    <Sheet open onOpenChange={(o) => { if (!o) props.aoFechar(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto p-0 sm:max-w-2xl" data-testid="bmg-assistente-servico">
        <Conteudo {...props} />
      </SheetContent>
    </Sheet>
  );
}

function Conteudo({ pessoa: p, empresa, edificios, servicos, afetacoes, servicosDisponiveis, orgEquipas, blocos, dias, hoje, aoFechar }: AssistenteServicoProps) {
  const [passo, setPasso] = useState<1 | 2 | 3>(1);
  const [edificioId, setEdificioId] = useState("");
  const [tipo, setTipo] = useState<TipoServico | "">("");
  const [escolha, setEscolha] = useState<Escolha>(null);
  const [procura, setProcura] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  const [limpeza, setLimpeza] = useState({ tarefa: "", espaco: "", frequencia: "7", ultima: "", notas: "" });
  const [turno, setTurno] = useState({ dia: "1", ini: "08:00", fim: "16:00", de: "", ate: "" });
  /** A duração prevista da limpeza ou da intervenção nova (obrigatória). */
  const [duracao, setDuracao] = useState<number | null>(null);
  const [backlog, setBacklog] = useState({ intervencao: "", prioridade: "media" as Prioridade, prevista: "", notas: "" });

  const atribuir = useAtribuirServico(orgEquipas);
  const gLimpeza = useGuardarTarefaLimpeza();
  const gTurno = useGuardarTurno();
  const gBacklog = useGuardarBacklog();
  const ocupado = atribuir.isPending || gLimpeza.isPending || gTurno.isPending || gBacklog.isPending;

  const edificio = edificios.find((b) => b.id === edificioId) ?? null;
  const precisaFicha = passo >= 2 && escolha?.modo === "novo" && (tipo === "limpeza" || tipo === "backlog");
  const { ficha } = useEdificio(precisaFicha ? edificioId : null);
  const espacos = espacosOrdenados(ficha?.espacos ?? []);

  // Os serviços da empresa da pessoa, por edifício (o que ela já tem não conta como opção).
  const daEmpresa = useMemo(() => servicos.filter((s) => s.organization_id === empresa.id), [servicos, empresa.id]);
  const noEdificio = useMemo(() => daEmpresa.filter((s) => s.edificio_id === edificioId), [daEmpresa, edificioId]);
  const papeisEdificio = new Map<string, string[]>((p.edificios ?? []).map((e) => [e.edificio_id, (e.atribuicoes ?? []).map((a) => ROTULO_FUNCAO[a.funcao] ?? a.funcao)]));

  const novos = edificio ? tiposNovos(edificio, empresa.id) : [];
  const manutencao = !!edificio && (edificio.empresas ?? []).some((e) => e.org_id === empresa.id && e.papel === "manutencao" && e.ativa !== false);
  const tipos = ORDEM.filter((t) => novos.includes(t) || noEdificio.some((s) => s.tipo === t && s.pessoa_id !== p.pessoa_id)
    || (manutencao && (t === "revisao" || t === "inspecao")));
  const opcoes = noEdificio.filter((s) => s.tipo === tipo && s.pessoa_id !== p.pessoa_id && s.pode_atribuir);
  const livres = opcoes.filter((s) => !s.pessoa_id), deOutros = opcoes.filter((s) => !!s.pessoa_id);
  const escolhido = escolha?.modo === "existente" ? noEdificio.find((s) => chaveServico(s) === escolha.chave) ?? null : null;
  const podeNovo = tipo !== "" && novos.includes(tipo);

  const afeta = edificio ? afetaDoEdificio(afetacoes, edificio.id, empresa.id) : null;
  const nomeAfeta = afeta ? servicos.find((s) => s.pessoa_id === afeta)?.pessoa_nome ?? null : null;

  /* ---------- o item da pré-visualização ---------- */
  const item: ItemPrevisao | null = useMemo(() => {
    if (escolhido) return { ...escolhido, chave: chaveServico(escolhido) };
    if (escolha?.modo !== "novo" || !tipo) return null;
    if (tipo === "limpeza") {
      const f = Math.floor(Number(limpeza.frequencia));
      return { chave: "novo", tipo, titulo: limpeza.tarefa.trim() || "Nova tarefa de limpeza", frequencia_dias: f >= 1 ? f : null, dia_semana: null, hora_inicio: null, hora_fim: null,
        proxima: proximaLimpezaNova(limpeza.ultima || null, f, hoje) };
    }
    if (tipo === "turno") {
      return { chave: "novo", tipo, titulo: `Turno ${turno.ini}–${turno.fim}`, frequencia_dias: null, dia_semana: Number(turno.dia), hora_inicio: turno.ini, hora_fim: turno.fim,
        proxima: null, valido_de: turno.de || null, valido_ate: turno.ate || null };
    }
    if (tipo === "backlog") {
      return { chave: "novo", tipo, titulo: backlog.intervencao.trim() || "Nova intervenção", frequencia_dias: null, dia_semana: null, hora_inicio: null, hora_fim: null,
        proxima: backlog.prevista || null };
    }
    return null;
  }, [escolhido, escolha, tipo, limpeza, turno, backlog, hoje]);

  const previsao = useMemo(() => previsaoSemana(item ? [item] : [], dias), [item, dias]);
  const existentes = useMemo(() => dias.map((d) => blocos.filter((b) => b.pessoa_id === p.pessoa_id && b.dia === d).map((b) => ({ tipo: b.tipo, titulo: b.titulo }))), [blocos, dias, p.pessoa_id]);
  const folga = useMemo(() => new Set(dias.map((_, i) => i).filter((i) => diaDeFolga(p.horario, i + 1) === true)), [dias, p.horario]);

  const avisos: ReactNode[] = [];
  if (item?.tipo === "turno") {
    if (turnoForaDoHorario(p.horario, item)) avisos.push(<>O turno ({diaSemanaCurto(item.dia_semana)} {item.hora_inicio}–{item.hora_fim}) sai do horário de {p.primeiro_nome ?? p.nome} no RH.</>);
    const turnosDela = servicos.filter((s) => s.tipo === "turno" && s.pessoa_id === p.pessoa_id).map((s) => ({ ...s, chave: chaveServico(s) }));
    for (const o of turnosSobrepostos(turnosDela, item)) avisos.push(<>Sobrepõe-se ao turno de {diaSemanaCurto(o.dia_semana)} {o.hora_inicio}–{o.hora_fim} em {o.edificio_nome}. O servidor não deixa a mesma pessoa em dois turnos ao mesmo tempo.</>);
  }
  const diasFolga = previsao.map((l, i) => (l.length && folga.has(i) ? diaSemanaCurto(i + 1) : null)).filter(Boolean);
  if (diasFolga.length && item?.tipo !== "turno") avisos.push(<>Cai em dia de folga no horário do RH ({diasFolga.join(", ")}).</>);
  else if (diasFolga.length && item?.tipo === "turno" && !turnoForaDoHorario(p.horario, item)) avisos.push(<>Cai em dia de folga no horário do RH.</>);
  if (escolhido?.pessoa_id) avisos.push(<>Sai de {escolhido.pessoa_nome ?? "outra pessoa"} (troca).</>);

  /* ---------- navegação ---------- */
  function validarPasso2(): boolean {
    const e: Record<string, string> = {};
    if (!tipo) e.tipo = "Escolha o tipo de serviço.";
    else if (!escolha) e.escolha = "Escolha um serviço ou crie um novo.";
    else if (escolha.modo === "novo") {
      if (tipo === "limpeza") {
        const f = Number(limpeza.frequencia);
        if (!limpeza.tarefa.trim()) e.tarefa = "Indique a tarefa.";
        if (!Number.isInteger(f) || f < 1 || f > 365) e.frequencia = "Entre 1 e 365 dias.";
      } else if (tipo === "turno") {
        if (!HORA.test(turno.ini)) e.ini = "Hora inválida (HH:MM).";
        if (!HORA.test(turno.fim)) e.fim = "Hora inválida (HH:MM).";
        if (turno.de && turno.ate && turno.ate < turno.de) e.ate = "O fim da validade não pode ser antes do início.";
      } else if (tipo === "backlog") {
        if (!backlog.intervencao.trim()) e.intervencao = "Indique a intervenção.";
      }
      const dur = tipo === "turno" ? undefined : erroDuracao(duracao, true);
      if (dur) e.duracao = dur;
    }
    setErros(e);
    return !Object.keys(e).length;
  }

  async function gravar() {
    if (!edificio || !tipo) return;
    try {
      if (escolhido) await atribuir.mutateAsync({ tipo: escolhido.tipo, ref: escolhido.ref_id, pessoa: p.pessoa_id, pessoaNome: p.nome });
      else if (tipo === "limpeza") {
        await gLimpeza.mutateAsync({
          edificio_id: edificio.id, organization_id: empresa.id, tarefa: limpeza.tarefa.trim(), espaco_id: limpeza.espaco || null,
          frequencia_dias: Number(limpeza.frequencia), ultima_em: limpeza.ultima || null, responsavel_pessoa_id: p.pessoa_id, notas: limpeza.notas.trim() || null, duracao_min: duracao,
        });
      } else if (tipo === "turno") {
        await gTurno.mutateAsync({
          edificio_id: edificio.id, organization_id: empresa.id, dia_semana: Number(turno.dia), hora_inicio: turno.ini, hora_fim: turno.fim,
          pessoa_id: p.pessoa_id, valido_de: turno.de || null, valido_ate: turno.ate || null,
        });
      } else if (tipo === "backlog") {
        await gBacklog.mutateAsync({
          edificio_id: edificio.id, intervencao: backlog.intervencao.trim(), prioridade: backlog.prioridade, horizonte: "30_dias", estado: "planeada",
          data_prevista: backlog.prevista || null, responsavel_pessoa_id: p.pessoa_id, notas: backlog.notas.trim() || null, duracao_min: duracao,
        });
      } else return;
      aoFechar();
    } catch { /* o toast do servidor já apareceu; fica aberto para corrigir */ }
  }

  const ligadosOrdenados = useMemo(() => {
    const q = procura.trim().toLocaleLowerCase("pt");
    return [...edificios].filter((b) => !q || `${b.nome} ${b.morada ?? ""} ${b.zona ?? ""}`.toLocaleLowerCase("pt").includes(q)).sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
  }, [edificios, procura]);

  const PASSOS = ["Edifício", "Serviço", "Confirmar"] as const;

  return (
    <div className="flex min-h-full flex-col">
      <SheetHeader className="space-y-3 border-b px-6 pb-4 pt-6 text-left" style={{ background: "var(--bmg-mesh)", borderColor: "var(--bmg-line)" }}>
        <div className="flex items-center gap-3">
          <Avatar nome={p.nome} empresa={empresa.nome} tamanho={44} className="shadow-sm ring-2 ring-background" />
          <div className="min-w-0">
            <SheetTitle className="text-xl leading-tight">Atribuir serviço</SheetTitle>
            <SheetDescription className="flex flex-wrap items-center gap-1.5">{p.nome}<ChipEmpresa nome={empresa.nome} /></SheetDescription>
          </div>
        </div>
        <ol className="flex items-center gap-2" aria-label="Passos">
          {PASSOS.map((n, i) => {
            const k = (i + 1) as 1 | 2 | 3;
            const feito = passo > k, atual = passo === k;
            return (
              <li key={n} className="flex flex-1 items-center gap-2" aria-current={atual ? "step" : undefined}>
                <span className={cn("grid h-7 w-7 flex-none place-items-center rounded-full text-xs font-bold transition-colors",
                  feito ? "bg-[color:var(--bmg-ok)] text-white" : atual ? "bg-[color:var(--bmg-a)] text-white shadow-[var(--bmg-glow)]" : "bg-muted text-muted-foreground")}>
                  {feito ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : k}
                </span>
                <span className={cn("text-xs font-semibold", atual ? "text-foreground" : "text-muted-foreground")}>{n}</span>
                {i < 2 ? <i className={cn("h-[2px] flex-1 rounded", feito ? "bg-[color:var(--bmg-ok)]" : "bg-muted")} aria-hidden="true" /> : null}
              </li>
            );
          })}
        </ol>
      </SheetHeader>

      <div className="flex-1 space-y-5 px-6 py-5">
        {passo === 1 ? (
          <section aria-labelledby="as-p1" className="space-y-3">
            <h3 id="as-p1" className="text-sm font-semibold">Em que edifício?</h3>
            {edificios.length > 6 ? (
              <label className="flex h-10 items-center gap-2 rounded-lg border border-input bg-background px-3 focus-within:border-[color:var(--bmg-a)]">
                <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" /><span className="sr-only">Procurar edifício</span>
                <input value={procura} onChange={(e) => setProcura(e.target.value)} placeholder="Procurar edifício…" className="h-full flex-1 bg-transparent text-sm outline-none" />
              </label>
            ) : null}
            {!edificios.length ? (
              <p className="rounded-xl bg-muted/60 p-4 text-sm text-muted-foreground">Nenhum edifício da carteira tem a {empresa.nome} ligada. Ligue a empresa ao edifício no separador Dados da ficha.</p>
            ) : (
              <div role="radiogroup" aria-label="Edifício" className="grid gap-2 sm:grid-cols-2">
                {ligadosOrdenados.map((b) => {
                  const sel = b.id === edificioId;
                  const n = daEmpresa.filter((s) => s.edificio_id === b.id);
                  const porAtribuir = n.filter((s) => !s.pessoa_id).length;
                  const dela = n.filter((s) => s.pessoa_id === p.pessoa_id).length;
                  const papeis = papeisEdificio.get(b.id) ?? [];
                  return (
                    <button key={b.id} type="button" role="radio" aria-checked={sel}
                      onClick={() => { setEdificioId(b.id); setTipo(""); setEscolha(null); }}
                      className={cn("flex items-start gap-3 rounded-[var(--bmg-r-in)] border p-3 text-left transition-[box-shadow,border-color] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)]",
                        sel ? "border-[color:var(--bmg-a)] shadow-[var(--bmg-halo)]" : "hover:border-[color:var(--bmg-a)]")}
                      style={{ borderColor: sel ? undefined : "var(--bmg-line2)" }}>
                      <span className="grid h-9 w-9 flex-none place-items-center rounded-lg bg-[color:var(--bmg-linha-hover)] text-[color:var(--bmg-a-t)]"><Building2 className="h-4 w-4" aria-hidden="true" /></span>
                      <span className="min-w-0 flex-1">
                        <b className="block truncate text-sm">{b.nome}</b>
                        <small className="block truncate text-xs text-muted-foreground">{[b.zona, b.morada].filter(Boolean).join(" · ") || "—"}</small>
                        <span className="mt-1 flex flex-wrap gap-1 text-[11px]">
                          {servicosDisponiveis ? <span className="rounded-full bg-muted px-1.5 py-px">{n.length} serviço{n.length === 1 ? "" : "s"}</span> : null}
                          {porAtribuir ? <span className="rounded-full px-1.5 py-px font-semibold" style={{ background: "var(--bmg-quente-f)", color: "var(--bmg-warn)" }}>{porAtribuir} por atribuir</span> : null}
                          {dela ? <span className="rounded-full bg-[color:var(--bmg-linha-hover)] px-1.5 py-px text-[color:var(--bmg-a-t)]">{dela} já seu{dela === 1 ? "" : "s"}</span> : null}
                          {papeis.map((x) => <span key={x} className="rounded-full border px-1.5 py-px font-semibold">{x}</span>)}
                        </span>
                      </span>
                      {sel ? <Check className="h-4 w-4 flex-none text-[color:var(--bmg-a-t)]" aria-hidden="true" /> : null}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}

        {passo === 2 && edificio ? (
          <section aria-labelledby="as-p2" className="space-y-4">
            <h3 id="as-p2" className="text-sm font-semibold">Que serviço em {edificio.nome}?</h3>
            <div role="radiogroup" aria-label="Tipo de serviço" className="flex flex-wrap gap-2">
              {tipos.map((t) => (
                <button key={t} type="button" role="radio" aria-checked={tipo === t} onClick={() => { setTipo(t); setEscolha(null); setErros({}); }}
                  className={cn("inline-flex h-10 items-center gap-2 rounded-full border pl-1.5 pr-3.5 text-sm font-semibold transition-[box-shadow,border-color] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)]",
                    tipo === t ? "border-[color:var(--bmg-a)] shadow-[var(--bmg-halo)]" : "hover:border-[color:var(--bmg-a)]")}
                  style={{ borderColor: tipo === t ? undefined : "var(--bmg-line2)" }}>
                  <IconeTipo tipo={t} tamanho={26} className="rounded-full" />{ROTULO_TIPO_SERVICO[t]}
                </button>
              ))}
              {!tipos.length ? <p className="text-sm text-muted-foreground">A {empresa.nome} não tem serviços neste edifício que se possam atribuir.</p> : null}
            </div>
            {erros.tipo ? <p role="alert" className="text-sm font-medium text-destructive">{erros.tipo}</p> : null}

            {tipo ? (
              <div className="space-y-4">
                {!servicosDisponiveis ? <p className="text-xs text-muted-foreground">A lista de serviços existentes ainda não está disponível: pode criar um novo.</p> : null}
                <ListaEscolha titulo="Por atribuir" vazio={tipo === "turno" ? "Sem turnos vagos." : "Nada por atribuir."} lista={livres} escolha={escolha} aoEscolher={setEscolha} />
                <ListaEscolha titulo="Com outra pessoa (troca)" lista={deOutros} escolha={escolha} aoEscolher={setEscolha} />
                {podeNovo ? (
                  <button type="button" role="radio" aria-checked={escolha?.modo === "novo"} onClick={() => setEscolha({ modo: "novo" })}
                    className={cn("flex w-full items-center gap-3 rounded-[var(--bmg-r-in)] border-2 border-dashed p-3 text-left text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)]",
                      escolha?.modo === "novo" ? "border-[color:var(--bmg-a)] bg-[color:var(--bmg-linha-hover)] text-[color:var(--bmg-a-t)]" : "hover:border-[color:var(--bmg-a)]")}
                    style={{ borderColor: escolha?.modo === "novo" ? undefined : "var(--bmg-line2)" }}>
                    <Plus className="h-4 w-4" aria-hidden="true" />{tipo === "limpeza" ? "Nova tarefa de limpeza" : tipo === "turno" ? "Novo turno" : "Nova intervenção no backlog"}
                  </button>
                ) : tipo === "revisao" || tipo === "inspecao" ? (
                  <Button asChild variant="outline" size="sm" className="gap-1.5">
                    <Link to={`/edificios/${encodeURIComponent(edificio.id)}?separador=manutencao`}><ExternalLink className="h-4 w-4" aria-hidden="true" />Criar na ficha do edifício</Link>
                  </Button>
                ) : null}
                {erros.escolha ? <p role="alert" className="text-sm font-medium text-destructive">{erros.escolha}</p> : null}

                {escolha?.modo === "novo" && tipo === "limpeza" ? (
                  <div className="grid gap-4 rounded-[var(--bmg-r-card)] border p-4 sm:grid-cols-2" style={{ borderColor: "var(--bmg-line)" }}>
                    <Campo rotulo="Tarefa" erro={erros.tarefa} largo>{(x) => <Input {...x} maxLength={200} value={limpeza.tarefa} onChange={(e) => setLimpeza((f) => ({ ...f, tarefa: e.target.value }))} />}</Campo>
                    <Campo rotulo="Espaço">{(x) => <NativeSelect {...x} value={limpeza.espaco} onValueChange={(v) => setLimpeza((f) => ({ ...f, espaco: v }))}
                      options={[{ value: "", label: "Edifício (sem espaço)" }, ...espacos.map((s) => ({ value: s.id, label: s.nome }))]} />}</Campo>
                    <Campo rotulo="Frequência (dias)" erro={erros.frequencia} ajuda="1 = diária, 7 = semanal, 14 = quinzenal, 30 = mensal.">
                      {(x) => <Input {...x} type="number" inputMode="numeric" min={1} max={365} value={limpeza.frequencia} onChange={(e) => setLimpeza((f) => ({ ...f, frequencia: e.target.value }))} />}
                    </Campo>
                    <Campo rotulo="Última vez" ajuda="Sem última vez, a primeira fica para hoje.">{(x) => <Input {...x} type="date" value={limpeza.ultima} onChange={(e) => setLimpeza((f) => ({ ...f, ultima: e.target.value }))} />}</Campo>
                    <CampoDuracao valor={duracao} aoMudar={setDuracao} obrigatorio erro={erros.duracao} className="sm:col-span-2" />
                    <Campo rotulo="Notas">{(x) => <Textarea {...x} rows={1} maxLength={2000} value={limpeza.notas} onChange={(e) => setLimpeza((f) => ({ ...f, notas: e.target.value }))} />}</Campo>
                    {afeta && afeta !== p.pessoa_id ? (
                      <p className="flex items-start gap-2 text-xs text-muted-foreground sm:col-span-2"><UserRound className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden="true" />
                        A afeta deste edifício na {empresa.nome} é {nomeAfeta ?? "outra pessoa"}: a tarefa fica com {p.primeiro_nome ?? p.nome}.</p>
                    ) : null}
                  </div>
                ) : null}
                {escolha?.modo === "novo" && tipo === "turno" ? (
                  <div className="grid gap-4 rounded-[var(--bmg-r-card)] border p-4 sm:grid-cols-2" style={{ borderColor: "var(--bmg-line)" }}>
                    <Campo rotulo="Dia da semana">{(x) => <NativeSelect {...x} value={turno.dia} onValueChange={(v) => setTurno((f) => ({ ...f, dia: v }))} options={DIAS_SEMANA.map((d, i) => ({ value: String(i + 1), label: d }))} />}</Campo>
                    <div className="grid grid-cols-2 gap-3">
                      <Campo rotulo="Início" erro={erros.ini}>{(x) => <Input {...x} type="time" value={turno.ini} onChange={(e) => setTurno((f) => ({ ...f, ini: e.target.value }))} />}</Campo>
                      <Campo rotulo="Fim" erro={erros.fim}>{(x) => <Input {...x} type="time" value={turno.fim} onChange={(e) => setTurno((f) => ({ ...f, fim: e.target.value }))} />}</Campo>
                    </div>
                    <Campo rotulo="Válido a partir de">{(x) => <Input {...x} type="date" value={turno.de} onChange={(e) => setTurno((f) => ({ ...f, de: e.target.value }))} />}</Campo>
                    <Campo rotulo="Válido até (opcional)" erro={erros.ate}>{(x) => <Input {...x} type="date" value={turno.ate} onChange={(e) => setTurno((f) => ({ ...f, ate: e.target.value }))} />}</Campo>
                    <p className="text-xs text-muted-foreground sm:col-span-2">Se o fim for igual ou anterior ao início, o turno passa a meia-noite.</p>
                  </div>
                ) : null}
                {escolha?.modo === "novo" && tipo === "backlog" ? (
                  <div className="grid gap-4 rounded-[var(--bmg-r-card)] border p-4 sm:grid-cols-2" style={{ borderColor: "var(--bmg-line)" }}>
                    <Campo rotulo="Intervenção" erro={erros.intervencao} largo>{(x) => <Input {...x} maxLength={300} value={backlog.intervencao} onChange={(e) => setBacklog((f) => ({ ...f, intervencao: e.target.value }))} />}</Campo>
                    <Campo rotulo="Prioridade">{(x) => <NativeSelect {...x} value={backlog.prioridade} onValueChange={(v) => setBacklog((f) => ({ ...f, prioridade: v as Prioridade }))}
                      options={(Object.keys(ROTULO_PRIORIDADE) as Prioridade[]).map((k) => ({ value: k, label: ROTULO_PRIORIDADE[k] }))} />}</Campo>
                    <Campo rotulo="Data prevista" ajuda="É o dia em que aparece na agenda.">{(x) => <Input {...x} type="date" value={backlog.prevista} onChange={(e) => setBacklog((f) => ({ ...f, prevista: e.target.value }))} />}</Campo>
                    <CampoDuracao valor={duracao} aoMudar={setDuracao} obrigatorio erro={erros.duracao} className="sm:col-span-2" />
                    <Campo rotulo="Notas" largo>{(x) => <Textarea {...x} rows={2} maxLength={2000} value={backlog.notas} onChange={(e) => setBacklog((f) => ({ ...f, notas: e.target.value }))} />}</Campo>
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}

        {passo === 3 && edificio && item ? (
          <section aria-labelledby="as-p3" className="space-y-4">
            <h3 id="as-p3" className="text-sm font-semibold">Confirmar</h3>
            <div className="flex items-start gap-3 rounded-[var(--bmg-r-card)] border p-4" style={{ borderColor: "var(--bmg-line)" }}>
              <IconeTipo tipo={item.tipo} tamanho={38} />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold">{escolha?.modo === "novo" ? `${ROTULO_TIPO_SERVICO[item.tipo]} nova: ` : ""}{item.titulo}</p>
                <p className="text-muted-foreground">{edificio.nome} · {textoQuando({ ...item, tipo: item.tipo }) || ROTULO_TIPO_SERVICO[item.tipo]}{escolha?.modo === "novo" && item.tipo !== "turno" && duracao ? ` · ${textoDuracao(duracao)}` : ""}</p>
                <p className="mt-1 flex items-center gap-1.5"><Sparkles className="h-3.5 w-3.5 text-[color:var(--bmg-a-t)]" aria-hidden="true" />Fica com <b>{p.nome}</b> e aparece na agenda.</p>
              </div>
            </div>
            <div className="space-y-2">
              <p className="flex items-center justify-between text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                Esta semana na agenda
                <span className="inline-flex items-center gap-1.5 normal-case tracking-normal"><i className="h-2.5 w-2.5 rounded-sm border-2 border-dashed" style={{ borderColor: "var(--bmg-a)" }} aria-hidden="true" />novo</span>
              </p>
              <GrelhaPrevisao dias={dias} hoje={hoje} existentes={existentes} novos={previsao} folga={folga} />
              {!previsao.some((l) => l.length) ? <p className="text-xs text-muted-foreground">Não cai nesta semana: aparece na agenda na semana em que estiver marcado.</p> : null}
            </div>
            {avisos.length ? (
              <ul className="space-y-1.5" aria-label="Avisos">
                {avisos.map((a, i) => (
                  <li key={i} className="flex items-start gap-2 rounded-xl p-2.5 text-sm" style={{ background: "var(--bmg-quente-f)", color: "var(--bmg-warn)" }}>
                    <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" /><span>{a}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}
      </div>

      <div className="sticky bottom-0 flex items-center gap-2 border-t bg-card/95 px-6 py-3 backdrop-blur" style={{ borderColor: "var(--bmg-line)" }}>
        {passo > 1 ? (
          <Button type="button" variant="ghost" className="gap-1.5" onClick={() => setPasso((x) => (x === 3 ? 2 : 1))} disabled={ocupado}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />Voltar
          </Button>
        ) : null}
        <Button type="button" variant="outline" className="ml-auto" onClick={aoFechar} disabled={ocupado}>Cancelar</Button>
        {passo === 1 ? (
          <Button type="button" className="gap-1.5" disabled={!edificio} onClick={() => setPasso(2)}>Seguinte<ArrowRight className="h-4 w-4" aria-hidden="true" /></Button>
        ) : passo === 2 ? (
          <Button type="button" className="gap-1.5" onClick={() => { if (validarPasso2()) setPasso(3); }}>Rever<ArrowRight className="h-4 w-4" aria-hidden="true" /></Button>
        ) : (
          <Button type="button" className="gap-1.5" disabled={ocupado || !item} onClick={() => void gravar()}>
            <Check className="h-4 w-4" aria-hidden="true" />{ocupado ? "A gravar…" : escolha?.modo === "novo" ? "Criar e atribuir" : "Atribuir"}
          </Button>
        )}
      </div>
    </div>
  );
}

function ListaEscolha({ titulo, vazio, lista, escolha, aoEscolher }: {
  titulo: string; vazio?: string; lista: readonly ServicoEquipa[]; escolha: Escolha; aoEscolher: (e: Escolha) => void;
}) {
  if (!lista.length && !vazio) return null;
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">{titulo} <span className="tabular-nums">({lista.length})</span></legend>
      {!lista.length ? <p className="text-sm text-muted-foreground">{vazio}</p> : (
        <div role="radiogroup" aria-label={titulo} className="space-y-1.5">
          {lista.map((s) => {
            const k = chaveServico(s);
            const sel = escolha?.modo === "existente" && escolha.chave === k;
            return (
              <button key={k} type="button" role="radio" aria-checked={sel} onClick={() => aoEscolher({ modo: "existente", chave: k })}
                className={cn("block w-full rounded-[12px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)] focus-visible:ring-offset-2",
                  sel && "ring-2 ring-[color:var(--bmg-a)] ring-offset-1 ring-offset-background")}>
                <CorpoServico s={s} direita={s.pessoa_id ? <span className="mt-0.5 flex-none text-[11px] text-muted-foreground">{s.pessoa_nome}</span> : null} />
              </button>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}
