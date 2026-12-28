// «Cobranças» da BMG Services (23/12/2026): o dinheiro de todos os meses num só ecrã. Primeiro quem diz que já pagou, depois os atrasos,
// depois o que ainda está no prazo. As avenças e os trabalhos extra entram sozinhos; a fatura certificada emite-se no TOConline.
import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useClientes, useEscopoBms } from "@/hooks/bms/useBms";
import { useCobrancas } from "@/hooks/bms/useCobrancasBms";
import { useDocumentosToc, useEstadoToc } from "@/hooks/bms/useToconlineBms";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { hoje } from "../contratos/regrasContratos";
import { Festa, useFesta } from "../jogo/Festa";
import { BotaoPrincipal, BotaoSecundario, CARTAO, Cabecalho, Carregando, ErroLeitura, Pastilhas, TOM, Vazio, ordem, type Tom } from "../pecas";
import { avencaPorMes } from "../gestao/contasGestao";
import { InstrucoesPagamento } from "../percurso/JanelasVenda";
import { cadaQuanto, dinheiro, type Periodicidade } from "../percurso/regrasPercurso";
import { JanelaCobranca, JanelaLigarCobranca, JanelaNovaCobranca } from "./JanelasCobranca";
import { ComprasToconline } from "./ComprasToconline";
import { CartaoToconline } from "./LigacaoToconline";
import { LinhaCobranca } from "./LinhaCobranca";
import { gruposPorTratar, mesesDaPeriodicidade, numerosDasCobrancas, porLigar, procurar, textoDaFalha, type ContratoCobrado } from "./regrasCobrancas";
import { estadoDoDocumento, estaLigado } from "./regrasToconline";

type Vista = "tratar" | "recebidas" | "anuladas" | "pagar";
const LIMITE = 60, LIGAR = 3;

export function PaginaCobrancas() {
  const { ehMae, pronto } = useEscopoBms(), navigate = useNavigate(), dia = hoje();
  const q = useCobrancas(), clientes = useClientes(), toc = useEstadoToc().data?.estado, docs = useDocumentosToc();
  const [params, setParams] = useSearchParams(), so = params.get("cliente");
  const [vista, setVista] = useState<Vista>("tratar"), [texto, setTexto] = useState(""), [aberta, setAberta] = useState<string | null>(null), [nova, setNova] = useState(false), [ligar, setLigar] = useState<ContratoCobrado | null>(null), [todas, setTodas] = useState(false), [todasPorLigar, setTodasPorLigar] = useState(false);
  const { quando, festejar } = useFesta();
  const nome = useMemo(() => new Map((clientes.data ?? []).map((c) => [c.id, c.nome])), [clientes.data]);
  const documentos = useMemo(() => new Map((docs.data ?? []).map((d) => [d.fatura_id, d])), [docs.data]);
  const tudo = useMemo(() => (q.data?.cobrancas ?? []).filter((c) => !so || c.cliente_id === so), [q.data, so]), contratos = useMemo(() => (q.data?.contratos ?? []).filter((c) => !so || c.cliente_id === so), [q.data, so]);
  const achadas = procurar(tudo, texto, (id) => nome.get(id));
  const n = numerosDasCobrancas(tudo, contratos, dia), grupos = gruposPorTratar(achadas, dia), semCobrar = contratos.filter((c) => porLigar(c, dia)).sort((a, b) => Number(b.valor_avenca) - Number(a.valor_avenca)), porCobrar = semCobrar.reduce((s, c) => s + (avencaPorMes(c) ?? 0), 0), mostraLigar = todasPorLigar || semCobrar.length <= LIGAR + 1 ? semCobrar : semCobrar.slice(0, LIGAR);
  const pagas = achadas.filter((c) => c.estado === "paga").sort((a, b) => (b.paga_em ?? "").localeCompare(a.paga_em ?? "")), anuladas = achadas.filter((c) => c.estado === "anulada").sort((a, b) => (b.anulada_em ?? "").localeCompare(a.anulada_em ?? ""));
  const viva = aberta ? (q.data?.cobrancas ?? []).find((c) => c.id === aberta) : undefined, primeiro = !!viva?.contrato_id && (q.data?.contratos ?? []).some((k) => k.id === viva.contrato_id && k.estado === "assinado");
  if (!pronto) return <Carregando />;
  if (!ehMae) return <Vazio titulo="As cobranças são da BMG Services." />;

  const caixas: { nome: string; valor: string; nota?: string; tom: Tom }[] = [
    { nome: "Em atraso", valor: dinheiro(n.emAtraso), nota: n.nAtraso ? `${n.nAtraso} ${n.nAtraso === 1 ? "pagamento" : "pagamentos"}` : "Nada em atraso", tom: n.nAtraso ? "alerta" : "ok" },
    { nome: "Por receber", valor: dinheiro(n.porReceber), nota: "Com o que está em atraso", tom: "azul" },
    { nome: "Recebido este mês", valor: dinheiro(n.recebidoMes), tom: "menta" },
    { nome: "Avenças por mês", valor: dinheiro(n.porMes), nota: "Sem IVA", tom: "lilas" },
  ];
  const lista = (l: typeof tudo) => <ul className="space-y-3">{(todas ? l : l.slice(0, LIMITE)).map((c, i) => <LinhaCobranca key={c.id} cobranca={c} nome={nome.get(c.cliente_id) ?? "Cliente"} dia={dia} i={Math.min(i, 12)} ver={c.estado !== "anulada" && !!estadoDoDocumento(documentos.get(c.id), dia)?.ver} abrir={() => setAberta(c.id)} />)}{!todas && l.length > LIMITE ? <li className="flex justify-center"><BotaoSecundario type="button" onClick={() => setTodas(true)}>Ver mais {l.length - LIMITE}</BotaoSecundario></li> : null}</ul>;
  return (
    <div className="space-y-6">
      <Festa quando={quando} />
      <Cabecalho titulo="Cobranças" descricao={so ? `Só ${nome.get(so) ?? "este cliente"}` : "O que os clientes têm a pagar. A fatura emite-se no TOConline."}
        acoes={q.data && !q.data.semSql ? <>
          {so ? <BotaoSecundario onClick={() => setParams({}, { replace: true })}>Ver todos os clientes</BotaoSecundario> : null}
          <BotaoPrincipal onClick={() => setNova(true)}><Plus className="h-5 w-5" aria-hidden="true" />Nova cobrança</BotaoPrincipal>
        </> : undefined} />
      {q.error ?? clientes.error ? <ErroLeitura erro={q.error ?? clientes.error} /> : null}
      {q.isLoading ? <Carregando texto="A ver as contas…" /> : !q.data ? null : q.data.semSql ? (
        <Vazio titulo="Falta ligar as cobranças" texto="Assim que o SQL «BMG 11» correr na base, as avenças passam a cobrar-se sozinhas todos os meses e aparecem aqui." />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {caixas.map((c, i) => (
              <div key={c.nome} style={ordem(i)} className={cn("bms-entra min-w-0 rounded-[1.75rem] px-4 py-4 sm:px-5", TOM[c.tom])}>
                <dt className="text-[13px] font-semibold">{c.nome}</dt>
                <dd className="break-words text-xl font-bold tabular-nums leading-tight sm:text-2xl">{c.valor}</dd>
                {c.nota ? <dd className="mt-0.5 text-xs font-medium">{c.nota}</dd> : null}
              </div>
            ))}
          </dl>

          <CartaoToconline cobrancas={tudo} documentos={documentos} nome={(id) => nome.get(id) ?? "Cliente"} abrir={setAberta} />
          {docs.error && !docs.data ? <ErroLeitura erro={docs.error} /> : null}

          {!so && q.data.falhas.length ? (
            <section aria-label="O que não se conseguiu cobrar" className={cn("bms-entra space-y-3 rounded-[1.75rem] p-4 sm:p-5", TOM.alerta)}>
              <div><h2 className="text-lg font-bold">{q.data.falhas.length === 1 ? "Uma cobrança falhou" : `${q.data.falhas.length} cobranças falharam`}</h2><p className="text-sm">Volta a tentar-se todas as noites. Até lá, podes criar a cobrança à mão.</p></div>
              <ul className="space-y-2">
                {q.data.falhas.map((f) => <li key={f.tipo + f.alvo} className="rounded-3xl bg-card p-3 px-4 text-foreground"><span className="block break-words font-bold">{f.nome ?? "Todas as avenças"}</span><span className="block text-sm text-muted-foreground">{textoDaFalha(f)}</span><span className="mt-1 block break-words text-xs text-muted-foreground">{f.erro}</span></li>)}
              </ul>
            </section>
          ) : null}

          {semCobrar.length ? (
            <section aria-label="Avenças que ninguém está a cobrar" className={cn("bms-entra space-y-3 rounded-[1.75rem] p-4 sm:p-5", TOM.aviso)}>
              <div><h2 className="text-lg font-bold">{semCobrar.length === 1 ? "Há uma avença que ninguém está a cobrar" : `Há ${semCobrar.length} avenças que ninguém está a cobrar`}</h2><p className="text-sm">São contratos em papel. Liga cada um e o pagamento passa a aparecer sozinho.{porCobrar ? ` Juntas são ${dinheiro(porCobrar)} por mês.` : ""}</p></div>
              <ul className="space-y-2">
                {mostraLigar.map((k) => { const m = mesesDaPeriodicidade(k.periodicidade_pagamento); return (
                  <li key={k.id} className="flex flex-wrap items-center gap-3 rounded-3xl bg-card p-3 pl-4 text-foreground">
                    <span className="min-w-0 flex-1 basis-44"><span className="block break-words font-bold">{nome.get(k.cliente_id) ?? "Cliente"}</span><span className="block break-words text-sm text-muted-foreground">{k.titulo} · {dinheiro(Number(k.valor_avenca))} {m ? cadaQuanto(k.periodicidade_pagamento!.trim().replace(/^./, (x) => x.toUpperCase()) as Periodicidade) : k.periodicidade_pagamento ?? ""}</span></span>
                    <BotaoSecundario type="button" onClick={() => setLigar(k)} aria-label={`Cobrar: ${k.titulo}`} className="max-sm:w-full">Cobrar</BotaoSecundario>
                  </li>
                ); })}
              </ul>
              {mostraLigar.length < semCobrar.length ? <BotaoSecundario type="button" onClick={() => setTodasPorLigar(true)} className="max-sm:w-full">Ver mais {semCobrar.length - mostraLigar.length}</BotaoSecundario> : null}
            </section>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <Pastilhas rotulo="O que mostrar" valor={vista} aoMudar={(x: Vista) => { setVista(x); setTodas(false); }} opcoes={[{ id: "tratar" as const, nome: "Por tratar", n: grupos.reduce((s, g) => s + g.itens.length, 0) }, { id: "recebidas" as const, nome: "Recebidas", n: pagas.length }, ...(anuladas.length || vista === "anuladas" ? [{ id: "anuladas" as const, nome: "Anuladas", n: anuladas.length }] : []), ...(!so && ((estaLigado(toc) && toc.pode) || vista === "pagar") ? [{ id: "pagar" as const, nome: "A pagar" }] : [])]} />
            <div className="relative min-w-0 flex-1 basis-56 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input type="search" aria-label="Procurar nas cobranças" placeholder="Cliente ou número da fatura" value={texto} onChange={(e) => setTexto(e.target.value)} className="h-11 rounded-full border-0 bg-card pl-10 shadow-sm" />
            </div>
          </div>

          {vista === "pagar" ? <ComprasToconline texto={texto} /> : vista === "tratar" ? grupos.length ? grupos.map((g) => (
            <section key={g.id} aria-label={g.nome} className="space-y-3"><h2 className="px-1 text-lg font-semibold">{g.nome} <span className="text-muted-foreground">{g.itens.length}</span></h2>{lista(g.itens)}</section>
          )) : texto ? <Vazio titulo="Não se encontrou nada." /> : q.data.falhas.length ? null : (
            <div className={cn(CARTAO, "bms-entra flex flex-col items-center gap-3 px-6 py-12 text-center")}>
              <Predio semente="contas-em-dia" humor="feliz" className="h-28" /><h2 className="text-2xl font-semibold">Contas em dia</h2>
              <p className="max-w-md text-[15px] text-muted-foreground">O próximo pagamento de cada avença aparece dez dias antes.</p>
            </div>
          ) : (vista === "recebidas" ? pagas : anuladas).length ? lista(vista === "recebidas" ? pagas : anuladas) : <Vazio titulo={texto ? "Não se encontrou nada." : "Ainda não há nada aqui."} texto={texto ? undefined : "Aqui fica o último ano."} />}

          {so ? null : <div className="max-w-xl"><InstrucoesPagamento /></div>}
        </>
      )}
      {viva ? <JanelaCobranca key={viva.id} cobranca={viva} nome={nome.get(viva.cliente_id) ?? "Cliente"} primeiro={primeiro} fechar={() => setAberta(null)} comecou={(id) => { festejar(); window.setTimeout(() => navigate(`/bmg/clientes/${id}`), 1100); }} /> : null}
      {nova ? <JanelaNovaCobranca clienteId={so ?? undefined} fechar={() => setNova(false)} /> : null}
      {ligar ? <JanelaLigarCobranca contrato={ligar} nome={nome.get(ligar.cliente_id) ?? "Cliente"} fechar={() => setLigar(null)} /> : null}
    </div>
  );
}
