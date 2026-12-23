// BMG-Services (fase 4): o separador Concierge da ficha (vConcierge + extraConcierge do protótipo), com os dados da BMConcierge
// (bmg_ler_concierge): os números da portaria, os turnos da semana, as encomendas na portaria, as visitas e o livro da portaria.
// Quem pode (o servidor decide; o ecrã só esconde): turnos, apagar e retenção = bmg.concierge.editar; encomendas, visitas e livro =
// bmg.concierge.registar. O livro só aceita entradas novas: um erro anula-se com motivo (quem regista, os próprios nas 24 h;
// quem edita, todos) e continua visível, riscado. Retenção RGPD: visitas, livro e encomendas entregues apagam-se ao fim do prazo.
import { useState, type ReactNode } from "react";
import { Check, NotebookPen, Package, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/frota/campos";
import {
  useAnularLivro, useApagarEncomenda, useApagarTurno, useApagarVisita, useConcierge, useDefinirRetencao, useEntregarEncomenda, useGuardarTurno,
  useRegistarEncomenda, useRegistarLivro, useRegistarVisita, type DadosTurno,
} from "@/hooks/bmg/useConcierge";
import { usePessoasResumo } from "@/hooks/bmg/useOcorrencias";
import type { FichaEdificio } from "@/hooks/bmg/tipos";
import {
  DIAS_SEMANA, ROTULO_TIPO_LIVRO, type EncomendaPorEntregar, type EntradaLivro, type LeituraConcierge, type TipoLivro, type TurnoPortaria,
} from "@/hooks/bmg/tiposF4";
import { Avatar, Carregando, EmPreparacao, ErroLeitura, Seccao, Selo, Tabela, Vazio, fData, fDataHora } from "../pecas";
import { DialogoAcao } from "../contratos/DialogoAcao";
import { useConfirmar } from "./Confirmar";
import { useItemDestacado } from "./useItemDestacado";
import { AvisoSemEmpresa } from "./SeparadorLimpeza";
import "./ficha.css";

type Dialogo =
  | { tipo: "turno"; t: Partial<TurnoPortaria> }
  | { tipo: "encomenda" }
  | { tipo: "entregar"; e: EncomendaPorEntregar }
  | { tipo: "visita" }
  | { tipo: "livro" }
  | { tipo: "anular"; l: EntradaLivro }
  | { tipo: "retencao"; org: string; nome: string; meses: number };

function Kpi({ rotulo, valor, tom }: { rotulo: string; valor: ReactNode; tom?: "ok" | "mal" }) {
  return <div className={tom}><dt>{rotulo}</dt><dd>{valor}</dd></div>;
}

export function SeparadorConcierge({ ficha, item }: {
  ficha: FichaEdificio;
  /** 23/12: o turno a destacar (?item=). */
  item?: string | null;
}) {
  const destaque = useItemDestacado(item);
  const id = ficha.edificio.id;
  const { dados, carregando, emPreparacao, erro, recarregar } = useConcierge(id);
  const [dlg, setDlg] = useState<Dialogo | null>(null);
  const { confirmar, dialogo } = useConfirmar();
  const apagarEnc = useApagarEncomenda();
  const apagarVis = useApagarVisita();

  if (emPreparacao) return <EmPreparacao />;
  if (erro) return <ErroLeitura erro={erro} aoTentar={() => recarregar()} />;
  if (carregando || !dados) return <Carregando texto="A carregar a portaria…" />;
  if (!dados.ver) {
    return dados.tem_concierge
      ? <Vazio titulo="Sem acesso à portaria deste edifício" texto="A portaria é da BMConcierge: só quem tem a permissão de a ver (na BMConcierge ou na BMGest) a consulta." />
      : <AvisoSemEmpresa empresa="BMConcierge" servico="portaria" />;
  }

  const perm = dados.permissoes;
  const ativa = !!dados.tem_concierge;
  const k = dados.kpis;
  const turnos = dados.turnos ?? [];
  const porEntregar = dados.encomendas?.por_entregar ?? [];
  const entregues = dados.encomendas?.entregues_recentes ?? [];
  const visitas = dados.visitas ?? [];
  const livro = dados.livro ?? [];
  const hojeDia = dados.dia_semana_hoje ?? 0;
  const empresa = dados.empresas_concierge?.[0]?.nome_curto ?? "BMConcierge";
  const btn = (texto: string, aoClicar: () => void) => (
    <Button type="button" size="sm" className="gap-1.5" onClick={aoClicar}><Plus className="h-4 w-4" aria-hidden="true" />{texto}</Button>
  );

  return (
    <div className="space-y-8" data-testid="bmg-sep-concierge">
      {!ativa ? <AvisoSemEmpresa empresa="BMConcierge" servico="portaria" /> : null}
      {k ? (
        <dl className="bmg-kpi-mini" aria-label="Números da portaria">
          <Kpi rotulo="Postos simultâneos" valor={k.postos_simultaneos} />
          <Kpi rotulo="Horas por semana" valor={`${Math.round(Number(k.horas_semana) || 0)} h`} />
          <Kpi rotulo="Com cobertura de 25 %" valor={`${Math.round(Number(k.horas_com_cobertura) || 0)} h`} />
          <Kpi rotulo="Ocorrências este mês" valor={k.ocorrencias_mes} tom={k.ocorrencias_mes ? "mal" : "ok"} />
          <Kpi rotulo="Pedidos atendidos" valor={k.pedidos_atendidos} tom="ok" />
        </dl>
      ) : null}

      <Seccao titulo="Turnos da semana" texto={`Porteiros e rececionistas da ${empresa}. O horário de trabalho de cada pessoa continua a ser o do RH.`}
        acoes={perm?.editar && ativa ? btn("Novo turno", () => setDlg({ tipo: "turno", t: {} })) : null}>
        <ol className="bmg-semana" aria-label="Turnos por dia da semana">
          {DIAS_SEMANA.map((nome, i) => {
            const dia = i + 1;
            const doDia = turnos.filter((t) => t.dia_semana === dia).sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio));
            return (
              <li key={nome} className={`bmg-dia${dia === hojeDia ? " hoje" : ""}`}>
                <h3>{nome}{dia === hojeDia ? " · hoje" : ""}</h3>
                {doDia.length ? doDia.map((t) => {
                  const corpo = (
                    <>
                      <strong>{t.hora_inicio}–{t.hora_fim}{t.atravessa_meia_noite ? " (+1)" : ""}</strong>
                      <span>{t.pessoa_nome ?? "Sem pessoa"}{!t.em_vigor && t.valido_de ? ` · a partir de ${fData(t.valido_de)}` : ""}</span>
                    </>
                  );
                  return t.pode_editar
                    ? <button key={t.id} type="button" {...destaque.linha(t.id)} className={`bmg-turno ${destaque.classe(t.id)}`} onClick={() => setDlg({ tipo: "turno", t })} aria-label={`Alterar o turno de ${nome}, ${t.hora_inicio} às ${t.hora_fim}`}>{corpo}</button>
                    : <div key={t.id} {...destaque.linha(t.id)} className={`bmg-turno ${destaque.classe(t.id)}`}>{corpo}</div>;
                }) : <p className="text-sm text-muted-foreground">Sem turno</p>}
              </li>
            );
          })}
        </ol>
      </Seccao>

      <Seccao titulo="Encomendas por entregar" texto={porEntregar.length ? `${porEntregar.length} na portaria` : "Nenhuma encomenda à espera"}
        acoes={perm?.registar && ativa ? btn("Registar encomenda", () => setDlg({ tipo: "encomenda" })) : null}>
        {porEntregar.length ? (
          <ul className="bmg-pn-lista" aria-label="Encomendas na portaria">
            {porEntregar.map((e) => (
              <li key={e.id} className="bmg-pn-it">
                <Package className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                <span className="t">
                  <strong>{e.destinatario}</strong>
                  <span>{[e.transportadora, e.referencia].filter(Boolean).join(" · ") || "—"} · recebida {fDataHora(e.recebida_em)}{e.dias_na_portaria > 0 ? ` · há ${e.dias_na_portaria} ${e.dias_na_portaria === 1 ? "dia" : "dias"}` : ""}</span>
                </span>
                <span className="flex items-center gap-1">
                  {e.pode_registar ? (
                    <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setDlg({ tipo: "entregar", e })}>
                      <Check className="h-4 w-4" aria-hidden="true" />Entregue<span className="sr-only"> a {e.destinatario}</span>
                    </Button>
                  ) : null}
                  {e.pode_apagar ? (
                    <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Apagar a encomenda de ${e.destinatario}`}
                      onClick={() => confirmar({ titulo: "Apagar a encomenda?", texto: `A encomenda de ${e.destinatario} deixa de existir. Use só para registos feitos por engano.`, acao: "Apagar", aoConfirmar: () => apagarEnc.mutate(e.id) })}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {entregues.length ? <p className="text-sm text-muted-foreground">Entregues recentemente: {entregues.map((e) => `${e.destinatario} (${fData(e.entregue_em)})`).join(", ")}</p> : null}
      </Seccao>

      <Seccao titulo="Visitas" acoes={perm?.registar && ativa ? btn("Registar visita", () => setDlg({ tipo: "visita" })) : null}>
        {!visitas.length ? <p className="text-sm text-muted-foreground">Sem visitas registadas.</p> : (
          <Tabela>
            <Table>
              <TableHeader><TableRow>
                <TableHead>Visitante</TableHead><TableHead>Fração ou zona</TableHead><TableHead>Data</TableHead><TableHead>Hora</TableHead>
                <TableHead>Motivo</TableHead><TableHead><span className="sr-only">Ações</span></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {visitas.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell><b className="font-semibold">{v.visitante_nome}</b></TableCell>
                    <TableCell>{v.fracao ?? "—"}</TableCell>
                    <TableCell>{fData(v.data)}</TableCell>
                    <TableCell>{v.hora ?? "—"}</TableCell>
                    <TableCell>{v.motivo ?? "—"}</TableCell>
                    <TableCell className="text-right">
                      {v.pode_apagar ? (
                        <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Apagar a visita de ${v.visitante_nome}`}
                          onClick={() => confirmar({ titulo: "Apagar a visita?", texto: `O registo da visita de ${v.visitante_nome} deixa de existir.`, acao: "Apagar", aoConfirmar: () => apagarVis.mutate(v.id) })}>
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Tabela>
        )}
      </Seccao>

      <Seccao titulo="Livro da portaria" texto="Registos de turno, incidentes e passagens de serviço. Só se acrescentam entradas: um erro anula-se com motivo."
        acoes={perm?.registar && ativa ? btn("Novo registo", () => setDlg({ tipo: "livro" })) : null}>
        {!livro.length ? <p className="text-sm text-muted-foreground">Livro sem registos.</p> : (
          <ul className="bmg-pn-lista" aria-label="Livro da portaria" data-testid="bmg-livro">
            {livro.map((l) => (
              <li key={l.id} className="bmg-pn-it" data-testid="bmg-livro-entrada">
                <Avatar nome={l.pessoa_nome} empresa={empresa} tamanho={30} />
                <span className="t">
                  <strong className={l.anulado ? "bmg-riscado" : undefined}>{fDataHora(l.registado_em)} · {l.pessoa_nome ?? "—"} · {ROTULO_TIPO_LIVRO[l.tipo] ?? l.tipo}</strong>
                  <span className={l.anulado ? "bmg-riscado" : "text-foreground"}>{l.texto}</span>
                  {l.anulado ? <span>Anulado{l.anulado_motivo ? `: ${l.anulado_motivo}` : ""}</span> : null}
                </span>
                {l.anulado ? <Selo tom="neutral">Anulado</Selo>
                  : l.pode_anular ? <Button type="button" size="sm" variant="ghost" onClick={() => setDlg({ tipo: "anular", l })}>Anular<span className="sr-only"> o registo de {fDataHora(l.registado_em)}</span></Button>
                  : <span />}
              </li>
            ))}
          </ul>
        )}
      </Seccao>

      {perm?.definir_retencao ? (
        <Seccao titulo="Retenção dos dados (RGPD)" texto="Visitas, livro e encomendas já entregues apagam-se ao fim deste prazo, todas as noites.">
          <ul className="flex flex-wrap gap-2">
            {(dados.empresas_concierge ?? []).map((e) => (
              <li key={e.org_id} className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm">
                <ShieldCheck className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                {e.nome_curto ?? "Empresa"}: <b>{e.retencao_meses ?? 12} meses</b>
                <Button type="button" size="sm" variant="ghost" onClick={() => setDlg({ tipo: "retencao", org: e.org_id, nome: e.nome_curto ?? "Empresa", meses: e.retencao_meses ?? 12 })}>Alterar</Button>
              </li>
            ))}
          </ul>
        </Seccao>
      ) : null}

      {dlg?.tipo === "turno" ? <FormTurno edificioId={id} leitura={dados} inicial={dlg.t} aoFechar={() => setDlg(null)} /> : null}
      {dlg?.tipo === "encomenda" ? <FormEncomenda edificioId={id} aoFechar={() => setDlg(null)} /> : null}
      {dlg?.tipo === "entregar" ? <DialogoEntregar e={dlg.e} aoFechar={() => setDlg(null)} /> : null}
      {dlg?.tipo === "visita" ? <FormVisita edificioId={id} aoFechar={() => setDlg(null)} /> : null}
      {dlg?.tipo === "livro" ? <FormLivro edificioId={id} aoFechar={() => setDlg(null)} /> : null}
      {dlg?.tipo === "anular" ? <DialogoAnularLivro l={dlg.l} aoFechar={() => setDlg(null)} /> : null}
      {dlg?.tipo === "retencao" ? <DialogoRetencao org={dlg.org} nome={dlg.nome} meses={dlg.meses} aoFechar={() => setDlg(null)} /> : null}
      {dialogo}
    </div>
  );
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

function FormTurno({ edificioId, leitura, inicial, aoFechar }: { edificioId: string; leitura: LeituraConcierge; inicial: Partial<TurnoPortaria>; aoFechar: () => void }) {
  const novo = !inicial.id;
  const guardar = useGuardarTurno();
  const apagar = useApagarTurno();
  const { confirmar, dialogo } = useConfirmar();
  const orgs = (leitura.permissoes?.orgs_editar ?? []);
  const org = inicial.organization_id ?? orgs[0] ?? null;
  const { pessoas } = usePessoasResumo(org);
  const [f, setF] = useState({
    dia: String(inicial.dia_semana ?? 1), ini: inicial.hora_inicio ?? "08:00", fim: inicial.hora_fim ?? "16:00", pessoa: inicial.pessoa_id ?? "",
    de: inicial.valido_de ?? "", ate: inicial.valido_ate ?? "", notas: inicial.notas ?? "",
  });
  const [erros, setErros] = useState<Record<string, string>>({});
  const m = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const opPessoas = [{ value: "", label: "Vago — atribuir depois" }, ...pessoas.map((p) => ({ value: p.id, label: p.nome }))];
  if (inicial.pessoa_id && !pessoas.some((p) => p.id === inicial.pessoa_id)) opPessoas.push({ value: inicial.pessoa_id, label: inicial.pessoa_nome ?? "Pessoa atual" });
  return (
    <>
      <DialogoAcao titulo={novo ? "Novo turno da portaria" : "Alterar turno da portaria"} acao={novo ? "Criar turno" : "Guardar"} ocupado={guardar.isPending} aoFechar={aoFechar}
        descricao="Se o fim for igual ou anterior ao início, o turno passa a meia-noite. A mesma pessoa não pode ter dois turnos sobrepostos, em nenhum edifício."
        aoConfirmar={() => {
          const e: Record<string, string> = {};
          if (!HORA.test(f.ini)) e.ini = "Hora inválida (HH:MM).";
          if (!HORA.test(f.fim)) e.fim = "Hora inválida (HH:MM).";
          if (f.de && f.ate && f.ate < f.de) e.ate = "O fim da validade não pode ser antes do início.";
          setErros(e);
          if (Object.keys(e).length) throw new Error("validação");
          const d: DadosTurno = {
            dia_semana: Number(f.dia), hora_inicio: f.ini, hora_fim: f.fim, pessoa_id: f.pessoa || null, valido_de: f.de || null, valido_ate: f.ate || null,
            notas: f.notas.trim() || null,
          };
          return guardar.mutateAsync(novo ? { ...d, edificio_id: edificioId, ...(org ? { organization_id: org } : {}) } : { ...d, id: inicial.id });
        }}>
        <Campo rotulo="Dia">{(p) => <NativeSelect {...p} value={f.dia} onValueChange={(v) => m("dia", v)} options={DIAS_SEMANA.map((d, i) => ({ value: String(i + 1), label: d }))} />}</Campo>
        <Campo rotulo="Pessoa" ajuda={f.pessoa ? "Pessoa ativa do RH da BMConcierge."
          : "Sem pessoa o turno fica vago: aparece em Equipas › Por atribuir e na Agenda (linha «Turnos vagos»), para atribuir depois."}>
          {(p) => <NativeSelect {...p} value={f.pessoa} onValueChange={(v) => m("pessoa", v)} options={opPessoas} />}
        </Campo>
        <Campo rotulo="Início" erro={erros.ini}>{(p) => <Input {...p} type="time" value={f.ini} onChange={(e) => m("ini", e.target.value)} />}</Campo>
        <Campo rotulo="Fim" erro={erros.fim}>{(p) => <Input {...p} type="time" value={f.fim} onChange={(e) => m("fim", e.target.value)} />}</Campo>
        <Campo rotulo="Válido a partir de">{(p) => <Input {...p} type="date" value={f.de} onChange={(e) => m("de", e.target.value)} />}</Campo>
        <Campo rotulo="Válido até (opcional)" erro={erros.ate}>{(p) => <Input {...p} type="date" value={f.ate} onChange={(e) => m("ate", e.target.value)} />}</Campo>
        <Campo rotulo="Notas" largo>{(p) => <Textarea {...p} rows={2} maxLength={2000} value={f.notas} onChange={(e) => m("notas", e.target.value)} />}</Campo>
        {!novo ? (
          <div className="sm:col-span-2">
            <Button type="button" variant="ghost" className="gap-1.5 text-destructive" disabled={apagar.isPending}
              onClick={() => confirmar({ titulo: "Apagar este turno?", texto: "O turno sai da escala da portaria.", acao: "Apagar turno", aoConfirmar: () => { apagar.mutate(inicial.id!, { onSuccess: aoFechar }); } })}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />Apagar turno
            </Button>
          </div>
        ) : null}
      </DialogoAcao>
      {dialogo}
    </>
  );
}

export function FormEncomenda({ edificioId, aoFechar }: { edificioId: string; aoFechar: () => void }) {
  const registar = useRegistarEncomenda();
  const [f, setF] = useState({ destinatario: "", transportadora: "", referencia: "", notas: "" });
  const [erro, setErro] = useState<string>();
  const m = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <DialogoAcao titulo="Registar encomenda" acao="Registar" ocupado={registar.isPending} aoFechar={aoFechar}
      aoConfirmar={() => {
        if (!f.destinatario.trim()) { setErro("Indique o destinatário."); throw new Error("validação"); }
        setErro(undefined);
        return registar.mutateAsync({ edificio_id: edificioId, destinatario: f.destinatario.trim(), transportadora: f.transportadora.trim() || null, referencia: f.referencia.trim() || null, notas: f.notas.trim() || null });
      }}>
      <Campo rotulo="Destinatário" erro={erro} largo ajuda="Nome e fração.">{(p) => <Input {...p} maxLength={200} value={f.destinatario} onChange={(e) => m("destinatario", e.target.value)} />}</Campo>
      <Campo rotulo="Transportadora">{(p) => <Input {...p} maxLength={100} value={f.transportadora} onChange={(e) => m("transportadora", e.target.value)} />}</Campo>
      <Campo rotulo="Referência">{(p) => <Input {...p} maxLength={100} value={f.referencia} onChange={(e) => m("referencia", e.target.value)} />}</Campo>
      <Campo rotulo="Notas" largo>{(p) => <Textarea {...p} rows={2} maxLength={2000} value={f.notas} onChange={(e) => m("notas", e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function DialogoEntregar({ e, aoFechar }: { e: EncomendaPorEntregar; aoFechar: () => void }) {
  const entregar = useEntregarEncomenda();
  const [a, setA] = useState("");
  return (
    <DialogoAcao titulo="Encomenda entregue?" acao="Marcar como entregue" ocupado={entregar.isPending} aoFechar={aoFechar}
      descricao={`${e.destinatario}${e.transportadora ? ` · ${e.transportadora}` : ""}. Depois de entregue, a encomenda sai da portaria.`}
      aoConfirmar={() => entregar.mutateAsync({ id: e.id, entregue_a: a.trim() || null })}>
      <Campo rotulo="Entregue a (opcional)" largo>{(p) => <Input {...p} maxLength={200} value={a} onChange={(ev) => setA(ev.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

export function FormVisita({ edificioId, aoFechar }: { edificioId: string; aoFechar: () => void }) {
  const registar = useRegistarVisita();
  const hoje = new Date();
  const iso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
  const [f, setF] = useState({ nome: "", fracao: "", data: iso, hora: "", motivo: "" });
  const [erro, setErro] = useState<string>();
  const m = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <DialogoAcao titulo="Registar visita" acao="Registar" ocupado={registar.isPending} aoFechar={aoFechar}
      aoConfirmar={() => {
        if (!f.nome.trim()) { setErro("Indique o nome do visitante."); throw new Error("validação"); }
        setErro(undefined);
        return registar.mutateAsync({ edificio_id: edificioId, visitante_nome: f.nome.trim(), fracao: f.fracao.trim() || null, data: f.data || iso, hora: f.hora || null, motivo: f.motivo.trim() || null });
      }}>
      <Campo rotulo="Visitante" erro={erro} largo>{(p) => <Input {...p} maxLength={200} value={f.nome} onChange={(e) => m("nome", e.target.value)} />}</Campo>
      <Campo rotulo="Fração ou zona">{(p) => <Input {...p} maxLength={100} value={f.fracao} onChange={(e) => m("fracao", e.target.value)} />}</Campo>
      <Campo rotulo="Motivo">{(p) => <Input {...p} maxLength={200} value={f.motivo} onChange={(e) => m("motivo", e.target.value)} />}</Campo>
      <Campo rotulo="Data">{(p) => <Input {...p} type="date" value={f.data} onChange={(e) => m("data", e.target.value)} />}</Campo>
      <Campo rotulo="Hora">{(p) => <Input {...p} type="time" value={f.hora} onChange={(e) => m("hora", e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function FormLivro({ edificioId, aoFechar }: { edificioId: string; aoFechar: () => void }) {
  const registar = useRegistarLivro();
  const [texto, setTexto] = useState("");
  const [tipo, setTipo] = useState<TipoLivro>("registo");
  const [erro, setErro] = useState<string>();
  return (
    <DialogoAcao titulo="Novo registo no livro da portaria" acao="Acrescentar ao livro" ocupado={registar.isPending} aoFechar={aoFechar}
      descricao="O livro não se edita: depois de gravado, um erro só se corrige anulando o registo, com motivo."
      aoConfirmar={() => {
        if (!texto.trim()) { setErro("Escreva o registo."); throw new Error("validação"); }
        setErro(undefined);
        return registar.mutateAsync({ edificio_id: edificioId, texto: texto.trim(), tipo });
      }}>
      <Campo rotulo="Tipo">{(p) => <NativeSelect {...p} value={tipo} onValueChange={(v) => setTipo(v as TipoLivro)}
        options={(Object.keys(ROTULO_TIPO_LIVRO) as TipoLivro[]).map((t) => ({ value: t, label: ROTULO_TIPO_LIVRO[t] }))} />}</Campo>
      <div className="flex items-end pb-2 text-sm text-muted-foreground"><NotebookPen className="mr-1.5 h-4 w-4" aria-hidden="true" />Fica com a data e a hora de agora.</div>
      <Campo rotulo="Registo" erro={erro} largo>{(p) => <Textarea {...p} rows={4} maxLength={4000} value={texto} onChange={(e) => setTexto(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function DialogoAnularLivro({ l, aoFechar }: { l: EntradaLivro; aoFechar: () => void }) {
  const anular = useAnularLivro();
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string>();
  return (
    <DialogoAcao destrutiva titulo="Anular o registo do livro?" acao="Anular registo" ocupado={anular.isPending} aoFechar={aoFechar}
      descricao={<><p>{fDataHora(l.registado_em)} · {l.texto}</p><p>O registo continua visível no livro, riscado, com o motivo. Não se pode desfazer.</p></>}
      aoConfirmar={() => {
        if (!motivo.trim()) { setErro("Indique o motivo."); throw new Error("validação"); }
        setErro(undefined);
        return anular.mutateAsync({ id: l.id, motivo: motivo.trim() });
      }}>
      <Campo rotulo="Motivo" erro={erro} largo>{(p) => <Textarea {...p} rows={2} maxLength={1000} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function DialogoRetencao({ org, nome, meses, aoFechar }: { org: string; nome: string; meses: number; aoFechar: () => void }) {
  const definir = useDefinirRetencao();
  const [v, setV] = useState(String(meses));
  const [erro, setErro] = useState<string>();
  return (
    <DialogoAcao titulo={`Retenção da portaria · ${nome}`} acao="Guardar" ocupado={definir.isPending} aoFechar={aoFechar}
      descricao="Encurtar o prazo apaga, na próxima noite, o que já passou do novo prazo."
      aoConfirmar={() => {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 1 || n > 120) { setErro("Entre 1 e 120 meses."); throw new Error("validação"); }
        setErro(undefined);
        return definir.mutateAsync({ org, meses: n });
      }}>
      <Campo rotulo="Meses" erro={erro}>{(p) => <Input {...p} type="number" inputMode="numeric" min={1} max={120} value={v} onChange={(e) => setV(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}
