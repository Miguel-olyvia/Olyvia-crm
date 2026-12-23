// BMG-Services (fase 4): o separador Limpeza da ficha (vLimpeza do protótipo), com os dados da BMClean (bmg_ler_limpeza):
//  - a faixa de calor dos próximos 14 dias (cada tarefa conta no dia da próxima vez; «Em atraso» à parte);
//  - o plano: tarefa, espaço, frequência, última, próxima, estado e responsável, com «Feita hoje» (bmg.limpeza.registar);
//  - «Nova tarefa», alterar e apagar (bmg.limpeza.editar; apagar uma tarefa com registos arquiva-a);
//  - os registos recentes: um «feito» não se apaga, anula-se com motivo (quem regista, os próprios nas 24 h; quem edita, todos).
// As permissões vêm do servidor (pode_editar / pode_registar / pode_anular por linha); o ecrã só esconde o que não se pode fazer.
// 21/12: «Ocorrências de limpeza» — as por resolver da categoria «limpeza» que a ficha já traz (OcorrenciasArea); abre o detalhe.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Check, Pencil, Plus, Sparkles, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/frota/campos";
import { CampoDuracao } from "../CampoDuracao";
import { erroDuracao, textoDuracao } from "../duracao";
import { espacosOrdenados } from "@/hooks/bmg/useEspacos";
import { usePessoasResumo } from "@/hooks/bmg/useOcorrencias";
import { useOrgEquipas, useServicos } from "@/hooks/bmg/useServicos";
import { afetaDoEdificio } from "../equipas/regrasDistribuicao";
import {
  useAnularLimpeza, useApagarTarefaLimpeza, useGuardarTarefaLimpeza, useLimpeza, useLimpezaFeita, type DadosTarefaLimpeza,
} from "@/hooks/bmg/useLimpeza";
import type { FichaEdificio } from "@/hooks/bmg/tipos";
import { ROTULO_ESTADO_LIMPEZA, type EstadoLimpeza, type LeituraLimpeza, type RegistoLimpeza, type TarefaLimpeza } from "@/hooks/bmg/tiposF4";
import { Carregando, ChipEmpresa, EmPreparacao, ErroLeitura, Seccao, Selo, SeloSoLeitura, Tabela, Vazio, fData, fDataHora } from "../pecas";
import { DialogoAcao } from "../contratos/DialogoAcao";
import { useConfirmar } from "./Confirmar";
import { useItemDestacado } from "./useItemDestacado";
import { SeccaoOcorrenciasArea, ocorrenciasLimpeza } from "./OcorrenciasArea";
import { PainelRegisto, UltimoRegistoBotao, type AlvoPainelRegisto } from "../validacao/PainelRegisto";
import "./ficha.css";

const TOM_ESTADO: Record<EstadoLimpeza, "bad" | "warn" | "ok"> = { atraso: "bad", hoje: "warn", em_dia: "ok" };
const DIAS_ABREV = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** «Diária», «Semanal», «Quinzenal», «Mensal» ou «A cada N dias» (freqTxt do protótipo). */
export function textoFrequencia(dias: number): string {
  if (dias === 1) return "Diária";
  if (dias === 7) return "Semanal";
  if (dias === 14) return "Quinzenal";
  if (dias === 30 || dias === 31) return "Mensal";
  return `A cada ${dias} dias`;
}

/** O nível de cor da célula (0 a 4) em relação ao dia mais carregado (faixaLimpeza do protótipo). */
export function nivelFaixa(n: number, maximo: number): number {
  return n > 0 ? Math.min(4, Math.ceil((n / Math.max(1, maximo)) * 4)) : 0;
}

const dataDe = (iso: string) => { const [a, m, d] = iso.split("-").map(Number); return new Date(a ?? 0, (m ?? 1) - 1, d ?? 1); };

/** A faixa de calor dos próximos 14 dias. */
export function FaixaLimpeza({ faixa }: { faixa: LeituraLimpeza["faixa"] }) {
  const dias = faixa?.dias ?? [];
  if (!dias.length) return null;
  const at = Number(faixa.atraso) || 0;
  const max = Math.max(1, at, ...dias.map((d) => Number(d.n) || 0));
  return (
    <div>
      <ul className="bmg-faixa" aria-label="Tarefas de limpeza previstas nos próximos 14 dias" data-testid="bmg-faixa-limpeza">
        <li className={`bmg-fl at nv-${at ? 4 : 0}`}><b>{at}</b><span>Em atraso</span></li>
        {dias.map((d) => {
          const dt = dataDe(d.dia);
          const n = Number(d.n) || 0;
          return (
            <li key={d.dia} className={`bmg-fl nv-${nivelFaixa(n, max)}${d.hoje ? " hoje" : ""}`} title={`${n} ${n === 1 ? "tarefa" : "tarefas"} · ${fData(d.dia)}`}>
              <b>{n}</b><span>{d.hoje ? "Hoje" : `${DIAS_ABREV[dt.getDay()]} ${dt.getDate()}`}</span>
              <span className="sr-only">{` · ${n} ${n === 1 ? "tarefa" : "tarefas"} a ${fData(d.dia)}`}</span>
            </li>
          );
        })}
      </ul>
      <p className="mt-1.5 text-[12.5px] text-muted-foreground">Próximos 14 dias · cor mais forte = mais tarefas nesse dia</p>
    </div>
  );
}

/** O aviso quando o edifício não tem a empresa da área ligada (aviso do protótipo). */
export function AvisoSemEmpresa({ empresa, servico }: { empresa: string; servico: string }) {
  return <Vazio titulo={`Este edifício não tem a ${empresa} ligada`} texto={`Para ter ${servico}, ligue a ${empresa} ao edifício no separador Dados.`} />;
}

export function SeparadorLimpeza({ ficha, aoAbrirOcorrencia, item }: {
  ficha: FichaEdificio; aoAbrirOcorrencia?: (id: string) => void;
  /** 23/12: a tarefa a destacar (?item=). */
  item?: string | null;
}) {
  const destaque = useItemDestacado(item);
  const id = ficha.edificio.id;
  const { dados, carregando, emPreparacao, erro, recarregar } = useLimpeza(id);
  const feita = useLimpezaFeita();
  const apagar = useApagarTarefaLimpeza();
  const { confirmar, dialogo } = useConfirmar();
  const [form, setForm] = useState<Partial<TarefaLimpeza> | null>(null);
  const [anular, setAnular] = useState<{ id: string; tarefa: string } | null>(null);
  const [registo, setRegisto] = useState<AlvoPainelRegisto | null>(null);

  if (emPreparacao) return <EmPreparacao />;
  if (erro) return <ErroLeitura erro={erro} aoTentar={() => recarregar()} />;
  if (carregando || !dados) return <Carregando texto="A carregar o plano de limpeza…" />;
  if (!dados.ver) return <Vazio titulo="Sem acesso à limpeza deste edifício" texto="A limpeza é da BMClean: só quem tem a permissão de a ver (na BMClean ou na BMGest) a consulta." />;

  const semEmpresa = !(dados.empresas_limpeza ?? []).length;
  const tarefas = dados.tarefas ?? [];
  const r = dados.resumo;
  const podeCriar = !!dados.permissoes?.editar && !semEmpresa;
  const registos = dados.registos_recentes ?? [];

  return (
    <div className="space-y-8" data-testid="bmg-sep-limpeza">
      {semEmpresa && !tarefas.length ? <AvisoSemEmpresa empresa="BMClean" servico="limpeza" /> : null}
      <Seccao titulo="Plano de limpeza"
        texto={`${tarefas.length} ${tarefas.length === 1 ? "tarefa" : "tarefas"} · ${r?.atraso ? `${r.atraso} em atraso` : "nada em atraso"} · ${r?.feitas_hoje ?? 0} feitas hoje`}
        acoes={podeCriar ? <Button type="button" size="sm" className="gap-1.5" onClick={() => setForm({})}><Plus className="h-4 w-4" aria-hidden="true" />Nova tarefa</Button> : null}>
        <FaixaLimpeza faixa={dados.faixa} />
        {!tarefas.length ? <Vazio titulo="Ainda não há plano de limpeza" icone={Sparkles} /> : (
          <Tabela>
            <Table>
              <TableHeader><TableRow>
                <TableHead>Tarefa</TableHead><TableHead>Espaço</TableHead><TableHead>Frequência</TableHead><TableHead>Última</TableHead>
                <TableHead>Próxima</TableHead><TableHead>Estado</TableHead><TableHead>Responsável</TableHead><TableHead><span className="sr-only">Ações</span></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {tarefas.map((t, i) => (
                  <TableRow key={t.id} {...destaque.linha(t.id)} className={`bmg-cascata ${destaque.classe(t.id)}`} style={{ "--i": Math.min(i, 12) } as CSSProperties}>
                    <TableCell><b className="font-semibold">{t.tarefa}</b>{t.notas ? <span className="block text-xs text-muted-foreground">{t.notas}</span> : null}</TableCell>
                    <TableCell>{t.espaco_nome ?? "Edifício"}</TableCell>
                    <TableCell>{textoFrequencia(t.frequencia_dias)}{t.duracao_min ? <span className="block text-xs text-muted-foreground tabular-nums">{t.hora_prevista ? `${t.hora_prevista} · ` : ""}{textoDuracao(t.duracao_min)}</span> : null}</TableCell>
                    <TableCell>{fData(t.ultima_em)}<UltimoRegistoBotao u={t.ultimo_registo} className="block"
                      aoAbrir={() => setRegisto({ tipo: "limpeza", ref: t.id, titulo: t.tarefa, subtitulo: [ficha.edificio.nome, t.espaco_nome ?? "Edifício"].join(" · "), ultimo: t.ultimo_registo })} /></TableCell>
                    <TableCell>{fData(t.proxima_em)}{t.estado === "atraso" ? <span className="block text-xs text-red-700 dark:text-red-400">há {t.dias_atraso} {t.dias_atraso === 1 ? "dia" : "dias"}</span> : null}</TableCell>
                    <TableCell><Selo tom={TOM_ESTADO[t.estado] ?? "neutral"}>{t.feita_hoje ? "Feita hoje" : ROTULO_ESTADO_LIMPEZA[t.estado] ?? t.estado}</Selo></TableCell>
                    <TableCell>{t.responsavel_nome ?? "Por atribuir"}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {t.pode_registar && !t.feita_hoje ? (
                        <Button type="button" size="sm" variant="outline" className="gap-1.5" disabled={feita.isPending}
                          onClick={() => feita.mutate({ tarefa: t.id })} aria-label={`Feita hoje: ${t.tarefa}`}>
                          <Check className="h-4 w-4" aria-hidden="true" />Feita hoje
                        </Button>
                      ) : null}
                      {t.feita_hoje && t.registo_hoje_id && registos.some((x) => x.id === t.registo_hoje_id && x.pode_anular) ? (
                        <Button type="button" size="sm" variant="ghost" className="gap-1.5" onClick={() => setAnular({ id: t.registo_hoje_id!, tarefa: t.tarefa })}>
                          <Undo2 className="h-4 w-4" aria-hidden="true" />Anular<span className="sr-only"> o registo de hoje de {t.tarefa}</span>
                        </Button>
                      ) : null}
                      {t.pode_editar ? (
                        <>
                          <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Alterar ${t.tarefa}`} onClick={() => setForm(t)}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
                          <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Apagar ${t.tarefa}`}
                            onClick={() => confirmar({ titulo: `Apagar «${t.tarefa}»?`, texto: "Se a tarefa já tiver registos de limpeza, fica arquivada (os registos mantêm-se).", acao: "Apagar", aoConfirmar: () => apagar.mutate(t.id) })}>
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </>
                      ) : !t.pode_registar ? <SeloSoLeitura empresa={t.empresa} /> : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Tabela>
        )}
      </Seccao>

      {aoAbrirOcorrencia ? (
        <SeccaoOcorrenciasArea titulo="Ocorrências de limpeza" itens={ocorrenciasLimpeza(ficha)} aoAbrir={aoAbrirOcorrencia}
          vazio="Sem ocorrências abertas de limpeza." testId="bmg-oc-limpeza" />
      ) : null}

      <Seccao titulo="Registos recentes" texto="Um registo não se apaga: anula-se com motivo e continua visível.">
        {!registos.length ? <p className="text-sm text-muted-foreground">Ainda não há registos de limpeza.</p> : (
          <ul className="bmg-pn-lista" aria-label="Registos de limpeza">
            {registos.map((g) => <LinhaRegisto key={g.id} g={g} aoAnular={() => setAnular({ id: g.id, tarefa: g.tarefa })} />)}
          </ul>
        )}
      </Seccao>

      {form ? <FormTarefa ficha={ficha} leitura={dados} inicial={form} aoFechar={() => setForm(null)} /> : null}
      {anular ? <DialogoAnularLimpeza alvo={anular} aoFechar={() => setAnular(null)} /> : null}
      {registo ? <PainelRegisto alvo={registo} aoFechar={() => setRegisto(null)} /> : null}
      {dialogo}
    </div>
  );
}

function LinhaRegisto({ g, aoAnular }: { g: RegistoLimpeza; aoAnular: () => void }) {
  return (
    <li className="bmg-pn-it" data-testid="bmg-registo-limpeza">
      <Selo tom={g.anulado ? "neutral" : "ok"}>{g.anulado ? "Anulado" : "Feita"}</Selo>
      <span className="t">
        <strong className={g.anulado ? "bmg-riscado" : undefined}>{g.tarefa} · {fData(g.feita_em)}</strong>
        <span>{g.pessoa_nome ?? "—"} · registado por {g.registado_por_nome ?? "—"} a {fDataHora(g.registado_em)}{g.nota ? ` · ${g.nota}` : ""}</span>
        {g.anulado && g.anulado_motivo ? <span>Motivo da anulação: {g.anulado_motivo}</span> : null}
      </span>
      {g.pode_anular ? <Button type="button" size="sm" variant="ghost" onClick={aoAnular}>Anular<span className="sr-only"> o registo de {g.tarefa}</span></Button> : <span />}
    </li>
  );
}

function DialogoAnularLimpeza({ alvo, aoFechar }: { alvo: { id: string; tarefa: string }; aoFechar: () => void }) {
  const anular = useAnularLimpeza();
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string>();
  return (
    <DialogoAcao destrutiva titulo="Anular o registo de limpeza?" acao="Anular registo" ocupado={anular.isPending} aoFechar={aoFechar}
      descricao={<><p>{alvo.tarefa}</p><p>O registo fica visível, riscado, com o motivo. A próxima limpeza volta a contar a partir do registo anterior.</p></>}
      aoConfirmar={() => {
        if (!motivo.trim()) { setErro("Indique o motivo."); throw new Error("validação"); }
        setErro(undefined);
        return anular.mutateAsync({ registo: alvo.id, motivo: motivo.trim() });
      }}>
      <Campo rotulo="Motivo" erro={erro} largo>{(p) => <Textarea {...p} rows={2} maxLength={1000} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function FormTarefa({ ficha, leitura, inicial, aoFechar }: { ficha: FichaEdificio; leitura: LeituraLimpeza; inicial: Partial<TarefaLimpeza>; aoFechar: () => void }) {
  const nova = !inicial.id;
  const guardar = useGuardarTarefaLimpeza();
  const nomes = new Map((leitura.empresas_limpeza ?? []).map((e) => [e.org_id, e.nome_curto ?? "Empresa"]));
  const orgs = (leitura.permissoes?.orgs_editar ?? []).map((o) => ({ value: o, label: nomes.get(o) ?? "Empresa" }));
  const [org, setOrg] = useState(inicial.organization_id ?? orgs[0]?.value ?? "");
  const { pessoas } = usePessoasResumo(org || null);
  const [f, setF] = useState({
    tarefa: inicial.tarefa ?? "", espaco_id: inicial.espaco_id ?? "", frequencia: String(inicial.frequencia_dias ?? 7),
    ultima_em: inicial.ultima_em ?? "", responsavel: inicial.responsavel_pessoa_id ?? "", notas: inicial.notas ?? "", hora: inicial.hora_prevista ?? "",
  });
  const [duracao, setDuracao] = useState<number | null>(inicial.duracao_min ?? null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const mexeuResponsavel = useRef(false);
  const m = (k: keyof typeof f, v: string) => { if (k === "responsavel") mexeuResponsavel.current = true; setF((x) => ({ ...x, [k]: v })); };
  const espacos = espacosOrdenados(ficha.espacos ?? []);
  // Tarefa nova: o responsável vem com a afeta do edifício nessa empresa (Equipas › papel «Afeta»), enquanto não for mudado à mão.
  const { dados: distribuicao } = useServicos(useOrgEquipas(), nova);
  const afeta = nova && org ? afetaDoEdificio(distribuicao?.afetacoes, ficha.edificio.id, org) : null;
  useEffect(() => {
    if (!nova || mexeuResponsavel.current) return;
    setF((x) => ({ ...x, responsavel: afeta ?? "" }));
  }, [nova, afeta]);
  const opPessoas = [{ value: "", label: "Por atribuir" }, ...pessoas.map((p) => ({ value: p.id, label: p.id === afeta ? `${p.nome} (afeta do edifício)` : p.nome }))];
  if (inicial.responsavel_pessoa_id && !pessoas.some((p) => p.id === inicial.responsavel_pessoa_id)) {
    opPessoas.push({ value: inicial.responsavel_pessoa_id, label: inicial.responsavel_nome ?? "Responsável atual" });
  }

  const confirmar = () => {
    const e: Record<string, string> = {};
    const freq = Number(f.frequencia);
    if (!f.tarefa.trim()) e.tarefa = "Indique a tarefa.";
    if (!Number.isInteger(freq) || freq < 1 || freq > 365) e.frequencia = "Entre 1 e 365 dias.";
    if (nova && !org) e.org = "Escolha a empresa de limpeza.";
    const dur = erroDuracao(duracao, nova);
    if (dur) e.duracao = dur;
    setErros(e);
    if (Object.keys(e).length) throw new Error("validação");
    const d: DadosTarefaLimpeza = {
      tarefa: f.tarefa.trim(), espaco_id: f.espaco_id || null, frequencia_dias: freq, ultima_em: f.ultima_em || null,
      responsavel_pessoa_id: f.responsavel || null, notas: f.notas.trim() || null,
      duracao_min: duracao, hora_prevista: duracao ? f.hora || null : null,
    };
    return guardar.mutateAsync(nova ? { ...d, edificio_id: ficha.edificio.id, organization_id: org } : { ...d, id: inicial.id });
  };

  return (
    <DialogoAcao titulo={nova ? "Nova tarefa de limpeza" : "Alterar tarefa de limpeza"} acao={nova ? "Criar tarefa" : "Guardar"} ocupado={guardar.isPending}
      aoFechar={aoFechar} aoConfirmar={confirmar} descricao="A próxima limpeza é a última vez mais a frequência; sem «última vez», fica para hoje.">
      <Campo rotulo="Tarefa" erro={erros.tarefa} largo>{(p) => <Input {...p} maxLength={200} value={f.tarefa} onChange={(e) => m("tarefa", e.target.value)} />}</Campo>
      {nova && orgs.length > 1 ? (
        <Campo rotulo="Empresa" erro={erros.org}>{(p) => <NativeSelect {...p} value={org} onValueChange={setOrg} options={orgs} />}</Campo>
      ) : <div className="flex items-end pb-2">{org ? <ChipEmpresa nome={nomes.get(org) ?? inicial.empresa} /> : null}</div>}
      <Campo rotulo="Espaço">{(p) => <NativeSelect {...p} value={f.espaco_id} onValueChange={(v) => m("espaco_id", v)}
        options={[{ value: "", label: "Edifício (sem espaço)" }, ...espacos.map((s) => ({ value: s.id, label: s.nome }))]} />}</Campo>
      <Campo rotulo="Frequência (dias)" erro={erros.frequencia} ajuda="1 = diária, 7 = semanal, 14 = quinzenal, 30 = mensal.">
        {(p) => <Input {...p} type="number" inputMode="numeric" min={1} max={365} value={f.frequencia} onChange={(e) => m("frequencia", e.target.value)} />}
      </Campo>
      <Campo rotulo="Última vez">{(p) => <Input {...p} type="date" value={f.ultima_em} onChange={(e) => m("ultima_em", e.target.value)} />}</Campo>
      <Campo rotulo="Responsável" ajuda={!pessoas.length ? "Sem lista de pessoas disponível para esta empresa."
        : afeta && f.responsavel === afeta ? "A afeta do edifício, por omissão. Pode escolher outra pessoa ativa do RH da empresa de limpeza."
        : "Pessoa ativa do RH da empresa de limpeza."}>
        {(p) => <NativeSelect {...p} value={f.responsavel} onValueChange={(v) => m("responsavel", v)} options={opPessoas} />}
      </Campo>
      <CampoDuracao valor={duracao} aoMudar={setDuracao} obrigatorio={nova} erro={erros.duracao} className="sm:col-span-2" />
      <Campo rotulo="Hora marcada (opcional)" ajuda={duracao ? "Sem hora, fica em «Durante o dia» na agenda." : "Para marcar a hora, diga primeiro quanto demora."}>
        {(p) => <Input {...p} type="time" step={900} disabled={!duracao} value={duracao ? f.hora : ""} onChange={(e) => m("hora", e.target.value)} />}
      </Campo>
      <Campo rotulo="Notas" largo>{(p) => <Textarea {...p} rows={2} maxLength={2000} value={f.notas} onChange={(e) => m("notas", e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}
