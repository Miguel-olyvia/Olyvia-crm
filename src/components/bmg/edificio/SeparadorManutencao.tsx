// BMG-Services (fase 1): o separador Manutenção da ficha: equipamentos (revisões) e inspeções obrigatórias. Cada registo é de uma
// empresa (BM24, BMClean…): só essa o altera (pode_editar); os outros ficam «só leitura». O custo por visita só aparece com
// bmg.custos.ver (o servidor já o devolve a null sem a permissão). Por cima da tabela, a grelha de saúde dos equipamentos (grelhaSaude
// do protótipo: barra até à revisão e estado) e, nas inspeções, o estado legal pela validade: Em dia, A marcar (≤ 45 dias), Fora de prazo.
// 21/12: as ocorrências por resolver da manutenção (OcorrenciasArea) entre os equipamentos e as inspeções, o distintivo «N aberta(s)
// · prioridade» em cada cartão e a ficha do equipamento (folha lateral) ao clicar no cartão ou na linha: dados, revisões, ocorrências
// abertas e anteriores, inspeções, técnico e custo/visita. Os ícones de alterar/apagar da linha mantêm a sua ação.
import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent } from "react";
import { CalendarClock, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Sheet } from "@/components/ui/sheet";
import { DocInfoGrid, DocSection, DocumentSheetContent } from "@/components/inventory/DocumentSheet";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/frota/campos";
import { CampoDuracao } from "../CampoDuracao";
import { erroDuracao } from "../duracao";
import { espacosOrdenados } from "@/hooks/bmg/useEspacos";
import { usePessoasResumo } from "@/hooks/bmg/useOcorrencias";
import {
  diasAte, relativoDias, useApagarEquipamento, useApagarInspecao, useGuardarEquipamento, useGuardarInspecao,
} from "@/hooks/bmg/useEquipamentos";
import {
  ROTULO_ESTADO_EQUIPAMENTO, ROTULO_TIPO_EQUIPAMENTO, TIPOS_INSPECAO, type Equipamento, type EstadoEquipamento, type FichaEdificio, type Inspecao,
  type OcorrenciaResumo, type TipoEquipamento,
} from "@/hooks/bmg/tipos";
import { ChipEmpresa, Seccao, Selo, SeloPrioridade, SeloSla, SeloSoLeitura, Tabela, Vazio, fData, fDataHora, fEur } from "../pecas";
import { SeloEstadoOc } from "../ocorrencias/EstadoEmLinha";
import { DistintivoOcorrencias, SeccaoOcorrenciasArea, ocorrenciasDoEquipamento, ocorrenciasManutencao } from "./OcorrenciasArea";
import { useConfirmar } from "./Confirmar";
import { useItemDestacado } from "./useItemDestacado";
import { PainelRegisto, UltimoRegistoBotao, type AlvoPainelRegisto } from "../validacao/PainelRegisto";
import { ROTULO_ESTADO_LEGAL, estadoLegalInspecao, revisaoEmAtraso, saudeEquipamento, type EstadoLegal } from "./regrasFicha";
import "./ficha.css";

const TOM_LEGAL: Record<EstadoLegal, "ok" | "warn" | "bad"> = { em_dia: "ok", a_marcar: "warn", fora_prazo: "bad" };

/** A grelha de saúde: um cartão por equipamento com a barra até à próxima revisão e o estado (abre a ficha do equipamento). */
/** `aoVerRegisto`: o último registo feito (18/12) por baixo do cartão, que abre o painel do registo e do histórico. */
/** `ocorrencias` + `aoVerOcorrencias` (21/12): o distintivo das ocorrências por resolver do equipamento, por baixo do cartão. */
export function GrelhaSaude({ equipamentos, aoAbrir, aoVerRegisto, ocorrencias, aoVerOcorrencias }: {
  equipamentos: readonly Equipamento[];
  aoAbrir?: (q: Equipamento) => void;
  aoVerRegisto?: (q: Equipamento) => void;
  ocorrencias?: readonly OcorrenciaResumo[];
  aoVerOcorrencias?: (q: Equipamento, abertas: OcorrenciaResumo[]) => void;
}) {
  if (!equipamentos.length) return null;
  const lista = [...equipamentos].sort((a, b) => String(a.proxima_revisao ?? "9999").localeCompare(String(b.proxima_revisao ?? "9999")));
  return (
    <ul className="bmg-saude" aria-label="Saúde dos equipamentos">
      {lista.map((q, i) => {
        const sd = saudeEquipamento(q);
        const atraso = revisaoEmAtraso(q);
        const corpo = (
          <>
            <span className="bmg-se-top"><span className="bmg-se-dot" aria-hidden="true" />{q.tipo ? ROTULO_TIPO_EQUIPAMENTO[q.tipo] : "Equipamento"}</span>
            <strong>{q.nome}</strong>
            <span className="sub">{q.espaco_nome ?? "Sem espaço"}</span>
            <span className="bmg-se-barra" aria-hidden="true"><i style={{ width: `${sd.pct.toFixed(0)}%` }} /></span>
            <span className="bmg-se-rod">
              {q.estado ? <Selo tom={TOM_EQ[q.estado]}>{ROTULO_ESTADO_EQUIPAMENTO[q.estado]}</Selo> : <span />}
              <span className={atraso ? "bmg-txt-alerta" : "text-muted-foreground"}>Revisão {sd.dias === null ? "sem data" : relativoDias(sd.dias)}</span>
            </span>
          </>
        );
        const abertas = ocorrencias && aoVerOcorrencias ? ocorrenciasDoEquipamento(ocorrencias, q.id).abertas : [];
        return (
          <li key={q.id} className="bmg-cascata" style={{ "--i": i } as CSSProperties}>
            {aoAbrir ? (
              <button type="button" className={`bmg-se se-${sd.tom} w-full text-left`} onClick={() => aoAbrir(q)} aria-label={`Ver a ficha de ${q.nome}`}>{corpo}</button>
            ) : <div className={`bmg-se se-${sd.tom}`}>{corpo}</div>}
            {aoVerOcorrencias ? <DistintivoOcorrencias abertas={abertas} nome={q.nome} aoAbrir={() => aoVerOcorrencias(q, abertas)} /> : null}
            {aoVerRegisto && q.ultimo_registo ? <UltimoRegistoBotao u={q.ultimo_registo} aoAbrir={() => aoVerRegisto(q)} className="ml-1" /> : null}
          </li>
        );
      })}
    </ul>
  );
}

const TOM_EQ: Record<EstadoEquipamento, "ok" | "info" | "bad" | "neutral"> = { operacional: "ok", revisao_agendada: "info", avariado: "bad", fora_servico: "neutral" };

/** A data de revisão/validade com o aviso: passada (vermelho), nos próximos 30 dias (âmbar). Com texto, nunca só cor. */
function Prazo({ data }: { data: string | null }) {
  const d = diasAte(data);
  if (d === null) return <>—</>;
  const tom = d < 0 ? "text-red-700 dark:text-red-400" : d <= 30 ? "text-amber-700 dark:text-warning" : "text-muted-foreground";
  return <span>{fData(data)}<span className={`block text-xs ${tom}`}>{d < 0 ? `em atraso (${relativoDias(d)})` : relativoDias(d)}</span></span>;
}

function opcoesEmpresas(ficha: FichaEdificio) {
  const nomes = new Map((ficha.empresas ?? []).map((e) => [e.org_id, e.nome_curto]));
  return (ficha.permissoes?.orgs_editar_manutencao ?? []).map((id) => ({ value: id, label: nomes.get(id) ?? "Empresa" }));
}

/** Cliques em botões/ligações dentro da linha não a abrem. */
const deControlo = (e: MouseEvent) => !!(e.target as HTMLElement).closest?.("a,button,select,input,label");

/** `aoAbrirOcorrencia` (21/12): abre o detalhe existente (?ocorrencia=); sem ele, o separador não mostra ocorrências. */
/** `item` (23/12): um equipamento, ou uma inspeção com equipamento, abre a ficha dele; uma inspeção sem equipamento fica destacada. */
export function SeparadorManutencao({ ficha, verCustos, aoAbrirOcorrencia, item, aoFecharItem }: {
  ficha: FichaEdificio; verCustos: boolean; aoAbrirOcorrencia?: (id: string) => void;
  item?: string | null;
  /** A ficha do equipamento fechou: tira o item do endereço. */
  aoFecharItem?: () => void;
}) {
  const pode = !!ficha.permissoes?.editar_manutencao && opcoesEmpresas(ficha).length > 0;
  const custos = verCustos && !!ficha.permissoes?.ver_custos;
  const [eq, setEq] = useState<Partial<Equipamento> | null>(null);
  const [insp, setInsp] = useState<Partial<Inspecao> | null>(null);
  const apagarEq = useApagarEquipamento();
  const apagarInsp = useApagarInspecao();
  const { confirmar, dialogo } = useConfirmar();
  const [registo, setRegisto] = useState<AlvoPainelRegisto | null>(null);
  const verEq = (q: Equipamento) => setRegisto({ tipo: "equipamento", ref: q.id, titulo: q.nome, subtitulo: [ficha.edificio.nome, q.espaco_nome].filter(Boolean).join(" · "), ultimo: q.ultimo_registo });
  const verInsp = (i: Inspecao) => setRegisto({ tipo: "inspecao", ref: i.id, titulo: i.tipo, subtitulo: [ficha.edificio.nome, i.equipamento_nome].filter(Boolean).join(" · "), ultimo: i.ultimo_registo });
  const equipamentos = ficha.equipamentos ?? [];
  const inspecoes = [...(ficha.inspecoes ?? [])].sort((a, b) => String(a.validade ?? "9999").localeCompare(String(b.validade ?? "9999")));
  const emAtraso = equipamentos.filter((q) => revisaoEmAtraso(q)).length;
  const [fichaEq, setFichaEq] = useState<string | null>(null);
  const eqAberto = fichaEq ? equipamentos.find((q) => q.id === fichaEq) ?? null : null;
  const inspItem = item ? inspecoes.find((i) => i.id === item) : undefined;
  const eqItem = item ? equipamentos.find((q) => q.id === (inspItem ? inspItem.equipamento_id : item))?.id ?? null : null;
  const itemAberto = useRef<string | null>(null);
  useEffect(() => {
    if (!item || !eqItem || itemAberto.current === item) return;
    itemAberto.current = item;
    setFichaEq(eqItem);
  }, [item, eqItem]);
  const destaque = useItemDestacado(eqItem ? null : item);
  const fecharEq = () => { setFichaEq(null); if (item) aoFecharItem?.(); };
  const abrirOc = aoAbrirOcorrencia ? (id: string) => { setFichaEq(null); aoAbrirOcorrencia(id); } : undefined;
  return (
    <div className="space-y-8">
      <Seccao titulo="Manutenção preventiva" texto={`${equipamentos.length} ${equipamentos.length === 1 ? "equipamento" : "equipamentos"} · ${emAtraso ? `${emAtraso} com revisão em atraso` : "revisões em dia"}`}
        acoes={pode ? <Button type="button" size="sm" className="gap-1.5" onClick={() => setEq({})}><Plus className="h-4 w-4" aria-hidden="true" />Novo equipamento</Button> : null}>
        <GrelhaSaude equipamentos={equipamentos} aoAbrir={(q) => setFichaEq(q.id)} aoVerRegisto={verEq}
          ocorrencias={abrirOc ? ficha.ocorrencias ?? [] : undefined}
          aoVerOcorrencias={abrirOc ? (q, ab) => (ab.length === 1 ? abrirOc(ab[0]!.id) : setFichaEq(q.id)) : undefined} />
        {!equipamentos.length ? <Vazio titulo="Sem equipamentos registados" icone={CalendarClock} /> : (
          <Tabela>
            <Table>
              <TableHeader><TableRow>
                <TableHead>Equipamento</TableHead><TableHead>Espaço</TableHead><TableHead>Empresa</TableHead><TableHead>Estado</TableHead>
                <TableHead>Última revisão</TableHead><TableHead>Próxima revisão</TableHead><TableHead>Técnico</TableHead>
                {custos ? <TableHead className="text-right">Custo/visita</TableHead> : null}<TableHead><span className="sr-only">Ações</span></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {equipamentos.map((q) => (
                  <TableRow key={q.id} data-testid="bmg-linha-equipamento" className="cursor-pointer" onClick={(e) => { if (!deControlo(e)) setFichaEq(q.id); }}>
                    <TableCell><button type="button" className="rounded text-left font-semibold underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#4462ff]"
                      onClick={() => setFichaEq(q.id)} aria-label={`Ver a ficha de ${q.nome}`}>{q.nome}</button><span className="block text-xs text-muted-foreground">{[q.tipo ? ROTULO_TIPO_EQUIPAMENTO[q.tipo] : null, q.marca].filter(Boolean).join(" · ") || "—"}</span></TableCell>
                    <TableCell>{q.espaco_nome ?? "Sem espaço"}</TableCell>
                    <TableCell><span className="flex flex-wrap items-center gap-1"><ChipEmpresa nome={q.empresa} />{!q.pode_editar ? <SeloSoLeitura empresa={q.empresa} /> : null}</span></TableCell>
                    <TableCell>{q.estado ? <Selo tom={TOM_EQ[q.estado]}>{ROTULO_ESTADO_EQUIPAMENTO[q.estado]}</Selo> : "—"}</TableCell>
                    <TableCell>{fData(q.ultima_revisao)}<UltimoRegistoBotao u={q.ultimo_registo} aoAbrir={() => verEq(q)} className="block" /></TableCell>
                    <TableCell><Prazo data={q.proxima_revisao} /></TableCell>
                    <TableCell>{q.tecnico_nome ?? "—"}{q.subcontratado ? <span className="block text-xs text-muted-foreground">subcontratado</span> : null}</TableCell>
                    {custos ? <TableCell className="text-right tabular-nums">{fEur(q.custo_visita)}{q.visitas_ano ? <span className="block text-xs text-muted-foreground">{q.visitas_ano} visitas/ano</span> : null}</TableCell> : null}
                    <TableCell className="whitespace-nowrap text-right">
                      {q.pode_editar ? (
                        <>
                          <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Alterar ${q.nome}`} onClick={() => setEq(q)}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
                          <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Apagar ${q.nome}`}
                            onClick={() => confirmar({ titulo: `Apagar «${q.nome}»?`, texto: "As ocorrências e as inspeções que o referem ficam sem equipamento.", acao: "Apagar", aoConfirmar: () => apagarEq.mutate(q.id) })}>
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
      {abrirOc ? (
        <SeccaoOcorrenciasArea titulo="Ocorrências de manutenção" itens={ocorrenciasManutencao(ficha)} aoAbrir={abrirOc}
          vazio="Sem ocorrências abertas de manutenção." testId="bmg-oc-manutencao" />
      ) : null}
      <Seccao titulo="Inspeções obrigatórias" texto="Elevadores, extintores, gás, eletricidade e AVAC, com a data-limite legal."
        acoes={pode ? <Button type="button" size="sm" className="gap-1.5" onClick={() => setInsp({})}><Plus className="h-4 w-4" aria-hidden="true" />Nova inspeção</Button> : null}>
        {!inspecoes.length ? <Vazio titulo="Sem inspeções registadas" icone={CalendarClock} /> : (
          <Tabela>
            <Table>
              <TableHeader><TableRow>
                <TableHead>Inspeção</TableHead><TableHead>Equipamento</TableHead><TableHead>Empresa</TableHead><TableHead>Entidade</TableHead>
                <TableHead>Última</TableHead><TableHead>Válida até</TableHead><TableHead>Estado</TableHead><TableHead><span className="sr-only">Ações</span></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {inspecoes.map((i) => (
                  <TableRow key={i.id} {...destaque.linha(i.id)} className={destaque.classe(i.id)} data-testid="bmg-linha-inspecao">
                    <TableCell><b className="font-semibold">{i.tipo}</b>{i.tecnico_nome ? <span className="block text-xs text-muted-foreground">{i.tecnico_nome}</span> : null}</TableCell>
                    <TableCell>{i.equipamento_nome ?? "—"}</TableCell>
                    <TableCell><span className="flex flex-wrap items-center gap-1"><ChipEmpresa nome={i.empresa} />{!i.pode_editar ? <SeloSoLeitura empresa={i.empresa} /> : null}</span></TableCell>
                    <TableCell>{i.entidade_inspetora ?? "—"}</TableCell>
                    <TableCell>{fData(i.ultima)}<UltimoRegistoBotao u={i.ultimo_registo} aoAbrir={() => verInsp(i)} className="block" /></TableCell>
                    <TableCell><Prazo data={i.validade} /></TableCell>
                    <TableCell>{(() => { const e = estadoLegalInspecao(i); return e ? <Selo tom={TOM_LEGAL[e]}>{ROTULO_ESTADO_LEGAL[e]}</Selo> : "—"; })()}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {i.pode_editar ? (
                        <>
                          <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Alterar ${i.tipo}`} onClick={() => setInsp(i)}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
                          <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Apagar ${i.tipo}`}
                            onClick={() => confirmar({ titulo: `Apagar a inspeção «${i.tipo}»?`, texto: "O registo desaparece da ficha do edifício.", acao: "Apagar", aoConfirmar: () => apagarInsp.mutate(i.id) })}>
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
      {eqAberto ? (
        <FichaEquipamento ficha={ficha} q={eqAberto} custos={custos} aoFechar={fecharEq}
          aoAlterar={eqAberto.pode_editar ? () => setEq(eqAberto) : undefined}
          aoVerRegisto={() => verEq(eqAberto)} aoAbrirOcorrencia={abrirOc} />
      ) : null}
      {eq ? <FormEquipamento ficha={ficha} inicial={eq} custos={custos} aoFechar={() => setEq(null)} /> : null}
      {insp ? <FormInspecao ficha={ficha} inicial={insp} aoFechar={() => setInsp(null)} /> : null}
      {registo ? <PainelRegisto alvo={registo} aoFechar={() => setRegisto(null)} /> : null}
      {dialogo}
    </div>
  );
}

/** Uma linha de ocorrência na ficha do equipamento (abre o detalhe existente). */
function LinhaOcEquipamento({ o, aoAbrir }: { o: OcorrenciaResumo; aoAbrir?: (id: string) => void }) {
  const conteudo = (
    <>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-1.5">
          {o.numero ? <span className="font-mono text-xs text-muted-foreground">{o.numero}</span> : null}
          <strong className="font-semibold">{o.titulo}</strong>
        </span>
        <span className="text-xs text-muted-foreground">
          {o.responsavel_nome ?? "Por atribuir"} · {o.estado === "resolvida" ? `resolvida ${fDataHora(o.resolvida_em ?? o.criada_em)}` : `registada ${fDataHora(o.criada_em)}`}
          {o.fora_contrato ? ` · fora de contrato${o.orcamento_extra ? ` (${fEur(o.orcamento_extra)})` : ""}` : ""}
        </span>
      </span>
      <span className="flex flex-wrap items-center justify-end gap-1.5">
        <SeloPrioridade p={o.prioridade} /><SeloEstadoOc e={o.estado} />{o.estado !== "resolvida" ? <SeloSla o={o} /> : null}
      </span>
    </>
  );
  const cls = "grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border bg-card px-3 py-2.5 text-left text-sm";
  return (
    <li>
      {aoAbrir ? (
        <button type="button" className={`${cls} transition-colors hover:bg-muted/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#4462ff]`}
          onClick={() => aoAbrir(o.id)} aria-label={`Abrir ocorrência ${o.numero ? `${o.numero} ` : ""}${o.titulo}`}>{conteudo}</button>
      ) : <div className={cls}>{conteudo}</div>}
    </li>
  );
}

/**
 * A ficha do equipamento (21/12), numa folha lateral como o detalhe da ocorrência: dados, revisões (última/próxima e o último
 * registo, que abre o histórico das revisões feitas), ocorrências por resolver e anteriores do equipamento, inspeções ligadas
 * (bmg_inspecoes.equipamento_id), técnico e custo/visita (só com custos). «Alterar» só a quem já o podia alterar na tabela.
 */
export function FichaEquipamento({ ficha, q, custos, aoFechar, aoAlterar, aoVerRegisto, aoAbrirOcorrencia }: {
  ficha: FichaEdificio;
  q: Equipamento;
  custos: boolean;
  aoFechar: () => void;
  aoAlterar?: () => void;
  aoVerRegisto: () => void;
  /** Sem ele (sem acesso às ocorrências), a secção das ocorrências não aparece. */
  aoAbrirOcorrencia?: (id: string) => void;
}) {
  const { abertas, anteriores } = ocorrenciasDoEquipamento(ficha.ocorrencias, q.id);
  const inspecoes = (ficha.inspecoes ?? []).filter((i) => i.equipamento_id === q.id)
    .sort((a, b) => String(a.validade ?? "9999").localeCompare(String(b.validade ?? "9999")));
  const parcial = (ficha.ocorrencias_total ?? 0) > (ficha.ocorrencias?.length ?? 0);
  return (
    <Sheet open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DocumentSheetContent
        className="max-w-[760px] sm:max-w-[760px]"
        data-testid="bmg-ficha-equipamento"
        crumbs={<>Manutenção › {ficha.edificio.nome}</>}
        title={q.nome}
        badges={<>
          {q.estado ? <Selo tom={TOM_EQ[q.estado]}>{ROTULO_ESTADO_EQUIPAMENTO[q.estado]}</Selo> : null}
          {revisaoEmAtraso(q) ? <Selo tom="bad">Revisão em atraso</Selo> : null}
          <ChipEmpresa nome={q.empresa} />
          {!q.pode_editar ? <SeloSoLeitura empresa={q.empresa} /> : null}
        </>}
        onClose={aoFechar}
        footer={aoAlterar ? { left: <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={aoAlterar}><Pencil className="h-4 w-4" aria-hidden="true" />Alterar</Button> } : null}
      >
        <DocInfoGrid className="my-0" items={[
          { label: "Tipo", value: q.tipo ? ROTULO_TIPO_EQUIPAMENTO[q.tipo] : "—" },
          { label: "Marca / modelo", value: q.marca || "—" },
          { label: "Espaço", value: q.espaco_nome ?? "Sem espaço" },
          { label: "Técnico", value: <>{q.tecnico_nome ?? "—"}{q.subcontratado ? <span className="block text-xs text-muted-foreground">subcontratado</span> : null}</> },
          { label: "Visitas por ano", value: q.visitas_ano ?? "—" },
          custos ? { label: "Custo/visita", value: fEur(q.custo_visita) } : null,
          q.notas ? { label: "Notas", value: <span className="whitespace-pre-line">{q.notas}</span>, wide: true } : null,
        ]} />

        <DocSection title="Revisões">
          <DocInfoGrid className="my-0" items={[
            { label: "Última revisão", value: fData(q.ultima_revisao) },
            { label: "Próxima revisão", value: <Prazo data={q.proxima_revisao} /> },
          ]} />
          {q.ultimo_registo ? <UltimoRegistoBotao u={q.ultimo_registo} aoAbrir={aoVerRegisto} /> : <p className="text-sm text-muted-foreground">Ainda não há revisões registadas pelos técnicos.</p>}
        </DocSection>

        {aoAbrirOcorrencia ? (
          <DocSection title={`Ocorrências por resolver (${abertas.length})`}>
            {abertas.length ? <ul className="grid gap-1.5" aria-label="Ocorrências por resolver do equipamento" data-testid="bmg-eq-oc-abertas">{abertas.map((o) => <LinhaOcEquipamento key={o.id} o={o} aoAbrir={aoAbrirOcorrencia} />)}</ul>
              : <p className="text-sm text-muted-foreground">Sem ocorrências abertas neste equipamento.</p>}
          </DocSection>
        ) : null}
        {aoAbrirOcorrencia ? (
          <DocSection title={`Ocorrências anteriores (${anteriores.length})`}>
            {anteriores.length ? <ul className="grid gap-1.5" aria-label="Ocorrências anteriores do equipamento" data-testid="bmg-eq-oc-anteriores">{anteriores.map((o) => <LinhaOcEquipamento key={o.id} o={o} aoAbrir={aoAbrirOcorrencia} />)}</ul>
              : <p className="text-sm text-muted-foreground">Sem ocorrências resolvidas neste equipamento.</p>}
            {parcial ? <p className="text-xs text-muted-foreground">Contadas nas {ficha.ocorrencias.length} ocorrências mais recentes do edifício (de {ficha.ocorrencias_total}).</p> : null}
          </DocSection>
        ) : null}

        <DocSection title={`Inspeções (${inspecoes.length})`}>
          {inspecoes.length ? (
            <ul className="grid gap-1.5" aria-label="Inspeções do equipamento" data-testid="bmg-eq-inspecoes">
              {inspecoes.map((i) => {
                const e = estadoLegalInspecao(i);
                return (
                  <li key={i.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border bg-card px-3 py-2.5 text-sm">
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <strong className="font-semibold">{i.tipo}</strong>
                      <span className="text-xs text-muted-foreground">{[i.entidade_inspetora, i.ultima ? `última ${fData(i.ultima)}` : null, i.tecnico_nome].filter(Boolean).join(" · ") || "—"}</span>
                    </span>
                    <span className="flex flex-col items-end gap-1 text-right">
                      {e ? <Selo tom={TOM_LEGAL[e]}>{ROTULO_ESTADO_LEGAL[e]}</Selo> : null}
                      <span className="text-xs"><span className="text-muted-foreground">Válida até </span><Prazo data={i.validade} /></span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Sem inspeções ligadas a este equipamento.</p>}
        </DocSection>
      </DocumentSheetContent>
    </Sheet>
  );
}

const DATA = /^\d{4}-\d{2}-\d{2}$/;

export function FormEquipamento({ ficha, inicial, custos, aoFechar }: { ficha: FichaEdificio; inicial: Partial<Equipamento>; custos: boolean; aoFechar: () => void }) {
  const empresas = opcoesEmpresas(ficha);
  const [f, setF] = useState({
    organization_id: inicial.organization_id ?? (empresas.length === 1 ? empresas[0]!.value : ""),
    nome: inicial.nome ?? "", tipo: (inicial.tipo ?? "outro") as TipoEquipamento, marca: inicial.marca ?? "", espaco_id: inicial.espaco_id ?? "",
    estado: (inicial.estado ?? "operacional") as EstadoEquipamento, ultima_revisao: inicial.ultima_revisao ?? "", proxima_revisao: inicial.proxima_revisao ?? "",
    tecnico_pessoa_id: inicial.tecnico_pessoa_id ?? "", visitas_ano: inicial.visitas_ano != null ? String(inicial.visitas_ano) : "",
    subcontratado: !!inicial.subcontratado, custo_visita: inicial.custo_visita != null ? String(inicial.custo_visita) : "", notas: inicial.notas ?? "",
    hora: inicial.hora_prevista ?? "",
  });
  const [duracao, setDuracao] = useState<number | null>(inicial.duracao_min ?? null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const { pessoas } = usePessoasResumo(f.organization_id || null);
  const guardar = useGuardarEquipamento();
  const m = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (!inicial.id && !f.organization_id) e.organization_id = "Escolha a empresa.";
    if (!f.nome.trim()) e.nome = "O nome é obrigatório.";
    if (f.ultima_revisao && !DATA.test(f.ultima_revisao)) e.ultima_revisao = "Data inválida.";
    if (f.proxima_revisao && !DATA.test(f.proxima_revisao)) e.proxima_revisao = "Data inválida.";
    const custo = f.custo_visita.trim() ? Number(f.custo_visita.replace(",", ".")) : null;
    if (custo !== null && (!Number.isFinite(custo) || custo < 0)) e.custo_visita = "Um valor igual ou maior que zero.";
    const dur = erroDuracao(duracao, !inicial.id);
    if (dur) e.duracao = dur;
    setErros(e);
    if (Object.keys(e).length) return;
    try {
      await guardar.mutateAsync({
        ...(inicial.id ? { id: inicial.id } : { edificio_id: ficha.edificio.id, organization_id: f.organization_id }),
        nome: f.nome.trim(), tipo: f.tipo, marca: f.marca.trim() || null, espaco_id: f.espaco_id || null, estado: f.estado,
        ultima_revisao: f.ultima_revisao || null, proxima_revisao: f.proxima_revisao || null, tecnico_pessoa_id: f.tecnico_pessoa_id || null,
        visitas_ano: f.visitas_ano.trim() ? Number(f.visitas_ano) : null, subcontratado: f.subcontratado, notas: f.notas.trim() || null,
        duracao_min: duracao, hora_prevista: duracao ? f.hora || null : null,
        ...(custos ? { custo_visita: custo } : {}),
      });
      aoFechar();
    } catch { /* toast */ }
  };
  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submeter} noValidate>
          <DialogHeader><DialogTitle>{inicial.id ? "Alterar equipamento" : "Novo equipamento"}</DialogTitle><DialogDescription>{ficha.edificio.nome}</DialogDescription></DialogHeader>
          <div className="my-4 grid gap-4 sm:grid-cols-2">
            {!inicial.id ? <Campo rotulo="Empresa" erro={erros.organization_id}>{(p) => <NativeSelect {...p} value={f.organization_id} onValueChange={(v) => { m("organization_id", v); m("tecnico_pessoa_id", ""); }} placeholder="Escolha a empresa" options={empresas} />}</Campo> : null}
            <Campo rotulo="Nome" erro={erros.nome}>{(p) => <Input {...p} value={f.nome} onChange={(e) => m("nome", e.target.value)} />}</Campo>
            <Campo rotulo="Tipo">{(p) => <NativeSelect {...p} value={f.tipo} onValueChange={(v) => m("tipo", v as TipoEquipamento)} options={(Object.entries(ROTULO_TIPO_EQUIPAMENTO) as [TipoEquipamento, string][]).map(([value, label]) => ({ value, label }))} />}</Campo>
            <Campo rotulo="Marca / modelo">{(p) => <Input {...p} value={f.marca} onChange={(e) => m("marca", e.target.value)} />}</Campo>
            <Campo rotulo="Espaço">{(p) => <NativeSelect {...p} value={f.espaco_id} onValueChange={(v) => m("espaco_id", v)} placeholder="Sem espaço" options={[{ value: "", label: "Sem espaço" }, ...espacosOrdenados(ficha.espacos ?? []).map((s) => ({ value: s.id, label: s.nome }))]} />}</Campo>
            <Campo rotulo="Estado">{(p) => <NativeSelect {...p} value={f.estado} onValueChange={(v) => m("estado", v as EstadoEquipamento)} options={(Object.entries(ROTULO_ESTADO_EQUIPAMENTO) as [EstadoEquipamento, string][]).map(([value, label]) => ({ value, label }))} />}</Campo>
            <Campo rotulo="Última revisão" erro={erros.ultima_revisao}>{(p) => <Input {...p} type="date" value={f.ultima_revisao} onChange={(e) => m("ultima_revisao", e.target.value)} />}</Campo>
            <Campo rotulo="Próxima revisão" erro={erros.proxima_revisao}>{(p) => <Input {...p} type="date" value={f.proxima_revisao} onChange={(e) => m("proxima_revisao", e.target.value)} />}</Campo>
            <Campo rotulo="Técnico" ajuda="Pessoas ativas do RH da empresa.">{(p) => <NativeSelect {...p} value={f.tecnico_pessoa_id} disabled={!f.organization_id} onValueChange={(v) => m("tecnico_pessoa_id", v)} placeholder="Nenhum" options={[{ value: "", label: "Nenhum" }, ...pessoas.map((x) => ({ value: x.id, label: x.nome }))]} />}</Campo>
            <Campo rotulo="Visitas por ano">{(p) => <Input {...p} type="number" min={0} value={f.visitas_ano} onChange={(e) => m("visitas_ano", e.target.value)} />}</Campo>
            {custos ? <Campo rotulo="Custo por visita (€)" erro={erros.custo_visita}>{(p) => <Input {...p} inputMode="decimal" value={f.custo_visita} onChange={(e) => m("custo_visita", e.target.value)} />}</Campo> : null}
            <div className="flex items-center gap-2 self-end pb-2">
              <Checkbox id="eq-subcontratado" checked={f.subcontratado} onCheckedChange={(v) => m("subcontratado", v === true)} />
              <label htmlFor="eq-subcontratado" className="text-sm">Subcontratado</label>
            </div>
            <CampoDuracao valor={duracao} aoMudar={setDuracao} obrigatorio={!inicial.id} erro={erros.duracao} rotulo="Duração de cada revisão" className="sm:col-span-2" />
            <Campo rotulo="Hora marcada (opcional)" ajuda={duracao ? "Sem hora, fica em «Durante o dia» na agenda." : "Para marcar a hora, diga primeiro quanto demora."}>
              {(p) => <Input {...p} type="time" step={900} disabled={!duracao} value={duracao ? f.hora : ""} onChange={(e) => m("hora", e.target.value)} />}
            </Campo>
            <Campo rotulo="Notas" largo>{(p) => <Textarea {...p} rows={2} value={f.notas} onChange={(e) => m("notas", e.target.value)} />}</Campo>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar}>Cancelar</Button>
            <Button type="submit" disabled={guardar.isPending}>{guardar.isPending ? "A gravar…" : "Guardar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FormInspecao({ ficha, inicial, aoFechar }: { ficha: FichaEdificio; inicial: Partial<Inspecao>; aoFechar: () => void }) {
  const empresas = opcoesEmpresas(ficha);
  const [f, setF] = useState({
    organization_id: inicial.organization_id ?? (empresas.length === 1 ? empresas[0]!.value : ""),
    tipo: inicial.tipo ?? TIPOS_INSPECAO[0]!, equipamento_id: inicial.equipamento_id ?? "", entidade_inspetora: inicial.entidade_inspetora ?? "",
    ultima: inicial.ultima ?? "", validade: inicial.validade ?? "", tecnico_pessoa_id: inicial.tecnico_pessoa_id ?? "", notas: inicial.notas ?? "",
    hora: inicial.hora_prevista ?? "",
  });
  const [duracao, setDuracao] = useState<number | null>(inicial.duracao_min ?? null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const { pessoas } = usePessoasResumo(f.organization_id || null);
  const guardar = useGuardarInspecao();
  const m = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const tipos = TIPOS_INSPECAO.includes(f.tipo) ? TIPOS_INSPECAO : [f.tipo, ...TIPOS_INSPECAO];
  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (!inicial.id && !f.organization_id) e.organization_id = "Escolha a empresa.";
    if (f.ultima && !DATA.test(f.ultima)) e.ultima = "Data inválida.";
    if (f.validade && !DATA.test(f.validade)) e.validade = "Data inválida.";
    const dur = erroDuracao(duracao, !inicial.id);
    if (dur) e.duracao = dur;
    setErros(e);
    if (Object.keys(e).length) return;
    try {
      await guardar.mutateAsync({
        ...(inicial.id ? { id: inicial.id } : { edificio_id: ficha.edificio.id, organization_id: f.organization_id }),
        tipo: f.tipo, equipamento_id: f.equipamento_id || null, entidade_inspetora: f.entidade_inspetora.trim() || null,
        ultima: f.ultima || null, validade: f.validade || null, tecnico_pessoa_id: f.tecnico_pessoa_id || null, notas: f.notas.trim() || null,
        duracao_min: duracao, hora_prevista: duracao ? f.hora || null : null,
      });
      aoFechar();
    } catch { /* toast */ }
  };
  const equipamentos = (ficha.equipamentos ?? []).filter((q) => !f.organization_id || q.organization_id === f.organization_id);
  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submeter} noValidate>
          <DialogHeader><DialogTitle>{inicial.id ? "Alterar inspeção" : "Nova inspeção"}</DialogTitle><DialogDescription>{ficha.edificio.nome}</DialogDescription></DialogHeader>
          <div className="my-4 grid gap-4 sm:grid-cols-2">
            {!inicial.id ? <Campo rotulo="Empresa" erro={erros.organization_id}>{(p) => <NativeSelect {...p} value={f.organization_id} onValueChange={(v) => { m("organization_id", v); m("tecnico_pessoa_id", ""); m("equipamento_id", ""); }} placeholder="Escolha a empresa" options={empresas} />}</Campo> : null}
            <Campo rotulo="Tipo">{(p) => <NativeSelect {...p} value={f.tipo} onValueChange={(v) => m("tipo", v)} options={tipos.map((t) => ({ value: t, label: t }))} />}</Campo>
            <Campo rotulo="Equipamento">{(p) => <NativeSelect {...p} value={f.equipamento_id} onValueChange={(v) => m("equipamento_id", v)} placeholder="Nenhum" options={[{ value: "", label: "Nenhum" }, ...equipamentos.map((q) => ({ value: q.id, label: q.nome }))]} />}</Campo>
            <Campo rotulo="Entidade inspetora">{(p) => <Input {...p} value={f.entidade_inspetora} onChange={(e) => m("entidade_inspetora", e.target.value)} />}</Campo>
            <Campo rotulo="Última" erro={erros.ultima}>{(p) => <Input {...p} type="date" value={f.ultima} onChange={(e) => m("ultima", e.target.value)} />}</Campo>
            <Campo rotulo="Validade" erro={erros.validade}>{(p) => <Input {...p} type="date" value={f.validade} onChange={(e) => m("validade", e.target.value)} />}</Campo>
            <Campo rotulo="Técnico">{(p) => <NativeSelect {...p} value={f.tecnico_pessoa_id} disabled={!f.organization_id} onValueChange={(v) => m("tecnico_pessoa_id", v)} placeholder="Nenhum" options={[{ value: "", label: "Nenhum" }, ...pessoas.map((x) => ({ value: x.id, label: x.nome }))]} />}</Campo>
            <CampoDuracao valor={duracao} aoMudar={setDuracao} obrigatorio={!inicial.id} erro={erros.duracao} className="sm:col-span-2" />
            <Campo rotulo="Hora marcada (opcional)" ajuda={duracao ? "Sem hora, fica em «Durante o dia» na agenda." : "Para marcar a hora, diga primeiro quanto demora."}>
              {(p) => <Input {...p} type="time" step={900} disabled={!duracao} value={duracao ? f.hora : ""} onChange={(e) => m("hora", e.target.value)} />}
            </Campo>
            <Campo rotulo="Notas" largo>{(p) => <Textarea {...p} rows={2} value={f.notas} onChange={(e) => m("notas", e.target.value)} />}</Campo>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar}>Cancelar</Button>
            <Button type="submit" disabled={guardar.isPending}>{guardar.isPending ? "A gravar…" : "Guardar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
