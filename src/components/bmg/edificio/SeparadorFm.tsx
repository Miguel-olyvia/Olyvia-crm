// BMG-Services (fase 4): o separador FM da ficha (vFM do protótipo), com os dados da BMGest (bmg_ler_fm): o gestor FM (interlocutor
// único), o backlog de intervenções (por prioridade e horizonte) e os prazos legais e de contratos de prestadores. «Nada caduca nem
// renova sem decisão»: um prazo sem decisão a 60 dias ou menos do termo fica em alerta. Escritas só com bmg.fm.editar
// (permissoes.editar do servidor). Mudar o termo de um prazo apaga a decisão (começa um ciclo novo).
// Fica de fora (sem tabela na base): alçadas, faturação de fornecedores, reunião de arranque e avaliação aos 3 meses, relatório (F5).
import { useState } from "react";
import { Pencil, Phone, Plus, TriangleAlert, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Alerta, Campo } from "@/components/frota/campos";
import { CampoDuracao } from "../CampoDuracao";
import { erroDuracao } from "../duracao";
import { espacosOrdenados } from "@/hooks/bmg/useEspacos";
import { usePessoasResumo } from "@/hooks/bmg/useOcorrencias";
import { useApagarBacklog, useApagarPrazo, useDecidirPrazo, useFm, useGuardarBacklog, useGuardarPrazo, type DadosBacklog, type DadosPrazo } from "@/hooks/bmg/useFm";
import { relativoDias } from "@/hooks/bmg/useEquipamentos";
import { ROTULO_PRIORIDADE, type FichaEdificio, type Prioridade } from "@/hooks/bmg/tipos";
import {
  ROTULO_DECISAO, ROTULO_ESTADO_BACKLOG, ROTULO_HORIZONTE, ROTULO_TIPO_PRAZO, type DecisaoPrazo, type EstadoBacklog, type HorizonteBacklog,
  type IntervencaoBacklog, type PrazoFm, type TipoPrazoFm,
} from "@/hooks/bmg/tiposF4";
import { Avatar, Carregando, EmPreparacao, ErroLeitura, Seccao, Selo, SeloPrioridade, Tabela, Vazio, fData, fEur } from "../pecas";
import { DialogoAcao } from "../contratos/DialogoAcao";
import { useConfirmar } from "./Confirmar";
import { useItemDestacado } from "./useItemDestacado";
import "./ficha.css";

const tomBacklog = (e: EstadoBacklog): "ok" | "warn" | "info" => (e === "concluida" ? "ok" : e.startsWith("aguarda") ? "warn" : "info");
const opcoes = <K extends string>(r: Record<K, string>) => (Object.keys(r) as K[]).map((k) => ({ value: k, label: r[k] }));

export function SeparadorFm({ ficha, item }: {
  ficha: FichaEdificio;
  /** 23/12: a intervenção do backlog a destacar (?item=). */
  item?: string | null;
}) {
  const destaque = useItemDestacado(item);
  const { dados, carregando, emPreparacao, erro, recarregar } = useFm(ficha.edificio.id);
  const [backlog, setBacklog] = useState<Partial<IntervencaoBacklog> | null>(null);
  const [prazo, setPrazo] = useState<Partial<PrazoFm> | null>(null);
  const [decidir, setDecidir] = useState<PrazoFm | null>(null);
  const apagarB = useApagarBacklog();
  const apagarP = useApagarPrazo();
  const { confirmar, dialogo } = useConfirmar();

  if (emPreparacao) return <EmPreparacao />;
  if (erro) return <ErroLeitura erro={erro} aoTentar={() => recarregar()} />;
  if (carregando || !dados) return <Carregando texto="A carregar o FM…" />;
  if (!dados.ver) return <Vazio titulo="Sem acesso ao FM deste edifício" texto="O FM é da BMGest: só quem tem a permissão de o ver na BMGest o consulta." />;

  const editar = !!dados.permissoes?.editar;
  const bl = dados.backlog ?? [];
  const pz = dados.prazos ?? [];
  const alerta = Number(dados.prazos_sem_decisao_60) || 0;
  const g = dados.gestor;
  const btn = (t: string, f: () => void) => <Button type="button" size="sm" className="gap-1.5" onClick={f}><Plus className="h-4 w-4" aria-hidden="true" />{t}</Button>;

  return (
    <div className="space-y-8" data-testid="bmg-sep-fm">
      <div className="flex flex-wrap items-center gap-4 rounded-2xl border bg-card p-4 shadow-sm">
        <Avatar nome={g?.nome} empresa="BMGest" tamanho={48} />
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Gestor FM · interlocutor único</p>
          <h2 className="text-lg font-semibold">{g?.nome ?? "Por atribuir"}</h2>
          <p className="text-sm text-muted-foreground">
            {ficha.edificio.admin_nome ?? ""}
            {g?.telefone ? <> · <a className="inline-flex items-center gap-1 underline underline-offset-2" href={`tel:${g.telefone.replace(/\s+/g, "")}`}><Phone className="h-3.5 w-3.5" aria-hidden="true" />{g.telefone}</a></> : null}
          </p>
        </div>
      </div>

      <Seccao titulo="Backlog de intervenções" texto={`${dados.backlog_por_concluir ?? 0} por concluir · por espaço, prioridade e horizonte`}
        acoes={editar ? btn("Nova intervenção", () => setBacklog({})) : null}>
        {!bl.length ? <Vazio titulo="Sem intervenções no backlog" /> : (
          <Tabela>
            <Table>
              <TableHeader><TableRow>
                <TableHead>Intervenção</TableHead><TableHead>Espaço</TableHead><TableHead>Prioridade</TableHead><TableHead>Horizonte</TableHead>
                <TableHead>Estado</TableHead><TableHead>Prevista</TableHead><TableHead className="text-right">Estimativa</TableHead>
                <TableHead>Responsável</TableHead><TableHead><span className="sr-only">Ações</span></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {bl.map((x) => (
                  <TableRow key={x.id} {...destaque.linha(x.id)} className={destaque.classe(x.id)}>
                    <TableCell><b className="font-semibold">{x.intervencao}</b>{x.notas ? <span className="block text-xs text-muted-foreground">{x.notas}</span> : null}</TableCell>
                    <TableCell>{x.espaco_nome ?? "Edifício"}</TableCell>
                    <TableCell><SeloPrioridade p={x.prioridade} /></TableCell>
                    <TableCell>{ROTULO_HORIZONTE[x.horizonte] ?? x.horizonte}</TableCell>
                    <TableCell><Selo tom={tomBacklog(x.estado)}>{ROTULO_ESTADO_BACKLOG[x.estado] ?? x.estado}</Selo></TableCell>
                    <TableCell>{fData(x.data_prevista)}{x.atrasada ? <span className="block text-xs text-red-700 dark:text-red-400">em atraso</span> : null}</TableCell>
                    <TableCell className="text-right tabular-nums">{fEur(x.estimativa)}</TableCell>
                    <TableCell>{x.responsavel_nome ?? "—"}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {editar ? (
                        <>
                          <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Alterar ${x.intervencao}`} onClick={() => setBacklog(x)}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
                          <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Apagar ${x.intervencao}`}
                            onClick={() => confirmar({ titulo: `Apagar «${x.intervencao}»?`, texto: "A intervenção sai do backlog.", acao: "Apagar", aoConfirmar: () => apagarB.mutate(x.id) })}>
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Tabela>
        )}
      </Seccao>

      <Seccao titulo="Prazos legais e contratos de prestadores" texto="Nada caduca nem renova sem decisão." acoes={editar ? btn("Novo prazo", () => setPrazo({})) : null}>
        {alerta ? (
          <div role="alert"><Alerta tom="bad" icone={TriangleAlert}>Nada caduca nem renova sem decisão: {alerta} {alerta === 1 ? "prazo" : "prazos"} nos próximos 60 dias sem decisão.</Alerta></div>
        ) : null}
        {!pz.length ? <Vazio titulo="Sem prazos registados" /> : (
          <Tabela>
            <Table>
              <TableHeader><TableRow>
                <TableHead>Tipo</TableHead><TableHead>Descrição</TableHead><TableHead>Entidade</TableHead><TableHead>Termo</TableHead>
                <TableHead>Decisão</TableHead><TableHead><span className="sr-only">Ações</span></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {pz.map((x) => (
                  <TableRow key={x.id}>
                    <TableCell>{ROTULO_TIPO_PRAZO[x.tipo] ?? x.tipo}</TableCell>
                    <TableCell><b className="font-semibold">{x.descricao}</b></TableCell>
                    <TableCell>{x.entidade ?? "—"}</TableCell>
                    <TableCell>{fData(x.termo)}<span className={`block text-xs ${x.dias_ate <= 60 ? "text-red-700 dark:text-red-400" : "text-muted-foreground"}`}>{relativoDias(x.dias_ate)}</span></TableCell>
                    <TableCell>
                      {x.decisao ? <Selo tom="ok">{ROTULO_DECISAO[x.decisao]}</Selo> : <Selo tom={x.alerta ? "bad" : "neutral"}>Sem decisão</Selo>}
                      {x.decidida_por_nome ? <span className="block text-xs text-muted-foreground">{x.decidida_por_nome} · {fData(x.decidida_em)}</span> : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {editar ? (
                        <>
                          <Button type="button" size="sm" variant="outline" onClick={() => setDecidir(x)}>Decidir<span className="sr-only"> {x.descricao}</span></Button>
                          <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Alterar ${x.descricao}`} onClick={() => setPrazo(x)}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
                          <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Apagar ${x.descricao}`}
                            onClick={() => confirmar({ titulo: `Apagar o prazo «${x.descricao}»?`, texto: "O prazo deixa de ser acompanhado.", acao: "Apagar", aoConfirmar: () => apagarP.mutate(x.id) })}>
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Tabela>
        )}
      </Seccao>

      {backlog ? <FormBacklog ficha={ficha} inicial={backlog} aoFechar={() => setBacklog(null)} /> : null}
      {prazo ? <FormPrazo edificioId={ficha.edificio.id} inicial={prazo} aoFechar={() => setPrazo(null)} /> : null}
      {decidir ? <DialogoDecidir p={decidir} aoFechar={() => setDecidir(null)} /> : null}
      {dialogo}
    </div>
  );
}

function FormBacklog({ ficha, inicial, aoFechar }: { ficha: FichaEdificio; inicial: Partial<IntervencaoBacklog>; aoFechar: () => void }) {
  const nova = !inicial.id;
  const guardar = useGuardarBacklog();
  const [f, setF] = useState({
    intervencao: inicial.intervencao ?? "", espaco: inicial.espaco_id ?? "", prioridade: (inicial.prioridade ?? "media") as Prioridade,
    horizonte: (inicial.horizonte ?? "30_dias") as HorizonteBacklog, estado: (inicial.estado ?? "planeada") as EstadoBacklog,
    estimativa: inicial.estimativa != null ? String(inicial.estimativa) : "", prevista: inicial.data_prevista ?? "", notas: inicial.notas ?? "",
    responsavel: inicial.responsavel_pessoa_id ?? "", hora: inicial.hora_prevista ?? "",
  });
  const [duracao, setDuracao] = useState<number | null>(inicial.duracao_min ?? null);
  // O backlog é da dona do edifício (BMGest): o responsável é uma pessoa ativa do RH dela; vazio = por atribuir (fica com o gestor FM).
  const { pessoas } = usePessoasResumo(ficha.edificio.organization_id || null);
  const opPessoas = [{ value: "", label: "Por atribuir (gestor FM)" }, ...pessoas.map((p) => ({ value: p.id, label: p.cargo ? `${p.nome} · ${p.cargo}` : p.nome }))];
  if (inicial.responsavel_pessoa_id && !pessoas.some((p) => p.id === inicial.responsavel_pessoa_id)) {
    opPessoas.push({ value: inicial.responsavel_pessoa_id, label: inicial.responsavel_nome ?? "Responsável atual" });
  }
  const [erros, setErros] = useState<Record<string, string>>({});
  const m = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const espacos = espacosOrdenados(ficha.espacos ?? []);
  return (
    <DialogoAcao titulo={nova ? "Nova intervenção" : "Alterar intervenção"} acao={nova ? "Acrescentar" : "Guardar"} ocupado={guardar.isPending} aoFechar={aoFechar}
      descricao="Obras relevantes: mínimo 3 propostas."
      aoConfirmar={() => {
        const e: Record<string, string> = {};
        const est = f.estimativa.trim() === "" ? null : Number(f.estimativa.replace(",", "."));
        if (!f.intervencao.trim()) e.intervencao = "Indique a intervenção.";
        if (est != null && (!Number.isFinite(est) || est < 0)) e.estimativa = "Valor inválido.";
        const dur = erroDuracao(duracao, nova);
        if (dur) e.duracao = dur;
        setErros(e);
        if (Object.keys(e).length) throw new Error("validação");
        const d: DadosBacklog = {
          intervencao: f.intervencao.trim(), espaco_id: f.espaco || null, prioridade: f.prioridade, horizonte: f.horizonte, estado: f.estado,
          data_prevista: f.prevista || null, notas: f.notas.trim() || null, estimativa: est, responsavel_pessoa_id: f.responsavel || null,
          duracao_min: duracao, hora_prevista: duracao ? f.hora || null : null,
        };
        return guardar.mutateAsync(nova ? { ...d, edificio_id: ficha.edificio.id } : { ...d, id: inicial.id });
      }}>
      <Campo rotulo="Intervenção" erro={erros.intervencao} largo>{(p) => <Input {...p} maxLength={300} value={f.intervencao} onChange={(e) => m("intervencao", e.target.value)} />}</Campo>
      <Campo rotulo="Espaço">{(p) => <NativeSelect {...p} value={f.espaco} onValueChange={(v) => m("espaco", v)} options={[{ value: "", label: "Edifício (sem espaço)" }, ...espacos.map((s) => ({ value: s.id, label: s.nome }))]} />}</Campo>
      <Campo rotulo="Prioridade">{(p) => <NativeSelect {...p} value={f.prioridade} onValueChange={(v) => m("prioridade", v as Prioridade)} options={opcoes(ROTULO_PRIORIDADE)} />}</Campo>
      <Campo rotulo="Horizonte">{(p) => <NativeSelect {...p} value={f.horizonte} onValueChange={(v) => m("horizonte", v as HorizonteBacklog)} options={opcoes(ROTULO_HORIZONTE)} />}</Campo>
      <Campo rotulo="Estado">{(p) => <NativeSelect {...p} value={f.estado} onValueChange={(v) => m("estado", v as EstadoBacklog)} options={opcoes(ROTULO_ESTADO_BACKLOG)} />}</Campo>
      <Campo rotulo="Data prevista">{(p) => <Input {...p} type="date" value={f.prevista} onChange={(e) => m("prevista", e.target.value)} />}</Campo>
      <Campo rotulo="Responsável" ajuda={pessoas.length ? "Aparece na agenda desta pessoa na data prevista." : "Sem lista de pessoas disponível: fica com o gestor FM."}>
        {(p) => <NativeSelect {...p} value={f.responsavel} onValueChange={(v) => m("responsavel", v)} options={opPessoas} />}
      </Campo>
      <CampoDuracao valor={duracao} aoMudar={setDuracao} obrigatorio={nova} erro={erros.duracao} className="sm:col-span-2" />
      <Campo rotulo="Hora marcada (opcional)" ajuda={duracao ? "Sem hora, fica em «Durante o dia» na agenda." : "Para marcar a hora, diga primeiro quanto demora."}>
        {(p) => <Input {...p} type="time" step={900} disabled={!duracao} value={duracao ? f.hora : ""} onChange={(e) => m("hora", e.target.value)} />}
      </Campo>
      <Campo rotulo="Estimativa (€)" erro={erros.estimativa}>{(p) => <Input {...p} inputMode="decimal" value={f.estimativa} onChange={(e) => m("estimativa", e.target.value)} />}</Campo>
      <Campo rotulo="Notas" largo>{(p) => <Textarea {...p} rows={2} maxLength={2000} value={f.notas} onChange={(e) => m("notas", e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function FormPrazo({ edificioId, inicial, aoFechar }: { edificioId: string; inicial: Partial<PrazoFm>; aoFechar: () => void }) {
  const novo = !inicial.id;
  const guardar = useGuardarPrazo();
  const [f, setF] = useState({
    tipo: (inicial.tipo ?? "prazo_legal") as TipoPrazoFm, descricao: inicial.descricao ?? "", entidade: inicial.entidade ?? "", termo: inicial.termo ?? "", notas: inicial.notas ?? "",
  });
  const [erros, setErros] = useState<Record<string, string>>({});
  const m = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const mudaTermo = !novo && !!inicial.decisao && f.termo !== inicial.termo;
  return (
    <DialogoAcao titulo={novo ? "Novo prazo" : "Alterar prazo"} acao={novo ? "Criar prazo" : "Guardar"} ocupado={guardar.isPending} aoFechar={aoFechar}
      aoConfirmar={() => {
        const e: Record<string, string> = {};
        if (!f.descricao.trim()) e.descricao = "Indique a descrição.";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(f.termo)) e.termo = "Indique o termo.";
        setErros(e);
        if (Object.keys(e).length) throw new Error("validação");
        const d: DadosPrazo = { tipo: f.tipo, descricao: f.descricao.trim(), entidade: f.entidade.trim() || null, termo: f.termo, notas: f.notas.trim() || null };
        return guardar.mutateAsync(novo ? { ...d, edificio_id: edificioId } : { ...d, id: inicial.id });
      }}>
      <Campo rotulo="Tipo">{(p) => <NativeSelect {...p} value={f.tipo} onValueChange={(v) => m("tipo", v as TipoPrazoFm)} options={opcoes(ROTULO_TIPO_PRAZO)} />}</Campo>
      <Campo rotulo="Termo" erro={erros.termo}>{(p) => <Input {...p} type="date" value={f.termo} onChange={(e) => m("termo", e.target.value)} />}</Campo>
      <Campo rotulo="Descrição" erro={erros.descricao} largo>{(p) => <Input {...p} maxLength={300} value={f.descricao} onChange={(e) => m("descricao", e.target.value)} />}</Campo>
      <Campo rotulo="Entidade" largo>{(p) => <Input {...p} maxLength={200} value={f.entidade} onChange={(e) => m("entidade", e.target.value)} />}</Campo>
      <Campo rotulo="Notas" largo>{(p) => <Textarea {...p} rows={2} maxLength={2000} value={f.notas} onChange={(e) => m("notas", e.target.value)} />}</Campo>
      {mudaTermo ? <div className="sm:col-span-2"><Alerta tom="warn" icone={TriangleAlert}>Mudar o termo apaga a decisão já tomada: começa um ciclo novo.</Alerta></div> : null}
    </DialogoAcao>
  );
}

function DialogoDecidir({ p: prazo, aoFechar }: { p: PrazoFm; aoFechar: () => void }) {
  const decidir = useDecidirPrazo();
  const [d, setD] = useState<DecisaoPrazo | "">(prazo.decisao ?? "");
  const [nota, setNota] = useState("");
  return (
    <DialogoAcao titulo="Decidir o prazo" acao={d ? "Registar decisão" : "Retirar decisão"} destrutiva={d === "terminar"} ocupado={decidir.isPending} aoFechar={aoFechar}
      descricao={<><p>{prazo.descricao}{prazo.entidade ? ` · ${prazo.entidade}` : ""}</p><p>Termo a {fData(prazo.termo)} ({relativoDias(prazo.dias_ate)}).</p></>}
      aoConfirmar={() => decidir.mutateAsync({ id: prazo.id, decisao: d || null, nota: nota.trim() || null })}>
      <Campo rotulo="Decisão">{(p) => <NativeSelect {...p} value={d} onValueChange={(v) => setD(v as DecisaoPrazo | "")}
        options={[{ value: "", label: "Sem decisão" }, ...opcoes(ROTULO_DECISAO)]} />}</Campo>
      <Campo rotulo="Nota (opcional)" largo>{(p) => <Textarea {...p} rows={2} maxLength={1000} value={nota} onChange={(e) => setNota(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}
