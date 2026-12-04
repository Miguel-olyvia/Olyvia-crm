// Sinais de interesse da campanha de emails do grupo (plataforma BMLAR, campanha Boas Festas).
// A função campanha-eventos grava-os em campanha_sinais (lidos por src/hooks/useCampanhaSinais.ts); aqui mostram-se:
//   - na lista de leads, um destaque ao lado do nome («Pediu presente», «Quer avançar», «Interessado»);
//   - no detalhe da lead, um cartão com o que é preciso para ligar.
import { Gift, Flame, Phone, Mail } from "lucide-react";
import { format } from "date-fns";
import { pt } from "date-fns/locale";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export interface CampanhaSinal {
  id: string;
  entity_id: string;
  kind: "pedido" | "clique" | "resposta" | "chamada";
  campaign: string;
  brand: string | null;
  email_code: string | null;
  gift: string | null;
  preferred_time: string | null;
  message: string | null;
  answer: string | null;
  outcome: string | null;
  notes: string | null;
  author: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  occurred_at: string;
}

const RESULTADOS: Record<string, string> = {
  marcou: "Marcou visita ou diagnóstico",
  adiou: "Adiou, voltar a ligar",
  avancou_outro: "Avançou com outro",
  desconfia: "Desconfia, propor obra ou cliente",
  sem_resposta: "Não atendeu",
  nao_interessa: "Não tem interesse",
};

const RESPOSTAS: Record<string, string> = { quero: "Quero avançar", mais_tarde: "Mais para a frente" };

/** O sinal mais forte de uma pessoa: pedido, depois «quero avançar», depois clique ou «mais para a frente». */
export function sinalPrincipal(sinais: CampanhaSinal[] | undefined): CampanhaSinal | null {
  if (!sinais?.length) return null;
  return sinais.find((s) => s.kind === "pedido")
    ?? sinais.find((s) => s.kind === "resposta" && s.answer === "quero")
    ?? sinais.find((s) => s.kind === "clique" || s.kind === "resposta")
    ?? null;
}

function rotulo(s: CampanhaSinal): string {
  if (s.kind === "pedido") return "Pediu presente";
  if (s.kind === "resposta" && s.answer === "quero") return "Quer avançar";
  return "Interessado";
}

const quando = (iso: string) => format(new Date(iso), "d 'de' MMMM, HH:mm", { locale: pt });

/** O destaque ao lado do nome, na lista de leads. */
export function CampanhaDestaque({ sinais }: { sinais: CampanhaSinal[] | undefined }) {
  const s = sinalPrincipal(sinais);
  if (!s) return null;
  const Icone = s.kind === "pedido" ? Gift : Flame;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge
          variant="outline"
          className="text-[10px] px-1 py-0 w-fit whitespace-nowrap font-semibold border-rose-300 text-rose-700 bg-rose-50 dark:border-rose-700 dark:text-rose-300 dark:bg-rose-900/30"
        >
          <Icone className="h-3 w-3 mr-1" />
          {rotulo(s)} · {s.campaign}
        </Badge>
      </TooltipTrigger>
      <TooltipContent>
        {s.kind === "pedido" && s.gift ? `Presente: ${s.gift}. ` : ""}
        {quando(s.occurred_at)}
      </TooltipContent>
    </Tooltip>
  );
}

function telefoneLink(t: string): string {
  const d = t.replace(/[^\d+]/g, "");
  return d.startsWith("+") || d.startsWith("00") ? d : `+351${d}`;
}

/** O cartão no detalhe da lead: o que a pessoa fez na campanha e como lhe ligar. */
export function CampanhaCartao({
  sinais, leadPhone, leadEmail,
}: { sinais: CampanhaSinal[] | undefined; leadPhone: string | null; leadEmail: string | null }) {
  const principal = sinalPrincipal(sinais);
  if (!sinais?.length || !principal) return null;
  const pedido = sinais.find((s) => s.kind === "pedido") ?? null;
  const chamadas = sinais.filter((s) => s.kind === "chamada");
  const outros = sinais.filter((s) => s.kind === "clique" || s.kind === "resposta");
  const telefone = pedido?.contact_phone || leadPhone;
  const email = pedido?.contact_email || leadEmail;
  const Icone = principal.kind === "pedido" ? Gift : Flame;

  return (
    <div className="rounded-lg border border-rose-200 bg-rose-50/60 dark:border-rose-800 dark:bg-rose-950/20 p-4 mb-4 space-y-3">
      <div className="flex items-start gap-3">
        <Icone className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-sm">
            {principal.kind === "pedido" ? "Pediu um presente" : principal.kind === "resposta" && principal.answer === "quero" ? "Respondeu «Quero avançar»" : "Mostrou interesse"}
            {" "}na campanha {principal.campaign}
          </p>
          <p className="text-xs text-muted-foreground">Plataforma de emails · {quando(principal.occurred_at)}</p>
        </div>
      </div>

      {pedido && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          {pedido.gift && (<><dt className="text-muted-foreground">Presente</dt><dd className="font-medium">{pedido.gift}</dd></>)}
          {pedido.preferred_time && (<><dt className="text-muted-foreground">Ligar de</dt><dd className="font-medium">{pedido.preferred_time}</dd></>)}
          {pedido.message && (<><dt className="text-muted-foreground">Mensagem</dt><dd className="whitespace-pre-wrap">{pedido.message}</dd></>)}
          {pedido.email_code && (<><dt className="text-muted-foreground">Veio do email</dt><dd>{pedido.email_code}</dd></>)}
        </dl>
      )}

      {outros.length > 0 && (
        <ul className="text-xs text-muted-foreground space-y-0.5">
          {outros.map((s) => (
            <li key={s.id}>
              {s.kind === "clique" ? "Carregou no botão dos presentes" : `Respondeu «${RESPOSTAS[s.answer ?? ""] ?? s.answer}»`}
              {s.email_code ? ` no email ${s.email_code}` : ""} · {quando(s.occurred_at)}
            </li>
          ))}
        </ul>
      )}

      {chamadas.length > 0 && (
        <ul className="text-xs space-y-0.5">
          {chamadas.map((s) => (
            <li key={s.id}>
              <span className="font-medium">Chamada{s.author ? ` (${s.author})` : ""}:</span>{" "}
              {[s.outcome ? RESULTADOS[s.outcome] ?? s.outcome : null, s.notes].filter(Boolean).join(". ")} · {quando(s.occurred_at)}
            </li>
          ))}
        </ul>
      )}

      {(telefone || email) && (
        <div className="flex flex-wrap gap-2 pt-1">
          {telefone && (
            <Button size="sm" asChild>
              <a href={`tel:${telefoneLink(telefone)}`}><Phone className="h-4 w-4 mr-1" />Ligar {telefone}</a>
            </Button>
          )}
          {email && (
            <Button size="sm" variant="outline" asChild>
              <a href={`mailto:${email}`}><Mail className="h-4 w-4 mr-1" />{email}</a>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
