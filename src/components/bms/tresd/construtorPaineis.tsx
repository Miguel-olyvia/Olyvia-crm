// BMLar Beta: os painéis do ecrã do modo «Construir» que aparecem por cima da cena: a barra do que está na mão (com o «Rodar» grande,
// junto ao polegar), a barra do que está escolhido, o painel da sala (nome, espaço, medidas, chão e tinta) e o formulário de um
// equipamento novo. Leve: não importa three.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { COM_ARTIGO, type AmbienteSala, type Falta } from "./regrasAmbiente";
import { ArrowUpDown, Check, Crosshair, LayoutGrid, Minus, Plus, RotateCw, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MiniaturaModelo } from "./Miniatura";
import { botaoAcao, botaoIcone, chip, filaQueRola, foco, rotulo } from "./construtorEstilos";
import { Amostras } from "./construtorPecas";
import {
  CHAOS, GRELHA, TINTAS, TINTA_POR_OMISSAO, medidasDaSala, mudarSala, redimensionarSala,
  type PisoC, type Rot, type SalaC, type TipoLigacao,
} from "./regrasConstrucao";
import { NOME_EQUIPAMENTO_MAX, NOME_LIGACAO, modelosDeEquipamento, nomeDeEquipamento, pintarSala, type Papel } from "./regrasConstrutor";
import type { AtivoPlanta } from "./regrasPlanta";
import { SALAS_PRONTAS } from "./regrasSalasProntas";
import { NEGOCIOS } from "./catalogoMenus";

/** A moldura das barras de baixo: uma faixa por cima da cena, com o conteúdo numa linha que não parte nem sai do ecrã. */
export function Barra({ children, rotuloDaBarra, topo = null }: { children: ReactNode; rotuloDaBarra: string; topo?: ReactNode }) {
  return (
    <div role="group" aria-label={rotuloDaBarra} className="absolute inset-x-0 bottom-0 z-30 border-t border-border bg-card lg:inset-x-auto lg:bottom-3 lg:left-1/2 lg:w-max lg:max-w-[calc(100%-1.5rem)] lg:-translate-x-1/2 lg:border">
      {topo ? <div className="border-b border-border px-2 pt-1.5">{topo}</div> : null}
      <div className="flex flex-wrap items-center gap-2 p-2 sm:flex-nowrap">{children}</div>
    </div>
  );
}

/**
 * Uma fila de amostras (cores de um objeto, estilos de uma porta), como nos jogos: um quadrado por opção, com o nome da escolhida.
 * No telemóvel a fila rola de lado.
 */
export function FilaDeAmostras<T extends string>({ nome, opcoes, valor, aoEscolher }: {
  nome: string; opcoes: readonly { id: T; nome: string; cor: string }[]; valor: T; aoEscolher: (id: T) => void;
}) {
  return (
    <div role="group" aria-label={nome}>
      <p className="text-[11px] text-muted-foreground">{nome}: <span className="font-semibold text-foreground">{opcoes.find((o) => o.id === valor)?.nome ?? ""}</span></p>
      <div className={cn("flex gap-1 pb-1.5", filaQueRola)}>
        {opcoes.map((o) => (
          <button
            key={o.id} type="button" aria-label={`${nome}: ${o.nome}`} aria-pressed={valor === o.id} title={o.nome} onClick={() => aoEscolher(o.id)}
            className={cn("h-11 w-11 shrink-0 border-2 p-1 transition-transform active:scale-90 motion-reduce:transition-none", foco, valor === o.id ? "border-primary" : "border-transparent hover:border-foreground/40")}
          >
            <span className="block h-full w-full rounded-full border border-foreground/25" style={{ background: o.cor }} aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}

/** O nome (e uma linha pequena por baixo) do que está na mão ou escolhido; encolhe e corta quando não cabe. */
export function NomeNaBarra({ titulo, sub }: { titulo: string; sub?: string | null }) {
  return (
    <div className="min-w-0 flex-1 lg:min-w-[8rem] lg:max-w-[16rem]">
      <p className="truncate text-sm font-semibold">{titulo}</p>
      {sub ? <p className="truncate text-[11px] text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

/**
 * O botão «Rodar» grande, sempre à direita (junto ao polegar), com o ângulo de agora. Desligado continua a receber o foco (não se
 * perde o sítio no teclado): só não roda. `atalhos`: a tecla R está ligada (diz-se a quem usa leitor de ecrã).
 */
export function BotaoRodar({ rot, aoRodar, desligado = false, automatico = false, atalhos = true }: { rot: Rot; aoRodar: () => void; desligado?: boolean; automatico?: boolean; atalhos?: boolean }) {
  return (
    <button
      type="button" aria-disabled={desligado || undefined} onClick={() => { if (!desligado) aoRodar(); }} data-construtor-rodar=""
      aria-keyshortcuts={atalhos ? "R" : undefined}
      aria-label={automatico ? `Rodar (está a ${rot} graus; junto a uma parede vira-se sozinho)` : `Rodar (está a ${rot} graus)`}
      className={cn(botaoAcao("forte"), "min-h-14 min-w-[5.5rem] flex-col gap-0.5 px-2", desligado && "opacity-40")}
    >
      <span className="inline-flex items-center gap-1.5"><RotateCw className="h-5 w-5" aria-hidden="true" />Rodar</span>
      <span className="text-[10px] font-semibold tabular-nums tracking-normal opacity-90" aria-hidden="true">{rot}°</span>
    </button>
  );
}

export interface BarraDaMaoProps {
  /** O modelo na mão (objeto ou equipamento), ou a ligação. */
  modelo: string | null;
  ligacao: TipoLigacao | null;
  titulo: string;
  sub?: string | null;
  rot: Rot;
  /** O modelo encosta-se sozinho às paredes (aí a rotação da mão não conta). */
  encosta: boolean;
  /** Um pedido a caminho: os botões esperam. */
  ocupado?: boolean;
  aoRodar: () => void;
  aoFeito: () => void;
  /** Na gaveta: voltar a abrir o catálogo. */
  aoCatalogo?: () => void;
  aoTrocarLigacao?: (q: TipoLigacao) => void;
  /** Pousar sem rato nem dedo: a meio do piso (quem usa o teclado ou um leitor de ecrã não toca no chão). */
  aoPousarAoCentro?: () => void;
  /** O nome da sala onde «Pousar» deixa o objeto (a última que se escolheu); sem ela, «Pousar ao centro». */
  salaDoPouso?: string | null;
  /** A tecla R está ligada (preferência «Atalhos de teclado»). */
  atalhos?: boolean;
}

/** O que está na mão: o que é, «Pousar ao centro», «Feito», e o «Rodar» grande. No telemóvel, «Pousar ao centro» fica numa linha por baixo. */
export function BarraDaMao({ modelo, ligacao, titulo, sub, rot, encosta, ocupado = false, aoRodar, aoFeito, aoCatalogo, aoTrocarLigacao, aoPousarAoCentro, salaDoPouso, atalhos = true }: BarraDaMaoProps) {
  return (
    <Barra rotuloDaBarra="Na mão">
      {ligacao && aoTrocarLigacao ? (
        <div className="flex min-w-0 flex-1 items-center gap-1.5" role="group" aria-label="O que liga os pisos">
          {(["escada", "elevador"] as const).map((q) => (
            <button key={q} type="button" aria-pressed={ligacao === q} className={cn(chip(ligacao === q), "min-h-12 min-w-0 flex-1 px-1.5 sm:flex-none sm:px-2.5")} onClick={() => aoTrocarLigacao(q)}>
              <span className="flex flex-col items-center gap-0.5 sm:flex-row sm:gap-1.5">{q === "elevador" ? <ArrowUpDown className="h-4 w-4" aria-hidden="true" /> : <IconeEscada />}{NOME_LIGACAO[q]}</span>
            </button>
          ))}
        </div>
      ) : (
        <>
          {modelo ? <MiniaturaModelo id={modelo} tamanho={44} className="shrink-0 border border-border" /> : null}
          <NomeNaBarra titulo={titulo} sub={sub} />
        </>
      )}
      {aoCatalogo ? (
        <button type="button" aria-label="Abrir o catálogo" className={cn(botaoAcao(), "w-12 px-0")} onClick={aoCatalogo}><LayoutGrid className="h-5 w-5" aria-hidden="true" /></button>
      ) : null}
      {aoPousarAoCentro ? (
        <button
          type="button" aria-disabled={ocupado || undefined} onClick={() => { if (!ocupado) aoPousarAoCentro(); }}
          className={cn(botaoAcao(salaDoPouso ? "forte" : "normal"), "order-last max-w-full basis-full sm:order-none sm:basis-auto", ocupado && "opacity-40")}
        >
          <Crosshair className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">{salaDoPouso ? `Pousar em ${salaDoPouso}` : "Pousar ao centro"}</span>
        </button>
      ) : null}
      <button
        type="button" aria-label="Feito: largar e voltar à Mão" aria-disabled={ocupado || undefined} onClick={() => { if (!ocupado) aoFeito(); }}
        className={cn(botaoAcao(), ligacao && "w-12 px-0 sm:w-auto sm:px-3", ocupado && "opacity-40")}
      >
        <Check className="h-4 w-4" aria-hidden="true" /><span className={ligacao ? "hidden sm:inline" : undefined}>Feito</span>
      </button>
      <BotaoRodar rot={rot} aoRodar={aoRodar} desligado={ocupado} automatico={encosta} atalhos={atalhos} />
    </Barra>
  );
}

/** Uns degraus, para o botão das escadas. */
export function IconeEscada({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden="true">
      <path d="M3 20h5v-5h5v-5h5V5h3" />
    </svg>
  );
}

export interface PainelSalaProps {
  sala: SalaC;
  /** Os ativos «espaço» deste piso (para dizer que espaço é a sala). */
  espacos: readonly AtivoPlanta[];
  ligados: ReadonlySet<string>;
  aoMudar: (fn: (p: PisoC) => PisoC) => void;
  aoApagar: () => void;
  /** Mobila a sala com uma sala pronta (escritório, cozinha de restaurante, loja…). */
  aoMobilar?: (idPronta: string) => void;
  /** No painel de construção de baixo: em colunas, lado a lado (rola de lado). */
  naDoca?: boolean;
  /** O ambiente da sala (estrelas e o que falta) e o que fazer quando se toca numa falta. */
  ambiente?: AmbienteSala;
  aoResolver?: (f: Falta) => void;
  /** O que diz o botão de uma falta de equipamento real («Juntar» na equipa, «Pedir» no cliente); sem ele, não se pode resolver. */
  acaoEquipamento?: string;
}

/** O ambiente da sala: as estrelas, a barra e o que falta (cada falta é um botão que leva lá). */
export function BlocoAmbiente({ ambiente: a, aoResolver, acaoEquipamento, compacto = false }: { ambiente: AmbienteSala; aoResolver?: (f: Falta) => void; acaoEquipamento?: string; compacto?: boolean }) {
  const mostrar = a.faltas.slice(0, compacto ? 3 : 4);
  return (
    <div role="group" aria-label="Ambiente da sala" className="space-y-1.5">
      <div className="flex items-center gap-2">
        <p className={cn(rotulo, "text-[11px]")}>Ambiente</p>
        <span className="text-base leading-none tracking-[0.05em]" aria-label={`${a.estrelas} de 5 corações`}>
          <span className="text-rose-500">{"♥".repeat(a.estrelas)}</span><span className="text-muted-foreground/30">{"♥".repeat(5 - a.estrelas)}</span>
        </span>
        <span className="text-xs tabular-nums text-muted-foreground">{a.pontos}/100</span>
      </div>
      <div className="h-1.5 w-full bg-muted" aria-hidden="true"><div className="h-full bg-rose-500 transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${a.pontos}%` }} /></div>
      <p className="text-xs text-muted-foreground">
        {a.adivinhado ? `Parece ${COM_ARTIGO[a.tipo]}. ` : ""}
        {a.faltas.length ? "Para subir:" : "Sala perfeita. Quem cá está, adora."}
      </p>
      {mostrar.length ? (
        <ul className="space-y-1">
          {mostrar.map((f) => {
            const acao = aoResolver && (f.funcao || f.ferramenta || (f.forma && acaoEquipamento));
            return (
              <li key={f.id}>
                <button
                  type="button" disabled={!acao} onClick={() => acao && aoResolver!(f)}
                  className={cn("flex min-h-11 w-full items-center gap-2 border border-border bg-background px-2 text-left text-xs transition-colors disabled:cursor-default", foco, acao && "hover:border-foreground")}
                >
                  <span className="min-w-0 flex-1">{f.texto}</span>
                  {f.forma && acaoEquipamento ? <span className="shrink-0 border border-primary px-1.5 py-0.5 text-[11px] font-semibold text-primary">{acaoEquipamento}</span> : null}
                  <span className="shrink-0 font-semibold tabular-nums text-amber-600">+{f.pontos}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/** As salas prontas, por negócio (como as divisões prontas dos jogos). */
function SalasProntas({ aoMobilar, naDoca = false }: { aoMobilar: (id: string) => void; naDoca?: boolean }) {
  const grupos = NEGOCIOS.map((n) => ({ n, salas: SALAS_PRONTAS.filter((s) => s.negocio === n.id) })).filter((g) => g.salas.length);
  if (naDoca) {
    return (
      <div role="group" aria-label="Sala pronta" className="flex h-full flex-col">
        <p className={cn(rotulo, "flex items-center gap-1.5 text-[11px]")}><Sparkles className="h-3.5 w-3.5" aria-hidden="true" />Sala pronta: mobila e pinta de uma vez</p>
        <div className="mt-1 grid min-h-0 flex-1 grid-flow-col grid-rows-3 gap-1.5 [grid-auto-columns:minmax(8.5rem,auto)]">
          {grupos.flatMap(({ n, salas }) => salas.map((s) => (
            <button key={s.id} type="button" title={n.nome} className={cn(chip(false), "flex min-h-0 flex-col items-start justify-center px-2 text-left normal-case tracking-normal")} onClick={() => aoMobilar(s.id)}>
              <span className="text-xs font-semibold leading-tight">{s.nome}</span>
              <span className="text-[10px] leading-tight text-muted-foreground">{n.nome}</span>
            </button>
          )))}
        </div>
      </div>
    );
  }
  return (
    <div role="group" aria-label="Sala pronta" className="space-y-2">
      <p className={cn(rotulo, "flex items-center gap-1.5 text-xs")}><Sparkles className="h-3.5 w-3.5" aria-hidden="true" />Sala pronta: mobila e pinta de uma vez</p>
      {grupos.map(({ n, salas }) => (
        <div key={n.id} className="flex flex-wrap items-center gap-1.5">
          <span className="w-full text-[11px] text-muted-foreground">{n.nome}</span>
          {salas.map((s) => (
            <button key={s.id} type="button" className={cn(chip(false), "normal-case tracking-normal")} onClick={() => aoMobilar(s.id)}>{s.nome}</button>
          ))}
        </div>
      ))}
    </div>
  );
}

const campo = cn("mt-1 block h-11 w-full border border-border bg-background px-3 text-sm font-normal normal-case tracking-normal text-foreground", foco);

/** O painel de uma sala escolhida: nome, espaço, medidas, chão e tinta das paredes. */
export function PainelSala({ sala, espacos, ligados, aoMudar, aoApagar, aoMobilar, naDoca = false, ambiente, aoResolver, acaoEquipamento }: PainelSalaProps) {
  if (naDoca) {
    const medida = (nome: string, qual: "larg" | "prof") => (
      <div className="flex items-center gap-1.5">
        <span className={cn(rotulo, "w-[5.5rem] text-[10px] tracking-[0.08em]")}>{nome}</span>
        <Button variant="outline" className={botaoIcone} aria-label={`Menos ${nome.toLowerCase()}`} onClick={() => aoMudar((p) => redimensionarSala(p, sala.id, sala.larg - (qual === "larg" ? GRELHA : 0), sala.prof - (qual === "prof" ? GRELHA : 0)))}><Minus className="h-4 w-4" aria-hidden="true" /></Button>
        <output aria-live="polite" className="w-12 text-center text-sm tabular-nums">{sala[qual].toLocaleString("pt-PT")} m</output>
        <Button variant="outline" className={botaoIcone} aria-label={`Mais ${nome.toLowerCase()}`} onClick={() => aoMudar((p) => redimensionarSala(p, sala.id, sala.larg + (qual === "larg" ? GRELHA : 0), sala.prof + (qual === "prof" ? GRELHA : 0)))}><Plus className="h-4 w-4" aria-hidden="true" /></Button>
      </div>
    );
    return (
      <div role="group" aria-label="Sala escolhida" className="flex h-full gap-4 overflow-x-auto overflow-y-hidden p-2.5">
        {ambiente ? <div className="w-64 shrink-0 overflow-y-auto overscroll-contain pr-1"><BlocoAmbiente ambiente={ambiente} aoResolver={aoResolver} acaoEquipamento={acaoEquipamento} /></div> : null}
        <div className="flex w-56 shrink-0 flex-col gap-1.5 border-l border-border pl-4">
          <label className={cn(rotulo, "text-[10px]")}>
            Nome da sala
            <input className={cn(campo, "mt-0.5 h-10")} value={sala.nome} maxLength={60} onChange={(ev) => aoMudar((p) => mudarSala(p, sala.id, { nome: ev.target.value }))} />
          </label>
          <label className={cn(rotulo, "text-[10px]")}>
            É o espaço
            <select
              className={cn(campo, "mt-0.5 h-10 px-2")}
              value={sala.ativoId ?? ""}
              onChange={(ev) => {
                const id = ev.target.value || null;
                const a = id ? espacos.find((x) => x.id === id) : undefined;
                aoMudar((p) => mudarSala(p, sala.id, { ativoId: id, ...(a && /^Sala \d+$/.test(sala.nome) ? { nome: a.nome } : {}) }));
              }}
            >
              <option value="">Nenhum (só desenho)</option>
              {espacos.map((a) => <option key={a.id} value={a.id}>{a.nome}{ligados.has(a.id) && a.id !== sala.ativoId ? " (já noutra sala)" : ""}</option>)}
            </select>
          </label>
          <Button variant="outline" className="mt-auto min-h-10 w-full gap-2 rounded-none text-destructive" onClick={aoApagar}><Trash2 className="h-4 w-4" aria-hidden="true" />Apagar a sala</Button>
        </div>
        <div className="flex shrink-0 flex-col gap-1.5 border-l border-border pl-4">
          {medida("Largura", "larg")}
          {medida("Profundidade", "prof")}
          <span className="text-xs text-muted-foreground">{medidasDaSala(sala.larg, sala.prof)}</span>
          <span className="text-[11px] text-muted-foreground">Ou puxe as pegas azuis na sala.</span>
        </div>
        <div className="w-[19rem] shrink-0 space-y-1.5 border-l border-border pl-4">
          <Amostras nome="Chão" opcoes={CHAOS} valor={sala.chao} aoEscolher={(id) => aoMudar((p) => mudarSala(p, sala.id, { chao: id }))} />
        </div>
        <div className="w-[19rem] shrink-0 space-y-1.5 border-l border-border pl-4">
          <Amostras nome="Tinta das paredes" opcoes={TINTAS} valor={sala.tinta ?? TINTA_POR_OMISSAO} aoEscolher={(id) => aoMudar((p) => pintarSala(p, sala.id, id))} />
        </div>
        {aoMobilar ? <div className="shrink-0 border-l border-border pl-4"><SalasProntas aoMobilar={aoMobilar} naDoca /></div> : null}
      </div>
    );
  }
  return (
    <div role="group" aria-label="Sala escolhida" className="space-y-3 p-3 sm:px-4">
      {ambiente ? <BlocoAmbiente compacto ambiente={ambiente} aoResolver={aoResolver} acaoEquipamento={acaoEquipamento} /> : null}
      <div className="flex flex-wrap items-end gap-3">
        <label className={cn(rotulo, "min-w-0 flex-1 basis-48 text-xs")}>
          Nome da sala
          <input className={campo} value={sala.nome} maxLength={60} onChange={(ev) => aoMudar((p) => mudarSala(p, sala.id, { nome: ev.target.value }))} />
        </label>
        <label className={cn(rotulo, "min-w-0 flex-1 basis-48 text-xs")}>
          É o espaço
          <select
            className={cn(campo, "px-2")}
            value={sala.ativoId ?? ""}
            onChange={(ev) => {
              const id = ev.target.value || null;
              const a = id ? espacos.find((x) => x.id === id) : undefined;
              aoMudar((p) => mudarSala(p, sala.id, { ativoId: id, ...(a && /^Sala \d+$/.test(sala.nome) ? { nome: a.nome } : {}) }));
            }}
          >
            <option value="">Nenhum (só desenho)</option>
            {espacos.map((a) => <option key={a.id} value={a.id}>{a.nome}{ligados.has(a.id) && a.id !== sala.ativoId ? " (já noutra sala)" : ""}</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {([["Largura", "larg"], ["Profundidade", "prof"]] as const).map(([nome, qual]) => (
          <div key={qual} className="flex items-center gap-2">
            <span className={cn(rotulo, "w-[6.75rem] text-[11px] tracking-[0.1em]")}>{nome}</span>
            <Button variant="outline" className={botaoIcone} aria-label={`Menos ${nome.toLowerCase()}`} onClick={() => aoMudar((p) => redimensionarSala(p, sala.id, sala.larg - (qual === "larg" ? GRELHA : 0), sala.prof - (qual === "prof" ? GRELHA : 0)))}><Minus className="h-4 w-4" aria-hidden="true" /></Button>
            <output aria-live="polite" className="w-14 text-center text-sm tabular-nums">{sala[qual].toLocaleString("pt-PT")} m</output>
            <Button variant="outline" className={botaoIcone} aria-label={`Mais ${nome.toLowerCase()}`} onClick={() => aoMudar((p) => redimensionarSala(p, sala.id, sala.larg + (qual === "larg" ? GRELHA : 0), sala.prof + (qual === "prof" ? GRELHA : 0)))}><Plus className="h-4 w-4" aria-hidden="true" /></Button>
          </div>
        ))}
        <span className="text-sm text-muted-foreground">{medidasDaSala(sala.larg, sala.prof)}</span>
      </div>
      <Amostras nome="Chão" opcoes={CHAOS} valor={sala.chao} aoEscolher={(id) => aoMudar((p) => mudarSala(p, sala.id, { chao: id }))} />
      <Amostras nome="Tinta das paredes" opcoes={TINTAS} valor={sala.tinta ?? TINTA_POR_OMISSAO} aoEscolher={(id) => aoMudar((p) => pintarSala(p, sala.id, id))} />
      {aoMobilar ? <SalasProntas aoMobilar={aoMobilar} /> : null}
      <Button variant="outline" className="min-h-11 w-full gap-2 rounded-none text-destructive" onClick={aoApagar}><Trash2 className="h-4 w-4" aria-hidden="true" />Apagar a sala</Button>
    </div>
  );
}

export interface EquipamentoNovo { nome: string; modelo: string; forma: string }

/** O formulário de um equipamento novo: o tipo (um modelo do catálogo) e o nome. Depois pousa-se como um objeto. */
export function NovoEquipamento({ papel, lateral, aoCancelar, aoPronto, inicial }: {
  papel: Papel; lateral: boolean; aoCancelar: () => void; aoPronto: (e: EquipamentoNovo) => void;
  /** Vindo de uma falta da sala (ex.: «Climatização»): o tipo já escolhido e um nome proposto. */
  inicial?: { forma: string; nome: string } | null;
}) {
  const tipos = modelosDeEquipamento();
  const [modelo, setModelo] = useState<string>(() => (inicial ? tipos.find((t) => t.forma === inicial.forma)?.id : undefined) ?? tipos[0]?.id ?? "");
  const [nome, setNome] = useState(inicial?.nome ?? "");
  const idNome = useId(), idDica = useId(), idErro = useId();
  /** Tentou pousar sem nome: o campo fica marcado e diz-se o que falta (o botão não se desliga, para o foco não se perder). */
  const [semNome, setSemNome] = useState(false);
  const caixa = useRef<HTMLFormElement>(null);
  const campoNome = useRef<HTMLInputElement>(null);
  // ao abrir, o foco vem para o formulário (para a caixa, não para o campo: no telemóvel abria o teclado)
  useEffect(() => { caixa.current?.focus({ preventScroll: true }); }, []);
  const escolhido = tipos.find((t) => t.id === modelo);
  const limpo = nomeDeEquipamento(nome);
  const falta = semNome && !limpo;
  const pronto = () => { if (escolhido && limpo) aoPronto({ nome: limpo, modelo: escolhido.id, forma: escolhido.forma ?? "caixa" }); };
  return (
    <form
      ref={caixa} tabIndex={-1} noValidate
      aria-label="Novo equipamento" className={cn("flex min-h-0 flex-col bg-card focus-visible:ring-inset", foco, lateral ? "h-full" : "max-h-[min(62vh,30rem)]")}
      onSubmit={(ev) => {
        ev.preventDefault();
        if (!limpo) { setSemNome(true); campoNome.current?.focus(); return; }
        pronto();
      }}
    >
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3">
        <div>
          <p className="text-sm font-semibold">Novo equipamento</p>
          <p className="text-xs text-muted-foreground">
            {papel === "cliente" ? "Escolha o tipo, dê-lhe um nome e pouse-o. Fica à espera: só entra depois de a BMG validar." : "Escolha o tipo, dê-lhe um nome e pouse-o. Fica logo criado no edifício."}
          </p>
        </div>
        <div role="group" aria-label="Tipo de equipamento" className={cn("grid gap-1.5", lateral ? "grid-cols-3" : "grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))]")}>
          {tipos.map((t) => (
            <button
              key={t.id} type="button" aria-pressed={modelo === t.id} onClick={() => setModelo(t.id)}
              className={cn("flex min-h-[5.5rem] flex-col items-center gap-1 border bg-background p-1.5 text-center", foco, modelo === t.id ? "border-primary ring-2 ring-primary" : "border-border hover:border-foreground")}
            >
              <MiniaturaModelo id={t.id} tamanho={56} className="shrink-0" />
              <span className="line-clamp-2 text-[11px] font-semibold leading-tight">{t.nome}</span>
            </button>
          ))}
        </div>
      </div>
      {/* o nome fica sempre à vista, por baixo dos tipos (são muitos e rolam) */}
      <div className="border-t border-border px-3 pb-1 pt-2">
        <label htmlFor={idNome} className={cn(rotulo, "text-xs")}>Nome do equipamento</label>
        <input
          ref={campoNome}
          id={idNome} className={cn(campo, falta && "border-2 border-destructive")} value={nome} maxLength={NOME_EQUIPAMENTO_MAX} required autoComplete="off" enterKeyHint="done"
          aria-invalid={falta || undefined} aria-describedby={falta ? `${idErro} ${idDica}` : idDica}
          placeholder={escolhido ? `${escolhido.nome} da receção` : "Nome"} onChange={(ev) => setNome(ev.target.value)}
        />
        {falta ? <p id={idErro} role="alert" className="mt-1 text-xs font-semibold text-destructive">Dê um nome ao equipamento.</p> : null}
        <p id={idDica} className="mt-1 text-[11px] text-muted-foreground">{limpo ? `${limpo.length} de ${NOME_EQUIPAMENTO_MAX} letras` : "Dê-lhe um nome para o poder pousar."}</p>
      </div>
      <div className="flex gap-2 border-t border-border p-2">
        <button type="button" className={cn(botaoAcao(), "flex-1")} onClick={aoCancelar}>Cancelar</button>
        <button type="submit" className={cn(botaoAcao("forte"), "flex-1", (!limpo || !escolhido) && "opacity-40")} aria-disabled={!limpo || !escolhido || undefined}>Pousar no piso</button>
      </div>
    </form>
  );
}
