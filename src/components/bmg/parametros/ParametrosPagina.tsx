// BMG-Services (fase 2): Parâmetros do Método BMG (/edificios/parametros, no menu Catálogo e custos), ligados a bmg_ler_metodo
// (vParametros do protótipo): a versão em vigor (validada; senão o rascunho, com o aviso de valores de exemplo), os grupos de
// parâmetros com os valores reais, a composição dos pacotes Good/Better/Best, a validação pela Direção e a lista de versões.
// Rascunho → validada → substituída: só o rascunho se edita (bmg.metodo.editar), só a Direção valida (bmg.metodo.validar), uma
// versão validada não se altera (nova versão = cópia da validada). O servidor decide; erros no toast. F2b (16/12): o separador
// «Perguntas da lead» abre o editor do questionário das leads (EditorPerguntas). F2e (16/12): «Problemas típicos» abre a biblioteca
// do diagnóstico (BibliotecaProblemas). F2g (16/12): o grupo «Intervalos de controlo» (ctl*) com mínimo e máximo lado a lado e o
// valor de referência quando a versão não tem valor (por_omissao).
import { useEffect, useId, useMemo, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router-dom";
import { CopyPlus, Eye, ListChecks, Pencil, Stethoscope, Save, ShieldCheck, SlidersHorizontal, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { Cabecalho, Carregando, ChipEmpresa, EmPreparacao, ErroLeitura, Seccao, Segmento, Tabela, fData, fDataHora } from "../pecas";
import { EditorPerguntas } from "./EditorPerguntas";
import { BibliotecaProblemas } from "./BibliotecaProblemas";
import { RefCustoReal } from "./RefCustoReal";
import { temRefCusto } from "./regrasRefCusto";
import { NotaApoio } from "../contratos/pecasSemDados";
import { Estado, num, useConfirmarLead } from "../leads/pecasLead";
import {
  useApagarVersaoMetodo, useCriarVersaoMetodo, useGuardarPacotesDef, useGuardarParametros, useMetodo, useValidarMetodo,
} from "@/hooks/bmg/useMetodo";
import type { PacoteDef, ParametroMetodo, VersaoMetodo } from "@/hooks/bmg/tiposF2";
import {
  COLUNAS_VERSOES, DESCRICAO_AUTOMATICA, PACOTES_METODO, ROTULO_ESTADO_VERSAO, SERVICOS_PACOTE, TOM_ESTADO_VERSAO, valorCampo,
} from "./regrasParametros";

/** F2g: o grupo dos intervalos de controlo do orçamento (chaves ctl*Min/ctl*Max lado a lado). */
const GRUPO_INTERVALOS = "Intervalos de controlo";
/** Pares mínimo > máximo nos intervalos de controlo (o servidor recusa com BMG053). */
const paresInvertidos = (ps: readonly ParametroMetodo[], v: Record<string, string>): string[] =>
  ps.filter((p) => /^ctl.+Min$/.test(p.chave)).flatMap((p) => {
    const a = num(v[p.chave] ?? ""); const b = num(v[p.chave.replace(/Min$/, "Max")] ?? "");
    return a != null && b != null && a > b ? [p.chave] : [];
  });

const CAMPO = "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm disabled:cursor-not-allowed disabled:opacity-70 read-only:bg-muted/40";

function CampoParametro({ p, valor, aoMudar, editavel }: { p: ParametroMetodo; valor: string; aoMudar: (v: string) => void; editavel: boolean }) {
  const id = useId();
  const n = num(valor);
  const fora = valor.trim() !== "" && (n == null || n < p.minimo || n > p.maximo);
  return (
    <div className="flex flex-col gap-1" data-parametro={p.chave}>
      <label htmlFor={id} className="text-sm font-medium">{p.rotulo}</label>
      <div className="flex items-center gap-2">
        <input id={id} type="text" inputMode="decimal" readOnly={!editavel} placeholder={p.omissao != null ? valorCampo(p.omissao) : "—"} value={valor} onChange={(e) => aoMudar(e.target.value)}
          aria-invalid={fora || undefined} aria-describedby={`${id}-un`} className={cn(CAMPO, fora && "border-destructive")} />
        <span id={`${id}-un`} className="min-w-[3.5rem] text-sm text-muted-foreground">
          {p.unidade}<span className="sr-only">{` (entre ${p.minimo} e ${p.maximo})`}</span>
        </span>
      </div>
      {fora ? <p className="text-xs font-medium text-destructive">Entre {p.minimo} e {p.maximo}.</p> : null}
      {p.por_omissao && valor.trim() === "" ? <p className="text-xs text-muted-foreground">Valor de referência: {valorCampo(p.omissao)} {p.unidade}</p> : null}
    </div>
  );
}

function DialogoPacotes({ versao, aoFechar }: { versao: VersaoMetodo; aoFechar: () => void }) {
  const inicial = PACOTES_METODO.map((n) => versao.pacotes.find((p) => p.nivel === n) ?? { nivel: n, nome: n, modo: "automatica" as const, servicos: [], descricao: null });
  const [pk, setPk] = useState<PacoteDef[]>(inicial);
  const guardar = useGuardarPacotesDef();
  const mudar = (k: number, x: Partial<PacoteDef>) => setPk((a) => a.map((p, i) => (i === k ? { ...p, ...x } : p)));
  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); try { await guardar.mutateAsync({ versao: versao.id, pacotes: pk }); aoFechar(); } catch { /* toast */ } }}>
          <DialogHeader>
            <DialogTitle>Editar pacotes · versão {versao.versao}</DialogTitle>
            <DialogDescription>O FM entra sempre. «Automática»: Good leva o 1.º serviço pedido, Better os dois primeiros, Best todos. «Escolhida»: os serviços marcados que a lead pedir.</DialogDescription>
          </DialogHeader>
          {pk.map((p, k) => (
            <fieldset key={p.nivel} className="space-y-3 rounded-xl border p-3">
              <legend className="px-1 text-sm font-semibold">{p.nivel}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm font-medium">Nome
                  <input className={CAMPO} maxLength={60} value={p.nome} onChange={(e) => mudar(k, { nome: e.target.value })} /></label>
                <label className="flex flex-col gap-1 text-sm font-medium">Composição
                  <select className={CAMPO} value={p.modo} onChange={(e) => mudar(k, { modo: e.target.value as PacoteDef["modo"] })}>
                    <option value="automatica">Automática ({DESCRICAO_AUTOMATICA[p.nivel]})</option>
                    <option value="escolhida">Escolhida</option>
                  </select></label>
              </div>
              {p.modo === "escolhida" ? (
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm" role="group" aria-label={`Serviços do pacote ${p.nivel} além do FM`}>
                  {SERVICOS_PACOTE.map((s) => (
                    <label key={s.codigo} className="flex min-h-6 items-center gap-2">
                      <input type="checkbox" className="h-4 w-4" checked={p.servicos.includes(s.codigo)}
                        onChange={() => mudar(k, { servicos: p.servicos.includes(s.codigo) ? p.servicos.filter((x) => x !== s.codigo) : [...p.servicos, s.codigo] })} />
                      {s.codigo} {s.nome}
                    </label>
                  ))}
                </div>
              ) : null}
              <label className="flex flex-col gap-1 text-sm font-medium">Descrição
                <textarea rows={2} className={cn(CAMPO, "h-auto py-2")} maxLength={1000} value={p.descricao ?? ""} onChange={(e) => mudar(k, { descricao: e.target.value || null })} /></label>
            </fieldset>
          ))}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar}>Cancelar</Button>
            <Button type="submit" disabled={guardar.isPending}>Guardar pacotes</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DialogoValidar({ versao, aoFechar }: { versao: VersaoMetodo; aoFechar: () => void }) {
  const [nota, setNota] = useState(versao.nota ?? "");
  const validar = useValidarMetodo();
  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="sm:max-w-lg">
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); try { await validar.mutateAsync({ versao: versao.id, nota: nota.trim() || null }); aoFechar(); } catch { /* toast */ } }}>
          <DialogHeader>
            <DialogTitle>Validar a versão {versao.versao}?</DialogTitle>
            <DialogDescription>
              Passa a ser a versão usada em todos os orçamentos e propostas. A versão validada anterior fica substituída. Uma versão validada já não se altera:
              para mudar valores, cria-se uma versão nova.
            </DialogDescription>
          </DialogHeader>
          <label className="flex flex-col gap-1 text-sm font-medium">Nota (opcional)
            <textarea rows={3} className={cn(CAMPO, "h-auto py-2")} maxLength={2000} value={nota} onChange={(e) => setNota(e.target.value)} /></label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar}>Cancelar</Button>
            <Button type="submit" className="gap-1.5" disabled={validar.isPending}><ShieldCheck className="h-4 w-4" aria-hidden="true" />Validar esta versão</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Os grupos de parâmetros da versão, editáveis no rascunho. */
function Grupos({ versao, editavel }: { versao: VersaoMetodo; editavel: boolean }) {
  const base = useMemo(() => Object.fromEntries(versao.parametros.map((p) => [p.chave, valorCampo(p.valor)])), [versao]);
  const [v, setV] = useState<Record<string, string>>(base);
  const guardar = useGuardarParametros();
  const grupos = useMemo(() => {
    const m = new Map<string, ParametroMetodo[]>();
    for (const p of versao.parametros) m.set(p.grupo, [...(m.get(p.grupo) ?? []), p]);
    return [...m.entries()];
  }, [versao]);
  const mudados = Object.keys(v).filter((k) => v[k] !== base[k]);
  const invertidos = paresInvertidos(versao.parametros, v);
  const invalido = invertidos.length > 0 || versao.parametros.some((p) => { const t = v[p.chave] ?? ""; const n = num(t); return t.trim() !== "" && (n == null || n < p.minimo || n > p.maximo); });

  return (
    <div className="space-y-3">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="bmg-parametros-grupos">
        {grupos.map(([g, ps], i) => (
          <section key={g} aria-label={g} className={cn("bmg-cartao bmg-cascata space-y-3 p-5", g === GRUPO_INTERVALOS && "md:col-span-2 xl:col-span-3")} style={{ "--i": i } as CSSProperties}>
            <h2 className="text-base font-semibold">{g}</h2>
            {g === GRUPO_INTERVALOS ? (
              <p className="text-sm text-muted-foreground">
                O intervalo normal de cada indicador de controlo do orçamento (só aviso: não muda preços nem o avanço das leads).
                {ps.some((p) => p.por_omissao) ? " Os campos vazios usam o valor de referência." : ""}
              </p>
            ) : null}
            <div className={cn("grid gap-3", g === GRUPO_INTERVALOS && "sm:grid-cols-2 xl:grid-cols-4")} data-grupo={g === GRUPO_INTERVALOS ? "intervalos" : undefined}>
              {ps.map((p) => (
                <div key={p.chave} className={cn(g === GRUPO_INTERVALOS && !/(Min|Max)$/.test(p.chave) && "sm:col-span-2 xl:col-span-4")}>
                  <CampoParametro p={p} valor={v[p.chave] ?? ""} editavel={editavel} aoMudar={(x) => setV((a) => ({ ...a, [p.chave]: x }))} />
                  {invertidos.includes(p.chave) ? <p className="mt-1 text-xs font-medium text-destructive" role="alert">O mínimo não pode passar o máximo.</p> : null}
                  {/* 21/12: a referência real do RH (só leitura) por baixo dos €/h do «Custo por perfil» */}
                  {temRefCusto(p.chave) ? <div className="mt-1"><RefCustoReal chave={p.chave} valor={num(v[p.chave] ?? "")} validada={versao.estado === "validada"} /></div> : null}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      {editavel ? (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-3">
          {mudados.length ? <span className="rounded-md bg-background/90 px-2 text-sm text-muted-foreground">{mudados.length} por guardar</span> : null}
          <Button type="button" size="lg" className="gap-1.5 shadow-lg" disabled={!mudados.length || invalido || guardar.isPending}
            onClick={() => guardar.mutate({ versao: versao.id, valores: Object.fromEntries(mudados.map((k) => [k, num(v[k] ?? "")])) })}>
            <Save className="h-4 w-4" aria-hidden="true" />Guardar parâmetros
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A página: dois separadores, «Método BMG» (os parâmetros do orçamento) e «Perguntas da lead» (o questionário configurável, F2b).
 * O separador fica no endereço (?sep=perguntas) para se poder ligar diretamente.
 */
export function ParametrosPagina() {
  const [params, setParams] = useSearchParams();
  const sp = params.get("sep");
  const sep = sp === "perguntas" || sp === "problemas" ? sp : "metodo";
  useEffect(() => { const antes = document.title; document.title = "Olyvia · Parâmetros do Método BMG"; return () => { document.title = antes; }; }, []);
  const separadores = (
    <Segmento rotulo="Parâmetros" valor={sep} aoMudar={(v) => setParams(v === "metodo" ? {} : { sep: v }, { replace: true })}
      opcoes={[{ valor: "metodo", rotulo: "Método BMG", icone: SlidersHorizontal }, { valor: "perguntas", rotulo: "Perguntas da lead", icone: ListChecks },
        { valor: "problemas", rotulo: "Problemas típicos", icone: Stethoscope }]} />
  );
  if (sep === "problemas") {
    return (
      <div className="space-y-6" data-testid="bmg-parametros-problemas">
        <Cabecalho migalha="Orçamento · Método BMG" titulo="Problemas típicos"
          texto="A biblioteca de problemas que o diagnóstico sugere a cada lead, com o serviço que os resolve, a solução e o resultado. A Direção valida cada versão; as sugestões usam sempre a versão em vigor."
          acoes={separadores} />
        <BibliotecaProblemas />
      </div>
    );
  }
  if (sep === "perguntas") {
    return (
      <div className="space-y-6" data-testid="bmg-parametros-perguntas">
        <Cabecalho migalha="Orçamento · Método BMG" titulo="Perguntas da lead"
          texto="O ICP, os critérios SQL e a ficha de levantamento que o comercial responde. A Direção valida cada versão; as leads ficam na versão com que começaram."
          acoes={separadores} />
        <EditorPerguntas />
      </div>
    );
  }
  return <ParametrosMetodo separadores={separadores} />;
}

function ParametrosMetodo({ separadores }: { separadores: JSX.Element }) {
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const { dados, carregando, emPreparacao, erro, recarregar } = useMetodo(escolhida);
  const [pacotes, setPacotes] = useState(false);
  const [validar, setValidar] = useState(false);
  const criar = useCriarVersaoMetodo();
  const apagar = useApagarVersaoMetodo();
  const { confirmar, dialogo } = useConfirmarLead();

  if (emPreparacao) return <div data-testid="bmg-parametros">{separadores}<EmPreparacao texto="O Método BMG ainda não está ligado à base de dados desta empresa." /></div>;

  const v = dados?.versao ?? null;
  const rascunho = dados?.versoes.find((x) => x.estado === "rascunho") ?? null;
  const editavel = !!v && v.estado === "rascunho" && !!dados?.pode_editar;
  const podeValidar = !!v && v.estado === "rascunho" && !!dados?.pode_validar;

  return (
    <div className="space-y-6" data-testid="bmg-parametros">
      <Cabecalho
        migalha="Orçamento · Método BMG"
        titulo="Parâmetros do Método BMG"
        texto="O orçamento de todas as leads lê só estes valores. Alterar aqui recalcula logo os pacotes e a folha CONTROLO."
        acoes={<>{separadores}{dados?.pode_editar && !rascunho ? (
          <Button type="button" size="lg" className="bmg-btn-pri gap-1.5" disabled={criar.isPending}
            onClick={() => criar.mutate({}, { onSuccess: (id) => { if (id) setEscolhida(id); } })}>
            <CopyPlus className="h-4 w-4" aria-hidden="true" />Nova versão
          </Button>
        ) : dados?.pode_editar && rascunho && v?.id !== rascunho.id ? (
          <Button type="button" size="lg" variant="outline" className="gap-1.5" onClick={() => setEscolhida(rascunho.id)}>
            <Pencil className="h-4 w-4" aria-hidden="true" />Abrir o rascunho (v{rascunho.versao})
          </Button>
        ) : null}</>}
      />

      {erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} /> : null}
      {carregando ? <Carregando texto="A carregar o Método BMG…" /> : null}

      {dados && !dados.validada ? (
        <NotaApoio icone={TriangleAlert}>
          <b className="font-semibold text-foreground">Ainda não há uma versão validada pela Direção.</b> Os orçamentos usam o rascunho e mostram
          «valores de exemplo»; nenhuma proposta sai assim.
        </NotaApoio>
      ) : null}

      {dados && !v ? (
        <NotaApoio icone={TriangleAlert}>
          <b className="font-semibold text-foreground">Ainda sem versões.</b> {dados.pode_editar ? "Crie a primeira com «Nova versão»." : "Quem gere o Método BMG cria a primeira versão."}
        </NotaApoio>
      ) : null}

      {v ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm" aria-live="polite">
            <span>A ver a <b>versão {v.versao}</b></span>
            <Estado tom={TOM_ESTADO_VERSAO[v.estado]}>{ROTULO_ESTADO_VERSAO[v.estado]}</Estado>
            {v.id === dados?.em_vigor ? <Estado tom="info">Em vigor nos orçamentos</Estado> : null}
            {v.demo ? <Estado tom="sem">Demonstração</Estado> : null}
            {v.em_falta > 0 ? <Estado tom="mau">{v.em_falta} por preencher</Estado> : null}
            {escolhida ? <button type="button" className="font-semibold text-primary underline underline-offset-2" onClick={() => setEscolhida(null)}>Ver a versão em vigor</button> : null}
          </div>
          {v.estado !== "rascunho" ? <p className="text-sm text-muted-foreground">Uma versão {ROTULO_ESTADO_VERSAO[v.estado].toLowerCase()} não se altera: para mudar valores, crie uma versão nova (copia a validada).</p> : null}

          <Grupos key={`${v.id}-${v.parametros.map((p) => p.valor).join("|")}`} versao={v} editavel={editavel} />

          <Seccao titulo="Composição dos pacotes"
            texto="O FM entra sempre. «Automática»: Good leva o 1.º serviço pedido pela lead, Better os dois primeiros, Best todos. Cada lead pode ainda ajustar os seus pacotes."
            acoes={editavel ? <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setPacotes(true)}><Pencil className="h-4 w-4" aria-hidden="true" />Editar pacotes</Button> : null}>
            <div className="grid gap-3 md:grid-cols-3" role="list" aria-label="Composição dos pacotes">
              {PACOTES_METODO.map((n) => {
                const p = v.pacotes.find((x) => x.nivel === n);
                return (
                  <article key={n} role="listitem" data-pacote={n} className="bmg-cartao space-y-2 p-4">
                    <h3 className="font-semibold">{p?.nome ?? n}{p && p.nome !== n ? <span className="text-sm font-normal text-muted-foreground"> ({n})</span> : null}</h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="bmg-chip e-gest">Facility Management</span>
                      {!p ? <span className="text-sm text-muted-foreground">Ainda sem composição definida.</span>
                        : p.modo === "automatica" ? <span className="text-sm text-muted-foreground">+ {DESCRICAO_AUTOMATICA[n]}</span>
                          : p.servicos.length ? SERVICOS_PACOTE.filter((s) => p.servicos.includes(s.codigo)).map((s) => <ChipEmpresa key={s.codigo} nome={s.empresa} />)
                            : <span className="text-sm text-muted-foreground">Só FM</span>}
                    </div>
                    <p className="text-sm text-muted-foreground">{p?.descricao || "—"}</p>
                  </article>
                );
              })}
            </div>
          </Seccao>

          <Seccao titulo="Validação" texto="Enquanto não houver uma versão validada, os ecrãs de orçamento mostram o aviso. Só a Direção valida."
            acoes={(
              <>
                {podeValidar ? <Button type="button" size="sm" className="gap-1.5" onClick={() => setValidar(true)}><ShieldCheck className="h-4 w-4" aria-hidden="true" />Validar esta versão</Button> : null}
                {editavel ? (
                  <Button type="button" size="sm" variant="outline" className="gap-1.5 text-destructive" disabled={apagar.isPending}
                    onClick={() => confirmar({
                      titulo: `Apagar o rascunho v${v.versao}?`, texto: "Os valores e a composição deste rascunho perdem-se. As versões validadas ficam iguais.",
                      acao: "Apagar rascunho", perigo: true, aoConfirmar: () => apagar.mutate({ versao: v.id }, { onSuccess: () => setEscolhida(null) }),
                    })}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />Apagar rascunho
                  </Button>
                ) : null}
              </>
            )}>
            <div className="bmg-cartao grid gap-3 p-5 sm:grid-cols-3">
              <div><p className="text-sm font-medium">Estado</p><p><Estado tom={TOM_ESTADO_VERSAO[v.estado]}>{v.estado === "rascunho" ? "Por validar" : ROTULO_ESTADO_VERSAO[v.estado]}</Estado></p></div>
              <div><p className="text-sm font-medium">Validado por</p><p className="text-sm">{v.validado_por_nome ?? "—"}</p></div>
              <div><p className="text-sm font-medium">Data</p><p className="text-sm">{fDataHora(v.validado_em)}</p></div>
              {v.nota ? <p className="text-sm text-muted-foreground sm:col-span-3">Nota: {v.nota}</p> : null}
              {v.estado === "rascunho" && !dados?.pode_validar ? <p className="text-sm text-muted-foreground sm:col-span-3">Só a Direção valida uma versão.</p> : null}
            </div>
          </Seccao>
        </>
      ) : null}

      {dados?.versoes.length ? (
        <Seccao titulo="Versões" texto="Cada versão nasce em rascunho e fica em vigor quando a Direção a valida; a anterior passa a substituída. Cada orçamento guarda a versão com que foi calculado.">
          <Tabela>
            <Table aria-label="Versões dos parâmetros do Método BMG">
              <TableHeader><TableRow>{COLUNAS_VERSOES.map((c, k) => <TableHead key={k}>{c || <span className="sr-only">Ações</span>}</TableHead>)}</TableRow></TableHeader>
              <TableBody>
                {dados.versoes.map((x) => (
                  <TableRow key={x.id} data-versao={x.versao} className={cn(x.id === v?.id && "bg-muted/50")}>
                    <TableCell className="bmg-num font-semibold">v{x.versao}{x.demo ? <span className="ml-1 text-xs font-normal text-muted-foreground">(demonstração)</span> : null}</TableCell>
                    <TableCell><Estado tom={TOM_ESTADO_VERSAO[x.estado]}>{ROTULO_ESTADO_VERSAO[x.estado]}</Estado></TableCell>
                    <TableCell>{x.validado_por_nome ?? "—"}</TableCell>
                    <TableCell>{fData(x.validado_em)}</TableCell>
                    <TableCell className="max-w-[280px] truncate" title={x.nota ?? undefined}>{x.nota ?? "—"}</TableCell>
                    <TableCell>
                      {x.id !== v?.id ? (
                        <Button type="button" size="sm" variant="outline" className="gap-1.5" aria-label={`Ver a versão ${x.versao}`} onClick={() => setEscolhida(x.id)}>
                          <Eye className="h-4 w-4" aria-hidden="true" />Ver
                        </Button>
                      ) : <span className="text-xs text-muted-foreground">A ver</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Tabela>
        </Seccao>
      ) : null}

      {pacotes && v ? <DialogoPacotes versao={v} aoFechar={() => setPacotes(false)} /> : null}
      {validar && v ? <DialogoValidar versao={v} aoFechar={() => setValidar(false)} /> : null}
      {dialogo}
    </div>
  );
}

export default ParametrosPagina;
