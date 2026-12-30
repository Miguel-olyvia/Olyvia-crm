// Entre o «aceito» do cliente e a assinatura: a equipa confere a proposta aceite, completa os dados das duas partes e escolhe as cláusulas.
// O contrato vê-se escrever ao lado. As linhas, os valores e as condições são os que o cliente aceitou e não se mudam aqui.
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Building2, Check, FileText, ListChecks, Loader2, Plus, RotateCcw, Save, Send, Trash2, Users, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { mensagemErro, useClientes, useEdificio } from "@/hooks/bms/useBms";
import { useGravarModelos, useModelosBms, type Modelos } from "@/hooks/bms/useOrcamentoBms";
import { useContratoAPreparar, usePrepararContrato, type ContratoAPreparar } from "@/hooks/bms/usePercursoBms";
import { SERVICOS, type Negocio, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { Predio } from "../../Predio";
import { JANELA, JanelaForm } from "../../contratos/JanelaForm";
import { dataPorExtenso } from "../../contratos/regrasContratos";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, CARTAO, Campo, Carregando, Pastilhas, TOM } from "../../pecas";
import { diaLisboa } from "../../tarefas/regrasTarefas";
import { BlocoServico } from "../DocumentoProposta";
import { TextoContrato } from "../PercursoCliente";
import { Ordenavel, Peca, PegaArrastar, aArrastar } from "../orcamento/Arrastar";
import { novoId } from "../orcamento/contas";
import { cadaQuanto, comIva, dinheiro, eUnica } from "../regrasPercurso";
import { EMPRESA_BASE, MINUTA_BASE, VARIAVEIS, bocados, clausulasQueEntram, conferirProposta, escrever, minutaPara, nifValido, oQueFaltaNoContrato, paraEscrever, paraGuardar, soNif, valoresDasVariaveis, type Clausula, type Minuta, type OndeFalta, type Partes } from "./minuta";

type Passo = "proposta" | "partes" | "clausulas";
const PASSOS: readonly { id: Passo; nome: string; Icone: LucideIcon }[] = [{ id: "proposta", nome: "Conferir", Icone: ListChecks }, { id: "partes", nome: "As partes", Icone: Users }, { id: "clausulas", nome: "O contrato", Icone: FileText }];
const PASSO_DE: Record<OndeFalta, Passo> = { empresa: "partes", cliente: "partes", clausulas: "clausulas" };
interface Escrito { partes: Partes; clausulas: Clausula[]; minuta: string }
/** O que se escreveu e ainda não seguiu, enquanto a página está aberta. Tem NIF e moradas: não se guarda no computador. */
const aMeio = new Map<string, Escrito>();

export function JanelaPreparar({ negocio: n, contratoId, fechar, voltar, feito }: { negocio: Negocio; contratoId: string; fechar: () => void; voltar?: () => void; feito: () => void }) {
  const c = useContratoAPreparar(contratoId), modelos = useModelosBms(), clientes = useClientes(), edificio = useEdificio(n.edificio_id ?? undefined);
  const erro = [c, modelos, clientes].find((q) => q.error && q.data === undefined)?.error ?? null;
  if (erro || !c.data || !modelos.data || !clientes.data || (n.edificio_id && edificio.isLoading)) {
    return (
      <JanelaForm semGravar larga titulo="Preparar o contrato" etiqueta={n.titulo} erro={erro ? mensagemErro(erro) : null} aGravar={false} aoSubmeter={() => undefined} fechar={fechar} voltar={voltar}>
        {erro ? <BotaoSecundario type="button" onClick={() => { void c.refetch(); void modelos.refetch(); void clientes.refetch(); }}>Tentar outra vez</BotaoSecundario> : <Carregando texto="A abrir o que o cliente aceitou…" />}
      </JanelaForm>
    );
  }
  const k = c.data.conteudo, cl = clientes.data.find((x) => x.id === c.data.cliente_id), e = k.empresa_dados ?? modelos.data.empresa;
  const minutas = [...modelos.data.minutas, MINUTA_BASE].map((m) => minutaPara(m, eUnica(k.periodicidade))), jaEscrito = k.clausulas?.length ? k.clausulas.map((x) => ({ id: novoId("c"), ...x })) : null;
  const inicio: Escrito = aMeio.get(contratoId) ?? {
    partes: {
      empresa: { ...EMPRESA_BASE, ...e },
      cliente: { nome: k.cliente.nome, nif: k.cliente.nif || cl?.nif || "", morada: k.cliente.morada || cl?.morada_faturacao || edificio.data?.morada || "", representante: k.cliente.representante ?? cl?.contacto_nome ?? "" },
      edificio: k.edificio ?? edificio.data?.nome ?? null,
    },
    clausulas: jaEscrito ?? clausulasQueEntram(minutas[0]!, k.linhas), minuta: jaEscrito ? "" : minutas[0]!.id,
  };
  return <Preparar negocio={n} contratoId={contratoId} contrato={c.data} modelos={modelos.data} minutas={minutas} inicio={inicio} fechar={fechar} voltar={voltar} feito={feito} />;
}

function Preparar({ negocio: n, contratoId, contrato, modelos, minutas, inicio, fechar, voltar, feito }: { negocio: Negocio; contratoId: string; contrato: ContratoAPreparar; modelos: Modelos; minutas: Minuta[]; inicio: Escrito; fechar: () => void; voltar?: () => void; feito: () => void }) {
  const [x, setX] = useState(inicio), [passo, setPasso] = useState<Passo>("proposta"), [vistos, setVistos] = useState<ReadonlySet<Passo>>(new Set(["proposta"])), [ver, setVer] = useState<"escrever" | "ver">("escrever");
  const [erro, setErro] = useState<string | null>(null), [foco, setFoco] = useState<string | null>(null);
  const preparar = usePrepararContrato(), gravar = useGravarModelos(null), corpo = useRef<HTMLDivElement>(null), titulo = useRef<HTMLHeadingElement>(null);
  const k = contrato.conteudo, { partes, clausulas } = x, mexeu = useRef(false);
  useEffect(() => { if (mexeu.current) aMeio.set(contratoId, x); }, [x, contratoId]);
  const mudar = (f: (e: Escrito) => Escrito) => { mexeu.current = true; setErro(null); setFoco(null); setX(f); };
  const parte = (de: "empresa" | "cliente", m: Partial<Partes["cliente"]>) => mudar((e) => ({ ...e, partes: { ...e.partes, [de]: { ...e.partes[de], ...m } } }));

  const valores = valoresDasVariaveis(k, partes), falta = oQueFaltaNoContrato(partes, clausulas, valores), conferido = conferirProposta(k), mal = conferido.find((v) => !v.ok);
  const certas = { ...partes, empresa: { ...partes.empresa, nif: soNif(partes.empresa.nif) }, cliente: { ...partes.cliente, nif: soNif(partes.cliente.nif) } };
  const escrito = { ...k, empresa: certas.empresa.nome, empresa_dados: certas.empresa, cliente: certas.cliente, edificio: partes.edificio, clausulas: escrever(clausulas, valores) };
  const i = PASSOS.findIndex((p) => p.id === passo), onde = mal ? 0 : falta ? PASSOS.findIndex((p) => p.id === PASSO_DE[falta.onde]) : PASSOS.length;

  function ir(p: Passo) { setPasso(p); setVistos((v) => new Set(v).add(p)); setErro(null); setVer("escrever"); corpo.current?.scrollTo({ top: 0 }); titulo.current?.focus({ preventScroll: true }); }
  function seguinte() {
    if (onde <= i) {
      if (onde < i) ir(PASSOS[onde]!.id);
      setVer("escrever"); setErro(mal?.texto ?? falta!.texto); setFoco(falta?.clausula ?? falta?.campo ?? null);
      return;
    }
    if (i < PASSOS.length - 1) { ir(PASSOS[i + 1]!.id); return; }
    void enviar();
  }
  async function enviar() {
    setErro(null);
    try {
      await preparar.mutateAsync({ contratoId, dados: { ...certas, clausulas: escrito.clausulas } });
      aMeio.delete(contratoId);
      // os dados da casa ficam para o próximo; se não ficarem, o contrato já seguiu à mesma
      if (!modelos.semSql && JSON.stringify(modelos.empresa) !== JSON.stringify(certas.empresa)) gravar.mutate({ empresa: certas.empresa }, { onError: (e) => console.warn("BMG: os dados da empresa não ficaram para o próximo contrato.", e) });
      feito();
    } catch (e) { setErro(mensagemErro(e)); }
  }
  const aEnviar = preparar.isPending;
  return (
    <Dialog open onOpenChange={(v) => !v && !aEnviar && fechar()}>
      <DialogContent closeLabel="Fechar" onEscapeKeyDown={(e) => { if (aArrastar()) e.preventDefault(); }} onInteractOutside={(e) => e.preventDefault()} className={cn("flex h-[96dvh] flex-col gap-0 overflow-hidden p-0 sm:h-[94dvh]", JANELA, "max-h-[96dvh] sm:max-h-[94dvh] sm:max-w-6xl")}>
        <header className="space-y-3 px-4 pb-3 pt-4 sm:px-6 sm:pt-5">
          <div className="flex items-center gap-3 pr-12">
            <Predio semente={n.id} humor="feliz" className="h-12 sm:h-14" />
            <div className="min-w-0 flex-1"><DialogTitle ref={titulo} tabIndex={-1} className="break-words text-left text-xl leading-tight outline-none sm:text-2xl">Preparar o contrato</DialogTitle><DialogDescription className="break-words text-left text-sm">{n.titulo}</DialogDescription></div>
          </div>
          <ol className="flex gap-1.5" aria-label="Os passos do contrato">
            {PASSOS.map((p, j) => {
              const agora = j === i, ok = vistos.has(p.id) && j < onde && !agora;
              return <li key={p.id} className={cn("min-w-0", agora ? "flex-[2]" : "flex-1")}><button type="button" aria-current={agora ? "step" : undefined} aria-label={`${p.nome}${ok ? ", pronto" : ""}`} onClick={() => ir(p.id)} className={cn("bms-mola flex h-12 w-full min-w-0 items-center justify-center gap-2 rounded-full px-2 text-sm font-bold", agora ? "bg-primary text-primary-foreground" : ok ? TOM.menta : "bg-card text-muted-foreground shadow-cartao")}>{ok ? <Check className="h-4 w-4 shrink-0" aria-hidden="true" /> : <p.Icone className="h-4 w-4 shrink-0" aria-hidden="true" />}<span className={cn("truncate", !agora && "max-sm:hidden")}>{p.nome}</span></button></li>;
            })}
          </ol>
          {passo !== "proposta" ? <Pastilhas rotulo="O que se vê" valor={ver} opcoes={[{ id: "escrever", nome: "Escrever" }, { id: "ver", nome: "Ver o contrato" }] as const} aoMudar={(v: "escrever" | "ver") => setVer(v)} className="w-full lg:hidden" /> : null}
        </header>
        <div ref={corpo} className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-6 pt-1 sm:px-6">
          <fieldset disabled={aEnviar} className={cn("mx-auto min-w-0", passo === "proposta" ? "max-w-3xl" : "grid items-start gap-5 lg:grid-cols-2")}>
            <div key={passo} className={cn("bms-entra min-w-0 space-y-4", passo !== "proposta" && ver === "ver" && "max-lg:hidden")}>
              {passo === "proposta" ? <Conferir contrato={contrato} pontos={conferido} /> : passo === "partes" ? <AsPartes partes={partes} mudar={parte} foco={foco} /> : (
                <Clausulas x={x} linhas={k.linhas} minutas={minutas} valores={valores} foco={foco} mudar={mudar} guardarMinuta={modelos.semSql ? undefined : async (m) => { await gravar.mutateAsync({ minutas: [m, ...modelos.minutas.filter((y) => y.id !== m.id)] }); }} />
              )}
            </div>
            {passo !== "proposta" ? (
              <section aria-label="O contrato, como o cliente o vai ver" className={cn(CARTAO, "min-w-0 p-4 sm:p-6 lg:sticky lg:top-0", ver === "escrever" && "max-lg:hidden")}>
                <h3 className="mb-4 break-words text-xl font-bold">Contrato: {k.titulo}</h3><TextoContrato c={escrito} />
              </section>
            ) : null}
          </fieldset>
        </div>
        <footer className="space-y-2 bg-card px-4 py-3 shadow-[0_-12px_28px_-18px_rgba(34,38,90,0.25)] sm:px-6 sm:py-4">
          {erro ? <p role="alert" className="text-sm font-semibold text-destructive">{erro}</p> : null}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="min-w-0 flex-1 basis-40"><span className="block text-2xl font-bold leading-tight tabular-nums">{dinheiro(comIva(Number(k.valor_periodo), Number(k.iva_taxa)))}</span><span className="block text-xs text-muted-foreground">{cadaQuanto(k.periodicidade)}{k.iva_taxa > 0 ? ", com IVA" : ""}</span></p>
            <div className="flex gap-2 max-sm:w-full">
              {i > 0 || voltar ? <BotaoSecundario type="button" disabled={aEnviar} onClick={() => (i > 0 ? ir(PASSOS[i - 1]!.id) : voltar?.())} aria-label="Voltar ao passo anterior"><ArrowLeft className="h-4 w-4" aria-hidden="true" /><span className="max-sm:sr-only">Voltar</span></BotaoSecundario> : null}
              <BotaoPrincipal type="button" disabled={aEnviar} onClick={seguinte} className="max-sm:flex-1">
                {aEnviar ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />A enviar…</> : i === 0 ? <>Está certo<ArrowRight className="h-4 w-4" aria-hidden="true" /></> : i < PASSOS.length - 1 ? <>{PASSOS[i + 1]!.nome}<ArrowRight className="h-4 w-4" aria-hidden="true" /></> : <><Send className="h-4 w-4" aria-hidden="true" />Enviar para assinar</>}
              </BotaoPrincipal>
            </div>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

function Conferir({ contrato: c, pontos }: { contrato: ContratoAPreparar; pontos: ReturnType<typeof conferirProposta> }) {
  const p = c.proposta;
  return (
    <>
      <div><h3 className="text-2xl font-bold leading-tight">O que o cliente aceitou</h3><p className="text-sm text-muted-foreground">{p?.respondida_em ? `${p.respondida_nome ? `${p.respondida_nome} aceitou` : "Aceite"} a ${dataPorExtenso(diaLisboa(p.respondida_em))}. ` : ""}Tudo isto passa para o contrato tal como está.</p></div>
      {p?.pre_visualizacao ? <p role="status" className={cn("rounded-3xl px-5 py-4 text-[15px] font-semibold", TOM.aviso)}>Foi a nossa equipa que aceitou, na vista do cliente. Confirma com ele antes de seguires.</p> : null}
      <ul className={cn(CARTAO, "grid gap-x-6 gap-y-3 p-5 sm:grid-cols-2")}>
        {pontos.map((v) => <li key={v.id} className="flex items-center gap-3 text-[15px] font-semibold"><span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full", v.ok ? TOM.menta : TOM.alerta)}>{v.ok ? <Check className="h-4 w-4" aria-hidden="true" /> : <span aria-hidden="true">!</span>}</span><span className="min-w-0 break-words">{v.texto}</span></li>)}
      </ul>
      {c.conteudo.linhas.map((l, i) => <BlocoServico key={i} l={l} unica={eUnica(c.conteudo.periodicidade)} />)}
      <details className={cn(CARTAO, "group")}><summary className="flex min-h-14 cursor-pointer list-none items-center justify-between px-5 font-bold [&::-webkit-details-marker]:hidden">Condições<span className="text-sm text-primary group-open:hidden">Ler</span><span className="hidden text-sm text-primary group-open:inline">Fechar</span></summary><p className="whitespace-pre-line break-words px-5 pb-5 text-[15px] leading-relaxed">{c.conteudo.condicoes}</p></details>
      <p className="px-1 text-sm text-muted-foreground">Se alguma coisa não estiver certa, termina este contrato na ficha do cliente e envia uma proposta nova.</p>
    </>
  );
}

function AsPartes({ partes, mudar, foco }: { partes: Partes; mudar: (de: "empresa" | "cliente", m: Partial<Partes["cliente"]>) => void; foco: string | null }) {
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => { if (foco) document.getElementById(`ct-${foco}`)?.focus(); }, [foco]);
  return (
    <div ref={caixa} className="space-y-4 [&_input]:h-12">
      {(["cliente", "empresa"] as const).map((de) => {
        const p = partes[de], nif = p.nif.trim(), nosso = de === "empresa";
        return (
          <section key={de} aria-labelledby={`ct-${de}`} className={cn(CARTAO, "space-y-4 p-4 sm:p-5")}>
            <h3 id={`ct-${de}`} className="flex items-center gap-3 text-lg font-bold"><span className={cn("grid h-10 w-10 place-items-center rounded-full", nosso ? TOM.lilas : TOM.pessego)}>{nosso ? <Building2 className="h-5 w-5" aria-hidden="true" /> : <Users className="h-5 w-5" aria-hidden="true" />}</span>{nosso ? "A nossa empresa" : "O cliente"}</h3>
            <Campo id={`ct-${de}-nome`} rotulo="Nome da empresa"><Input id={`ct-${de}-nome`} value={p.nome} maxLength={200} onChange={(e) => mudar(de, { nome: e.target.value })} /></Campo>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id={`ct-${de}-nif`} rotulo="NIF" ajuda={nif.replace(/\s/g, "").length >= 9 && !nifValido(nif) ? "Este número não confere." : undefined}><Input id={`ct-${de}-nif`} inputMode="numeric" value={p.nif} maxLength={14} aria-invalid={(nif.replace(/\s/g, "").length >= 9 && !nifValido(nif)) || undefined} onChange={(e) => mudar(de, { nif: e.target.value })} /></Campo>
              <Campo id={`ct-${de}-representante`} rotulo="Quem a representa (opcional)"><Input id={`ct-${de}-representante`} value={p.representante} maxLength={200} onChange={(e) => mudar(de, { representante: e.target.value })} /></Campo>
            </div>
            <Campo id={`ct-${de}-morada`} rotulo="Morada"><Textarea id={`ct-${de}-morada`} rows={2} value={p.morada} maxLength={500} onChange={(e) => mudar(de, { morada: e.target.value })} /></Campo>
            {nosso ? <p className="text-sm text-muted-foreground">Fica guardado para os próximos contratos.</p> : null}
          </section>
        );
      })}
    </div>
  );
}

function Clausulas({ x, linhas, minutas, valores, foco, mudar, guardarMinuta }: { x: Escrito; linhas: ContratoAPreparar["conteudo"]["linhas"]; minutas: Minuta[]; valores: Record<string, string>; foco: string | null; mudar: (f: (e: Escrito) => Escrito) => void; guardarMinuta?: (m: Minuta) => Promise<void> }) {
  const [nome, setNome] = useState<string | null>(null), [estado, setEstado] = useState<string | null>(null), [ativa, setAtiva] = useState<string | null>(null), campo = useRef<{ id: string; el: HTMLTextAreaElement } | null>(null);
  const trocar = (id: string, m: Partial<Clausula>) => mudar((e) => ({ ...e, clausulas: e.clausulas.map((c) => (c.id === id ? { ...c, ...m } : c)) }));
  useEffect(() => { if (foco) { setAtiva(foco); window.requestAnimationFrame(() => document.getElementById(`cl-${foco}`)?.scrollIntoView({ block: "center" })); } }, [foco]);
  function inserir(v: string) {
    const c = campo.current; if (!c) return;
    const { el } = c, antes = el.selectionStart, posto = paraEscrever(`{{${v}}}`), texto = `${el.value.slice(0, antes)}${posto}${el.value.slice(el.selectionEnd)}`;
    trocar(c.id, { texto: paraGuardar(texto) });
    window.requestAnimationFrame(() => { el.focus(); const p = antes + posto.length; el.setSelectionRange(p, p); });
  }
  async function guardar() {
    const t = nome?.trim(); if (!t || !guardarMinuta) return;
    const igual = minutas.find((m) => m.id !== MINUTA_BASE.id && m.nome.toLowerCase() === t.toLowerCase()), id = igual?.id ?? novoId("m"), base = minutas.find((m) => m.id === x.minuta);
    // as cláusulas dos serviços que este contrato não tem continuam na minuta
    const fora = (base?.clausulas ?? []).filter((c) => c.servico && !linhas.some((l) => l.servico === c.servico));
    try { await guardarMinuta({ id, nome: t, clausulas: [...x.clausulas, ...fora] }); setNome(null); setEstado(`«${t}» ficou guardada.`); mudar((e) => ({ ...e, minuta: id })); } catch (e) { setEstado(mensagemErro(e)); }
  }
  return (
    <div className="space-y-4">
      <div><h3 className="text-2xl font-bold leading-tight">As cláusulas</h3><p className="text-sm text-muted-foreground">Toca num texto para o mudar e arrasta para trocar a ordem. O que está a cor preenche-se sozinho.</p></div>
      {x.minuta === MINUTA_BASE.id ? <p className={cn("rounded-3xl px-5 py-4 text-sm font-semibold", TOM.aviso)}>Este texto é um ponto de partida. Pede a um advogado que o veja antes de o usares com clientes.</p> : null}
      <div role="group" aria-label="Escolher a minuta" className="flex flex-wrap gap-2">
        {minutas.map((m) => <button key={m.id} type="button" aria-pressed={x.minuta === m.id} onClick={() => { setEstado(null); mudar((e) => ({ ...e, minuta: m.id, clausulas: clausulasQueEntram(m, linhas) })); }} className={cn("bms-mola inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-bold", x.minuta === m.id ? "bg-primary text-primary-foreground" : "bg-card shadow-cartao")}>{x.minuta === m.id ? <RotateCcw className="h-4 w-4" aria-hidden="true" /> : null}{m.nome}{x.minuta === m.id ? <span className="sr-only">: repor o texto</span> : null}</button>)}
      </div>
      <Ordenavel ids={x.clausulas.map((c) => c.id)} nomes={(id) => x.clausulas.find((c) => c.id === id)?.titulo || "cláusula"} aoOrdenar={(ids) => mudar((e) => ({ ...e, clausulas: ids.map((id) => e.clausulas.find((c) => c.id === id)!).filter(Boolean) }))}>
        <ol className="space-y-3">
          {x.clausulas.map((c, i) => {
            const fixa = /\{\{\s*condicoes\s*\}\}/.test(c.texto);
            return (
              <Peca key={c.id} id={c.id}>
                <div className={cn(CARTAO, "flex items-start gap-0.5 py-3 pl-1 pr-3")}>
                  <PegaArrastar nome={c.titulo || "cláusula"} />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1">
                      <span aria-hidden="true" className="w-6 shrink-0 text-right text-base font-bold tabular-nums text-muted-foreground">{i + 1}.</span>
                      <Input aria-label={`Título da cláusula ${i + 1}`} value={c.titulo} maxLength={200} placeholder="Título" onChange={(e) => trocar(c.id, { titulo: e.target.value })} className="h-11 min-w-0 flex-1 border-0 bg-transparent px-2 text-base font-bold shadow-none hover:bg-muted focus-visible:bg-muted md:text-base" />
                      {c.servico ? <span className="hidden shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-bold sm:inline">{SERVICOS.find((s) => s.id === (c.servico as Servico))?.nome}</span> : null}
                      {fixa ? null : <BotaoLigeiro type="button" aria-label={`Tirar a cláusula ${c.titulo || i + 1}`} onClick={() => mudar((e) => ({ ...e, clausulas: e.clausulas.filter((y) => y.id !== c.id) }))} className="w-11 shrink-0 px-0"><Trash2 className="h-4 w-4" aria-hidden="true" /></BotaoLigeiro>}
                    </div>
                    {ativa === c.id || !c.texto.trim() ? (
                      <Textarea
                        id={`cl-${c.id}`} aria-label={`Texto da cláusula ${c.titulo || i + 1}`} autoFocus={ativa === c.id} rows={Math.min(9, Math.max(3, Math.ceil(c.texto.length / 50)))} maxLength={20000} value={paraEscrever(c.texto)} placeholder="Escreve a cláusula"
                        onFocus={(e) => { const el = e.currentTarget; if (campo.current?.el !== el) el.setSelectionRange(el.value.length, el.value.length); campo.current = { id: c.id, el }; setAtiva(c.id); }} onChange={(e) => trocar(c.id, { texto: paraGuardar(e.target.value) })}
                      />
                    ) : (
                      <button type="button" id={`cl-${c.id}`} onClick={() => setAtiva(c.id)} className="line-clamp-[8] min-h-11 w-full whitespace-pre-line break-words rounded-2xl px-3 py-2 text-left text-[15px] leading-relaxed hover:bg-muted">
                        <span className="sr-only">Mudar o texto: </span>{bocados(c.texto, valores).map((b, j) => (b.espaco ? <mark key={j} className={cn("rounded-md px-1 font-semibold", b.falta ? TOM.alerta : "bg-secondary text-secondary-foreground")}>{b.texto}</mark> : <span key={j}>{b.texto}</span>))}
                      </button>
                    )}
                    {ativa === c.id ? <div role="group" aria-label="Juntar ao texto" className="bms-entra flex flex-wrap gap-1.5 pt-1">{VARIAVEIS.map((v) => <button key={v.id} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => inserir(v.id)} className="bms-mola min-h-11 rounded-full bg-secondary px-3 text-xs font-bold text-secondary-foreground sm:min-h-9">{v.nome}</button>)}</div> : null}
                  </div>
                </div>
              </Peca>
            );
          })}
        </ol>
      </Ordenavel>
      <div className="flex flex-wrap gap-2">
        {x.clausulas.length < 60 ? <BotaoSecundario type="button" onClick={() => mudar((e) => ({ ...e, clausulas: [...e.clausulas, { id: novoId("c"), titulo: "", texto: "" }] }))}><Plus className="h-4 w-4" aria-hidden="true" />Cláusula</BotaoSecundario> : null}
        {guardarMinuta && nome == null ? <BotaoLigeiro type="button" onClick={() => { setEstado(null); setNome(minutas.find((m) => m.id === x.minuta && m.id !== MINUTA_BASE.id)?.nome ?? ""); }}><Save className="h-4 w-4" aria-hidden="true" />Guardar como minuta</BotaoLigeiro> : null}
      </div>
      {nome != null ? (
        <form className={cn(CARTAO, "bms-entra flex flex-wrap items-end gap-2 p-4")} onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void guardar(); }}>
          <Campo id="ct-minuta" rotulo="Nome da minuta" className="min-w-0 flex-1 basis-48"><Input id="ct-minuta" autoFocus maxLength={80} value={nome} placeholder="Ex.: Limpeza de escritórios" onChange={(e) => setNome(e.target.value)} /></Campo>
          <BotaoLigeiro type="button" onClick={() => setNome(null)}>Cancelar</BotaoLigeiro><BotaoPrincipal type="submit" disabled={!nome.trim()}>Guardar</BotaoPrincipal>
        </form>
      ) : null}
      {estado ? <p role="status" className="px-1 text-sm font-semibold">{estado}</p> : null}
    </div>
  );
}
