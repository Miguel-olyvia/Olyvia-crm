// BMG-Services (fase 2; redesenho 16/12): a ficha de levantamento (lLevant do protótipo), por serviço, feita para o telemóvel na
// visita. Só aparecem as secções dos serviços escolhidos e abrem ao vivo quando se liga um serviço (S3 Limpeza: zonas e operação;
// S2 Manutenção: as 6 áreas e 18 sistemas; S4 Concierge: postos), mais o FM (sempre), o transversal e as fotografias legendadas.
// As perguntas são desenhadas a partir das definições (perguntas.tsx). Cada parte grava sozinha e só ela (bmg_guardar_levantamento
// substitui cada parte enviada). O anel e o «Falta: …» vêm do servidor (bmg_op_ficha_itens). Com a proposta apresentada ou a lead
// fechada, a ficha fica só de leitura.
import { useEffect, useMemo, useRef } from "react";
import { Camera, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Anel } from "../pecas";
import type { FichaParaGuardar, Levantamento, SistemaLevantamento } from "@/hooks/bmg/tiposF2";
import { Bloco, Regra, nulo, num, txt } from "./pecasLead";
import { rpcLevantamento, useCampoAuto, useGravacao } from "./autoGravar";
import { TextoAuto, type Gravar } from "./camposAuto";
import { CartoesServicos, useFicha } from "./contextoFicha";
import {
  CampoPergunta, ControloPergunta, DEF_CONC, DEF_FOTO, DEF_OPER, DEF_SISTEMA, DEF_TRANS, DEF_ZONA, defTarefa, visivel, type DefPergunta,
} from "./perguntas";
import type { PropsPainel } from "./PainelResumo";

type Linha = Record<string, string>;
const emTexto = (o: object): Linha => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, txt(v as never)]));
const boolDe = (v: string): boolean | null => (v === "" ? null : v === "true");

/** Uma parte-objeto (oper, conc, trans): cada pergunta grava a parte inteira com a sua resposta (a última conhecida das outras). */
function useParteObjeto<K extends "oper" | "conc" | "trans">(id: string, parte: K, servidor: Levantamento[K], converter: (l: Linha) => FichaParaGuardar[K], titulo: string) {
  const g = useGravacao();
  const ultimo = useRef<Linha>(emTexto(servidor));
  const chave = JSON.stringify(servidor);
  useEffect(() => { ultimo.current = emTexto(servidor); }, [chave]); // eslint-disable-line react-hooks/exhaustive-deps
  const enviar = (l: Linha) => rpcLevantamento(id, { [parte]: converter(l) } as FichaParaGuardar);
  return (def: DefPergunta): Gravar<string> => async (novo, ant) => {
    const depois = { ...ultimo.current, [def.chave]: novo };
    const antes = { ...ultimo.current, [def.chave]: ant };
    ultimo.current = depois;
    try {
      await g.executar({ rotulo: `${titulo} · ${def.rotulo}`, chamar: () => enviar(depois), desfazer: () => enviar(antes) });
    } catch (e) { ultimo.current = antes; throw e; }
  };
}

/** Uma parte-lista (zonas, tarefas, sistemas, fotografias) que grava a lista inteira com debounce. */
function useParteLista(id: string, parte: "zonas" | "fm_tarefas" | "sistemas" | "fotos", servidor: Linha[], converter: (l: Linha[]) => FichaParaGuardar[typeof parte], titulo: string,
  valido?: (l: Linha[]) => boolean) {
  const g = useGravacao();
  const enviar = (l: Linha[]) => rpcLevantamento(id, { [parte]: converter(l) } as FichaParaGuardar);
  return useCampoAuto<Linha[]>({
    servidor, valido, reporAoSair: false,
    gravar: (novo, ant) => g.executar({ rotulo: titulo, chamar: () => enviar(novo), desfazer: () => enviar(ant) }),
  });
}

/** A lista em cartões: cada linha com os controlos das definições e «remover». */
function ListaLinhas({ titulo, nomeLinha, defs, lista, pode, nova, vazio }: {
  titulo: string; nomeLinha: string; defs: (l: Linha) => readonly DefPergunta[]; lista: ReturnType<typeof useParteLista>; pode: boolean; nova: Linha; vazio: string;
}) {
  const mudar = (k: number, chave: string, v: string, imediato?: boolean) =>
    lista.mudar(lista.valor.map((y, i) => (i === k ? { ...y, [chave]: v } : y)), imediato);
  return (
    <div className="space-y-2">
      {lista.valor.length ? (
        <ul className="space-y-2" aria-label={titulo}>
          {lista.valor.map((linha, k) => (
            <li key={k} className="bmg-fl-linha bmg-entra">
              <span className="bmg-fl-linha-n bmg-num" aria-hidden="true">{k + 1}</span>
              <div className="bmg-fl-linha-c">
                {defs(linha).filter((d) => visivel(d, linha)).map((d) => (
                  <div key={d.chave} className={cn("bmg-fl-linha-f", (d.tipo === "escolha" || d.tipo === "area" || d.tipo === "foto") && "largo")}>
                    <span className="bmg-fl-rot" aria-hidden="true">{d.rotulo}{d.unidade ? ` (${d.unidade})` : ""}</span>
                    <ControloPergunta def={d} pode={pode} rotulo={`${nomeLinha} ${k + 1}: ${d.rotulo.toLocaleLowerCase("pt")}`} valor={linha[d.chave] ?? ""}
                      aoMudar={(v, imediato) => mudar(k, d.chave, v, imediato)} aoSair={lista.sair} />
                  </div>
                ))}
              </div>
              {pode ? (
                <button type="button" aria-label={`Remover ${nomeLinha.toLocaleLowerCase("pt")} ${k + 1}`} className="bmg-fl-x"
                  onClick={() => lista.mudar(lista.valor.filter((_, i) => i !== k), true)}><X className="h-4 w-4" aria-hidden="true" /></button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">{vazio}</p>}
      {pode ? (
        <Button type="button" variant="outline" className="bmg-fl-mais gap-1.5" onClick={() => lista.mudar([...lista.valor, { ...nova }], true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />Adicionar {nomeLinha.toLocaleLowerCase("pt")}
        </Button>
      ) : null}
    </div>
  );
}

export function PainelLevantamento({ d, irPara }: PropsPainel) {
  const l = d.lead;
  const lv = d.levantamento;
  const comp = lv.completude;
  const bloqueado = d.permissoes.orcamento_bloqueado;
  const pode = d.permissoes.pode_editar && !bloqueado;
  const { servicos } = useFicha();
  const tem = (s: "S2" | "S3" | "S4") => servicos.includes(s);
  const g = useGravacao();

  const gOper = useParteObjeto(l.id, "oper", lv.oper, (x) => Object.fromEntries(DEF_OPER.map((p) => [p.chave, num(x[p.chave] ?? "")])), "Limpeza");
  const gConc = useParteObjeto(l.id, "conc", lv.conc, (x) => ({
    postos: num(x.postos ?? ""), horas_dia: num(x.horas_dia ?? ""), dias_semana: num(x.dias_semana ?? ""), seguranca_noturna: boolDe(x.seguranca_noturna ?? ""),
  }), "Concierge");
  const gTrans = useParteObjeto(l.id, "trans", lv.trans, (x) => ({ nivel: nulo(x.nivel ?? ""), janelas: nulo(x.janelas ?? ""), fronteira: nulo(x.fronteira ?? "") }), "Transversal");

  const zonas = useParteLista(l.id, "zonas", lv.zonas.map(({ id: _i, ...z }) => emTexto(z)),
    (x) => x.map((z) => ({ zona: nulo(z.zona ?? ""), area_m2: num(z.area_m2 ?? ""), cenario: num(z.cenario ?? ""), vezes_semana: num(z.vezes_semana ?? "") })), "Limpeza · zonas");
  const tarefas = useParteLista(l.id, "fm_tarefas", lv.fm_tarefas.map(({ id: _i, ...t }) => emTexto(t)),
    (x) => x.map((t) => ({ tarefa: nulo(t.tarefa ?? ""), vezes_ano: num(t.vezes_ano ?? ""), horas: num(t.horas ?? "") })), "Tarefas de gestão");
  const sistemasServidor = useMemo(() => lv.sistemas.map((s) => ({ ...emTexto(s), area: s.area ?? "", rotulo: s.rotulo ?? s.sistema })), [lv.sistemas]);
  // Os € por visita só chegam a quem vê custos: sem essa permissão os sistemas não se reenviam (apagaria os valores).
  const sistemas = useParteLista(l.id, "sistemas", sistemasServidor, (x) => x.map((s) => ({
    sistema: s.sistema!, existe: (s.existe || null) as SistemaLevantamento["existe"], unidades: num(s.unidades ?? ""),
    executa: (s.executa || null) as SistemaLevantamento["executa"], visitas_ano: num(s.visitas_ano ?? ""), horas_visita: num(s.horas_visita ?? ""),
    euro_visita: num(s.euro_visita ?? ""),
  })), "Manutenção · sistemas");
  const fotos = useParteLista(l.id, "fotos", lv.fotos.map(({ id: _i, ...f }) => emTexto(f)),
    (x) => x.map((f) => ({ caminho: nulo(f.caminho ?? ""), legenda: (f.legenda ?? "").trim() })), "Fotografias", (x) => x.every((f) => !!f.legenda?.trim()));

  const areas = useMemo(() => {
    const m = new Map<string, number[]>();
    sistemas.valor.forEach((s, k) => { m.set(s.area ?? "", [...(m.get(s.area ?? "") ?? []), k]); });
    return [...m.entries()];
  }, [sistemas.valor]);

  const pct = comp.pct;
  const falta = comp.em_falta;
  const edSist = pode && d.permissoes.ve_custos;
  const oper = emTexto(lv.oper);
  const conc = emTexto(lv.conc);
  const trans = emTexto(lv.trans);

  return (
    <div className="space-y-4" data-testid="bmg-lead-levantamento">
      <div className="bmg-cartao bmg-fl-lev-topo" data-alvo="ficha" tabIndex={-1}>
        <Anel pct={pct} tamanho={64} espessura={7} texto={`${pct}%`} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Ficha de levantamento <span className="bmg-num">{pct} %</span> completa</p>
          {falta.length ? (
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
              <span className="text-muted-foreground">Falta:</span>
              {falta.slice(0, 6).map((f) => <span key={f} className="bmg-chip sla-medio">{f}</span>)}
              {falta.length > 6 ? <span className="text-muted-foreground">e mais {falta.length - 6}</span> : null}
            </div>
          ) : <p className="text-sm text-muted-foreground">Pronta para o diagnóstico e o orçamento.</p>}
        </div>
        <div className="bmg-fl-prog w-full sm:w-48" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Ficha completa">
          <i className={cn(pct === 100 && "ok")} style={{ width: `${pct}%` }} />
        </div>
      </div>
      <Regra>Se faltar um elemento, é preferível voltar do que estimar.</Regra>
      {bloqueado ? <Regra>{l.resultado ? "A lead está fechada: a ficha fica só de leitura." : "A proposta já foi apresentada: a ficha fica bloqueada. Para a mudar, recue a lead para «Proposta»."}</Regra> : null}
      {!l.visita_em ? (
        <p className="text-sm text-muted-foreground">
          Preenche-se na visita de levantamento, que só se agenda com a lead em SQL.{" "}
          <button type="button" className="font-semibold text-primary underline underline-offset-2" onClick={() => irPara("qualificacao", "visita")}>Ver qualificação</button>
        </p>
      ) : null}

      <div className="bmg-cartao p-4"><CartoesServicos compacto /></div>

      {tem("S3") ? (
        <>
          <Bloco titulo="Limpeza · zonas" texto="Com S3 Limpeza. Cenário 1 = pouco mobiliário · 2 = muito mobiliário · 3 = só pós-obra." className="bmg-fl-abre">
            <ListaLinhas titulo="Limpeza · zonas" nomeLinha="Zona" defs={() => DEF_ZONA} lista={zonas} pode={pode} vazio="Sem zonas."
              nova={{ zona: "", area_m2: "", cenario: "", vezes_semana: "" }} />
          </Bloco>
          <Bloco titulo="Limpeza · operação" texto="Com S3 Limpeza." className="bmg-fl-abre">
            <div className="bmg-fl-grade quatro">
              {DEF_OPER.map((p) => <CampoPergunta key={p.chave} def={p} pode={pode} servidor={oper[p.chave] ?? ""} gravar={gOper(p)} />)}
            </div>
          </Bloco>
        </>
      ) : null}

      <Bloco titulo="Facility Management" texto="Tarefas de gestão com a frequência anual. O S1 entra sempre.">
        <ListaLinhas titulo="Tarefas de gestão" nomeLinha="Tarefa" defs={(t) => defTarefa(t.tarefa ?? "")} lista={tarefas} pode={pode} vazio="Sem tarefas."
          nova={{ tarefa: "", vezes_ano: "", horas: "" }} />
        <TextoAuto rotulo="Requisitos de reporting" tipo="area" pode={pode} servidor={txt(lv.fm_reporting)}
          gravar={(novo, ant) => g.executar({
            rotulo: "Requisitos de reporting",
            chamar: () => rpcLevantamento(l.id, { fm_reporting: nulo(novo) }),
            desfazer: () => rpcLevantamento(l.id, { fm_reporting: nulo(ant) }),
          })} />
      </Bloco>

      {tem("S2") ? (
        <Bloco titulo="Manutenção · 6 áreas" className="bmg-fl-abre"
          texto="Com S2 Manutenção. Por sistema: existe, unidades, quem executa (BM24 ou subcontrato), visitas por ano e horas ou € por visita.">
          {!d.permissoes.ve_custos ? <Regra>Os € por visita dos subcontratos só se veem com a permissão de custos: os sistemas ficam só de leitura.</Regra> : null}
          {areas.map(([area, ks]) => {
            const respondidos = ks.filter((k) => sistemas.valor[k]!.existe).length;
            return (
              <section key={area} className="space-y-2" aria-label={`Manutenção · ${area}`}>
                <h4 className="flex items-center justify-between gap-2 text-sm font-semibold">{area}<span className="bmg-num text-xs font-normal text-muted-foreground">{respondidos}/{ks.length}</span></h4>
                <ul className="space-y-2">
                  {ks.map((k) => {
                    const s = sistemas.valor[k]!;
                    return (
                      <li key={s.sistema} className={cn("bmg-fl-sist", s.existe === "sim" && "sim", s.existe === "nao" && "nao")}>
                        <b className="bmg-fl-sist-n">{s.rotulo}</b>
                        <div className="bmg-fl-linha-c">
                          {DEF_SISTEMA.filter((p) => visivel(p, s)).map((p) => (
                            <div key={p.chave} className={cn("bmg-fl-linha-f", p.tipo === "escolha" && "largo")}>
                              {p.chave !== "existe" ? <span className="bmg-fl-rot" aria-hidden="true">{p.rotulo}</span> : null}
                              <ControloPergunta def={p} pode={edSist} rotulo={`${s.rotulo}: ${p.rotulo.toLocaleLowerCase("pt")}`} valor={s[p.chave] ?? ""}
                                aoMudar={(v, imediato) => sistemas.mudar(sistemas.valor.map((y, i) => (i === k ? { ...y, [p.chave]: v } : y)), imediato)} aoSair={sistemas.sair} />
                            </div>
                          ))}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </Bloco>
      ) : null}

      {tem("S4") ? (
        <Bloco titulo="Concierge" texto="Com S4 Concierge (BMConcierge)." className="bmg-fl-abre">
          <div className="bmg-fl-grade quatro">
            {DEF_CONC.map((p) => <CampoPergunta key={p.chave} def={p} pode={pode} servidor={conc[p.chave] ?? ""} gravar={gConc(p)} />)}
          </div>
        </Bloco>
      ) : null}

      <Bloco titulo="Transversal">
        <div className="bmg-fl-grade">
          {DEF_TRANS.map((p) => <CampoPergunta key={p.chave} def={p} pode={pode} servidor={trans[p.chave] ?? ""} gravar={gTrans(p)} className={p.tipo === "area" ? "bmg-fl-largo" : undefined} />)}
        </div>
      </Bloco>

      <Bloco titulo="Fotografias legendadas" texto="Cada fotografia leva uma legenda obrigatória. O carregamento do ficheiro chega com o armazenamento de fotografias; por agora regista-se a legenda.">
        <ListaLinhas titulo="Fotografias" nomeLinha="Fotografia" defs={() => [DEF_FOTO]} lista={fotos} pode={pode} vazio="Sem fotografias." nova={{ caminho: "", legenda: "" }} />
        {fotos.valor.length ? (
          <p className="flex flex-wrap gap-1.5 text-xs text-muted-foreground">
            {fotos.valor.map((f, k) => <span key={k} className="inline-flex items-center gap-1"><Camera className="h-3.5 w-3.5" aria-hidden="true" />{k + 1}: {f.caminho ? "Ficheiro carregado" : "Fotografia por carregar"}</span>)}
          </p>
        ) : null}
        {fotos.invalido ? <p role="alert" className="text-sm font-medium text-destructive">Cada fotografia leva uma legenda: as fotografias só se guardam quando todas tiverem legenda.</p> : null}
      </Bloco>
    </div>
  );
}
