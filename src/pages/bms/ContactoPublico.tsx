// 22/12/2026: a página de contacto da BMG Services, aberta a toda a gente: três toques e um telefone, e o pedido cai no Pipeline. Abre
// sozinha ou dentro do site. O código no endereço é público e só serve para deixar um pedido; quem confirma tudo é a base
// (bmg_beta_contacto_ver e bmg_beta_contacto_enviar, migração 20270169900000).
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Send } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EscolhaTipoEdificio } from "@/components/bms/percurso/EscolhaTipoEdificio";
import { PEDIDO_VAZIO, QUANDO, lerChegada, problemaDoPedido, type PedidoContacto } from "@/components/bms/percurso/regrasEntradas";
import { ASPETO_SERVICO, BotaoLigeiro, BotaoPrincipal, Campo, CARTAO, Carregando, EscolhaCartoes, Etiqueta } from "@/components/bms/pecas";
import { Predio } from "@/components/bms/Predio";
import { mensagemErro } from "@/hooks/bms/useBms";
import { dbBms, lerBms } from "@/hooks/bms/useOperacao";
import { useTemaEmpresa } from "@/hooks/useTemaEmpresa";
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";

const TEMA = { tema: "bmg" as const, corAcento: null, modulos: { bmg_estetica: true } };
const recusada = (e: unknown) => (e as { code?: string } | null)?.code === "42501";
// «Front desk» é nome de casa: quem vem de fora procura portaria
const OPCOES = SERVICOS.map((s) => ({ id: s.id, nome: s.id === "concierge" ? "Portaria" : s.nome, ...ASPETO_SERVICO[s.id] }));
const PERGUNTAS = ["Que espaço é?", "Em que podemos ajudar?", "Para quem ligamos?"] as const;
const SEM_REDE = /failed to fetch|load failed|networkerror|network request failed/i;
const diz = (e: unknown) => (SEM_REDE.test((e as { message?: string } | null)?.message ?? "") ? "Sem ligação à internet. O que escreveu continua aqui: tente outra vez." : mensagemErro(e));
const novoId = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0]! & (15 >> (Number(c) / 4)))).toString(16)));

export default function ContactoPublico() {
  useTemaEmpresa(TEMA);
  const [de] = useState(() => lerChegada(window.location.search, document.referrer, window.location.hostname));
  const q = useQuery({ queryKey: ["bms-contacto", de.codigo], enabled: !!de.codigo, staleTime: Infinity, retry: (n, e) => !recusada(e) && n < 2, queryFn: () => lerBms<{ privacidade_url: string | null }>(dbBms.rpc("bmg_beta_contacto_ver", { p_codigo: de.codigo })) });
  const [p, setP] = useState<PedidoContacto>(PEDIDO_VAZIO), [passo, setPasso] = useState(0), [erro, setErro] = useState<ReturnType<typeof problemaDoPedido>>(null), [armadilha, setArmadilha] = useState("");
  // o mesmo pedido enviado duas vezes (a rede caiu a meio) conta uma vez só; se a pessoa corrigiu alguma coisa pelo meio, é outro e a base junta-os
  const [id, setId] = useState(novoId), titulo = useRef<HTMLHeadingElement>(null), mexeu = useRef(false);
  const enviar = useMutation({
    mutationFn: () => lerBms(dbBms.rpc("bmg_beta_contacto_enviar", { p_codigo: de.codigo, p_dados: { ...p, pedido_id: id, canal: de.canal, utm_source: de.utm_source, campanha: de.campanha, vinda_de: de.vinda_de, nao_preencher: armadilha } })),
  });
  const mudar = <K extends keyof PedidoContacto>(k: K, v: PedidoContacto[K]) => { setErro(null); if (enviar.isError) { setId(novoId()); enviar.reset(); } setP((x) => ({ ...x, [k]: v })); };
  const ir = (n: number) => { mexeu.current = true; setErro(null); enviar.reset(); setPasso(n); };

  useEffect(() => { const antes = document.title; document.title = "Fale connosco | BMG Services"; return () => { document.title = antes; }; }, []);
  // quem usa leitor de ecrã ou teclado segue para a pergunta nova
  useEffect(() => { if (mexeu.current) titulo.current?.focus(); }, [passo, enviar.isSuccess]);

  function submeter(e: FormEvent) {
    e.preventDefault();
    if (enviar.isPending) return;
    if (passo < 2) return ir(passo + 1);
    const x = problemaDoPedido(p);
    setErro(x);
    if (x) document.getElementById(`ct-${x.campo}`)?.focus(); else { mexeu.current = true; enviar.mutate(); }
  }

  if (!de.codigo || recusada(q.error)) return <Fora titulo="Este formulário já não está ativo" texto="Pode falar com a BMG Services pelos contactos do site." />;
  if (q.isLoading) return <Pagina><Carregando texto="A abrir…" /></Pagina>;
  if (q.error) return <Fora titulo="Não conseguimos abrir o formulário" texto="Tente outra vez daqui a pouco."><BotaoPrincipal onClick={() => void q.refetch()} disabled={q.isFetching}>{q.isFetching ? "A tentar…" : "Tentar outra vez"}</BotaoPrincipal></Fora>;
  if (enviar.isSuccess) return (
    <Pagina><div className="bms-entra mx-auto max-w-md space-y-3 pt-6 text-center">
      <Predio semente={p.nome} humor="feliz" className="mx-auto h-32" />
      <h1 ref={titulo} tabIndex={-1} className="text-balance text-3xl font-bold outline-none">Obrigado, {p.nome.trim().split(/\s+/)[0]}!</h1>
      <p className="text-balance text-lg text-muted-foreground">Recebemos o seu pedido. Vamos ligar-lhe para {p.telefone.trim()}.</p>
    </div></Pagina>
  );

  return (
    <Pagina>
      <form onSubmit={submeter} noValidate className="ph-no-capture mx-auto max-w-2xl space-y-6">
        <div className="flex items-center gap-4">
          <Predio semente={p.tipo_edificio ?? "contacto"} humor="feliz" className="h-20" />
          <div className="min-w-0 space-y-2">
            <p className="sr-only">Passo {passo + 1} de 3</p>
            <span aria-hidden="true" className="flex gap-1.5">{PERGUNTAS.map((t, i) => <span key={t} className={cn("h-2 rounded-full transition-all duration-500", i === passo ? "w-8 bg-primary" : i < passo ? "w-4 bg-primary/60" : "w-4 bg-muted")} />)}</span>
            <h1 ref={titulo} tabIndex={-1} className="text-balance text-[1.75rem] font-bold leading-tight outline-none sm:text-4xl">{PERGUNTAS[passo]}</h1>
          </div>
        </div>
        <div key={passo} className={cn(CARTAO, "bms-entra space-y-5 p-4 sm:p-7")}>
          {passo === 0 ? <EscolhaTipoEdificio grande valor={p.tipo_edificio} aoMudar={(t) => { mudar("tipo_edificio", t); ir(1); }} />
            : passo === 1 ? <>
              <EscolhaCartoes rotulo="Serviços" opcoes={OPCOES} escolhido={(s: Servico) => p.servicos.includes(s)} aoTocar={(s) => mudar("servicos", p.servicos.includes(s) ? p.servicos.filter((x) => x !== s) : [...p.servicos, s])} />
              <Campo id="ct-mensagem" rotulo="Quer contar mais? (opcional)"><Textarea id="ct-mensagem" rows={3} maxLength={2000} value={p.mensagem} onChange={(e) => mudar("mensagem", e.target.value)} placeholder="Ex.: dois andares, limpeza todos os dias úteis" /></Campo>
            </> : <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Texto id="nome" rotulo="Nome" valor={p.nome} aoMudar={(v) => mudar("nome", v)} erro={erro} autoComplete="name" />
                <Texto id="telefone" rotulo="Telefone" valor={p.telefone} aoMudar={(v) => mudar("telefone", v)} erro={erro} type="tel" autoComplete="tel" maxLength={40} />
                <Texto id="empresa" rotulo="Empresa (opcional)" valor={p.empresa} aoMudar={(v) => mudar("empresa", v)} erro={erro} autoComplete="organization" />
                <Texto id="email" rotulo="Email (opcional)" valor={p.email} aoMudar={(v) => mudar("email", v)} erro={erro} type="email" autoComplete="email" />
              </div>
              <div className="space-y-2"><Etiqueta className="pl-1 text-sm text-foreground">Melhor altura para ligar (opcional)</Etiqueta>
                <div role="group" aria-label="Melhor altura para ligar" className="flex flex-wrap gap-2">{QUANDO.map((o) => <button key={o.id} type="button" aria-pressed={p.quando === o.id} onClick={() => mudar("quando", p.quando === o.id ? null : o.id)} className={cn("bms-mola min-h-11 rounded-full px-4 text-sm font-bold", p.quando === o.id ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--cartao-dentro))] text-muted-foreground hover:text-foreground")}>{o.nome}</button>)}</div></div>
              {/* só um robô escreve aqui: ninguém o vê, nem com leitor de ecrã, e o nome não diz nada ao preenchimento automático */}
              <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden"><input tabIndex={-1} autoComplete="off" name="nao_preencher" value={armadilha} onChange={(e) => setArmadilha(e.target.value)} /></div>
            </>}
        </div>
        {enviar.error ? <p role="alert" className="text-center font-semibold text-destructive">{diz(enviar.error)}</p> : null}
        <div className="flex items-center justify-between gap-3">
          {passo > 0 ? <BotaoLigeiro type="button" disabled={enviar.isPending} onClick={() => ir(passo - 1)}><ArrowLeft className="h-4 w-4" aria-hidden="true" />Voltar</BotaoLigeiro> : <span />}
          <BotaoPrincipal type="submit" disabled={enviar.isPending} className="h-12 px-7 text-base">{passo < 2 ? <>{(passo === 0 && !p.tipo_edificio) || (passo === 1 && !p.servicos.length) ? "Ainda não sei" : "Continuar"}<ArrowRight className="h-4 w-4" aria-hidden="true" /></> : <><Send className="h-4 w-4" aria-hidden="true" />{enviar.isPending ? "A enviar…" : "Pedir contacto"}</>}</BotaoPrincipal>
        </div>
        {passo === 2 ? <p className="text-center text-sm text-muted-foreground">A BMG Services usa estes dados só para responder ao seu pedido.{q.data?.privacidade_url ? <>{" "}<a href={q.data.privacidade_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-primary underline-offset-4 hover:underline">Política de privacidade</a></> : null}</p> : null}
      </form>
    </Pagina>
  );
}

function Texto({ id, rotulo, valor, aoMudar, erro, ...mais }: { id: string; rotulo: string; valor: string; aoMudar: (v: string) => void; erro: ReturnType<typeof problemaDoPedido>; type?: string; autoComplete?: string; maxLength?: number }) {
  const mau = erro?.campo === id;
  return (
    <Campo id={`ct-${id}`} rotulo={rotulo}>
      <Input maxLength={200} {...mais} id={`ct-${id}`} value={valor} onChange={(e) => aoMudar(e.target.value)} aria-invalid={mau || undefined} aria-describedby={mau ? `ct-${id}-erro` : undefined} className="h-12" />
      {mau ? <p id={`ct-${id}-erro`} role="alert" className="pl-1 text-sm font-semibold text-destructive">{erro.texto}</p> : null}
    </Campo>
  );
}

function Pagina({ children }: { children: React.ReactNode }) {
  return (
    <main className="bms-pagina relative min-h-[100dvh] overflow-x-hidden bg-background px-4 pb-12 pt-6 text-foreground sm:pt-10">
      <p className="mb-8 text-center text-lg font-bold">BMG Services</p>
      {children}
    </main>
  );
}

function Fora({ titulo, texto, children }: { titulo: string; texto: string; children?: React.ReactNode }) {
  return (
    <Pagina><div className="mx-auto max-w-md space-y-3 pt-6 text-center">
      <Predio semente="aviso" humor="dorme" className="mx-auto h-28" />
      <h1 className="text-balance text-2xl font-bold">{titulo}</h1>
      <p className="text-muted-foreground">{texto}</p>
      {children}
    </div></Pagina>
  );
}
