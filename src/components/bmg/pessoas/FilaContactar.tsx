// BMG-Services (CRM → Pessoas, redesenho 22/12): as duas listas do ecrã «Pessoas». «A contactar»: a fila por grupos (Em atraso,
// Hoje, Esta semana e, discreto no fim, Sem data), cada linha com o marcador de prazo, o passo, a temperatura e Ligar/WhatsApp/Email.
// «Todas»: a linha de sempre com a temperatura, o último contacto escrito e todos os avisos contados. Uma só paragem de Tab por
// lista (roving tabindex): ↑/↓ (e Home/End) andam pelas pessoas, Enter abre.
import { useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, Mail, MessageCircle, Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import { Avatar, fData } from "../pecas";
import { infoPapel, type PessoaBmg } from "./pessoasBmg";
import {
  GRUPOS_FILA, hrefEmail, hrefTel, hrefWhatsapp, marcadorPrazo, temperatura, textoHaDias, type CanalRapido, type Fila, type GrupoFila, type ItemFila,
} from "./aContactar";
import { PilulaTemperatura } from "./pecasPessoas";

/**
 * Roving tabindex em estado React: uma só linha da lista com tabIndex 0 (a última focada, senão a escolhida, senão a 1.ª);
 * ↑/↓/Home/End mudam a linha e levam lá o foco. `ids`: as pessoas das linhas, pela ordem do ecrã.
 */
export function useRoving(ids: readonly string[], preferido: string | null) {
  const [foco, setFoco] = useState<string | null>(null);
  const atual = foco && ids.includes(foco) ? foco : preferido && ids.includes(preferido) ? preferido : ids[0] ?? null;
  const aoTeclar = (e: KeyboardEvent<HTMLElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const alvo = e.target as HTMLElement;
    const i = alvo.matches("[data-linha]") ? ids.indexOf(alvo.dataset.pessoa ?? "") : -1;
    if (i < 0) return;
    e.preventDefault();
    const n = e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : e.key === "ArrowDown" ? Math.min(ids.length - 1, i + 1) : Math.max(0, i - 1);
    const id = ids[n]!;
    setFoco(id);
    [...e.currentTarget.querySelectorAll<HTMLElement>("[data-linha]")].find((l) => l.dataset.pessoa === id)?.focus();
  };
  return { foco: atual, aoTeclar, aoFocar: setFoco };
}

/** As ações rápidas de uma pessoa (só as que têm dado). Links: tel:, wa.me e mailto:. */
export function AcoesRapidas({ p, aoContactar, tamanho = "lg", comTexto = false, className }: {
  p: Pick<PessoaBmg, "nome" | "telefone" | "email">; aoContactar: (canal: CanalRapido) => void; tamanho?: "lg" | "md"; comTexto?: boolean; className?: string;
}) {
  const wa = hrefWhatsapp(p.telefone);
  const tel = hrefTel(p.telefone);
  const mail = hrefEmail(p.email);
  const cls = cn("inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--bmg-line2,hsl(var(--border)))] bg-background text-foreground no-underline hover:border-primary/40 hover:text-primary",
    tamanho === "lg" ? "min-h-11 min-w-11" : "min-h-10 min-w-10", comTexto && "px-3 text-[13px] font-semibold");
  const itens: { k: CanalRapido; href: string; rotulo: string; icone: ReactNode; texto: string; externo?: boolean }[] = [];
  if (tel) itens.push({ k: "telefone", href: tel, rotulo: `Ligar a ${p.nome}`, texto: "Ligar", icone: <Phone className="h-4 w-4" aria-hidden="true" /> });
  if (wa) itens.push({ k: "whatsapp", href: wa, rotulo: `WhatsApp para ${p.nome}`, texto: "WhatsApp", icone: <MessageCircle className="h-4 w-4" aria-hidden="true" />, externo: true });
  if (mail) itens.push({ k: "email", href: mail, rotulo: `Email para ${p.nome}`, texto: "Email", icone: <Mail className="h-4 w-4" aria-hidden="true" /> });
  if (!itens.length) return null;
  return (
    <span className={cn("flex shrink-0 items-center gap-1.5", className)}>
      {itens.map((x) => (
        <a key={x.k} href={x.href} aria-label={x.rotulo} title={comTexto ? undefined : x.rotulo} className={cls} onClick={() => aoContactar(x.k)}
          {...(x.externo ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
          {x.icone}{comTexto ? <span aria-hidden="true">{x.texto}</span> : null}
        </a>
      ))}
    </span>
  );
}

const COR_MARCADOR: Record<GrupoFila, string> = {
  atraso: "text-[var(--bmg-warn)]", hoje: "text-primary", semana: "text-muted-foreground", semData: "text-muted-foreground",
};

function LinhaFila({ it, ativa, foco, hoje, agora, aoEscolher, aoContactar, aoFocar }: {
  it: ItemFila; ativa: boolean; foco: boolean; hoje: string; agora: Date; aoEscolher: () => void; aoContactar: (canal: CanalRapido) => void; aoFocar: () => void;
}) {
  const { pessoa: p, passo } = it;
  const marcador = passo.em ? marcadorPrazo(passo.em, hoje) : "—";
  return (
    <li className={cn("flex items-center gap-2 border-b border-[var(--bmg-line)] pr-3 last:border-b-0", ativa && "bg-primary/5")}>
      <button type="button" data-linha data-pessoa={p.id} tabIndex={foco ? 0 : -1} aria-current={ativa ? "true" : undefined} onClick={aoEscolher} onFocus={aoFocar}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left hover:bg-[var(--bmg-linha-hover)]">
        <span className={cn("w-[52px] shrink-0 text-xs font-bold tabular-nums", COR_MARCADOR[it.grupo])}
          title={passo.em ? fData(passo.em) : "Sem data"}>{marcador}</span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{p.nome}</span>
            <PilulaTemperatura t={temperatura(p, agora)} />
          </span>
          <span className="truncate text-[13px] text-muted-foreground">
            {passo.texto}{passo.sobre ? <> · <span className="text-foreground/80">{passo.sobre.nome}</span></> : null}
          </span>
        </span>
      </button>
      <AcoesRapidas p={p} aoContactar={aoContactar} />
    </li>
  );
}

export function ListaContactar({ fila, grupos, hoje, agora, escolhidaId, fixada, aoEscolher, aoContactar }: {
  fila: Fila;
  /** Os grupos a mostrar (um KPI escolhido mostra só o seu). «Sem data» fica recolhido por omissão. */
  grupos: readonly GrupoFila[];
  hoje: string;
  agora: Date;
  escolhidaId: string | null;
  /** Uma linha da pessoa escolhida fora da vista («Mostrar na mesma»), no topo. */
  fixada: ReactNode;
  aoEscolher: (id: string) => void;
  aoContactar: (p: PessoaBmg, canal: CanalRapido) => void;
}) {
  const [verSemData, setVerSemData] = useState(false);
  const visiveis = GRUPOS_FILA.filter((g) => grupos.includes(g.k) && fila[g.k].length > 0);
  const abertos = visiveis.filter((g) => g.k !== "semData" || verSemData);
  const ids = abertos.flatMap((g) => fila[g.k].map((x) => x.pessoa.id));
  const roving = useRoving(ids, escolhidaId);
  return (
    <div onKeyDown={roving.aoTeclar}>
      {fixada}
      {visiveis.map((g, i) => {
        const recolhido = g.k === "semData" && !verSemData;
        return (
          <section key={g.k} aria-labelledby={`fila-${g.k}`} className="bmg-cascata" style={{ "--i": i } as CSSProperties}>
            {g.k === "semData" ? (
              <h3 id={`fila-${g.k}`} className="border-b border-[var(--bmg-line)] bg-card/95">
                <button type="button" aria-expanded={!recolhido} aria-controls="fila-semData-lista" onClick={() => setVerSemData((x) => !x)}
                  className="flex min-h-11 w-full items-center justify-between px-4 text-xs font-bold uppercase tracking-[.05em] text-muted-foreground hover:text-foreground">
                  <span>Sem data ({fila.semData.length})</span>
                  <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", !recolhido && "rotate-180")} aria-hidden="true" />
                </button>
              </h3>
            ) : (
              <h3 id={`fila-${g.k}`} className={cn("sticky top-0 z-[1] flex items-center justify-between border-b border-[var(--bmg-line)] bg-card/95 px-4 py-2 text-xs font-bold uppercase tracking-[.05em] backdrop-blur",
                g.k === "atraso" ? "text-[var(--bmg-warn)]" : "text-muted-foreground")}>
                {g.titulo}<span className="tabular-nums">{fila[g.k].length}</span>
              </h3>
            )}
            {recolhido ? null : (
              <ul id={g.k === "semData" ? "fila-semData-lista" : undefined}>
                {fila[g.k].map((it) => (
                  <LinhaFila key={it.pessoa.id} it={it} ativa={it.pessoa.id === escolhidaId} foco={it.pessoa.id === roving.foco} hoje={hoje} agora={agora}
                    aoEscolher={() => aoEscolher(it.pessoa.id)} aoContactar={(c) => aoContactar(it.pessoa, c)} aoFocar={() => roving.aoFocar(it.pessoa.id)} />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

export function LinhaPessoa({ p, ativa, foco, agora, empresa, aoEscolher, aoFocar, foraDaVista }: {
  p: PessoaBmg; ativa: boolean; foco: boolean; agora: Date; empresa?: string | null; aoEscolher: () => void; aoFocar?: () => void; foraDaVista?: boolean;
}) {
  const ha = textoHaDias(p.ultimoContacto, agora);
  const edificios = [...new Set(p.ligacoes.map((l) => l.nome))];
  const [primeiro, ...outros] = p.avisos;
  return (
    <li className={cn("border-b border-[var(--bmg-line)] last:border-b-0", ativa && "bg-primary/5")}>
      <button type="button" data-linha data-pessoa={p.id} tabIndex={foco ? 0 : -1} onClick={aoEscolher} onFocus={aoFocar} aria-current={ativa ? "true" : undefined}
        className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--bmg-linha-hover)]">
        <Avatar nome={p.nome} empresa={empresa} tamanho={40} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{p.nome}</span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{infoPapel(p.papel).singular}</span>
            {foraDaVista ? <span className="rounded-full border border-dashed px-2 py-0.5 text-[11px] text-muted-foreground">fora da vista</span> : null}
          </span>
          {p.entidades.length ? <span className="text-[13px] text-muted-foreground">{p.entidades.join(" · ")}</span> : null}
          {edificios.length ? (
            <span className="flex flex-wrap gap-1.5">
              {edificios.slice(0, 3).map((e) => <span key={e} className="rounded-md bg-primary/10 px-2 py-0.5 text-[11px] text-primary">{e}</span>)}
              {edificios.length > 3 ? <span className="text-[11px] text-muted-foreground">+{edificios.length - 3}</span> : null}
            </span>
          ) : null}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <PilulaTemperatura t={temperatura(p, agora)} />
          {ha ? (
            <span className="text-xs text-muted-foreground">
              Último contacto {ha}<span className="sr-only"> ({fData(p.ultimoContacto)})</span>
            </span>
          ) : null}
          {primeiro ? (
            <span className="rounded-full bg-[var(--bmg-quente-f)] px-2 py-0.5 text-[11px] font-semibold text-[var(--bmg-warn)]" title={p.avisos.map((a) => a.texto).join("\n")}>
              {primeiro.curto}{outros.length ? ` +${outros.length}` : ""}
              {outros.length ? <span className="sr-only">: {outros.map((a) => a.curto).join(", ")}</span> : null}
            </span>
          ) : null}
        </span>
      </button>
    </li>
  );
}
