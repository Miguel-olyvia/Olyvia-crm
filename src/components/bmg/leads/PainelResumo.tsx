// BMG-Services (fase 2; redesenho 16/12): os separadores Resumo, Qualificação e Diagnóstico da ficha da lead (lResumo, lQualif,
// lDiag do protótipo), com edição direta e gravação automática (só o campo que mudou, por bmg_guardar_lead).
// Resumo: os 5 campos obrigatórios, o perfil (escolhas em chips/combobox, pisos e caves em stepper), os serviços de interesse em
// cartões (S1 sempre), as notas, o histórico e «Apagar lead». Qualificação: ICP e SQL em cartões respondidos com um clique
// (bmg_responder_checklist), «Não qualificada» com motivo, a data da R1 e a visita (só se agenda com SQL). Diagnóstico: checklist
// com progresso de problemas, solução e resultado (diapositivo 04).
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fDataHora } from "../pecas";
import { usePessoasResumo } from "@/hooks/bmg/useOcorrencias";
import { useApagarLead, useNaoQualificar, type DadosGuardarLead } from "@/hooks/bmg/useLeads";
import type { DetalheLead, EstadoChecklist } from "@/hooks/bmg/tiposF2";
import { Bloco, Campo, Estado, Regra, nulo, num, txt, useConfirmarLead } from "./pecasLead";
import { rpcChecklist, rpcLead, useGravacao } from "./autoGravar";
import { ChipsAuto, ComboAuto, NumeroAuto, TextoAuto, type Gravar } from "./camposAuto";
import { CampoPergunta, DEF_DIAGNOSTICO, definicoesChecklist, type DefPergunta } from "./perguntas";
import { CartoesServicos } from "./contextoFicha";
import {
  DECISORES, ESTILOS, NICHOS, ORIGENS, ROTULO_CLASSIFICACAO, ROTULO_RESULTADO, rotuloEtapa, type SeparadorLead,
} from "./regrasLeads";

export interface PropsPainel { d: DetalheLead; irPara: (s: SeparadorLead, alvo?: string) => void }

/** Só os campos que se alteram com a lead fechada (o servidor recusa os outros com BMG054). */
const LIVRES_FECHADA = new Set(["notas", "proxima_acao", "responsavel_pessoa_id"]);

/** A gravação de um campo da lead: manda só essa chave; desfazer reenvia o valor anterior. */
export function useGravarLead(id: string) {
  const g = useGravacao();
  return (chave: keyof Omit<DadosGuardarLead, "id">, rotulo: string, conv: (v: string) => unknown = nulo): Gravar<string> =>
    async (novo, ant) => g.executar({
      rotulo,
      chamar: () => rpcLead(id, { [chave]: conv(novo) } as Omit<DadosGuardarLead, "id">),
      desfazer: () => rpcLead(id, { [chave]: conv(ant) } as Omit<DadosGuardarLead, "id">),
    });
}

const apara = (v: string) => v.trim();

export function PainelResumo({ d }: PropsPainel) {
  const l = d.lead;
  const pode = d.permissoes.pode_editar;
  const fechada = !!l.resultado;
  const gl = useGravarLead(l.id);
  const apagar = useApagarLead();
  const navegar = useNavigate();
  const { confirmar, dialogo } = useConfirmarLead();
  const { pessoas } = usePessoasResumo(l.organization_id);
  const ed = (k: string) => pode && (!fechada || LIVRES_FECHADA.has(k));

  const pedirApagar = () => confirmar({
    titulo: `Apagar a lead «${l.nome}»?`,
    texto: "A lead deixa de aparecer no funil e nas listas. O histórico fica guardado.",
    acao: "Apagar lead",
    perigo: true,
    aoConfirmar: () => apagar.mutate({ id: l.id }, { onSuccess: () => navegar("/edificios/leads") }),
  });

  const estadoIcp = d.qualificacao.icp_estado;
  const responsaveis = [
    ...pessoas.map((p) => ({ v: p.id, l: p.nome })),
    ...(l.responsavel_pessoa_id && !pessoas.some((p) => p.id === l.responsavel_pessoa_id) ? [{ v: l.responsavel_pessoa_id, l: l.responsavel_nome ?? "Responsável atual" }] : []),
  ];
  return (
    <div className="space-y-4">
      {fechada ? <Regra>A lead está fechada ({ROTULO_RESULTADO[l.resultado!]}): só se alteram as notas, a próxima ação e o responsável.</Regra> : null}
      <Bloco titulo="Os 5 campos obrigatórios" texto="Contactos, origem, filtro ICP, classificação e motivo da classificação.">
        <div className="bmg-fl-grade">
          <TextoAuto rotulo="Empresa ou edifício" obrigatorio alvo="nome" pode={ed("nome")} servidor={txt(l.nome)} gravar={gl("nome", "Empresa ou edifício", apara)} />
          <TextoAuto rotulo="Contacto: nome" obrigatorio pode={ed("contacto_nome")} servidor={txt(l.contacto_nome)} gravar={gl("contacto_nome", "Contacto", apara)} />
          <TextoAuto rotulo="Função" pode={ed("contacto_funcao")} servidor={txt(l.contacto_funcao)} gravar={gl("contacto_funcao", "Função")} />
          <TextoAuto rotulo="Telefone" tipo="tel" pode={ed("telefone")} servidor={txt(l.telefone)} gravar={gl("telefone", "Telefone")} />
          <TextoAuto rotulo="Email" tipo="email" pode={ed("email")} servidor={txt(l.email)} gravar={gl("email", "Email")} />
          <div className="bmg-fl-campo">
            <span className="bmg-fl-rot">Filtro ICP</span>
            <span>{estadoIcp === "ok" ? <Estado tom="bom">Sim · cumpre os 5 critérios</Estado> : estadoIcp === "falha" ? <Estado tom="mau">Não</Estado> : <Estado tom="sem">Por responder</Estado>}</span>
          </div>
          <ChipsAuto rotulo="Origem" obrigatorio limpavel className="bmg-fl-largo" pode={ed("origem")} servidor={txt(l.origem)} opcoes={ORIGENS} gravar={gl("origem", "Origem")} />
          <div className="bmg-fl-campo">
            <span className="bmg-fl-rot">Classificação</span>
            <span>{l.classificacao ? <Estado tom={l.classificacao === "sql" || l.classificacao === "mql" ? "info" : "mau"}>{ROTULO_CLASSIFICACAO[l.classificacao]}</Estado> : <Estado tom="sem">Por classificar</Estado>}</span>
            <span className="text-xs text-muted-foreground">Muda com a jornada (ICP → MQL, SQL na R1) e com o fecho.</span>
          </div>
          <TextoAuto rotulo="Motivo da classificação" tipo="area" className="bmg-fl-largo" pode={ed("motivo_classificacao")} vazio="Obrigatório: porque é que a lead tem esta classificação?"
            servidor={txt(l.motivo_classificacao)} gravar={gl("motivo_classificacao", "Motivo da classificação")} />
        </div>
      </Bloco>
      <Bloco titulo="Perfil">
        <div className="bmg-fl-grade">
          <ChipsAuto rotulo="Outbound ou inbound" pode={ed("direcao")} servidor={txt(l.direcao)} opcoes={[{ v: "inbound", l: "Inbound" }, { v: "outbound", l: "Outbound" }]} gravar={gl("direcao", "Outbound ou inbound")} />
          <ChipsAuto rotulo="Modelo" pode={ed("modelo")} servidor={txt(l.modelo)} opcoes={[{ v: "corporate", l: "Corporate" }, { v: "residencial", l: "Residencial" }]} gravar={gl("modelo", "Modelo")} />
          <ComboAuto rotulo="Nicho" pode={ed("nicho")} servidor={txt(l.nicho)} opcoes={NICHOS} gravar={gl("nicho", "Nicho")} />
          <ChipsAuto rotulo="Decisor (cargo)" limpavel className="bmg-fl-largo" pode={ed("decisor_cargo")} servidor={txt(l.decisor_cargo)} opcoes={DECISORES} gravar={gl("decisor_cargo", "Decisor")} />
          <TextoAuto rotulo="Localização (morada)" alvo="localizacao" pode={ed("localizacao")} servidor={txt(l.localizacao)} gravar={gl("localizacao", "Localização")}
            ajuda="É a morada do edifício criado quando a lead é ganha." />
          <TextoAuto rotulo="Zona" pode={ed("zona")} servidor={txt(l.zona)} gravar={gl("zona", "Zona")} />
          <ComboAuto rotulo="Comercial responsável" rotuloVazio="Sem responsável" pode={ed("responsavel_pessoa_id")} servidor={txt(l.responsavel_pessoa_id)}
            opcoes={responsaveis} gravar={gl("responsavel_pessoa_id", "Comercial responsável")} />
          <TextoAuto rotulo="Próxima ação" tipo="data" pode={ed("proxima_acao")} servidor={txt(l.proxima_acao)} gravar={gl("proxima_acao", "Próxima ação")} />
          <NumeroAuto rotulo="Pisos" min={0} max={40} pode={ed("pisos")} servidor={txt(l.pisos)} gravar={gl("pisos", "Pisos", num)} />
          <NumeroAuto rotulo="Caves" min={0} max={6} pode={ed("caves")} servidor={txt(l.caves)} gravar={gl("caves", "Caves", num)} />
          <ChipsAuto rotulo="Estilo do edifício (maquete)" className="bmg-fl-largo" pode={ed("estilo")} servidor={txt(l.estilo)} opcoes={ESTILOS} gravar={gl("estilo", "Estilo do edifício")} />
        </div>
        <CartoesServicos ajuda={d.permissoes.orcamento_bloqueado && !fechada ? <p className="text-xs text-muted-foreground">Com a proposta apresentada, os serviços não mudam: recue a lead para «Proposta».</p> : null} />
        <TextoAuto rotulo="Notas" tipo="area" pode={ed("notas")} servidor={txt(l.notas)} gravar={gl("notas", "Notas")} />
      </Bloco>
      <Bloco titulo="Histórico" texto="Tudo o que aconteceu à lead, do mais recente para o mais antigo.">
        {d.historico.length ? (
          <ol className="bmg-fl-hist">
            {d.historico.map((h, k) => (
              <li key={`${h.em}-${k}`}>
                <span className="bmg-num text-xs text-muted-foreground">{fDataHora(h.em)}</span>
                <span className="text-sm">{h.texto ?? h.tipo}{h.por_nome ? <span className="text-muted-foreground"> · {h.por_nome}</span> : null}</span>
              </li>
            ))}
          </ol>
        ) : <p className="text-sm text-muted-foreground">Sem registos.</p>}
      </Bloco>
      {pode && l.resultado !== "ganha" ? (
        <div>
          <Button type="button" variant="outline" className="gap-1.5 border-destructive/50 text-destructive hover:bg-destructive/10" onClick={pedirApagar}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />Apagar lead
          </Button>
        </div>
      ) : null}
      {dialogo}
    </div>
  );
}

/** As perguntas ICP/SQL em cartões, uma a uma: a primeira por responder fica em destaque; responde-se com um clique. */
function CartoesPerguntas({ id, tipo, defs, respostas, pode, alvo }: {
  id: string; tipo: "icp" | "sql"; defs: DefPergunta[]; respostas: Record<string, string>; pode: boolean; alvo: string;
}) {
  const g = useGravacao();
  const respondidas = defs.filter((p) => respostas[p.chave]).length;
  const atual = defs.findIndex((p) => !respostas[p.chave]);
  const nome = tipo === "icp" ? "ICP" : "SQL";
  return (
    <div className="space-y-2">
      <div className="bmg-fl-prog" aria-hidden="true"><i style={{ width: `${defs.length ? (respondidas / defs.length) * 100 : 0}%` }} /></div>
      <p className="text-xs text-muted-foreground"><span className="bmg-num">{respondidas} de {defs.length}</span> respondidas</p>
      <ol className="bmg-fl-perg">
        {defs.map((p, n) => (
          <li key={p.chave} className={cn("bmg-fl-cartao", n === atual && "atual", respostas[p.chave] === "sim" && "sim", respostas[p.chave] === "nao" && "nao")}
            style={{ ["--i" as string]: n }}>
            <span className="bmg-fl-perg-n bmg-num" aria-hidden="true">{respostas[p.chave] ? <Check className="h-3.5 w-3.5" /> : n + 1}</span>
            <CampoPergunta def={p} pode={pode} alvo={n === (atual < 0 ? 0 : atual) ? alvo : undefined}
              servidor={respostas[p.chave] ?? ""}
              gravar={(novo, ant) => g.executar({
                rotulo: `${nome} ${n + 1}`,
                chamar: () => rpcChecklist(id, tipo, { [p.chave]: (novo || null) as "sim" | "nao" | null }),
                desfazer: () => rpcChecklist(id, tipo, { [p.chave]: (ant || null) as "sim" | "nao" | null }),
              })} />
          </li>
        ))}
      </ol>
    </div>
  );
}

const SELO_ICP: Record<EstadoChecklist, [string, "bom" | "mau" | "sem"]> = { ok: ["MQL possível", "bom"], falha: ["Não qualificada", "mau"], por: ["Por responder", "sem"] };
const mapaRespostas = (itens: { chave: string; resposta: string | null }[]) => Object.fromEntries(itens.map((p) => [p.chave, p.resposta ?? ""]));

export function PainelQualificacao({ d }: PropsPainel) {
  const l = d.lead;
  const q = d.qualificacao;
  const pode = d.permissoes.pode_editar && !l.resultado;
  const naoQual = useNaoQualificar();
  const gl = useGravarLead(l.id);
  const [motivo, setMotivo] = useState(l.motivo_classificacao ?? "");
  const podeVisita = pode && (q.pode_agendar_visita || !!l.visita_em) && !d.permissoes.orcamento_bloqueado;

  return (
    <div className="space-y-4">
      <Bloco titulo="Filtro ICP" texto="Todas «sim» → MQL. Alguma «não» → Não qualificada, com motivo."
        acoes={<Estado tom={SELO_ICP[q.icp_estado][1]}>{SELO_ICP[q.icp_estado][0]}</Estado>}>
        <CartoesPerguntas id={l.id} tipo="icp" defs={definicoesChecklist(q.icp, "icp")} respostas={mapaRespostas(q.icp)} pode={pode} alvo="icp" />
        {q.icp_estado === "falha" ? (
          <div className="space-y-3">
            <Regra tom="erro"><b>Não qualificada.</b> O motivo é obrigatório. Dá sempre resposta à lead, mesmo quando não avança.</Regra>
            <Campo rotulo="Motivo da classificação" tipo="area" obrigatorio largo valor={motivo} aoMudar={setMotivo} desativado={!pode} />
            {pode && l.classificacao !== "nao_qualificada" ? (
              <Button type="button" variant="outline" disabled={!motivo.trim() || naoQual.isPending}
                onClick={() => naoQual.mutate({ id: l.id, motivo: motivo.trim() })}>Classificar como Não qualificada</Button>
            ) : null}
          </div>
        ) : <p className="text-sm text-muted-foreground">Dá sempre resposta à lead, mesmo quando não avança.</p>}
      </Bloco>
      <Bloco titulo="Critérios SQL na R1" texto="Os cinco critérios têm de ser «sim». A visita de levantamento só se agenda com SQL."
        acoes={q.sql_estado === "ok" ? <Estado tom="bom">SQL</Estado> : <Estado tom="medio">MQL em nutrição</Estado>}>
        <div className="bmg-fl-grade">
          <TextoAuto rotulo="Data da R1" tipo="data" pode={pode} servidor={txt(l.r1_em)} gravar={gl("r1_em", "Data da R1", (v) => v || null)} />
          <TextoAuto rotulo="Visita de levantamento" tipo="data" alvo="visita" pode={podeVisita} servidor={txt(l.visita_em)} gravar={gl("visita_em", "Visita de levantamento", (v) => v || null)}
            ajuda={q.pode_agendar_visita ? "O orçamento só se calcula a partir do dia da visita." : "Só se agenda com os cinco critérios SQL a «sim»."} />
        </div>
        <CartoesPerguntas id={l.id} tipo="sql" defs={definicoesChecklist(q.sql, "sql")} respostas={mapaRespostas(q.sql)} pode={pode} alvo="sql" />
        {q.sql_estado !== "ok" ? <p className="text-sm text-muted-foreground">Se algum critério falhar, a lead fica MQL em nutrição e não se agenda a visita.</p> : null}
      </Bloco>
    </div>
  );
}

export function PainelDiagnostico({ d }: PropsPainel) {
  const l = d.lead;
  const pode = d.permissoes.pode_editar && !l.resultado;
  const gl = useGravarLead(l.id);
  const valores: Record<string, string> = {
    diag_problemas: txt(d.diagnostico.problemas), diag_solucao: txt(d.diagnostico.solucao), diag_resultado: txt(d.diagnostico.resultado),
  };
  const feitos = DEF_DIAGNOSTICO.filter((p) => valores[p.chave]!.trim()).length;
  const primeiroVazio = DEF_DIAGNOSTICO.find((p) => !valores[p.chave]!.trim())?.chave ?? DEF_DIAGNOSTICO[0]!.chave;
  return (
    <Bloco titulo="Diagnóstico" texto="O que ouvimos e vimos no levantamento. Alimenta o diapositivo 04 da proposta: Problemas → Solução → Resultado."
      acoes={d.diagnostico.ok ? <Estado tom="bom">Completo</Estado> : <Estado tom="sem">Por completar</Estado>}>
      <div className="bmg-fl-prog" role="progressbar" aria-label="Diagnóstico preenchido" aria-valuenow={feitos} aria-valuemin={0} aria-valuemax={3}>
        <i style={{ width: `${(feitos / 3) * 100}%` }} />
      </div>
      <p className="text-xs text-muted-foreground"><span className="bmg-num">{feitos} de 3</span> preenchidos</p>
      <ol className="bmg-fl-perg">
        {DEF_DIAGNOSTICO.map((p, n) => {
          const ok = !!valores[p.chave]!.trim();
          return (
            <li key={p.chave} className={cn("bmg-fl-cartao", ok && "sim")} data-testid={`bmg-lead-diag-${p.chave}`} data-ok={ok}>
              <span className="bmg-fl-perg-n bmg-num" aria-hidden="true">{ok ? <Check className="h-3.5 w-3.5" /> : n + 1}</span>
              <CampoPergunta def={p} pode={pode} alvo={p.chave === primeiroVazio ? "diagnostico" : undefined} servidor={valores[p.chave]!}
                gravar={gl(p.chave as keyof DadosGuardarLead & `diag_${string}`, p.rotulo)} />
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-muted-foreground">Etapa atual: {rotuloEtapa(l.etapa)}. Para chegar a Orçamento, os três campos têm de estar preenchidos.</p>
    </Bloco>
  );
}
