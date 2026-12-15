// 27/11 (Rúben: «precisamos de ter equipas já pré-customizadas, e não técnicos isolados; uma área dentro do estúdio para customizar equipas
// e associar à obra; e nas equipas permitir criar novos perfis, que gera novas contas logo, porque podemos ter subcontratados»).
// No separador Equipa do Estúdio da obra: as equipas da empresa (as mesmas da área «Equipas de obra»: neg_equipas_ler/guardar), quem está
// em cada uma e se está livre nos dias desta obra; «Trazer» passa as tarefas por começar para os membros do ofício certo
// (A.associarEquipa, um só «anular»); criar e editar equipas aqui mesmo; e «Subcontratados» abre a criação rápida ou a ficha do RH.
// 14/12 (Rúben, na 1056: «temos de pôr as equipas também mais bonito e interativo, uma lista de duas colunas não funciona bem»):
//  · Primeiro, «Nesta obra»: as equipas com tarefas ou de reserva, e quem tem tarefas sem equipa, com as horas desta obra.
//  · Depois, as outras equipas numa lista de uma coluna, uma linha por equipa: os avatares, o nome, os ofícios em etiquetas, a barra dos
//    dias que faltam desta obra (livre, alguém ocupado, todos ocupados) e «Trazer» com fundo suave (o roxo forte fica para a ação da página).
//    Tocar na linha abre os membros (com «Técnicos dele» por pessoa); o lápis abre a janela da equipa.
//  · Procurar, «Livres nestes dias», o ofício e «Mais livres primeiro». O rato numa equipa pinta, na semana de cada pessoa (em cima), os dias
//    em que ela está ocupada (listaEquipas.ts: focarEquipa).
//  · Tudo do que a página já tem (as equipas, os técnicos, a ocupação das outras obras): nenhuma leitura nova à base.
// 15/12 (Rúben: «precisamos identificar quem é externo de quem é interno, ou seja contratados e sub»): a marca Interno, Subcontratado ou
//  Por definir em cada equipa e pessoa, quantos de cada em «Nesta obra» e o filtro «Todos», «Internos», «Subcontratados»
//  (equipa/vinculoTecnicos.ts: o cargo e o contrato do RH, uma leitura leve só dos técnicos).
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, CornerDownRight, KeyRound, Pencil, Plus, Search, UserPlus, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { TECS, nfmt, propostaDeEquipa, type Negocio } from "../motor";
import { podeNeg } from "../permissoes";
import { irPara } from "../urlNegocio";
import { orgDoModoReal } from "../acessosPortal";
import { ocupacaoDosTecnicos } from "../preparacaoObra";
import { arvoreDaEquipa, equipaDe, guardarEquipasObra, lerEquipasObra, porNaChefia, useEquipasObra, type EquipaObra } from "../equipa/equipasObra";
import { usarTecnicos, type FichaTecnico, funcaoNaObra } from "../equipa/tecnicos";
import {
  FILTRO_VAZIO, diaDaEquipa, diasDaEquipa, diasPresos, filtrarEquipas, focarEquipa, naObra, oficiosDasEquipas, oficiosDe, temFiltro, textoCurtoDosDias, textoDosDias,
  type DiaEquipa, type FiltroEquipas, type LinhaEquipa,
} from "../equipa/listaEquipas";
import { AvatarTec } from "../AcompanhamentoObra";
import { contagemVinculo, resumoVinculo, useVinculos } from "../equipa/vinculoTecnicos";
import { MarcaVinculo } from "../equipa/MarcaVinculo";
import { useReduzir } from "../movimento";
import { dataDoDia, estadoVivo, nomeNoPlano } from "./planoVivo";
import { isoDia } from "../planoObra";
import type { Ctx } from "../pecas";

// a ficha do RH só carrega quando se abre (é grande)
const NovaPessoaRh = lazy(() => import("./NovaPessoaNaObra"));
// 14/12 (Rúben: «ao clicar no pencil na equipa devia aparecer para criar novos users ou adicionar já existentes, mas num popup bonito»):
// o lápis da equipa e o lápis de cada pessoa abrem a janela da equipa (quem está, juntar quem já existe, criar novo, a ficha da pessoa)
const GerirEquipa = lazy(() => import("./GerirEquipa"));

/** O registo vivo dos técnicos (TECS) com o tipo das fichas: é o mesmo array (equipa/tecnicos.ts: TECNICOS). */
const FICHAS = TECS as FichaTecnico[];
const tecDe = (id: string) => FICHAS.find((x) => x.id === id);
const nomeDe = (id: string) => tecDe(id)?.n ?? id;
const oficioDe = (id: string) => tecDe(id)?.sk ?? "";
/** Todas as funções do técnico (as várias), para mostrar. */
const rotuloDe = (id: string) => funcaoNaObra(tecDe(id)); // 30/11: 3 ou mais ofícios = «Oficial de obra»
const primeiro = (n: string) => n.split(" ")[0];
const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const horas = (h: number) => `${nfmt(Math.round(h * 10) / 10)} h`;
/** Quantos dias cabem na barra de cada equipa. */
const DIAS_BARRA = 20;
const SUAVE = "bg-botao-suave hover:bg-botao-suave-hover";
const COR_DIA: Record<DiaEquipa, string> = { livre: "bg-success/70", parte: "bg-amber-400", toda: "bg-amber-600" };

/** Os avatares dos membros, sobrepostos: 4 no computador, 1 no telemóvel (para o nome caber), e «+N» para os outros. */
function Avatares({ ids }: { ids: readonly string[] }) {
  const mais = "place-items-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground ring-2 ring-card h-8 w-8";
  return (
    <span className="flex shrink-0 -space-x-2" aria-hidden="true">
      {ids.slice(0, 4).map((m, i) => <span key={m} className={cn("flex", i >= 1 && "max-sm:hidden")}><AvatarTec id={m} tam="h-8 w-8" /></span>)}
      {ids.length > 1 && <span className={cn("grid sm:hidden", mais)}>+{ids.length - 1}</span>}
      {ids.length > 4 && <span className={cn("hidden sm:grid", mais)}>+{ids.length - 4}</span>}
    </span>
  );
}

/** Os ofícios da equipa em etiquetas pequenas: 3 no computador, 1 no telemóvel, e «+N». */
function Etiquetas({ oficios }: { oficios: readonly string[] }) {
  if (!oficios.length) return <span className="text-xs text-muted-foreground">sem ofício</span>;
  return (
    <>
      {oficios.slice(0, 3).map((o, i) => (
        <span key={o} className={cn("max-w-[10rem] truncate rounded-full bg-card px-2 py-0.5 text-[11px] font-medium text-foreground/80", i >= 1 && "max-sm:hidden")}>{maiuscula(o)}</span>
      ))}
      {oficios.length > 1 && <span className="text-[11px] text-muted-foreground sm:hidden">+{oficios.length - 1}</span>}
      {oficios.length > 3 && <span className="hidden text-[11px] text-muted-foreground sm:inline">+{oficios.length - 3}</span>}
    </>
  );
}

/** A barra dos dias que faltam desta obra: verde livre, âmbar claro alguém ocupado, âmbar escuro todos ocupados. */
function BarraDias({ dias }: { dias: readonly DiaEquipa[] }) {
  if (!dias.length) return null;
  const t = textoDosDias(dias);
  return (
    <span role="img" aria-label={t} title={t} className="flex h-2 w-20 shrink-0 gap-px overflow-hidden rounded-full sm:w-28">
      {dias.slice(0, DIAS_BARRA).map((x, i) => <span key={i} className={cn("min-w-0 flex-1", COR_DIA[x])} />)}
    </span>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cn("inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm transition-colors motion-reduce:transition-none", on ? "bg-primary/15 font-medium text-primary" : SUAVE)}>
      {on && <Check className="h-3.5 w-3.5" aria-hidden="true" />}{children}
    </button>
  );
}

export function EquipasNaObra({ ctx, d, pedirEquipa = false, fecharPedido }: { ctx: Ctx; d: Negocio; pedirEquipa?: boolean; fecharPedido?: () => void }) {
  const { S, A, run } = ctx;
  const p = d.obra.plano!;
  const planeia = podeNeg(S.role, "obra.planear");
  const reduzir = useReduzir();
  const equipas = useEquipasObra();
  const ativas = equipas.filter((e) => e.ativa && e.membros.length);
  const [editar, setEditar] = useState<EquipaObra | "nova" | null>(null);
  // 30/11: a criação rápida também se abre de dentro de um responsável («técnico do Rafael»): a empresa e o responsável já vêm postos
  const [novaPessoa, setNovaPessoa] = useState<boolean | { empresa: string; chefe: string }>(false);
  // 30/11 (Rúben: «criar dentro do Rafael outros membros da sua equipa»): o responsável cujos técnicos se estão a escolher
  const [aChefia, setAChefia] = useState<{ equipa: string; chefe: string } | null>(null);
  const [erroChefia, setErroChefia] = useState<string | null>(null);
  const gravarChefia = async (e: EquipaObra, tec: string, chefe: string | null) => {
    setErroChefia(null);
    const org = orgDoModoReal();
    const erro = await guardarEquipasObra(org ? supabase : null, org, lerEquipasObra().map((x) => (x.id === e.id ? porNaChefia(x, tec, chefe) : x)));
    if (erro) setErroChefia(erro);
  };
  // 29/11 (Rúben: «poder editar novamente os técnicos (a ficha de skills)»); 14/12: a janela da equipa, aberta na equipa ou já na pessoa
  const [gerir, setGerir] = useState<{ equipa: string; pessoa?: string } | null>(null);
  // 28/11: a pessoa da criação rápida entra logo na lista dos técnicos (sem recarregar); a próxima leitura do Catálogo já a traz do RH
  const [, setNovos] = useState(0);
  const oficiosDoCatalogo = useMemo(() => (S.custos?.perfis ?? []).map((x) => ({ id: x.id, n: x.n })), [S.custos?.perfis]);
  const nomesOficios = useMemo(() => new Map(oficiosDoCatalogo.map((o) => [o.id, o.n])), [oficiosDoCatalogo]);
  const juntarTecnico = (t: FichaTecnico) => {
    const lista = [...(S.tecnicos ?? FICHAS).filter((x) => x.id !== t.id), t];
    S.tecnicos = lista;
    usarTecnicos(lista);
    setNovos((n) => n + 1);
  };
  const fecharGerir = useCallback(() => setGerir(null), []);
  const criarOficio = (o: { id: string; n: string }) => { if (S.custos && !S.custos.perfis.some((x) => x.id === o.id)) S.custos.perfis.push({ id: o.id, n: o.n, salario: null }); };
  // a equipa escolhida para vir: mostra-se a proposta de distribuição antes de aplicar
  const [distribuir, setDistribuir] = useState<EquipaObra | null>(null);
  // os dias que faltam desta obra (de hoje ao fim), para dizer se a equipa está livre
  const diasObra = useMemo(() => {
    const hoje = p.estado === "em curso" ? p.dia : 0, fim = Math.max(hoje, ...p.tasks.map((t) => t.dia + t.dur));
    const out: string[] = [];
    for (let k = hoje; k < fim; k++) { const x = dataDoDia(p, k); if (x) out.push(isoDia(x)); }
    return out;
  }, [p]);
  const ocup = useMemo(() => ocupacaoDosTecnicos(S, d.id), [S, d.id, S.deals]); // eslint-disable-line react-hooks/exhaustive-deps
  const ocupadoNoDia = useCallback((m: string, iso: string) => !!ocup.get(m)?.has(iso) || !!tecDe(m)?.feriasDatas?.includes(iso), [ocup]);
  const ocupados = (id: string) => diasObra.filter((iso) => ocupadoNoDia(id, iso)).length;
  // as horas desta obra de cada pessoa (as tarefas dela; sem horas, 8 por dia)
  const horasDe = useMemo(() => {
    const h = new Map<string, number>();
    for (const t of p.tasks) if (t.tec) h.set(t.tec, (h.get(t.tec) ?? 0) + (t.h || t.dur * 8));
    return h;
  }, [p, p.tasks]); // eslint-disable-line react-hooks/exhaustive-deps
  const emEquipa = new Set(ativas.flatMap((e) => e.membros));
  const soltos = [...new Set(p.tasks.map((t) => t.tec).filter((x): x is string => !!x))].filter((m) => !emEquipa.has(m));
  const V = useVinculos([...emEquipa, ...soltos]);
  /** A empresa do subcontratado: a equipa onde está. */
  const empresaDe = (m: string) => ativas.find((e) => e.membros.includes(m))?.nome ?? null;
  const tarefasDe = (e: EquipaObra) => p.tasks.filter((t) => t.tec && e.membros.includes(t.tec) && estadoVivo(t, p) !== "validada").length;
  const linhas: LinhaEquipa[] = ativas.map((e) => ({
    e,
    oficios: [...new Set(e.membros.flatMap((m) => oficiosDe(tecDe(m), nomesOficios)))].sort((a, b) => a.localeCompare(b, "pt", { sensitivity: "base" })),
    dias: diasDaEquipa(e.membros, diasObra, ocupadoNoDia),
    tarefas: tarefasDe(e),
    horas: e.membros.reduce((a, m) => a + (horasDe.get(m) ?? 0), 0),
    reserva: (d.obra.equipasReserva ?? []).includes(e.id),
    ...(V.pronto ? { vinc: resumoVinculo(e.membros, V.de) } : {}),
  }));
  const nestaObra = linhas.filter(naObra);
  const outras = linhas.filter((l) => !naObra(l));
  const naObraPessoas = new Set([...nestaObra.flatMap((l) => l.e.membros), ...soltos]);
  const naObraHoras = [...naObraPessoas].reduce((a, m) => a + (horasDe.get(m) ?? 0), 0);
  const naObraVinculo = V.pronto ? contagemVinculo(resumoVinculo([...naObraPessoas], V.de)) : "";
  const [filtro, setFiltro] = useState<FiltroEquipas>(FILTRO_VAZIO);
  const mostradas = filtrarEquipas(outras, filtro, nomeDe);
  const oficiosFiltro = oficiosDasEquipas(outras);
  const [aberta, setAberta] = useState<string | null>(null);
  // a equipa em foco pinta os dias dela na semana de cada pessoa; ao sair do separador, deixa de estar
  useEffect(() => () => focarEquipa(null), []);
  const foco = (l: LinhaEquipa | null) => focarEquipa(l ? { nome: l.e.nome, dia: (iso) => diaDaEquipa(l.e.membros, iso, ocupadoNoDia) } : null);

  /** Um membro: o nome, a função e as horas desta obra; quem planeia toca e abre a pessoa na janela da equipa. */
  const chipMembro = (m: string, e: EquipaObra) => {
    const t = V.de(m);
    const h = horasDe.get(m), conteudo = <>{t && <MarcaVinculo tipo={t} curta />}<span className="min-w-0 text-left">{nomeDe(m)} <span className="text-muted-foreground">· {rotuloDe(m) || "sem ofício"}{h ? ` · ${horas(h)}` : ""}</span></span></>;
    return planeia ? (
      <button type="button" onClick={() => setGerir({ equipa: e.id, pessoa: m })} aria-label={`Editar o nome e as funções de ${nomeDe(m)}`}
        className="group inline-flex min-h-11 items-center gap-1 rounded-full bg-card px-3 py-1 text-xs hover:bg-botao-suave-hover sm:min-h-9 sm:px-2.5">
        {conteudo}
        <Pencil className="h-3 w-3 text-muted-foreground opacity-60 group-hover:opacity-100" aria-hidden="true" />
      </button>
    ) : <span className="inline-flex min-h-9 items-center rounded-full bg-card px-2.5 py-1 text-xs">{conteudo}</span>;
  };

  /** Os membros pela hierarquia: cada responsável com os técnicos que lhe estão alocados por baixo («Técnicos dele»). */
  const membros = (e: EquipaObra) => (
    // 30/11 (Rúben: «a empresa, lá dentro a equipa, lá dentro o Rafael, e dentro do Rafael os técnicos dele»)
    <ul className="space-y-1.5" aria-label={`Quem está na ${e.nome}`}>
      {arvoreDaEquipa(e).map(({ id: m, tecnicos }) => {
        const aberto = aChefia?.equipa === e.id && aChefia.chefe === m;
        // quem pode passar para baixo deste: os outros de cima que não têm técnicos deles
        const livres = arvoreDaEquipa(e).filter((x) => x.id !== m && !x.tecnicos.length).map((x) => x.id);
        return (
          <li key={m}>
            <div className="flex flex-wrap items-center gap-1.5">
              <AvatarTec id={m} tam="h-7 w-7" />
              {chipMembro(m, e)}
              {planeia && (
                <button type="button" aria-expanded={aberto} onClick={() => { setErroChefia(null); setAChefia(aberto ? null : { equipa: e.id, chefe: m }); }}
                  aria-label={`Técnicos de ${nomeDe(m)}${tecnicos.length ? ` (${tecnicos.length})` : ""}: juntar ou tirar`} title={`Os técnicos de ${primeiro(nomeDe(m))}`}
                  className={cn("inline-flex min-h-11 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-primary hover:bg-primary/10 sm:min-h-9 sm:px-2", aberto && "bg-primary/10")}>
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />{tecnicos.length ? "Técnicos" : "Técnicos dele"}
                </button>
              )}
            </div>
            {tecnicos.length > 0 && (
              <ul className="ml-3 mt-1 flex flex-wrap items-center gap-1.5 border-l-2 border-primary/20 pl-2.5" aria-label={`Técnicos de ${nomeDe(m)}`}>
                <li aria-hidden="true" className="text-muted-foreground"><CornerDownRight className="h-3.5 w-3.5" /></li>
                {tecnicos.map((x) => (
                  <li key={x} className="inline-flex items-center">
                    {chipMembro(x, e)}
                    {planeia && aberto && (
                      <button type="button" aria-label={`Tirar ${nomeDe(x)} dos técnicos de ${nomeDe(m)}`} onClick={() => void gravarChefia(e, x, null)}
                        className="grid h-11 w-11 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-destructive sm:h-9 sm:w-9"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {planeia && aberto && (
              <div className="ml-3 mt-1.5 space-y-2 rounded-xl bg-card p-2.5">
                <p className="text-xs text-muted-foreground">Os técnicos de {primeiro(nomeDe(m))} aparecem por baixo dele no plano «Por técnico» e podem ficar com as microtarefas das tarefas dele.</p>
                {livres.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium">Da equipa:</span>
                    {livres.map((x) => (
                      <button key={x} type="button" onClick={() => void gravarChefia(e, x, m)} aria-label={`Pôr ${nomeDe(x)} nos técnicos de ${nomeDe(m)}`}
                        className={cn("inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-xs hover:text-primary sm:min-h-9 sm:px-2.5", SUAVE)}><Plus className="h-3 w-3" aria-hidden="true" />{nomeDe(x)}</button>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="ghost" className={cn("min-h-11 rounded-full sm:min-h-9", SUAVE)} onClick={() => setNovaPessoa({ empresa: e.id, chefe: m })}><UserPlus className="mr-1.5 h-4 w-4" aria-hidden="true" />Criar técnico de {primeiro(nomeDe(m))}</Button>
                  <Button type="button" size="sm" variant="ghost" className="min-h-11 rounded-full sm:min-h-9" onClick={() => setAChefia(null)}>Feito</Button>
                </div>
                {erroChefia && <p role="alert" className="text-xs font-medium text-destructive">{erroChefia}</p>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );

  /** Uma linha da lista: toca-se e abre os membros; «Trazer» (ou «Distribuir», «Dar tarefas») e o lápis ao lado. */
  const linha = (l: LinhaEquipa) => {
    const { e } = l, abertaAqui = aberta === e.id, id = `equipa-${e.id}`, presos = diasPresos(l);
    const acao = planeia && p.estado !== "concluída"
      ? l.tarefas ? { t: "Distribuir", aria: `Distribuir as tarefas pela ${e.nome}` } : l.reserva ? { t: "Dar tarefas", aria: `Dar tarefas à ${e.nome}` } : { t: "Trazer", aria: `Trazer a ${e.nome} para esta obra` }
      : null;
    const quemPreso = e.membros.map((m) => ({ m, n: ocupados(m) })).filter((x) => x.n > 0);
    const pessoas = `${e.membros.length} ${e.membros.length === 1 ? "pessoa" : "pessoas"}`;
    return (
      <li key={e.id} onMouseEnter={() => foco(l)} onMouseLeave={() => foco(null)}
        className={cn("rounded-xl transition-colors duration-150 motion-reduce:transition-none", naObra(l) ? "bg-primary/[0.06] hover:bg-primary/[0.09]" : "bg-muted/40 hover:bg-muted/70")}>
        <div className="flex items-center gap-1 p-1.5 sm:gap-2">
          <button type="button" aria-expanded={abertaAqui} aria-controls={id} onClick={() => setAberta(abertaAqui ? null : e.id)} onFocus={() => foco(l)} onBlur={() => foco(null)}
            aria-label={`${e.nome}, ${pessoas}${l.vinc ? ` (${contagemVinculo(l.vinc)})` : ""}. ${textoDosDias(l.dias)}`}
            className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:gap-3">
            <Avatares ids={e.membros} />
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="truncate text-[15px] font-semibold">{e.nome}</span>
                <span className="shrink-0 text-xs text-muted-foreground max-sm:hidden">{pessoas}</span>
                {l.vinc && <><MarcaVinculo tipo={l.vinc.tipo} className="max-sm:hidden" /><MarcaVinculo tipo={l.vinc.tipo} curta className="sm:hidden" /></>}
              </span>
              <span className="mt-1 flex min-w-0 flex-wrap items-center gap-1">
                {naObra(l)
                  ? <span className="text-xs font-medium text-primary">{l.tarefas ? `${l.tarefas} ${l.tarefas === 1 ? "tarefa" : "tarefas"} · ${horas(l.horas)} nesta obra` : "De reserva nesta obra"}</span>
                  : <Etiquetas oficios={l.oficios} />}
                <span className="ml-1 sm:hidden"><BarraDias dias={l.dias} /></span>
              </span>
            </span>
            {l.dias.length > 0 && (
              <span className="hidden shrink-0 flex-col items-end gap-1 sm:flex">
                <BarraDias dias={l.dias} />
                <span className={cn("text-[11px] tabular-nums", presos ? "text-amber-800 dark:text-amber-300" : "text-success")}>{textoCurtoDosDias(l.dias)}</span>
              </span>
            )}
            <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none", abertaAqui && "rotate-180")} aria-hidden="true" />
          </button>
          {acao && (
            <Button type="button" size="sm" variant="ghost" aria-label={acao.aria} onClick={() => setDistribuir(e)}
              className="min-h-11 shrink-0 rounded-full bg-primary/10 px-4 text-primary hover:bg-primary/15 hover:text-primary">{acao.t}</Button>
          )}
          {planeia && (
            <Button type="button" size="sm" variant="ghost" className="hidden min-h-11 min-w-11 shrink-0 rounded-full sm:inline-flex" aria-label={`Gerir a ${e.nome}: quem está, juntar ou criar`} onClick={() => setGerir({ equipa: e.id })}>
              <Pencil className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>
        <AnimatePresence initial={false}>
          {abertaAqui && (
            <motion.div key="membros" id={id} className="overflow-hidden"
              initial={reduzir ? { opacity: 0 } : { height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={reduzir ? { opacity: 0 } : { height: 0, opacity: 0 }}
              transition={{ duration: reduzir ? 0 : 0.2, ease: "easeOut" }}>
              <div className="space-y-2.5 px-3 pb-3 pt-1">
                <p className={cn("text-xs", quemPreso.length ? "text-amber-800 dark:text-amber-300" : "text-success")}>
                  {quemPreso.length ? `${quemPreso.map((x) => `${primeiro(nomeDe(x.m))} ocupado ${x.n} ${x.n === 1 ? "dia" : "dias"}`).join(", ")} nos dias desta obra` : textoDosDias(l.dias)}
                </p>
                {membros(e)}
                {planeia && (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="ghost" className={cn("min-h-11 rounded-full sm:hidden", SUAVE)} aria-label={`Gerir a ${e.nome}`} onClick={() => setGerir({ equipa: e.id })}>
                      <Pencil className="mr-1.5 h-4 w-4" aria-hidden="true" />Gerir a equipa
                    </Button>
                    {l.reserva && !l.tarefas && <Button type="button" size="sm" variant="ghost" className="min-h-11 rounded-full" onClick={() => run(() => { A.equipaReserva(d.id, e, false); })}>Tirar da reserva</Button>}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </li>
    );
  };

  return (
    <section aria-label="As equipas" className="space-y-4 rounded-2xl bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[15px] font-semibold"><Users className="h-4 w-4 text-primary" aria-hidden="true" />As equipas</p>
          <p className="text-sm text-muted-foreground">Quem vai sempre junto. Toque numa equipa para ver quem está.</p>
        </div>
        {planeia && (
          <div className="flex flex-wrap gap-1.5 sm:gap-2">
            <Button type="button" variant="ghost" className={cn("min-h-11 rounded-full", SUAVE)} onClick={() => setNovaPessoa(true)}><UserPlus className="mr-1.5 h-4 w-4" aria-hidden="true" />Novo subcontratado</Button>
            {/* 4/12 (Rúben: «porque não temos a tab de equipas pronta a criar acessos à plataforma»): os acessos vivem em Equipas de obra */}
            <Button type="button" variant="ghost" className={cn("min-h-11 rounded-full", SUAVE)} aria-label="Acessos à Olyvia" onClick={() => irPara("/equipas-obra#acessos")}><KeyRound className="mr-1.5 h-4 w-4" aria-hidden="true" /><span>Acessos<span className="max-sm:hidden"> à Olyvia</span></span></Button>
            <Button type="button" variant="ghost" className={cn("min-h-11 rounded-full text-primary hover:text-primary", SUAVE)} onClick={() => setEditar("nova")}><Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />Nova equipa</Button>
          </div>
        )}
      </div>

      {editar && <EditarEquipa equipa={editar === "nova" ? null : editar} fechar={() => setEditar(null)} />}

      {/* «Juntar uma equipa» (mais abaixo, no separador): escolher qual */}
      {pedirEquipa && !distribuir && (
        <div className="space-y-2 rounded-xl bg-primary/[0.05] p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[15px] font-semibold">Que equipa vem para esta obra?</p>
            <button type="button" aria-label="Fechar" onClick={fecharPedido} className="grid h-11 w-11 place-items-center rounded-lg hover:bg-muted"><X className="h-4 w-4" /></button>
          </div>
          {!ativas.length ? <p className="text-sm text-muted-foreground">Ainda não há equipas: crie uma com «Nova equipa».</p> : (
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {ativas.map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => setDistribuir(e)} className="flex min-h-12 w-full items-center justify-between gap-2 rounded-xl bg-card px-3 text-left text-sm hover:bg-primary/[0.06]">
                    <span className="min-w-0"><span className="block font-semibold">{e.nome}</span><span className="block truncate text-xs text-muted-foreground">{e.membros.map((m) => primeiro(nomeDe(m))).join(", ")}</span></span>
                    <span className="text-xs text-primary">Ver a distribuição</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {distribuir && <DistribuirEquipa ctx={ctx} d={d} equipa={distribuir} fechar={() => { setDistribuir(null); fecharPedido?.(); }} />}

      {/* primeiro, quem já está nesta obra */}
      {nestaObra.length > 0 || soltos.length > 0 ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold">Nesta obra <span className="font-normal text-muted-foreground">· {naObraPessoas.size} {naObraPessoas.size === 1 ? "pessoa" : "pessoas"}{naObraHoras > 0 ? ` · ${horas(naObraHoras)}` : ""}{naObraVinculo ? ` · ${naObraVinculo}` : ""}</span></p>
          <ul className="space-y-1.5" aria-label="As equipas nesta obra">
            {nestaObra.map(linha)}
            {soltos.length > 0 && (
              <li className="rounded-xl bg-primary/[0.06] p-3">
                <p className="mb-2 text-xs font-medium text-muted-foreground">Sem equipa</p>
                <ul className="flex flex-wrap gap-1.5" aria-label="Nesta obra sem equipa">
                  {soltos.map((m) => (
                    <li key={m} className="inline-flex min-h-9 items-center gap-2 rounded-full bg-card py-1 pl-1 pr-3 text-xs">
                      <AvatarTec id={m} tam="h-7 w-7" />
                      <span><span className="font-medium">{nomeDe(m)}</span> <span className="text-muted-foreground">· {rotuloDe(m) || "sem ofício"} · {horas(horasDe.get(m) ?? 0)}</span></span>
                      {V.de(m) && <MarcaVinculo tipo={V.de(m)!} empresa={empresaDe(m)} />}
                    </li>
                  ))}
                </ul>
              </li>
            )}
          </ul>
        </div>
      ) : ativas.length > 0 && (
        <p className="rounded-xl bg-primary/[0.05] px-4 py-3 text-sm text-muted-foreground">Ainda ninguém nesta obra. Traga uma equipa da lista: «Trazer» propõe quem faz cada tarefa, antes de aplicar.</p>
      )}

      {!ativas.length && !editar ? (
        <p className="rounded-xl bg-muted/40 px-4 py-3 text-sm text-muted-foreground">Ainda não há equipas. Crie a primeira com «Nova equipa»: um nome e quem vai sempre junto.</p>
      ) : outras.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-semibold">{nestaObra.length ? "As outras equipas" : "Todas as equipas"} <span className="font-normal text-muted-foreground">· {outras.length}</span></p>
          {outras.length > 3 && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative min-w-0 flex-1 basis-60">
                <span className="sr-only">Procurar uma equipa</span>
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <input type="search" value={filtro.q} onChange={(ev) => setFiltro((f) => ({ ...f, q: ev.target.value }))} placeholder="Procurar equipa, pessoa ou ofício"
                  className="h-11 w-full rounded-full border border-input bg-background pl-10 pr-3 text-[15px] outline-none transition-shadow placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25" />
              </label>
              <div role="group" aria-label="Filtrar e ordenar as equipas" className="flex items-center gap-1.5 sm:flex-wrap max-sm:-mx-1 max-sm:w-[calc(100%+0.5rem)] max-sm:overflow-x-auto max-sm:px-1 max-sm:pb-1">
                {V.pronto && (["todos", "interno", "sub"] as const).map((k) => (
                  <Chip key={k} on={filtro.vinculo === k} onClick={() => setFiltro((f) => ({ ...f, vinculo: k }))}>{{ todos: "Todos", interno: "Internos", sub: "Subcontratados" }[k]}</Chip>
                ))}
                <Chip on={filtro.livres} onClick={() => setFiltro((f) => ({ ...f, livres: !f.livres }))}>Livres nestes dias</Chip>
                <Chip on={filtro.ordem === "livres"} onClick={() => setFiltro((f) => ({ ...f, ordem: f.ordem === "livres" ? "equipas" : "livres" }))}>Mais livres primeiro</Chip>
                {oficiosFiltro.length > 1 && (
                  <select aria-label="Ofício" value={filtro.oficio ?? ""} onChange={(ev) => setFiltro((f) => ({ ...f, oficio: ev.target.value || null }))}
                    className={cn("h-11 max-w-[13rem] shrink-0 rounded-full border border-input px-3 text-sm outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25", filtro.oficio ? "bg-primary/10 font-medium text-primary" : "bg-background")}>
                    <option value="">Todos os ofícios</option>
                    {oficiosFiltro.map((o) => <option key={o} value={o}>{maiuscula(o)}</option>)}
                  </select>
                )}
              </div>
            </div>
          )}
          {mostradas.length ? <ul className="space-y-1.5" aria-label="As outras equipas">{mostradas.map(linha)}</ul> : (
            <p className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
              {filtro.vinculo !== "todos" && !outras.some((l) => l.vinc?.[filtro.vinculo as "interno" | "sub"])
                ? filtro.vinculo === "sub"
                  ? "Ainda ninguém está marcado como subcontratado no RH. Fica assim quem tem um cargo de subempreiteiro ou um contrato de prestação de serviços."
                  : "Ainda ninguém está marcado como interno no RH. Fica assim quem tem a entidade legal ou um contrato de trabalho."
                : "Nenhuma equipa com estes filtros."}
              {temFiltro(filtro) && <button type="button" className="min-h-11 rounded-full px-3 font-medium text-primary hover:bg-primary/10" onClick={() => setFiltro(FILTRO_VAZIO)}>Limpar os filtros</button>}
            </p>
          )}
        </div>
      )}
      {gerir && (
        <Suspense fallback={null}>
          <GerirEquipa key={`${gerir.equipa}:${gerir.pessoa ?? ""}`} equipaId={gerir.equipa} pessoa={gerir.pessoa} fechar={fecharGerir} oficios={oficiosDoCatalogo}
            diasOcupados={ocupados} aoMudarTecnico={juntarTecnico} aoCriarOficio={criarOficio} />
        </Suspense>
      )}
      {novaPessoa && (
        <Suspense fallback={null}>
          <NovaPessoaRh aberto fechar={() => setNovaPessoa(false)} oficios={oficiosDoCatalogo} aoCriarTecnico={juntarTecnico}
            dentroDe={typeof novaPessoa === "object" ? { ...novaPessoa, nome: nomeDe(novaPessoa.chefe) } : undefined}
            aoCriarOficio={criarOficio} />
        </Suspense>
      )}
    </section>
  );
}

/** A proposta de distribuição: cada tarefa por começar com o membro que a faz (pelo ofício; sem ninguém do ofício, um membro sem ofício,
 *  marcado; sem nenhum, a tarefa fica com quem tinha). O gestor troca o que quiser e aplica tudo de uma vez (um só «anular»). */
function DistribuirEquipa({ ctx, d, equipa, fechar }: { ctx: Ctx; d: Negocio; equipa: EquipaObra; fechar: () => void }) {
  const { A, run } = ctx;
  const p = d.obra.plano!;
  // 29/11 (Rúben): as tarefas que estão com outra equipa ficam com ela; só com a caixa marcada é que passam para esta
  const [tirarDeOutras, setTirarDeOutras] = useState(false);
  const proposta = useMemo(() => propostaDeEquipa(p, equipa.membros, { tirarDeOutras }), [p, equipa.membros, tirarDeOutras]);
  const deOutras = useMemo(() => {
    const ja = new Set(propostaDeEquipa(p, equipa.membros).map((x) => x.ti));
    const L = propostaDeEquipa(p, equipa.membros, { tirarDeOutras: true }).filter((x) => !ja.has(x.ti));
    return { n: L.length, equipas: [...new Set(L.map((x) => (x.de ? equipaDe(x.de)?.nome : null)).filter((x): x is string => !!x))] };
  }, [p, equipa.membros]);
  const [trocas, setEscolha] = useState<Record<number, string>>({});
  const escolha: Record<number, string> = Object.fromEntries(proposta.map((x) => [x.ti, trocas[x.ti] ?? x.para]));
  const reserva = (d.obra.equipasReserva ?? []).includes(equipa.id);
  const horas = equipa.membros.map((m) => ({ m, h: proposta.filter((x) => escolha[x.ti] === m).reduce((a, x) => a + x.h, 0) }));
  const muda = proposta.filter((x) => escolha[x.ti] !== x.de).length, fora = proposta.filter((x) => !x.doOficio).length;
  const aplicar = () => { run(() => { A.associarEquipa(d.id, equipa, proposta.map((x) => ({ ti: x.ti, para: escolha[x.ti] }))); if (reserva) A.equipaReserva(d.id, equipa, false); }); fechar(); };
  const entrarReserva = () => { run(() => { A.equipaReserva(d.id, equipa, true); }); fechar(); };
  return (
    <div aria-label={`Distribuir as tarefas pela ${equipa.nome}`} className="space-y-3 rounded-xl bg-primary/[0.05] p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold">A {equipa.nome} nesta obra: a distribuição proposta</p>
          <p className="text-sm text-muted-foreground">{proposta.length} {proposta.length === 1 ? "tarefa por começar" : "tarefas por começar"} · {muda} {muda === 1 ? "muda" : "mudam"} de pessoa{fora ? ` · ${fora} sem ninguém do ofício na equipa (vão para quem não tem ofício)` : ""}. Só as tarefas que a equipa faz; as outras ficam com quem as tinha. Troque o que quiser antes de aplicar.</p>
        </div>
        <button type="button" aria-label="Fechar" onClick={fechar} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg hover:bg-muted"><X className="h-4 w-4" /></button>
      </div>
      <ul className="flex flex-wrap gap-1.5" aria-label="Horas de cada um">
        {horas.map(({ m, h }) => <li key={m} className="rounded-full bg-card px-2.5 py-1 text-xs ring-1 ring-border">{nomeDe(m).split(" ")[0]} · {oficioDe(m) || "sem ofício"} · <span className="font-semibold tabular-nums">{Math.round(h * 10) / 10} h</span></li>)}
      </ul>
      {deOutras.n > 0 && (
        <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-1 text-sm">
          <input type="checkbox" checked={tirarDeOutras} onChange={(ev) => { setTirarDeOutras(ev.target.checked); setEscolha({}); }} className="h-4 w-4 accent-[hsl(var(--primary))]" />
          Passar também {deOutras.n === 1 ? "a tarefa que está" : `as ${deOutras.n} tarefas que estão`} com {deOutras.equipas.length ? deOutras.equipas.map((x) => `a ${x}`).join(", ") : "outras equipas"}
        </label>
      )}
      {!proposta.length ? <p className="text-sm text-muted-foreground">{deOutras.n && !tirarDeOutras
        ? `O que esta equipa faz já está com ${deOutras.equipas.length ? deOutras.equipas.map((x) => `a ${x}`).join(", ") : "outras equipas"}. Pode entrar na obra como reserva, sem tarefas.`
        : `Nesta obra não há tarefas por começar do que esta equipa faz (${[...new Set(equipa.membros.map(oficioDe).filter(Boolean))].join(", ") || "sem ofícios"}). Pode entrar como reserva.`}</p> : (
        <ul className="max-h-[50vh] divide-y divide-border overflow-y-auto rounded-xl bg-card">
          {proposta.map((x) => (
            <li key={x.ti} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">{nomeNoPlano(p, p.tasks[x.ti])}<span className="text-xs text-muted-foreground"> · {Math.round(x.h * 10) / 10} h{x.de ? ` · era ${nomeDe(x.de).split(" ")[0]}` : ""}</span>
                {!x.doOficio && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/30 dark:text-amber-200">sem o ofício</span>}</span>
              <select aria-label={`Quem faz ${p.tasks[x.ti].nome}`} value={escolha[x.ti]} onChange={(e) => setEscolha((o) => ({ ...o, [x.ti]: e.target.value }))}
                className="min-h-9 rounded-lg border border-input bg-background px-2 text-sm">
                {equipa.membros.map((m) => <option key={m} value={m}>{nomeDe(m)}{oficioDe(m) ? ` · ${oficioDe(m)}` : ""}</option>)}
              </select>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" className="min-h-10" onClick={fechar}>Cancelar</Button>
        {!reserva && <Button type="button" variant="outline" className="min-h-10" onClick={entrarReserva}>Entrar como reserva (sem tarefas)</Button>}
        <Button type="button" className="min-h-10" disabled={!muda} onClick={aplicar}>Aplicar a distribuição{muda ? ` (${muda})` : ""}</Button>
      </div>
    </div>
  );
}

/** Criar ou editar uma equipa: o nome e os membros (quem já está noutra equipa ativa não aparece). Grava como a área «Equipas de obra». */
function EditarEquipa({ equipa, fechar }: { equipa: EquipaObra | null; fechar: () => void }) {
  const [nome, setNome] = useState(equipa?.nome ?? "");
  const [membros, setMembros] = useState<string[]>(equipa?.membros ?? []);
  const [erro, setErro] = useState<string | null>(null);
  const [aGravar, setAGravar] = useState(false);
  const noutras = new Set(lerEquipasObra().filter((e) => e.ativa && e.id !== equipa?.id).flatMap((e) => e.membros));
  const pessoas = TECS.filter((x) => !noutras.has(x.id)).sort((a, b) => (a.sk ?? "").localeCompare(b.sk ?? "") || a.n.localeCompare(b.n));
  const gravar = async (desativar = false) => {
    setAGravar(true); setErro(null);
    const org = orgDoModoReal();
    const esta: EquipaObra = { id: equipa?.id ?? `eq-${Date.now().toString(36)}`, nome: nome.trim(), membros, ativa: !desativar, ...(equipa?.chefias ? { chefias: equipa.chefias } : {}) };
    const L = equipa ? lerEquipasObra().map((e) => (e.id === equipa.id ? esta : e)) : [...lerEquipasObra(), esta];
    const e = await guardarEquipasObra(org ? supabase : null, org, L);
    setAGravar(false);
    if (e) setErro(e); else fechar();
  };
  return (
    <div className="space-y-3 rounded-xl bg-primary/[0.05] p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[15px] font-semibold">{equipa ? `Editar a ${equipa.nome}` : "Nova equipa"}</p>
        <button type="button" aria-label="Fechar" onClick={fechar} className="grid h-10 w-10 place-items-center rounded-lg hover:bg-muted"><X className="h-4 w-4" /></button>
      </div>
      <input autoFocus value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome (ex.: Equipa do Laureano)" aria-label="Nome da equipa"
        className="h-11 w-full rounded-xl border border-input bg-background px-3 text-[15px] outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25" />
      <p className="text-sm text-muted-foreground">Quem vai sempre junto ({membros.length} {membros.length === 1 ? "escolhido" : "escolhidos"}):</p>
      <ul className="grid max-h-64 gap-1 overflow-y-auto sm:grid-cols-2">
        {pessoas.map((x) => {
          const on = membros.includes(x.id);
          return (
            <li key={x.id}>
              <button type="button" aria-pressed={on} onClick={() => setMembros((m) => (on ? m.filter((y) => y !== x.id) : [...m, x.id]))}
                className={cn("flex min-h-11 w-full items-center gap-3 rounded-xl border px-3 text-left text-sm", on ? "border-primary bg-primary/[0.06]" : "border-transparent hover:bg-muted")}>
                <span aria-hidden="true" className={cn("grid h-5 w-5 shrink-0 place-items-center rounded border", on ? "border-primary bg-primary text-primary-foreground" : "border-input")}>{on && <Check className="h-3.5 w-3.5" />}</span>
                <span className="min-w-0 flex-1 truncate">{x.n} <span className="text-muted-foreground">· {funcaoNaObra(x) || "sem ofício"}</span></span>
              </button>
            </li>
          );
        })}
      </ul>
      {erro && <p role="alert" className="text-sm font-medium text-destructive">{erro}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {equipa && <Button type="button" variant="ghost" className="min-h-10 text-destructive" disabled={aGravar} onClick={() => void gravar(true)}>Desfazer a equipa</Button>}
        <Button type="button" variant="ghost" className="min-h-10" onClick={fechar}>Cancelar</Button>
        <Button type="button" className="min-h-10" disabled={!nome.trim() || membros.length < 1 || aGravar} onClick={() => void gravar()}>{aGravar ? "A gravar…" : equipa ? "Guardar" : "Criar a equipa"}</Button>
      </div>
    </div>
  );
}
