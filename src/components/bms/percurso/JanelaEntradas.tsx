// A entrada automática de leads (22/12/2026): ligar a página de contacto, copiar o endereço para o site e para as redes, e ver o que
// chegou. E, na chamada e na ficha, o que a pessoa escreveu.
import { useState } from "react";
import { Check, Copy, Eye, Globe, Share2, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { mensagemErro } from "@/hooks/bms/useBms";
import { useDecidirEntrada, useEntradasDoNegocio, useEntradasPorJuntar, useFormularioBms, useLigarFormulario, useUltimasEntradas } from "@/hooks/bms/useEntradasBms";
import { CANAIS, NOME_TIPO_EDIFICIO, ouNulo } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { BotaoLigeiro, BotaoSecundario, Campo, CARTAO, Carregando, ChipServico, ErroLeitura, Etiqueta, MaisDetalhes, TOM } from "../pecas";
import { Predio } from "../Predio";
import { PORQUE, QUANDO, enderecoDoContacto, haQuanto, leituraParada, paraColarNoSite, type Entrada } from "./regrasEntradas";

const nomeCanal = (e: Entrada) => [CANAIS.find((c) => c.id === e.canal)?.nome, e.campanha].filter(Boolean).join(" · ");

export function JanelaEntradas({ fechar, abrir }: { fechar: () => void; abrir: (negocioId: string) => Promise<boolean> }) {
  const { formulario: f, lidoEm, aLer, error } = useFormularioBms(), parada = f ? leituraParada(f, lidoEm) : null, ligar = useLigarFormulario();
  const [url, setUrl] = useState<string | null>(null), [detalhes, setDetalhes] = useState(false), [erro, setErro] = useState<string | null>(null);
  const politica = url ?? f?.privacidade_url ?? "", origem = window.location.origin;
  const gravar = (ativo: boolean) => { setErro(null); ligar.mutate({ ativo, privacidade: ouNulo(politica) }, { onSuccess: () => setUrl(null), onError: (e) => setErro(mensagemErro(e)) }); };
  return (
    <JanelaForm titulo="Entrada automática" descricao="Quem pede contacto no site, nas redes ou num formulário aparece logo em «Ligar»." figura={<Predio semente="entradas" humor={f?.ativo ? "feliz" : "dorme"} className="h-14" />}
      semGravar erro={erro} aGravar={false} aoSubmeter={() => (url != null && f ? gravar(f.ativo) : undefined)} fechar={fechar}>
      {aLer ? <Carregando /> : error ? <ErroLeitura erro={error} /> : <>
        <label className={cn(CARTAO, "flex min-h-16 cursor-pointer items-center justify-between gap-4 px-5 py-4")}>
          <span className="min-w-0"><span className="block font-bold">{f?.ativo ? "Ligada" : "Desligada"}</span>
            <span className="block text-sm text-muted-foreground">{f?.ativo ? "A página de contacto está aberta e os formulários da Olyvia desta empresa também entram." : "Liga para ter a página de contacto e receber os formulários da Olyvia."}</span></span>
          <Switch checked={!!f?.ativo} disabled={ligar.isPending} onCheckedChange={gravar} aria-label="Entrada automática" />
        </label>
        {parada ? <p role="alert" className={cn("rounded-3xl px-5 py-4 text-sm font-semibold", TOM.aviso)}>Os formulários da Olyvia não são lidos {parada}. A página de contacto continua a funcionar.</p> : null}
        {f?.ativo ? (
          <div className="bms-entra space-y-3">
            <Copiar Icone={Globe} titulo="Para o site" texto={enderecoDoContacto(origem, f.codigo, "site")} />
            <Copiar Icone={Share2} titulo="Para as redes sociais" texto={enderecoDoContacto(origem, f.codigo, "redes")} />
            <BotaoSecundario asChild className="w-full"><a href={enderecoDoContacto(origem, f.codigo, "site")} target="_blank" rel="noopener noreferrer"><Eye className="h-4 w-4" aria-hidden="true" />Ver a página</a></BotaoSecundario>
            <MaisDetalhes aberto={detalhes} aoMudar={setDetalhes}>
              <Copiar Icone={Globe} titulo="Para aparecer dentro do site" texto={paraColarNoSite(origem, f.codigo)} ajuda="Quem trata do site cola este código na página." />
              <Campo id="en-priv" rotulo="Política de privacidade" ajuda="O endereço da vossa página. Aparece por baixo do botão de enviar.">
                <div className="flex gap-2"><Input id="en-priv" type="url" inputMode="url" value={politica} placeholder="https://" maxLength={500} onChange={(e) => setUrl(e.target.value)} className="h-11 min-w-0" />
                  <BotaoSecundario type="button" disabled={url == null || ligar.isPending} onClick={() => gravar(true)}>Guardar</BotaoSecundario></div>
              </Campo>
            </MaisDetalhes>
          </div>
        ) : null}
        <Recebidas abrir={abrir} />
      </>}
    </JanelaForm>
  );
}

function Copiar({ Icone, titulo, texto, ajuda }: { Icone: LucideIcon; titulo: string; texto: string; ajuda?: string }) {
  const [foi, setFoi] = useState<"sim" | "nao" | null>(null);
  const copiar = async () => { try { await navigator.clipboard.writeText(texto); setFoi("sim"); } catch { setFoi("nao"); } };
  return (
    <div className={cn(CARTAO, "flex items-center gap-3 p-3 pl-4")}>
      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", TOM.azul)}><Icone className="h-5 w-5" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1"><span className="block font-bold">{titulo}</span>
        <input readOnly aria-label={titulo} value={texto} onFocus={(e) => e.target.select()} className="block min-h-6 w-full truncate bg-transparent text-sm text-muted-foreground outline-none focus-visible:underline" />
        {ajuda ? <span className="block text-xs text-muted-foreground">{ajuda}</span> : null}</span>
      <BotaoSecundario type="button" onClick={() => void copiar()} aria-label={`Copiar: ${titulo}`} className="px-4">{foi === "sim" ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}<span aria-live="polite">{foi === "sim" ? "Copiado" : foi === "nao" ? "Copia à mão" : "Copiar"}</span></BotaoSecundario>
    </div>
  );
}

function Recebidas({ abrir }: { abrir: (negocioId: string) => Promise<boolean> }) {
  const [semFicha, setSemFicha] = useState<string | null>(null);
  const ultimas = useUltimasEntradas(true), fora = useEntradasPorJuntar(true), decidir = useDecidirEntrada();
  const juntas = (ultimas.data ?? []).filter((e) => e.negocio_id);
  if (ultimas.error || fora.error) return <ErroLeitura erro={ultimas.error ?? fora.error} />;
  if (ultimas.isLoading || fora.isLoading) return <Carregando />;
  return <>
    {fora.data?.length ? (
      <section aria-label="Por decidir" className="ph-no-capture space-y-2">
        <Etiqueta className="pl-1 text-sm text-foreground">Não entraram no Pipeline</Etiqueta>
        <ul className="space-y-2">{fora.data.map((e) => (
          <li key={e.id} className={cn(CARTAO, "space-y-2 p-4")}>
            <p className="break-words font-bold">{e.empresa ?? e.nome ?? "Sem nome"}<span className="ml-2 text-sm font-medium text-muted-foreground">{haQuanto(e.created_at, Date.now())}</span></p>
            <p className="text-sm text-muted-foreground">{e.por_juntar ? PORQUE[e.por_juntar] : "Por juntar"}.</p>
            {e.telefone || e.email ? <p className="break-words text-sm font-semibold">{[e.nome !== (e.empresa ?? e.nome) ? e.nome : null, e.telefone, e.email].filter(Boolean).join(" · ")}</p> : null}
            {e.mensagem ? <p className="line-clamp-3 whitespace-pre-line break-words text-sm">{e.mensagem}</p> : null}
            <div className="flex flex-wrap gap-2">
              <BotaoSecundario type="button" disabled={decidir.isPending} onClick={() => decidir.mutate({ id: e.id, juntar: true })}>Juntar ao Pipeline</BotaoSecundario>
              <BotaoLigeiro type="button" disabled={decidir.isPending} onClick={() => decidir.mutate({ id: e.id, juntar: false })}>Retirar</BotaoLigeiro>
            </div>
          </li>))}</ul>
      </section>
    ) : null}
    <section aria-label="Últimos pedidos" className="ph-no-capture space-y-2">
      <Etiqueta className="pl-1 text-sm text-foreground">Últimos pedidos</Etiqueta>
      {juntas.length ? <ul className="space-y-2">{juntas.map((e) => (
        <li key={e.id}><button type="button" onClick={async () => { setSemFicha(null); if (!(await abrir(e.negocio_id!))) setSemFicha(e.id); }} className={cn(CARTAO, "bms-mola flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left")}>
          <span className="min-w-0"><span className="block truncate font-bold">{e.empresa ?? e.nome ?? e.email ?? e.telefone}</span><span className="block truncate text-sm text-muted-foreground">{nomeCanal(e)}{e.repetida ? " · voltou a pedir" : ""}</span></span>
          <span className="shrink-0 text-sm text-muted-foreground">{haQuanto(e.created_at, Date.now())}</span></button>
          {semFicha === e.id ? <p role="alert" className="px-4 pt-1 text-sm font-semibold text-destructive">Este negócio já não está no Pipeline.</p> : null}</li>))}</ul>
        : <p className="pl-1 text-sm text-muted-foreground">Ainda não chegou nenhum.</p>}
    </section>
  </>;
}

/** O que a pessoa escreveu no formulário, para quem lhe vai ligar. Não aparece se o negócio foi criado à mão. */
export function PedidosDaPessoa({ negocioId, entradas }: { negocioId: string; entradas: number | undefined }) {
  const q = useEntradasDoNegocio(negocioId, (entradas ?? 0) > 0);
  if (!entradas) return null;
  if (q.error) return <p role="alert" className={cn("rounded-3xl px-5 py-4 text-sm font-semibold", TOM.aviso)}>Não se conseguiu ler o que a pessoa escreveu. {mensagemErro(q.error)}</p>;
  if (!q.data?.length) return null;
  return (
    <ul aria-label="O que escreveu" className="ph-no-capture space-y-2">{q.data.map((e) => {
      const outro = [e.telefone, e.email].filter(Boolean).join(" · "), hora = QUANDO.find((x) => x.id === e.quando)?.nome.toLowerCase();
      return (
        <li key={e.id} className={cn(CARTAO, "space-y-2 p-4 text-[15px]")}>
          <p className="text-sm font-semibold text-muted-foreground">{nomeCanal(e)} · {haQuanto(e.created_at, Date.now())}{e.incompleta ? " · ficou a meio" : ""}</p>
          {e.tipo_edificio || e.servicos.length ? <p className="flex flex-wrap items-center gap-1.5">{e.tipo_edificio ? <span className="mr-1 font-bold">{NOME_TIPO_EDIFICIO[e.tipo_edificio]}</span> : null}{e.servicos.map((s) => <ChipServico key={s} servico={s} />)}</p> : null}
          {e.mensagem ? <p className="whitespace-pre-line break-words">{e.mensagem}</p> : null}
          {hora ? <p className="font-bold">Prefere que liguem: {hora}</p> : null}
          {outro ? <p className="break-words text-sm text-muted-foreground">{[e.nome, outro].filter(Boolean).join(" · ")}</p> : null}
        </li>); })}</ul>
  );
}
