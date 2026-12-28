// As peças visuais dos fornecedores (28/12/2026): o ícone de cada especialidade, os botões de contacto e o cartão de cada empresa.
import {
  Building2, Bug, Cctv, ClipboardCheck, Coffee, DoorOpen, Droplets, FireExtinguisher, Flame, Frame, Gauge, Hammer, Handshake, KeyRound, Leaf, Mail, MessageCircle, PaintRoller, Phone, ShieldCheck, Shirt,
  Snowflake, Sparkles, SprayCan, Star, WashingMachine, Waves, Zap, type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BotaoSecundario, CARTAO, Chip, Etiqueta, TOM, ordem, type Tom } from "../pecas";
import { telefoneLimpo } from "../percurso/regrasPercurso";
import { AREAS, anosDeMovimento, ePrimeiro, mesEAno, nomeDaArea, trabalhaConnosco } from "./areasFornecedor";
import { TIPOS_FORNECEDOR, type Fornecedor } from "./regrasFornecedores";

const ASPETO: Record<string, { Icone: LucideIcon; tom: Tom }> = {
  avac: { Icone: Snowflake, tom: "azul" }, eletricidade: { Icone: Zap, tom: "aviso" }, canalizacao: { Icone: Droplets, tom: "azul" }, bombas: { Icone: Gauge, tom: "lilas" }, incendio: { Icone: FireExtinguisher, tom: "alerta" },
  gas: { Icone: Flame, tom: "pessego" }, portas: { Icone: DoorOpen, tom: "pessego" }, chaves: { Icone: KeyRound, tom: "aviso" }, obras: { Icone: PaintRoller, tom: "pessego" }, fachadas: { Icone: Building2, tom: "lilas" },
  serralharia: { Icone: Frame, tom: "azul" }, cctv: { Icone: Cctv, tom: "lilas" }, vigilancia: { Icone: ShieldCheck, tom: "azul" }, limpeza: { Icone: Sparkles, tom: "menta" }, higiene: { Icone: SprayCan, tom: "menta" },
  maquinas: { Icone: WashingMachine, tom: "menta" }, pragas: { Icone: Bug, tom: "alerta" }, verdes: { Icone: Leaf, tom: "menta" }, piscinas: { Icone: Waves, tom: "azul" }, inspecoes: { Icone: ClipboardCheck, tom: "lilas" },
  materiais: { Icone: Hammer, tom: "pessego" }, fardas: { Icone: Shirt, tom: "lilas" }, copa: { Icone: Coffee, tom: "pessego" }, outro: { Icone: Handshake, tom: "azul" },
};
// eslint-disable-next-line react-refresh/only-export-components
export const aspetoDaArea = (id: string | undefined) => ASPETO[id ?? "outro"] ?? ASPETO.outro!;

export function FiguraArea({ area, grande }: { area: string | undefined; grande?: boolean }) {
  const { Icone, tom } = aspetoDaArea(area);
  return <span aria-hidden="true" className={cn("grid shrink-0 place-items-center rounded-full", grande ? "h-16 w-16" : "h-12 w-12", TOM[tom])}><Icone className={cn("bms-acena", grande ? "h-7 w-7" : "h-5 w-5")} /></span>;
}

/** «914434100» lê-se melhor em grupos de três. */
// eslint-disable-next-line react-refresh/only-export-components
export const telefoneBonito = (t: string): string => (/^\d{9}$/.test(t.replace(/\s/g, "")) ? t.replace(/\s/g, "").replace(/(\d{3})(\d{3})(\d{3})/, "$1 $2 $3") : t);

/** Ligar, WhatsApp e email. Só aparece o que se pode mesmo usar: um número fixo não tem WhatsApp. */
export function Contactar({ f, grande }: { f: Pick<Fornecedor, "nome" | "telefone" | "email" | "contacto_nome">; grande?: boolean }) {
  const tel = telefoneLimpo(f.telefone), movel = !!tel && /^\+3519/.test(tel), quem = f.contacto_nome ?? f.nome;
  if (!tel && !f.email) return <p className="text-sm font-semibold text-muted-foreground">Ainda sem contacto</p>;
  const redondo = "h-11 w-11 shrink-0 px-0";
  return (
    <div className="relative z-10 flex flex-wrap items-center gap-2">
      {tel ? (grande
        ? <BotaoSecundario asChild className="h-14 flex-1 bg-primary px-6 text-base text-primary-foreground hover:bg-primary/90 sm:flex-none"><a href={`tel:${tel}`} aria-label={`Ligar a ${quem}, ${telefoneBonito(f.telefone!)}`}><Phone className="h-5 w-5" aria-hidden="true" /><span className="tabular-nums">{telefoneBonito(f.telefone!)}</span></a></BotaoSecundario>
        : <BotaoSecundario asChild><a href={`tel:${tel}`} aria-label={`Ligar a ${quem}, ${telefoneBonito(f.telefone!)}`}><Phone className="h-4 w-4" aria-hidden="true" /><span className="tabular-nums">{telefoneBonito(f.telefone!)}</span></a></BotaoSecundario>) : null}
      {movel ? <BotaoSecundario asChild className={cn(redondo, grande && "h-14 w-14")}><a href={`https://wa.me/${tel!.slice(1)}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp de ${quem}`} title="WhatsApp"><MessageCircle className="h-5 w-5" aria-hidden="true" /></a></BotaoSecundario> : null}
      {f.email ? <BotaoSecundario asChild className={cn(tel ? redondo : "", grande && (tel ? "h-14 w-14" : "h-14 px-6 text-base"))}><a href={`mailto:${encodeURIComponent(f.email)}`} aria-label={`Email para ${quem}`} title={f.email}><Mail className="h-5 w-5" aria-hidden="true" />{tel ? null : "Email"}</a></BotaoSecundario> : null}
    </div>
  );
}

const PrimeiraEscolha = () => <Chip tom="aviso"><Star className="h-3 w-3 fill-current" aria-hidden="true" />1.ª escolha</Chip>;
const linhaDebaixo = (f: Fornecedor) => [TIPOS_FORNECEDOR.find((t) => t.id === f.tipo)?.nome, f.zona].filter(Boolean).join(" · ");

export function CartaoFornecedor({ f, i, areas, nota, abrir }: { f: Fornecedor; i: number; /** As áreas que se procuram: diz se é a 1.ª escolha delas. */ areas: readonly string[]; nota: string | null; abrir: () => void }) {
  const primeiro = areas.length ? ePrimeiro(f, areas) : f.primeira_escolha.length > 0;
  return (
    <li style={ordem(i)} className={cn(CARTAO, "group bms-entra bms-mola bms-levanta relative flex min-w-0 flex-col gap-3 p-5 focus-within:ring-[3px] focus-within:ring-primary/40")}>
      <div className="flex items-start gap-3">
        <FiguraArea area={areas.find((a) => f.areas.includes(a)) ?? f.areas[0]} />
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-lg font-bold leading-snug"><button type="button" onClick={abrir} className="text-left outline-none after:absolute after:inset-0 after:rounded-[1.75rem] after:content-['']">{f.nome}</button></h3>
          <p className="text-sm text-muted-foreground">{linhaDebaixo(f)}</p>
        </div>
      </div>
      {f.descricao ? <p className="line-clamp-3 text-[15px] leading-relaxed">{f.descricao}</p> : null}
      {f.areas.length || primeiro ? <div className="flex flex-wrap gap-1.5">{primeiro ? <PrimeiraEscolha /> : null}{f.areas.map((a) => <Chip key={a}>{nomeDaArea(a)}</Chip>)}</div> : null}
      <div className="mt-auto space-y-3 pt-1">
        <p className="text-sm text-muted-foreground">{[f.contacto_nome ? `Falar com ${f.contacto_nome}` : null, nota].filter(Boolean).join(" · ")}</p>
        <Contactar f={f} />
      </div>
    </li>
  );
}

/** Quem se chama primeiro: em grande, com o telefone à mão. */
export function ChamaPrimeiro({ f, areas, abrir }: { f: Fornecedor; areas: readonly string[]; abrir: () => void }) {
  const area = areas.find((a) => f.primeira_escolha.includes(a));
  return (
    <section aria-label="Quem se chama primeiro" className={cn(CARTAO, "group bms-entra relative flex flex-col gap-5 overflow-hidden p-5 sm:p-7 md:flex-row md:items-center")}>
      <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[hsl(var(--bms-sol))] opacity-60" />
      <div className="relative flex min-w-0 flex-1 items-start gap-4">
        <FiguraArea area={area} grande />
        <div className="min-w-0 space-y-1">
          <p className="flex items-center gap-1.5 text-sm font-bold text-[hsl(var(--bms-sol-t))]"><Star className="h-4 w-4 fill-current" aria-hidden="true" />Chama primeiro</p>
          <h2 className="break-words text-2xl font-semibold leading-tight">{f.nome}</h2>
          <p className="text-[15px] text-muted-foreground">{[f.contacto_nome ? `Falar com ${f.contacto_nome}` : null, f.zona].filter(Boolean).join(" · ")}</p>
          {f.descricao ? <p className="max-w-xl text-[15px] leading-relaxed">{f.descricao}</p> : null}
        </div>
      </div>
      <div className="relative flex flex-col gap-2 md:items-end"><Contactar f={f} grande /><button type="button" onClick={abrir} className="min-h-11 rounded-full px-4 text-sm font-bold text-primary">Ver a ficha</button></div>
    </section>
  );
}

/** As especialidades, em azulejos: só as que têm alguém. No telemóvel correm para o lado, em duas filas. */
export function Especialidades({ contagem, escolher }: { contagem: ReadonlyMap<string, number>; escolher: (id: string) => void }) {
  return (
    <div role="group" aria-label="Especialidades" className="-mx-4 grid auto-cols-[8.5rem] grid-flow-col grid-rows-2 gap-2 overflow-x-auto px-4 pb-3 pt-1 [scrollbar-width:none] md:mx-0 md:grid-flow-row md:auto-cols-auto md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 md:grid-rows-none md:overflow-visible md:px-0">
      {AREAS.filter((a) => contagem.get(a.id)).map((a, i) => {
        const { Icone, tom } = aspetoDaArea(a.id), n = contagem.get(a.id)!;
        return (
          <button key={a.id} type="button" onClick={() => escolher(a.id)} style={ordem(i)}
            className="group bms-entra bms-mola bms-levanta flex min-h-[7rem] min-w-0 flex-col items-start justify-between gap-2 rounded-3xl bg-card p-3 text-left shadow-cartao">
            <span className="flex w-full items-center justify-between"><span className={cn("grid h-10 w-10 place-items-center rounded-full", TOM[tom])}><Icone className="bms-acena h-5 w-5" aria-hidden="true" /></span><span className="text-sm font-bold tabular-nums text-muted-foreground" aria-label={n === 1 ? "1 fornecedor" : `${n} fornecedores`}>{n}</span></span>
            <span className="text-sm font-bold leading-tight">{a.nome}</span>
          </button>
        );
      })}
    </div>
  );
}

/** O que se tem trabalhado com ele: os documentos de cada ano. Sem valores. */
export function Atividade({ f, agora = new Date() }: { f: Fornecedor; agora?: Date }) {
  const anos = anosDeMovimento(f.movimentos, agora.getFullYear()), max = Math.max(1, ...anos.map((a) => a.n));
  return (
    <section aria-label="Atividade" className={cn(CARTAO, "bms-entra space-y-4 p-5")}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Trabalho connosco</h2>{f.ultimo_movimento_em ? <Chip tom={trabalhaConnosco(f, agora) ? "ok" : "neutro"}>{trabalhaConnosco(f, agora) ? "Ativo" : "Parado"}</Chip> : null}</div>
      {anos.length ? (
        <>
          <ul aria-label="Documentos por ano" className="flex h-36 items-stretch gap-3">
            {anos.map((a, i) => (
              <li key={a.ano} aria-label={`${a.ano}: ${a.n} ${a.n === 1 ? "documento" : "documentos"}`} className="flex min-w-0 max-w-20 flex-1 flex-col items-center gap-1 text-sm">
                <span aria-hidden="true" className="flex w-full flex-1 flex-col items-center justify-end gap-1"><span className="font-bold tabular-nums">{a.n}</span><span className="bms-sobe w-full max-w-10 origin-bottom rounded-t-lg bg-primary" style={{ ...ordem(i), height: a.n ? `${Math.max(4, (a.n / max) * 78)}%` : 2 }} /></span>
                <span aria-hidden="true" className="tabular-nums text-muted-foreground">{a.ano}</span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">Faturas e outros documentos por ano.{f.ultimo_movimento_em ? ` O último é de ${mesEAno(f.ultimo_movimento_em)}.` : ""}</p>
        </>
      ) : <p className="text-[15px] text-muted-foreground">Ainda não há documentos dele.</p>}
      {f.empresas.length ? <div className="space-y-1.5"><Etiqueta>Trabalha com</Etiqueta><div className="flex flex-wrap gap-1.5">{f.empresas.map((e) => <Chip key={e} tom="azul">{e}</Chip>)}</div></div> : null}
    </section>
  );
}

/** Escolher várias de uma lista, em pastilhas que se ligam e desligam. */
export function VariasPastilhas({ rotulo, opcoes, escolhidas, tocar }: { rotulo: string; opcoes: readonly { id: string; nome: string }[]; escolhidas: readonly string[]; tocar: (id: string) => void }) {
  return (
    <div role="group" aria-label={rotulo} className="flex flex-wrap gap-2">
      {opcoes.map((o) => {
        const sim = escolhidas.includes(o.id);
        return <button key={o.id} type="button" aria-pressed={sim} onClick={() => tocar(o.id)} className={cn("bms-mola min-h-11 rounded-full px-4 text-sm font-bold", sim ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--cartao-dentro))] text-foreground")}>{o.nome}</button>;
      })}
    </div>
  );
}
