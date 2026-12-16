// BMG-Services (fase 5): o separador «Relatório mensal» da ficha (vRelatorio do protótipo, com a ação rápida «Relatório do mês» da
// Carteira a abrir aqui). Fluxo: rascunho ao vivo (o servidor calcula indicadores, espaços, ocorrências, riscos, decisões e próximo
// mês) + o que o gestor FM escreve (resumo, satisfação trimestral e linhas à mão) → «Enviar ao cliente» (fica congelado; é isso que o
// cliente vê) → corrigir = «Reabrir com motivo» (versão seguinte; o cliente continua a ver a última enviada). As versões enviadas
// ficam listadas. Escritas só com bmg.relatorio.publicar: os botões seguem `permissoes` do servidor (editar, enviar, reabrir).
import { useState } from "react";
import { History, Pencil, Plus, Printer, RotateCcw, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Campo } from "@/components/frota/campos";
import {
  mesesRecentes, nomeMes, useApagarItemRelatorio, useEnviarRelatorio, useGuardarItemRelatorio, useGuardarRelatorio, useReabrirRelatorio, useRelatorio,
} from "@/hooks/bmg/useRelatorio";
import {
  ROTULO_ESTADO_RELATORIO, ROTULO_TIPO_ITEM, type ItemRelatorio, type LeituraRelatorio, type TipoItemRelatorio,
} from "@/hooks/bmg/tiposF5";
import { Carregando, EmPreparacao, ErroLeitura, Seccao, Selo, Tabela, Vazio, fDataHora } from "../pecas";
import { DialogoAcao } from "../contratos/DialogoAcao";
import { useConfirmar } from "../edificio/Confirmar";
import { DocumentoRelatorio } from "./DocumentoRelatorio";

const TIPOS = Object.keys(ROTULO_TIPO_ITEM) as TipoItemRelatorio[];
const tomEstado = (e: LeituraRelatorio["estado"]) => (e === "enviado" ? "ok" : e === "rascunho" ? "warn" : "neutral") as "ok" | "warn" | "neutral";

export function SeparadorRelatorio({ edificioId, mesInicial }: { edificioId: string; mesInicial?: string | null }) {
  const meses = mesesRecentes(12);
  const [mes, setMes] = useState<string>(mesInicial && meses.includes(mesInicial) ? mesInicial : meses[0]!);
  const { dados: r, carregando, emPreparacao, erro, recarregar } = useRelatorio(edificioId, mes);

  return (
    <div className="space-y-6" data-testid="bmg-sep-relatorio">
      <div className="bmg-nao-imprimir flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">Relatório mensal ao cliente</h2>
          <p className="text-sm text-muted-foreground">Preparado à mão pelo gestor FM. Enviado fica congelado: corrigir é reabrir com motivo (nova versão).</p>
        </div>
        <label className="flex min-w-[220px] flex-col gap-1 text-sm">
          <span className="font-semibold">Mês</span>
          <NativeSelect value={mes} onValueChange={setMes} options={meses.map((m) => ({ value: m, label: nomeMes(m) }))} aria-label="Mês do relatório" />
        </label>
      </div>
      {emPreparacao ? <EmPreparacao texto="O relatório mensal ainda não está ligado à base de dados desta empresa." />
        : erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} />
        : carregando || !r ? <Carregando texto="A carregar o relatório…" />
        : <CorpoRelatorio key={`${r.versao}-${r.estado === "enviado" ? "e" : "r"}-${mes}`} r={r} edificioId={edificioId} mes={mes} />}
    </div>
  );
}

function CorpoRelatorio({ r, edificioId, mes }: { r: LeituraRelatorio; edificioId: string; mes: string }) {
  const guardar = useGuardarRelatorio();
  const enviar = useEnviarRelatorio();
  const apagarItem = useApagarItemRelatorio();
  const { confirmar, dialogo } = useConfirmar();
  const [resumo, setResumo] = useState(r.resumo ?? "");
  const [satisfacao, setSatisfacao] = useState(r.satisfacao != null ? String(r.satisfacao).replace(".", ",") : "");
  const [erroSat, setErroSat] = useState<string | undefined>();
  const [item, setItem] = useState<Partial<ItemRelatorio> | null>(null);
  const [reabrir, setReabrir] = useState(false);
  const p = r.permissoes ?? { editar: false, enviar: false, reabrir: false };
  const alterado = (resumo.trim() || null) !== (r.resumo ?? null)
    || (satisfacao.trim() ? Number(satisfacao.replace(",", ".")) : null) !== (r.satisfacao != null ? Number(r.satisfacao) : null);

  const gravar = async () => {
    const s = satisfacao.trim() ? Number(satisfacao.replace(",", ".")) : null;
    if (s != null && (!Number.isFinite(s) || s < 0 || s > 10)) { setErroSat("Entre 0 e 10."); throw new Error("validação"); }
    setErroSat(undefined);
    return guardar.mutateAsync({ edificio: edificioId, mes, resumo: resumo.trim() || null, satisfacao: s });
  };

  /** O relatório tem de existir (rascunho) para levar linhas escritas à mão. */
  const garantirRascunho = async (): Promise<string> => r.relatorio_id ?? (await guardar.mutateAsync({ edificio: edificioId, mes }));

  return (
    <div className="space-y-6">
      <div className="bmg-nao-imprimir flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-4 shadow-sm">
        <Selo tom={tomEstado(r.estado)}>{ROTULO_ESTADO_RELATORIO[r.estado] ?? r.estado}</Selo>
        <span className="text-sm">Versão {r.versao}</span>
        {r.enviado_em ? <span className="text-sm text-muted-foreground">· enviado a {fDataHora(r.enviado_em)}{r.enviado_por_nome ? ` por ${r.enviado_por_nome}` : ""}</span> : null}
        <span className="text-sm text-muted-foreground">· {r.cliente_ve_versao ? `o cliente vê a versão ${r.cliente_ve_versao}` : "o cliente ainda não recebeu este mês"}</span>
        <span className="ms-auto flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => window.print()}><Printer className="h-4 w-4" aria-hidden="true" />Imprimir ou guardar em PDF</Button>
          {p.enviar ? (
            <Button type="button" size="sm" className="gap-1.5" disabled={enviar.isPending || alterado}
              title={alterado ? "Guarde o rascunho antes de enviar" : undefined}
              onClick={() => confirmar({
                titulo: `Enviar o relatório de ${nomeMes(mes)} ao cliente?`,
                texto: "O documento fica congelado tal como está e é isso que o cliente passa a ver no portal. Para o corrigir depois terá de o reabrir com motivo (nova versão).",
                acao: "Enviar ao cliente",
                aoConfirmar: () => enviar.mutate({ edificio: edificioId, mes }),
              })}>
              <Send className="h-4 w-4" aria-hidden="true" />{enviar.isPending ? "A enviar…" : "Enviar ao cliente"}
            </Button>
          ) : null}
          {p.reabrir ? (
            <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => setReabrir(true)}><RotateCcw className="h-4 w-4" aria-hidden="true" />Reabrir para corrigir</Button>
          ) : null}
        </span>
        {r.reaberto_motivo && r.estado === "rascunho" ? <p className="w-full text-sm text-muted-foreground">Reaberto: {r.reaberto_motivo}</p> : null}
      </div>

      {p.editar ? (
        <div className="bmg-nao-imprimir grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Seccao titulo="O que o gestor escreve" texto="Junta-se ao resumo calculado ao vivo">
            <form className="grid gap-3" noValidate onSubmit={(e) => { e.preventDefault(); gravar().catch(() => undefined); }}>
              <Campo rotulo="Resumo do gestor" largo>{(a) => <Textarea {...a} rows={4} maxLength={4000} value={resumo} onChange={(e) => setResumo(e.target.value)} />}</Campo>
              <Campo rotulo="Satisfação trimestral (0 a 10)" erro={erroSat} ajuda="Deixe vazio fora do trimestre.">
                {(a) => <Input {...a} inputMode="decimal" className="max-w-[140px]" value={satisfacao} onChange={(e) => setSatisfacao(e.target.value)} />}
              </Campo>
              <div><Button type="submit" size="sm" disabled={guardar.isPending || !alterado}>{guardar.isPending ? "A guardar…" : r.relatorio_id ? "Guardar rascunho" : "Criar rascunho"}</Button></div>
            </form>
          </Seccao>
          <Seccao titulo="Linhas escritas à mão" texto="Destaques, riscos, decisões e próximo mês"
            acoes={<Button type="button" size="sm" className="gap-1.5" onClick={() => setItem({ tipo: "destaque" })}><Plus className="h-4 w-4" aria-hidden="true" />Nova linha</Button>}>
            {r.itens?.length ? (
              <ul className="divide-y rounded-xl border">
                {r.itens.map((x) => (
                  <li key={x.id} className="flex items-start gap-2 px-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{ROTULO_TIPO_ITEM[x.tipo]}</span>
                      <b className="block font-semibold">{x.texto}</b>
                      {x.detalhe ? <span className="text-sm text-muted-foreground">{x.detalhe}</span> : null}
                    </span>
                    <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Alterar ${x.texto}`} onClick={() => setItem(x)}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
                    <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Apagar ${x.texto}`}
                      onClick={() => confirmar({ titulo: `Apagar «${x.texto}»?`, texto: "A linha sai do rascunho.", acao: "Apagar", aoConfirmar: () => apagarItem.mutate(x.id) })}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">Sem linhas escritas à mão.</p>}
          </Seccao>
        </div>
      ) : null}

      {r.envios?.length ? (
        <Seccao className="bmg-nao-imprimir" titulo="Versões enviadas" texto="Cada envio fica guardado tal como o cliente o viu">
          <Tabela>
            <Table>
              <TableHeader><TableRow><TableHead>Versão</TableHead><TableHead>Enviada</TableHead><TableHead>Por</TableHead><TableHead>Retificação</TableHead><TableHead>Estado</TableHead></TableRow></TableHeader>
              <TableBody>
                {r.envios.map((v) => (
                  <TableRow key={v.versao}>
                    <TableCell className="font-semibold"><History className="me-1 inline h-4 w-4 text-muted-foreground" aria-hidden="true" />v{v.versao}</TableCell>
                    <TableCell>{fDataHora(v.enviado_em)}</TableCell>
                    <TableCell>{v.enviado_por_nome ?? "—"}</TableCell>
                    <TableCell>{v.motivo_retificacao ?? "—"}</TableCell>
                    <TableCell>{v.substituido_em ? <Selo tom="neutral">Substituída a {fDataHora(v.substituido_em)}</Selo> : <Selo tom="ok">A que o cliente vê</Selo>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Tabela>
        </Seccao>
      ) : null}

      {r.documento ? (
        <DocumentoRelatorio doc={r.documento} rascunho={r.ao_vivo} versao={r.ao_vivo ? null : r.versao} enviadoEm={r.enviado_em}
          retificacao={r.ao_vivo ? null : r.documento.retificacao ?? null} />
      ) : <Vazio titulo="Sem documento para este mês." />}

      {item ? <FormItem inicial={item} aoFechar={() => setItem(null)} garantirRascunho={garantirRascunho} /> : null}
      {reabrir && r.relatorio_id ? <DialogoReabrir id={r.relatorio_id} mes={mes} aoFechar={() => setReabrir(false)} /> : null}
      {dialogo}
    </div>
  );
}

function FormItem({ inicial, aoFechar, garantirRascunho }: { inicial: Partial<ItemRelatorio>; aoFechar: () => void; garantirRascunho: () => Promise<string> }) {
  const guardar = useGuardarItemRelatorio();
  const [tipo, setTipo] = useState<TipoItemRelatorio>(inicial.tipo ?? "destaque");
  const [texto, setTexto] = useState(inicial.texto ?? "");
  const [detalhe, setDetalhe] = useState(inicial.detalhe ?? "");
  const [erro, setErro] = useState<string | undefined>();
  return (
    <DialogoAcao titulo={inicial.id ? "Alterar linha" : "Nova linha do relatório"} acao={inicial.id ? "Guardar" : "Acrescentar"} ocupado={guardar.isPending} aoFechar={aoFechar}
      aoConfirmar={async () => {
        if (!texto.trim()) { setErro("Escreva o texto."); throw new Error("validação"); }
        setErro(undefined);
        const relatorio = await garantirRascunho();
        return guardar.mutateAsync({ relatorio, id: inicial.id, tipo, texto: texto.trim(), detalhe: detalhe.trim() || null });
      }}>
      <Campo rotulo="Tipo">{(a) => <NativeSelect {...a} value={tipo} onValueChange={(v) => setTipo(v as TipoItemRelatorio)} options={TIPOS.map((t) => ({ value: t, label: ROTULO_TIPO_ITEM[t] }))} />}</Campo>
      <Campo rotulo="Texto" erro={erro} largo>{(a) => <Input {...a} maxLength={300} value={texto} onChange={(e) => setTexto(e.target.value)} />}</Campo>
      <Campo rotulo="Detalhe (opcional)" largo>{(a) => <Textarea {...a} rows={2} maxLength={600} value={detalhe} onChange={(e) => setDetalhe(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

function DialogoReabrir({ id, mes, aoFechar }: { id: string; mes: string; aoFechar: () => void }) {
  const reabrir = useReabrirRelatorio();
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | undefined>();
  return (
    <DialogoAcao titulo={`Reabrir o relatório de ${nomeMes(mes)}`} acao="Reabrir com este motivo" destrutiva ocupado={reabrir.isPending} aoFechar={aoFechar}
      descricao={<p>Volta a rascunho na versão seguinte. O cliente continua a ver a versão enviada até sair a retificação. O motivo aparece ao cliente na nova versão.</p>}
      aoConfirmar={() => {
        if (!motivo.trim()) { setErro("O motivo é obrigatório."); throw new Error("validação"); }
        setErro(undefined);
        return reabrir.mutateAsync({ id, motivo: motivo.trim() });
      }}>
      <Campo rotulo="Motivo da correção" erro={erro} largo>{(a) => <Textarea {...a} rows={3} maxLength={1000} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}
