// BMG-Services (16/12): a ficha de cada lead de edifício (vLead do protótipo), só com a estrutura: a jornada em 11 passos e os sete
// separadores (Resumo, Qualificação, Ficha de levantamento, Diagnóstico, Orçamento · Método BMG, Proposta, Fecho). Sem leads ainda
// (fase 2): os campos aparecem vazios e desativados, as ações desativadas com «Disponível na fase 2». Nenhum valor inventado: os
// parâmetros do Método BMG (margens, piso, rácios) não se mostram em número; o orçamento só calcula depois da visita.
import { useId, useState, type ReactNode } from "react";
import { CalendarCheck, Check, ClipboardList, Mail, Plus, TriangleAlert, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { Anel } from "../pecas";
import { Separadores } from "../edificio/Separadores";
import { docTabId, docTabPanelId } from "@/components/inventory/DocumentSheet";
import { BotaoFase } from "../contratos/pecasSemDados";
import {
  AREAS_MANUTENCAO, CADENCIA_FOLLOW_UP, CLASSIFICACOES, CRITERIOS_SQL, DECISORES, DIAPOSITIVOS, ETAPAS, FASE_LEADS, NICHOS, NIVEIS,
  ORIGENS, PACOTES, PERGUNTAS_ICP, REATIVACOES_MESES, SEPARADORES_LEAD, SERVICOS_LEAD, VALIDADE_PROPOSTA_DIAS, type SeparadorLead,
} from "./regrasLeads";

const ID_BASE = "bmg-lead";
const CAMPO = "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm disabled:cursor-not-allowed disabled:opacity-60";

/** Um campo da ficha, vazio e desativado (sem lead não há o que preencher). */
function Campo({ rotulo, tipo = "texto", opcoes, obrigatorio, largo }: {
  rotulo: string;
  tipo?: "texto" | "data" | "numero" | "lista" | "area";
  opcoes?: readonly string[];
  obrigatorio?: boolean;
  largo?: boolean;
}) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-1", largo && "sm:col-span-2 lg:col-span-3")}>
      <label htmlFor={id} className="text-sm font-medium">{rotulo}{obrigatorio ? <span className="text-destructive" aria-hidden="true"> *</span> : null}</label>
      {tipo === "lista" ? (
        <select id={id} className={CAMPO} disabled defaultValue="" required={obrigatorio}>
          <option value="">Escolher</option>
          {(opcoes ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : tipo === "area" ? (
        <textarea id={id} rows={3} disabled required={obrigatorio} className={cn(CAMPO, "h-auto py-2")} />
      ) : (
        <input id={id} type={tipo === "data" ? "date" : tipo === "numero" ? "number" : "text"} disabled required={obrigatorio} className={CAMPO} />
      )}
    </div>
  );
}

const Grelha = ({ children, colunas = 3 }: { children: ReactNode; colunas?: 3 | 4 }) => (
  <div className={cn("grid gap-3 sm:grid-cols-2", colunas === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3")}>{children}</div>
);

function Bloco({ titulo, texto, acoes, children }: { titulo: string; texto?: ReactNode; acoes?: ReactNode; children?: ReactNode }) {
  return (
    <section className="bmg-cartao space-y-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">{titulo}</h3>
          {texto ? <p className="text-sm text-muted-foreground">{texto}</p> : null}
        </div>
        {acoes ? <div className="flex flex-wrap items-center gap-2">{acoes}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** A regra do manual em destaque (o `regra` do protótipo). */
const Regra = ({ children }: { children: ReactNode }) => (
  <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" /><span>{children}</span>
  </p>
);

const Estado = ({ children }: { children: ReactNode }) => <span className="bmg-chip e-outra">{children}</span>;

/** As perguntas Sim/Não (ICP e SQL), sem resposta. */
function Perguntas({ itens, nome }: { itens: readonly string[]; nome: string }) {
  return (
    <ol className="divide-y rounded-xl border">
      {itens.map((p, n) => (
        <li key={p} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold bmg-num" aria-hidden="true">{n + 1}</span>
          <span className="min-w-0 flex-1 text-sm">{p}</span>
          <fieldset className="flex gap-3 text-sm" disabled>
            <legend className="sr-only">{`${nome} ${n + 1}: ${p}`}</legend>
            {["Sim", "Não"].map((r) => (
              <label key={r} className="flex items-center gap-1.5 opacity-60"><input type="radio" name={`${nome}-${n}`} value={r} />{r}</label>
            ))}
          </fieldset>
        </li>
      ))}
    </ol>
  );
}

/** Uma tabela da ficha de levantamento só com os cabeçalhos (as linhas acrescentam-se na fase 2). */
function TabelaCabecalhos({ colunas, rotulo, vazio }: { colunas: readonly string[]; rotulo: string; vazio: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="w-full min-w-[560px] text-sm" aria-label={rotulo}>
        <thead className="bg-muted/50 text-left">
          <tr>{colunas.map((c) => <th key={c} scope="col" className="px-3 py-2 font-semibold">{c}</th>)}</tr>
        </thead>
        <tbody><tr><td colSpan={colunas.length} className="px-3 py-4 text-center text-muted-foreground">{vazio}</td></tr></tbody>
      </table>
    </div>
  );
}

function Resumo() {
  return (
    <div className="space-y-4">
      <Bloco titulo="Os 5 campos obrigatórios" texto="Contactos, origem, filtro ICP, classificação e motivo da classificação.">
        <Grelha>
          <Campo rotulo="Empresa ou edifício" obrigatorio />
          <Campo rotulo="Contacto: nome" obrigatorio />
          <Campo rotulo="Função" />
          <Campo rotulo="Telefone" />
          <Campo rotulo="Email" />
          <Campo rotulo="Origem" tipo="lista" opcoes={ORIGENS} obrigatorio />
          <div className="flex flex-col gap-1"><span className="text-sm font-medium">Filtro ICP</span><span><Estado>Por responder</Estado></span></div>
          <Campo rotulo="Classificação" tipo="lista" opcoes={CLASSIFICACOES} obrigatorio />
          <Campo rotulo="Motivo da classificação" tipo="area" obrigatorio />
        </Grelha>
      </Bloco>
      <Bloco titulo="Perfil">
        <Grelha>
          <Campo rotulo="Outbound ou inbound" tipo="lista" opcoes={["Inbound", "Outbound"]} />
          <Campo rotulo="Decisor (cargo)" tipo="lista" opcoes={DECISORES} />
          <Campo rotulo="Nicho" tipo="lista" opcoes={NICHOS} />
          <Campo rotulo="Modelo" tipo="lista" opcoes={["corporate", "residencial"]} />
          <Campo rotulo="Localização" />
          <Campo rotulo="Zona" />
          <Campo rotulo="Comercial responsável" tipo="lista" />
          <Campo rotulo="Próxima ação" tipo="data" />
          <Campo rotulo="Pisos" tipo="numero" />
          <Campo rotulo="Caves" tipo="numero" />
        </Grelha>
        <fieldset disabled className="space-y-2">
          <legend className="text-sm font-medium">Serviços de interesse (S1 Facility Management está sempre incluído)</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {SERVICOS_LEAD.map((s) => (
              <label key={s.cod} className="flex items-center gap-2 opacity-70">
                <input type="checkbox" defaultChecked={"sempre" in s} />
                <span>{s.cod} {s.nome}{"nota" in s ? ` (${s.nota})` : ""}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Campo rotulo="Notas" tipo="area" largo />
      </Bloco>
    </div>
  );
}

function Qualificacao() {
  return (
    <div className="space-y-4">
      <Bloco titulo="Filtro ICP" texto="Todas «sim» → MQL. Alguma «não» → Não qualificada, com motivo." acoes={<Estado>Por responder</Estado>}>
        <Perguntas itens={PERGUNTAS_ICP} nome="Pergunta ICP" />
        <p className="text-sm text-muted-foreground">Dá sempre resposta à lead, mesmo quando não avança.</p>
      </Bloco>
      <Bloco titulo="Critérios SQL na R1" texto="Os cinco critérios têm de ser «sim». A visita de levantamento só se agenda com SQL." acoes={<Estado>Por responder</Estado>}>
        <Grelha><Campo rotulo="Data da R1" tipo="data" /><Campo rotulo="Visita de levantamento" tipo="data" /></Grelha>
        <Perguntas itens={CRITERIOS_SQL} nome="Critério SQL" />
        <p className="text-sm text-muted-foreground">Se algum critério falhar, a lead fica MQL em nutrição e não se agenda a visita.</p>
      </Bloco>
    </div>
  );
}

function Levantamento() {
  return (
    <div className="space-y-4">
      <div className="bmg-cartao flex flex-wrap items-center gap-4 p-5">
        <Anel pct={0} tamanho={64} espessura={7} texto="0%" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Ficha de levantamento 0 % completa</p>
          <p className="text-sm text-muted-foreground">Preenche-se na visita de levantamento, que só se agenda com a lead em SQL.</p>
        </div>
      </div>
      <Regra>Se faltar um elemento, é preferível voltar do que estimar.</Regra>
      <Bloco titulo="Limpeza · zonas" texto="Com S3 Limpeza. Cenário 1 = pouco mobiliário · 2 = muito mobiliário · 3 = só pós-obra."
        acoes={<BotaoFase fase={FASE_LEADS} icone={Plus} tamanho="sm" variante="outline">Adicionar zona</BotaoFase>}>
        <TabelaCabecalhos rotulo="Limpeza · zonas" colunas={["Zona", "Área (m²)", "Cenário", "Frequência semanal"]} vazio="Sem zonas." />
      </Bloco>
      <Bloco titulo="Limpeza · operação" texto="Com S3 Limpeza.">
        <Grelha colunas={4}>
          {["N.º de utilizadores", "Dias de operação por semana", "N.º de WC", "Cestos", "Contentores", "Garagem lavável (m²)", "Alcatifa (m²)", "Distância (km)"]
            .map((r) => <Campo key={r} rotulo={r} tipo="numero" />)}
        </Grelha>
      </Bloco>
      <Bloco titulo="Facility Management" texto="Tarefas de gestão com a frequência anual."
        acoes={<BotaoFase fase={FASE_LEADS} icone={Plus} tamanho="sm" variante="outline">Adicionar tarefa</BotaoFase>}>
        <TabelaCabecalhos rotulo="Tarefas de gestão" colunas={["Tarefa de gestão", "Vezes por ano", "Horas por vez"]} vazio="Sem tarefas." />
        <Campo rotulo="Requisitos de reporting" tipo="area" largo />
      </Bloco>
      <Bloco titulo="Manutenção · 6 áreas" texto="Com S2 Manutenção. Por sistema: existe, unidades, quem executa (BM24 ou subcontrato), visitas por ano e horas ou € por visita.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {AREAS_MANUTENCAO.map(([area, sistemas]) => (
            <div key={area} className="rounded-xl border p-3">
              <h4 className="text-sm font-semibold">{area}</h4>
              <ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">{sistemas.map((s) => <li key={s}>{s}</li>)}</ul>
            </div>
          ))}
        </div>
        <TabelaCabecalhos rotulo="Sistemas de manutenção" vazio="Sem sistemas registados."
          colunas={["Sistema", "Existe", "Unidades", "Quem executa", "Visitas/ano", "Horas por visita (BM24)", "€ por visita (subcontrato)"]} />
      </Bloco>
      <Bloco titulo="Concierge" texto="Com S4 Concierge.">
        <Grelha colunas={4}>
          <Campo rotulo="Postos simultâneos" tipo="numero" />
          <Campo rotulo="Horas por dia" tipo="numero" />
          <Campo rotulo="Dias por semana" tipo="numero" />
          <Campo rotulo="Segurança noturna (subcontrato)" tipo="lista" opcoes={["Sim", "Não"]} />
        </Grelha>
      </Bloco>
      <Bloco titulo="Transversal">
        <Grelha>
          <Campo rotulo="Nível do edifício" tipo="lista" opcoes={NIVEIS} />
          <Campo rotulo="Janelas de intervenção" />
          <Campo rotulo="Fronteira de responsabilidade com o senhorio" tipo="area" largo />
        </Grelha>
      </Bloco>
      <Bloco titulo="Fotografias legendadas" texto="Cada fotografia leva uma legenda obrigatória."
        acoes={<BotaoFase fase={FASE_LEADS} icone={Upload} tamanho="sm" variante="outline">Carregar fotografias</BotaoFase>} />
    </div>
  );
}

function Diagnostico() {
  return (
    <Bloco titulo="Diagnóstico" texto="O que ouvimos e vimos no levantamento. Alimenta o diapositivo 04 da proposta: Problemas → Solução → Resultado.">
      <Grelha>
        <Campo rotulo="Problemas" tipo="area" />
        <Campo rotulo="Solução" tipo="area" />
        <Campo rotulo="Resultado" tipo="area" />
      </Grelha>
    </Bloco>
  );
}

function Orcamento() {
  return (
    <div className="space-y-4">
      <div className="bmg-painel flex flex-wrap items-center gap-4 p-5" role="status" data-testid="bmg-lead-orcamento-antes-visita">
        <CalendarCheck className="h-8 w-8 shrink-0 text-[color:var(--bmg-a-t)]" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">O orçamento só se calcula depois da visita de levantamento</p>
          <p className="text-sm text-muted-foreground">
            Os pacotes e a folha CONTROLO partem da ficha de levantamento (zonas, sistemas, tarefas de FM e postos de concierge). Antes da
            visita não há custos a calcular: agende primeiro a visita, que só se marca com a lead em SQL.
          </p>
        </div>
        <BotaoFase fase={FASE_LEADS} icone={CalendarCheck}>Agendar a visita de levantamento</BotaoFase>
      </div>
      <Bloco titulo="Método BMG"
        texto="Preço = custos próprios ÷ (1 − margem) + subcontratos ÷ (1 − margem de subcontratos). A margem-alvo, o piso, os rácios de limpeza, o €/h e os acréscimos por nível vêm todos dos Parâmetros do Método BMG.">
        <TabelaCabecalhos rotulo="Custos por serviço" colunas={["Serviço", "Base de cálculo", "Custo próprio / mês", "Subcontratos / mês"]}
          vazio="Sem custos: falta a ficha de levantamento." />
      </Bloco>
      <Bloco titulo="Pacotes e folha CONTROLO">
        <div className="grid gap-3 md:grid-cols-3">
          {PACOTES.map((p) => (
            <article key={p} className="rounded-xl border p-4">
              <header className="flex items-center justify-between gap-2"><h4 className="font-semibold">{p}</h4><Estado>Sem dados</Estado></header>
              <p className="mt-2 text-sm text-muted-foreground">Sem preço até haver ficha de levantamento.</p>
              <div className="mt-3"><BotaoFase fase={FASE_LEADS} tamanho="sm" variante="outline">Escolher este pacote</BotaoFase></div>
            </article>
          ))}
        </div>
        <div className="flex items-start gap-2 rounded-xl border border-dashed p-4 text-sm">
          <ClipboardList className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span><b>Sem dados — preenche a ficha de levantamento (0 % completa).</b> A folha CONTROLO fica neutra até lá.</span>
        </div>
        <p className="text-sm text-muted-foreground">
          Verde ≥ margem-alvo · amarelo entre o piso e a margem-alvo · vermelho abaixo do piso (autorização da Direção obrigatória). A
          proposta só avança com o pacote escolhido em verde.
        </p>
      </Bloco>
      <Bloco titulo="Contratos que vão ser criados"
        texto="Ao marcar a lead como Ganha, cria-se um contrato por serviço do pacote escolhido: 12 meses, renovação automática, denúncia por escrito com 60 dias. Ficam editáveis depois.">
        <p className="text-sm text-muted-foreground">Sem valores ainda: preencha a ficha de levantamento e escolha um pacote em verde.</p>
      </Bloco>
    </div>
  );
}

function Proposta() {
  return (
    <div className="space-y-4">
      <Bloco titulo="Proposta em 13 diapositivos" texto="0 de 13 prontos"
        acoes={<button type="button" disabled title="Regra do manual" className="inline-flex h-9 cursor-not-allowed items-center gap-1.5 rounded-md border px-3 text-sm opacity-55">
          <Mail className="h-4 w-4" aria-hidden="true" />Enviar por email</button>}>
        <Regra>Nunca se envia uma proposta por email: apresenta-se na R2.</Regra>
        <ol className="grid gap-2 sm:grid-cols-2">
          {DIAPOSITIVOS.map((d, k) => (
            <li key={d} className="flex items-center gap-3 rounded-xl border px-3 py-2 text-sm">
              <span className="bmg-num w-6 font-semibold text-muted-foreground">{String(k + 1).padStart(2, "0")}</span><span>{d}</span>
            </li>
          ))}
        </ol>
      </Bloco>
      <Bloco titulo="R2, validade e follow-up">
        <Grelha>
          <Campo rotulo="R2 agendada para" tipo="data" />
          <div className="flex flex-col gap-1"><span className="text-sm font-medium">Proposta apresentada</span>
            <span><BotaoFase fase={FASE_LEADS} tamanho="sm">Registar apresentação na R2</BotaoFase></span></div>
        </Grelha>
        <p className="text-sm text-muted-foreground">
          A validade de {VALIDADE_PROPOSTA_DIAS} dias e a cadência {CADENCIA_FOLLOW_UP.map((c) => `D+${c.dias}`).join(", ").replace(/, ([^,]*)$/, " e $1")} começam
          quando a proposta é apresentada. Nenhuma proposta chega ao dia 30 sem estado.
        </p>
        <ul className="grid gap-2 sm:grid-cols-3">
          {CADENCIA_FOLLOW_UP.map((c) => (
            <li key={c.dias} className="rounded-xl border px-3 py-2 text-sm"><b className="bmg-num">D+{c.dias}</b> · {c.texto}</li>
          ))}
        </ul>
      </Bloco>
    </div>
  );
}

function Fecho() {
  return (
    <Bloco titulo="Fecho"
      texto="Ganha cria o edifício, um contrato por serviço, a reunião de arranque e a avaliação aos 3 meses. Perdida exige motivo real, fase e concorrente. Reativável agenda reativações aos 3, 6 e 12 meses.">
      <div className="flex flex-wrap gap-2">
        <BotaoFase fase={FASE_LEADS} icone={Check}>Ganha</BotaoFase>
        <BotaoFase fase={FASE_LEADS} variante="outline">Perdida</BotaoFase>
        <BotaoFase fase={FASE_LEADS} variante="outline">Reativável</BotaoFase>
      </div>
      <div>
        <h4 className="mb-2 text-sm font-semibold">Reativações</h4>
        <ul className="grid gap-2 sm:grid-cols-3">
          {REATIVACOES_MESES.map((m) => <li key={m} className="rounded-xl border px-3 py-2 text-sm">Aos <b className="bmg-num">{m}</b> meses</li>)}
        </ul>
      </div>
    </Bloco>
  );
}

const PAINEIS: Record<SeparadorLead, () => JSX.Element> = {
  resumo: Resumo, qualificacao: Qualificacao, levantamento: Levantamento, diagnostico: Diagnostico, orcamento: Orcamento, proposta: Proposta, fecho: Fecho,
};

/** A ficha de cada lead: jornada em 11 passos e os separadores, só a estrutura (sem lead aberta). */
export function FichaLeadEstrutura() {
  const [sep, setSep] = useState<SeparadorLead>("resumo");
  const Painel = PAINEIS[sep];
  return (
    <div className="space-y-4" data-testid="bmg-lead-ficha">
      <div className="bmg-cartao p-5">
        <div className="mb-3 flex items-center justify-between text-sm"><b>Jornada comercial · 11 passos</b><span className="bmg-num text-muted-foreground">0 %</span></div>
        <ol aria-label="Jornada comercial" className="flex gap-2 overflow-x-auto pb-1">
          {ETAPAS.map((e, k) => (
            <li key={e} className="flex min-w-[92px] flex-1 flex-col items-center gap-1.5 text-center">
              <span className="bmg-num grid h-7 w-7 place-items-center rounded-full border text-xs font-semibold text-muted-foreground" aria-hidden="true">{k + 1}</span>
              <span className="text-xs leading-tight">{e}</span>
            </li>
          ))}
        </ol>
      </div>
      <Separadores<SeparadorLead> rotulo="Secções da lead" idBase={ID_BASE} valor={sep} aoMudar={setSep}
        itens={SEPARADORES_LEAD.map((s) => ({ id: s.id, rotulo: s.rotulo }))} />
      <div role="tabpanel" id={docTabPanelId(ID_BASE, sep)} aria-labelledby={docTabId(ID_BASE, sep)} tabIndex={-1} className="bmg-entra focus:outline-none" key={sep}>
        <Painel />
      </div>
    </div>
  );
}
