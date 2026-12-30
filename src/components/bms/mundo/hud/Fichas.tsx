// BMG Services, o Mundo: o que se vê do que está escolhido: o cartão de um equipamento, a barra de um móvel, o painel de uma sala e
// o do piso.
import { useState, type ReactNode } from "react";
import { BadgePlus, CircleCheck, CircleDashed, Clock3, Copy, Hourglass, Palette, RotateCw, Ruler, Trash2, TriangleAlert, Wrench, X } from "lucide-react";
import { NOME_TIPO, type EstadoAtivo, type TipoAtivo } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import type { BarraAtivo, CorBarra } from "../../jogo/regrasSaude";
import type { AmbienteSala, Falta } from "../../tresd/regrasAmbiente";
import { NOME_PISO_MAX, medidasDaSala, nomeDoPiso, type IdAcab, type IdChao, type PisoC, type SalaC } from "../../tresd/regrasConstrucao";
import { CORES_OBJETO, ESTILOS_JANELA, ESTILOS_PORTA, corDaVariante, eHex, type IdCorObjeto } from "../../tresd/regrasVariantes";
import { nomeCurto } from "../../tresd/modeloDoAtivo";
import { dataCurta, estadoEmPalavras } from "../../tresd/regrasVisor";
import { Bt, Coracoes, Escolha, FACE, FOCO, Medida, OutraCor, Painel } from "./base";
import { Acabamentos, Chaos, SalasProntas } from "./Ferramentas";

const TEXTO: Record<CorBarra, string> = { verde: "text-[hsl(152_60%_24%)]", amarelo: "text-warning-text", vermelho: "text-destructive", cinza: "text-muted-foreground" };
const FUNDO: Record<CorBarra, string> = { verde: "bg-success", amarelo: "bg-warning", vermelho: "bg-destructive", cinza: "bg-muted-foreground/50" };
const ICONE = { verde: CircleCheck, amarelo: Clock3, vermelho: TriangleAlert, cinza: CircleDashed } as const;
export function IconeEstado({ cor, className }: { cor: CorBarra; className?: string }) { const I = ICONE[cor]; return <I className={cn("shrink-0", TEXTO[cor], className)} aria-hidden="true" />; }

export function FichaAtivo({ nome, codigo, tipo, estado, barra, aLer, aSair, porIncluir, servico, acoes, folha, curta = false, aoFechar }: { nome: string; /** Num 3D pequeno: só o estado e o botão, para não tapar o sítio. */ curta?: boolean; /** Registado, mas ainda fora do contrato. */ porIncluir?: boolean; codigo: string | null; tipo: TipoAtivo; estado: EstadoAtivo; barra: BarraAtivo | null; aLer: boolean; aSair: boolean; /** Quem lá está a trabalhar. */ servico?: { nome: string; progresso: number; concluida: boolean } | null; acoes?: ReactNode; folha: boolean; aoFechar: () => void }) {
  const p = estadoEmPalavras(barra, estado), v = barra ? Math.round(Math.min(100, Math.max(0, barra.valor))) : 0, ult = dataCurta(barra?.ultima), prox = dataCurta(barra?.proxima);
  return (
    <Painel titulo={nome} folha={folha} aoFechar={aoFechar} pe={acoes}>
      <div className={cn("space-y-3 px-4 text-sm", curta ? "pb-2" : "py-3")}>
        {curta ? null : <p className="text-xs text-muted-foreground">{NOME_TIPO[tipo]}{codigo ? `, ${codigo}` : ""}</p>}
        {p ? <p className={cn("flex items-center gap-2 text-base font-semibold", TEXTO[p.cor])}><IconeEstado cor={p.cor} className="h-5 w-5" />{p.texto}</p> : <p className="text-muted-foreground">{aLer ? "A ler o estado…" : "O estado não está disponível neste momento."}</p>}
        {barra && !barra.semRotina && !curta ? <div role="meter" aria-label="Em dia" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} className="h-2 w-full bg-foreground/10"><div className={cn("h-full motion-safe:transition-[width] motion-safe:duration-700", FUNDO[barra.cor])} style={{ width: `${v}%` }} /></div> : null}
        {barra && !curta ? <p className="leading-snug">{barra.motivo}</p> : null}
        {barra && !barra.semRotina && !curta ? <dl className="grid grid-cols-2 gap-3 border-t border-foreground/[0.08] pt-3"><div><dt className="text-xs text-muted-foreground">Última vez</dt><dd>{ult ?? "Ainda não houve"}</dd></div><div><dt className="text-xs text-muted-foreground">Próxima</dt><dd>{prox ? `até ${prox}` : "Sem data"}</dd></div></dl> : null}
        {servico ? <div className="border-t border-foreground/[0.08] pt-3"><p className="font-semibold text-primary">{servico.concluida ? `${servico.nome} acabou agora` : `${servico.nome} está aqui`}</p><div className="mt-2 h-2 overflow-hidden rounded-full bg-foreground/10"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.round(servico.progresso * 100)}%` }} /></div></div> : null}
        {porIncluir ? <p className="flex gap-2 border-t border-foreground/[0.08] pt-3"><Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-warning-text" aria-hidden="true" /><span><b className="font-semibold">Fora da avença.</b> Entra quando o orçamento for aceite e pago.</span></p> : null}
        {aSair ? <p className="flex gap-2 border-t border-foreground/[0.08] pt-3"><Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-warning-text" aria-hidden="true" /><span><b className="font-semibold">À espera da BMG.</b> Foi pedido para o tirar. Fica aqui até a BMG validar.</span></p> : null}
      </div>
    </Painel>
  );
}

/** Um objeto que está no desenho mas ainda não é um ativo: pedir ajuda ou registá-lo. */
export function FichaObjeto({ nome, sitio, cliente, folha, aTratar, aoAjuda, aoRegistar, aoFechar }: { nome: string; sitio: string; cliente: boolean; folha: boolean; aTratar: boolean; aoAjuda?: () => void; aoRegistar?: () => void; aoFechar: () => void }) {
  const grande = cn("flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold disabled:opacity-60", FOCO);
  return (
    <Painel titulo={nomeCurto(nome)} folha={folha} aoFechar={aoFechar} pe={
      <div className="space-y-2 p-3">
        {aoRegistar ? <button type="button" disabled={aTratar} onClick={aoRegistar} className={cn(grande, "bg-primary text-primary-foreground hover:bg-primary/90")}><BadgePlus className="h-5 w-5" aria-hidden="true" />{aTratar ? "A registar…" : "Registar como ativo"}</button> : null}
        {aoAjuda ? <button type="button" disabled={aTratar} onClick={aoAjuda} className={cn(grande, "bg-foreground/[0.06] hover:bg-foreground/[0.1]")}><Wrench className="h-5 w-5" aria-hidden="true" />Pedir ajuda a um técnico</button> : null}
      </div>}>
      <div className="space-y-2 px-4 py-3 text-sm">
        <p className="text-xs text-muted-foreground">{sitio}</p>
        {nomeCurto(nome) !== nome ? <p className="break-words leading-snug text-muted-foreground">{nome}</p> : null}
        <p className="leading-snug">{cliente ? `Ainda não está ao cuidado da BMG.${aoRegistar ? " Ao registar, recebe aqui o orçamento para o juntar à avença." : ""}` : "Ainda não é um ativo. Ao registar, entra no orçamento deste edifício, no Pipeline."}</p>
      </div>
    </Painel>
  );
}

/** A barra que anda por cima do que está escolhido. */
export function BarraEscolha({ nome, cores, cor, vao, estilo, medidas, aoRodar, aoDuplicar, aoCor, aoEstilo, aoTirar, aoLargar }: {
  nome: string; cores?: boolean; cor?: IdCorObjeto | null; vao?: "porta" | "janela"; estilo?: string | null;
  aoRodar?: () => void; aoDuplicar?: () => void; aoCor?: (c: IdCorObjeto | null) => void; aoEstilo?: (e: string) => void; aoTirar?: () => void; aoLargar: () => void;
  /** O tamanho, em metros: cada campo com o seu nome. */
  medidas?: { campos: readonly { nome: string; valor: number }[]; aoMudar: (v: number[]) => void };
}) {
  const [aberto, setAberto] = useState<"cor" | "medidas" | null>(null), paleta = aberto === "cor";
  return (
    <div className="pointer-events-auto mb-3 flex max-w-[calc(100vw-16px)] flex-col items-center motion-safe:animate-in motion-safe:zoom-in-95 motion-safe:duration-150" role="group" aria-label={nome}>
      {paleta && aoCor ? (
        <div className={cn("mb-1 grid grid-cols-6 p-1", FACE)}>
          <button type="button" aria-label="Cor original" title="Original" aria-pressed={!cor} onClick={() => aoCor(null)} className={cn("grid h-11 w-11 place-items-center", FOCO)}><span className={cn("h-7 w-7 rounded-full rounded-2xl bg-[linear-gradient(135deg,transparent_46%,hsl(var(--destructive))_47%_53%,transparent_54%)]", !cor && "ring-2 ring-primary ring-offset-2 ring-offset-background")} /></button>
          {CORES_OBJETO.map((c) => <button key={c.id} type="button" aria-label={c.nome} title={c.nome} aria-pressed={c.id === cor} onClick={() => aoCor(c.id)} className={cn("grid h-11 w-11 place-items-center", FOCO)}><span className={cn("h-7 w-7 rounded-full rounded-2xl", c.id === cor && "ring-2 ring-primary ring-offset-2 ring-offset-background")} style={{ background: c.cor }} /></button>)}
          <OutraCor pequena cor={(corDaVariante(cor) ?? "#C69560").toLowerCase()} ligado={eHex(cor)} aoMudar={aoCor} />
        </div>
      ) : null}
      {aberto === "medidas" && medidas ? <div className={cn("mb-1 flex w-[280px] max-w-full gap-2 p-2.5", FACE)}>{medidas.campos.map((c, i) => <Medida key={c.nome} nome={c.nome} valor={c.valor} aoMudar={(m) => medidas.aoMudar(medidas.campos.map((k, j) => (i === j ? m : k.valor)))} />)}</div> : null}
      {vao && aoEstilo ? <Escolha rotulo="Estilo" valor={estilo ?? (vao === "porta" ? "madeira" : "branca")} opcoes={vao === "porta" ? ESTILOS_PORTA : ESTILOS_JANELA} aoMudar={aoEstilo} className="mb-1 w-[320px] max-w-full bg-background" /> : null}
      <div className={cn("flex items-center", FACE)}>
        <span className="max-w-[84px] truncate px-3 text-sm font-semibold sm:max-w-[140px]">{nome}</span>
        {aoRodar ? <Bt nome="Rodar (R)" onClick={aoRodar} data-rodar=""><RotateCw className="h-5 w-5" aria-hidden="true" /></Bt> : null}
        {aoDuplicar ? <Bt nome="Duplicar (Ctrl+D)" onClick={aoDuplicar}><Copy className="h-5 w-5" aria-hidden="true" /></Bt> : null}
        {cores && aoCor ? <Bt nome="Mudar a cor" ligado={paleta} onClick={() => setAberto((v) => (v === "cor" ? null : "cor"))}><Palette className="h-5 w-5" aria-hidden="true" /></Bt> : null}
        {medidas ? <Bt nome="Mudar o tamanho" ligado={aberto === "medidas"} onClick={() => setAberto((v) => (v === "medidas" ? null : "medidas"))}><Ruler className="h-5 w-5" aria-hidden="true" /></Bt> : null}
        {aoTirar ? <Bt nome="Tirar (Delete)" tom="alerta" onClick={aoTirar}><Trash2 className="h-5 w-5" aria-hidden="true" /></Bt> : null}
        <Bt nome="Deixar de escolher" className="border-l border-foreground/[0.08]" onClick={aoLargar}><X className="h-5 w-5" aria-hidden="true" /></Bt>
      </div>
      <span aria-hidden="true" className="h-3 border-l border-foreground/60" />
    </div>
  );
}

const Titulo = ({ children }: { children: ReactNode }) => <h3 className="px-4 pb-2 pt-4 text-sm font-semibold">{children}</h3>;

export function FichaSala({ s, amb, podeEstrutura, presos, folha, aoNome, aoArLivre, aoChao, aoPintar, aoMobilar, aoFalta, aoTirar, aoFechar }: { s: SalaC; aoArLivre?: (v: boolean) => void; amb: AmbienteSala | undefined; podeEstrutura: boolean; presos: ReadonlyMap<string, string>; folha: boolean; aoNome: (n: string) => void; aoChao: (c: IdChao) => void; aoPintar: (a: IdAcab) => void; aoMobilar: (id: string) => void; aoFalta: (f: Falta) => void; aoTirar: () => void; aoFechar: () => void }) {
  const [aba, setAba] = useState<"sala" | "mobilar" | "chao" | "paredes">("sala");
  return (
    <Painel titulo={s.nome || "Sala"} legenda={medidasDaSala(s.larg, s.prof)} folha={folha} aoFechar={aoFechar}>
      {podeEstrutura ? <Escolha rotulo="O que mudar" valor={aba} opcoes={[{ id: "sala", nome: "Sala" }, { id: "mobilar", nome: "Mobilar" }, { id: "chao", nome: "Chão" }, { id: "paredes", nome: "Paredes" }]} aoMudar={setAba} className="mx-3 mb-2" /> : null}
      {aba === "sala" ? (
        <div className="space-y-4 px-4 py-4">
          {podeEstrutura ? <label className="block text-xs text-muted-foreground">Nome da sala<input key={s.id} defaultValue={s.nome} maxLength={60} onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== s.nome) aoNome(n); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} className="mt-1 h-11 w-full rounded-2xl bg-foreground/[0.05] px-4 text-base text-foreground outline-none focus:border-primary" /></label> : null}
          {amb ? <div><p className="flex items-center gap-3 text-sm font-semibold">Ambiente<Coracoes n={amb.estrelas} className="[&_svg]:h-4 [&_svg]:w-4" /></p>{amb.faltas.length ? <ul className="mt-2 border-t border-foreground/[0.08]">{amb.faltas.slice(0, 4).map((f) => <LinhaFalta key={f.id} f={f} aoIr={podeEstrutura || !f.ferramenta ? () => aoFalta(f) : undefined} />)}</ul> : <p className="mt-2 text-sm text-muted-foreground">Não falta nada a esta sala.</p>}</div> : null}
          {podeEstrutura && aoArLivre ? <button type="button" role="switch" aria-checked={!!s.aberta} onClick={() => aoArLivre(!s.aberta)} className={cn("flex min-h-11 w-full items-center gap-3 rounded-2xl bg-foreground/[0.05] px-4 py-2 text-left", FOCO)}><span className="min-w-0 flex-1 text-sm font-semibold">Ao ar livre<span className="block text-xs font-normal text-muted-foreground">Só o chão, sem paredes nem telhado</span></span><span aria-hidden="true" className={cn("flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors", s.aberta ? "bg-primary" : "bg-foreground/20")}><span className={cn("h-5 w-5 rounded-full bg-background transition-transform", s.aberta && "translate-x-4")} /></span></button> : null}
          {podeEstrutura ? <button type="button" onClick={aoTirar} className={cn("flex min-h-11 items-center gap-2 text-sm font-semibold text-destructive hover:underline", FOCO)}><Trash2 className="h-4 w-4" aria-hidden="true" />Tirar esta sala</button> : null}
        </div>
      ) : aba === "mobilar" ? <><p className="px-4 py-3 text-sm text-muted-foreground">Troca a mobília da sala por uma já pronta.</p><SalasProntas escolhida={undefined} aoEscolher={(id) => { if (id) aoMobilar(id); }} /></> : aba === "chao" ? <div className="pt-4"><Chaos valor={s.chao} aoMudar={aoChao} /></div> : <div className="pt-4"><Acabamentos valor={s.dentro?.every((d) => d === s.dentro![0]) ? s.dentro[0] : s.dentro ? null : s.tinta ?? "branco"} presos={presos} aoMudar={aoPintar} /></div>}
    </Painel>
  );
}
export function LinhaFalta({ f, sala, aoIr }: { f: Pick<Falta, "texto" | "pontos">; sala?: string; aoIr?: () => void }) {
  const dentro = <><span className="min-w-0 flex-1"><span className="block text-sm">{f.texto}</span>{sala ? <span className="block text-xs text-muted-foreground">{sala}</span> : null}</span><span className="shrink-0 text-sm font-semibold tabular-nums text-primary">+{f.pontos}</span></>;
  return <li className="border-b border-foreground/[0.08]">{aoIr ? <button type="button" onClick={aoIr} className={cn("flex min-h-11 w-full items-center gap-3 py-2 text-left hover:bg-foreground/[0.05]", FOCO)}>{dentro}</button> : <span className="flex min-h-11 items-center gap-3 py-2">{dentro}</span>}</li>;
}

export function FichaPiso({ p, resumo, copiarDe, cheio, folha, aoNome, aoCopiar, aoTirar, aoFechar }: { p: PisoC; resumo: string; copiarDe: readonly PisoC[]; cheio: number; folha: boolean; aoNome: (n: string) => void; aoCopiar: (de: number) => void; aoTirar?: () => void; aoFechar: () => void }) {
  const [certo, setCerto] = useState(false);
  return (
    <Painel titulo={nomeDoPiso(p)} folha={folha} aoFechar={aoFechar}>
      <div className="space-y-4 px-4 py-4">
        <p className="text-sm text-muted-foreground">{resumo}</p>
        <label className="block text-xs text-muted-foreground">Nome do piso<input key={p.nivel} defaultValue={p.nome ?? ""} placeholder={nomeDoPiso({ nivel: p.nivel })} maxLength={NOME_PISO_MAX} onBlur={(e) => aoNome(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} className="mt-1 h-11 w-full rounded-2xl bg-foreground/[0.05] px-4 text-base text-foreground outline-none focus:border-primary" /></label>
      </div>
      {!cheio && copiarDe.length ? <><Titulo>Começar com uma cópia</Titulo><ul className="border-t border-foreground/[0.08]">{copiarDe.map((q) => <li key={q.nivel}><button type="button" onClick={() => aoCopiar(q.nivel)} className={cn("min-h-11 w-full border-b border-foreground/[0.08] px-4 text-left text-sm hover:bg-foreground/[0.05]", FOCO)}>Copiar {nomeDoPiso(q)}</button></li>)}</ul></> : null}
      {aoTirar ? <div className="px-4 py-3">{certo ? <div className="space-y-2"><p className="text-sm">Tirar {nomeDoPiso(p)}{cheio ? ` com ${cheio} ${cheio === 1 ? "coisa" : "coisas"} lá dentro` : ""}? Pode anular a seguir.</p><div className="flex gap-2"><button type="button" onClick={aoTirar} className={cn("h-11 flex-1 bg-destructive text-sm font-semibold text-destructive-foreground", FOCO)}>Tirar piso</button><button type="button" onClick={() => setCerto(false)} className={cn("h-11 flex-1 rounded-full bg-foreground/[0.06] text-sm", FOCO)}>Deixar ficar</button></div></div> : <button type="button" onClick={() => setCerto(true)} className={cn("flex min-h-11 items-center gap-2 text-sm font-semibold text-destructive hover:underline", FOCO)}><Trash2 className="h-4 w-4" aria-hidden="true" />Tirar este piso</button>}</div> : null}
    </Painel>
  );
}
