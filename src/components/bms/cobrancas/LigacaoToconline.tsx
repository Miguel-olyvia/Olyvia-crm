// O TOConline em «Cobranças»: como está a ligação, o passo que falta, e as faturas que pedem uma pessoa. A janela da ligação recebe os
// quatro valores do Dados API; o segredo vai direto para o cofre da base e nunca volta ao ecrã.
import { useState } from "react";
import { ChevronRight, Link2, PlugZap, TriangleAlert } from "lucide-react";
import { Input } from "@/components/ui/input";
import { mensagemErro } from "@/hooks/bms/useBms";
import { useEstadoToc, useLigarToc, useSeriesToc } from "@/hooks/bms/useToconlineBms";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { hoje } from "../contratos/regrasContratos";
import { BotaoSecundario, Campo, Carregando, Chip, Etiqueta, MaisDetalhes, TOM } from "../pecas";
import type { Cobranca } from "./regrasCobrancas";
import { EMPRESA_TOC, estadoDaSerie, estadoDoDocumento, estaLigado, faltaNasSeries, passoDaLigacao, validarLigacao, type DocumentoToc, type EstadoToc, type FormLigacao } from "./regrasToconline";

const VER = 4;
export function CartaoToconline({ cobrancas, documentos, nome, abrir }: { cobrancas: readonly Cobranca[]; documentos: ReadonlyMap<string, DocumentoToc>; nome: (id: string) => string; abrir: (id: string) => void }) {
  const q = useEstadoToc(), dia = hoje(), [ligar, setLigar] = useState(false), [todas, setTodas] = useState(false);
  if (q.error && !q.data) return <p role="alert" className={cn("rounded-3xl p-4 text-sm font-medium", TOM.alerta)}>Não se conseguiu ver a ligação ao TOConline. {mensagemErro(q.error)}</p>;
  if (!q.data || q.data.semAcesso) return null;
  const e = q.data.estado, p = passoDaLigacao(e, dia), Icone = p.tom === "ok" ? Link2 : p.tom === "alerta" ? TriangleAlert : PlugZap;
  const ver = cobrancas.flatMap((c) => { const d = documentos.get(c.id), s = c.estado === "anulada" ? null : estadoDoDocumento(d, dia); return s?.ver ? [{ c, texto: s.texto }] : []; });
  return (
    <section aria-label="TOConline" className={cn("bms-entra space-y-3 rounded-[1.75rem] p-4 sm:p-5", TOM[p.tom])}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-card/70"><Icone className="h-5 w-5" aria-hidden="true" /></span>
        <div role="status" className="min-w-0 flex-1 basis-52"><h2 className="text-lg font-bold leading-tight">{p.titulo}</h2><p className="mt-0.5 break-words text-sm">{p.texto}</p></div>
        {p.acao ? <BotaoSecundario type="button" onClick={() => setLigar(true)} className="bg-card text-foreground hover:bg-card/80 max-sm:w-full">{p.acao}</BotaoSecundario> : null}
      </div>
      {ver.length ? (
        <div className="space-y-2">
          <h3 className="px-1 text-sm font-bold">{ver.length === 1 ? "Há uma fatura para veres" : `Há ${ver.length} faturas para veres`}</h3>
          <ul className="space-y-2">
            {(todas ? ver : ver.slice(0, VER)).map(({ c, texto }) => (
              <li key={c.id}><button type="button" onClick={() => abrir(c.id)} className="bms-mola flex min-h-11 w-full items-center gap-3 rounded-3xl bg-card p-3 px-4 text-left text-foreground"><span className="min-w-0 flex-1"><span className="block break-words font-bold">{nome(c.cliente_id)}</span><span className="block break-words text-sm text-muted-foreground">{texto}</span></span><ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" /></button></li>
            ))}
          </ul>
          {!todas && ver.length > VER ? <BotaoSecundario type="button" onClick={() => setTodas(true)} className="bg-card text-foreground max-sm:w-full">Ver mais {ver.length - VER}</BotaoSecundario> : null}
        </div>
      ) : null}
      {ligar && e ? <JanelaLigarToconline estado={e} fechar={() => setLigar(false)} /> : null}
    </section>
  );
}

const PASSOS = [
  <>Entra no TOConline e escolhe a empresa <strong>{EMPRESA_TOC}</strong>. É ela que fatura.</>,
  <>Abre <strong>Empresa, Configurações, Dados API</strong>. O TOConline manda um código de 6 números para o email da empresa.</>,
  <>Copia de lá os quatro valores e cola-os aqui.</>,
];

export function JanelaLigarToconline({ estado: e, fechar }: { estado: EstadoToc; fechar: () => void }) {
  const ligar = useLigarToc(), ja = !!e.ligado_em, ligado = estaLigado(e), series = useSeriesToc(ligado || ligar.isSuccess);
  const [f, setF] = useState<FormLigacao>({ client_id: "", secret: "", oauth_url: "", api_url: e.api_url ?? "", serie_ft: e.serie_ft ?? "", serie_nc: e.serie_nc ?? "", isencao: e.isencao ?? "" }), [erro, setErro] = useState<string | null>(null), [trocar, setTrocar] = useState(!ja), [mais, setMais] = useState(!!(e.serie_ft || e.serie_nc || e.isencao));
  const por = (k: keyof FormLigacao) => (x: { target: { value: string } }) => setF((y) => ({ ...y, [k]: x.target.value }));
  function submeter() {
    const p = validarLigacao(f, ja);
    setErro(p);
    if (!p) ligar.mutate(f, { onSuccess: () => { setF((y) => ({ ...y, client_id: "", secret: "", oauth_url: "" })); setTrocar(false); }, onError: (x) => setErro(mensagemErro(x)) });
  }
  const lista = ligar.isSuccess && !series.data ? ligar.data : series.data, falta = lista ? faltaNasSeries(lista) : null, guardado = ja ? "Guardado. Escreve só para o trocar" : undefined;
  return (
    <JanelaForm titulo={ligado || ligar.isSuccess ? "Ligação ao TOConline" : "Ligar o TOConline"} etiqueta="BMG Services" descricao="Só se liga uma vez, e uma só empresa." erro={erro} aGravar={ligar.isPending} aoSubmeter={submeter} fechar={fechar} semGravar={!trocar && !mais} gravarRotulo={ja || ligar.isSuccess ? "Gravar e testar" : "Ligar e testar"}>
      {ligado || ligar.isSuccess ? (
        <div className="space-y-2">
          <Etiqueta className="pl-1 text-sm text-foreground">Séries no TOConline</Etiqueta>
          {falta ? <p className={cn("rounded-3xl px-4 py-3 text-sm font-semibold", TOM.aviso)}>{falta}</p> : null}
          {lista ? lista.length ? <ul className="space-y-2">{lista.map((s) => { const x = estadoDaSerie(s); return <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4 py-3"><span className="font-bold">{s.tipo === "FT" ? "Faturas" : s.tipo === "NC" ? "Notas de crédito" : "Faturas-recibo"} {s.prefixo}</span><Chip tom={x.tom}>{x.texto}</Chip></li>; })}</ul> : null
            : series.error ? <p role="alert" className="px-1 text-sm font-semibold text-destructive">{mensagemErro(series.error)}</p> : <Carregando texto="A perguntar ao TOConline…" />}
        </div>
      ) : (
        <div className="space-y-3">
        <p className={cn("rounded-3xl px-4 py-3 text-sm font-medium", TOM.aviso)}>Primeiro, o contabilista ativa a licença <strong>Gestão Comercial +</strong> desta empresa. Sem ela, o TOConline nem abre os Dados API. Para emitir, é preciso também uma <strong>série de faturas comunicada à AT</strong>.</p>
        <ol className="space-y-3">
          {PASSOS.map((x, i) => <li key={i} className="flex gap-3 text-[15px]"><span aria-hidden="true" className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold", TOM.azul)}>{i + 1}</span><span className="min-w-0 pt-1">{x}</span></li>)}
        </ol>
        </div>
      )}
      {trocar ? (
        <div className="space-y-4">
          <Campo id="tc-id" rotulo="Identificador (client_id)"><Input id="tc-id" maxLength={200} autoComplete="off" spellCheck={false} value={f.client_id} onChange={por("client_id")} placeholder={guardado} className="h-11" /></Campo>
          <Campo id="tc-segredo" rotulo="Segredo" ajuda="Fica guardado no cofre da base. Nunca mais aparece no ecrã."><Input id="tc-segredo" type="password" maxLength={500} autoComplete="new-password" spellCheck={false} value={f.secret} onChange={por("secret")} placeholder={guardado} className="h-11" /></Campo>
          <Campo id="tc-oauth" rotulo="Endereço OAuth"><Input id="tc-oauth" inputMode="url" autoComplete="off" spellCheck={false} value={f.oauth_url} onChange={por("oauth_url")} placeholder={guardado ?? "https://app….toconline.pt/oauth"} className="h-11" /></Campo>
          <Campo id="tc-api" rotulo="Endereço da API"><Input id="tc-api" inputMode="url" autoComplete="off" spellCheck={false} value={f.api_url} onChange={por("api_url")} placeholder="https://api….toconline.pt" className="h-11" /></Campo>
        </div>
      ) : <BotaoSecundario type="button" onClick={() => setTrocar(true)}>Trocar os valores da ligação</BotaoSecundario>}
      <MaisDetalhes rotulo="Séries e isenção" aberto={mais} aoMudar={setMais}>
        <p className="px-1 text-sm text-muted-foreground">Em branco, o TOConline usa a série de omissão. O contabilista sabe o que escrever aqui.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo id="tc-ft" rotulo="Série das faturas"><Input id="tc-ft" maxLength={40} value={f.serie_ft} onChange={por("serie_ft")} className="h-11" /></Campo>
          <Campo id="tc-nc" rotulo="Série das notas de crédito"><Input id="tc-nc" maxLength={40} value={f.serie_nc} onChange={por("serie_nc")} className="h-11" /></Campo>
        </div>
        <Campo id="tc-isencao" rotulo="Motivo de isenção" ajuda="Só para faturas sem IVA. É um M e dois números."><Input id="tc-isencao" maxLength={3} value={f.isencao} onChange={por("isencao")} className="h-11" /></Campo>
      </MaisDetalhes>
    </JanelaForm>
  );
}
