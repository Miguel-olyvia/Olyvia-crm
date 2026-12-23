// Quem faz este trabalho sempre: um botão com o técnico escolhido que abre a lista, do melhor para o pior. Serve o plano, a rotina e o contrato.
import { useId, useState } from "react";
import { Check, ChevronDown, UserPlus, UserX } from "lucide-react";
import { cn } from "@/lib/utils";
import { BotaoLigeiro, Carregando, Chip, ErroLeitura, TOM } from "../pecas";
import { duracaoTexto } from "../tarefas/regrasTarefas";
import { textoLivre, type TecnicoFixo } from "./tecnicoRotina";

const iniciais = (nome: string) => nome.split(/\s+/).filter(Boolean).map((x) => x[0]).filter((_, i, l) => i === 0 || i === l.length - 1).join("").toUpperCase();
const tom = (t: TecnicoFixo) => (t.vezes === 0 || t.livre === t.vezes ? "ok" : t.livre === 0 ? "alerta" : "aviso") as "ok" | "alerta" | "aviso";

export function EscolherTecnico({ rotulo, valor, nome, varios = false, lista, aLer, erro, aGravar = false, vazio = "Escolher um técnico fixo", aoMudar }: {
  /** Para quem ouve o ecrã: «Quem faz a limpeza da Sede». */ rotulo: string;
  valor: string | null;
  /** O nome guardado, para quem já não vem na lista (saiu da empresa). */ nome?: string | null;
  /** As rotinas têm técnicos diferentes. */ varios?: boolean;
  lista: readonly TecnicoFixo[]; aLer: boolean; erro: unknown; aGravar?: boolean; vazio?: string;
  aoMudar: (t: TecnicoFixo | null) => void;
}) {
  const [aberto, setAberto] = useState(false), [todos, setTodos] = useState(false), id = useId();
  const atual = lista.find((t) => t.tecnico.pessoa_id === valor) ?? null, quem = atual?.tecnico.nome ?? (valor ? nome ?? "Técnico" : null);
  // quem está escolhido aparece sempre, mesmo que não seja dos primeiros
  const primeiros = lista.slice(0, 4), aVer = todos ? lista : atual && !primeiros.includes(atual) ? [...primeiros, atual] : primeiros;
  const escolher = (t: TecnicoFixo | null) => { setAberto(false); if ((t?.tecnico.pessoa_id ?? null) !== valor || varios) aoMudar(t); };
  return (
    <div className="space-y-2">
      <button type="button" aria-label={`${rotulo}: ${varios ? "vários técnicos" : quem ?? "ninguém"}. Mudar.`} aria-expanded={aberto} aria-controls={id} disabled={aGravar} onClick={() => setAberto((a) => !a)}
        className="bms-mola flex min-h-14 w-full items-center gap-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] px-3 py-2 text-left text-card-foreground disabled:opacity-60">
        <span aria-hidden="true" className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold", quem ? "bg-primary text-primary-foreground" : varios ? TOM.azul : TOM.neutro)}>{quem ? iniciais(quem) : <UserPlus className="h-5 w-5" />}</span>
        <span className="min-w-0 flex-1">
          <span className="block break-words font-bold">{aGravar ? "A entregar…" : varios ? "Vários técnicos" : quem ?? vazio}</span>
          <span className="block break-words text-sm text-muted-foreground">
            {varios ? "Escolhe um para ficar com tudo" : atual ? textoLivre(atual) : quem ? "Já não está na lista de técnicos" : aLer ? "A ver quem está livre…" : "As tarefas ficam por atribuir"}
          </span>
        </span>
        <ChevronDown className={cn("h-5 w-5 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:duration-300", aberto && "rotate-180")} aria-hidden="true" />
      </button>
      <div id={id} hidden={!aberto}>
        {!aberto ? null : aLer ? <Carregando texto="A ver quem está livre…" /> : erro ? <ErroLeitura erro={erro} /> : (
          <div className="bms-entra space-y-1.5" role="radiogroup" aria-label={rotulo}>
            {!lista.length ? <p className="px-3 py-2 text-sm text-muted-foreground">Ainda não há técnicos. São as pessoas com função de técnico no RH da BMClean, da BM24 e da BMConcierge.</p> : null}
            {aVer.map((t) => {
              const sim = !varios && t.tecnico.pessoa_id === valor;
              return (
                <button key={t.tecnico.pessoa_id} type="button" role="radio" aria-checked={sim} onClick={() => escolher(t)}
                  className={cn("bms-mola flex min-h-14 w-full items-center gap-3 rounded-3xl bg-card px-3 py-2 text-left text-card-foreground shadow-cartao", sim && "bg-secondary")}>
                  <span aria-hidden="true" className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold", sim ? "bg-primary text-primary-foreground" : TOM.neutro)}>{sim ? <Check className="h-4 w-4" /> : iniciais(t.tecnico.nome)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-bold">{t.tecnico.nome}</span>
                    <span className="block break-words text-sm text-muted-foreground">{t.tecnico.empresa_nome.replace(/\s*Beta$/, "")} · {t.carga ? `já tem ${duracaoTexto(Math.round(t.carga))} em 4 semanas` : "agenda livre"}</span>
                    <span className="mt-1.5 flex flex-wrap gap-1.5"><Chip tom={tom(t)}>{textoLivre(t)}</Chip>{t.especialidade ? null : <Chip>Outra área</Chip>}{t.zona ? <Chip>Trabalha na zona</Chip> : null}{t.tecnico.subcontratado ? <Chip>Subcontratado</Chip> : null}</span>
                  </span>
                </button>
              );
            })}
            <div className="flex flex-wrap gap-1">
              {lista.length > aVer.length ? <BotaoLigeiro type="button" onClick={() => setTodos(true)}>Ver os {lista.length}</BotaoLigeiro> : null}
              {valor || varios ? <BotaoLigeiro type="button" onClick={() => escolher(null)}><UserX className="mr-2 h-4 w-4" aria-hidden="true" />Sem técnico fixo</BotaoLigeiro> : null}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
