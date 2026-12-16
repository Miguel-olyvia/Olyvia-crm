// BMG-Services (fase 2; redesenho 16/12): os separadores Resumo, Qualificação e Diagnóstico da ficha da lead (lResumo, lQualif,
// lDiag do protótipo), com edição direta e gravação automática (só o campo que mudou, por bmg_guardar_lead).
// Resumo: os 5 campos obrigatórios, o perfil (escolhas em chips/combobox, pisos e caves em stepper), os serviços de interesse em
// cartões (S1 sempre), as notas, o histórico e «Apagar lead». Qualificação e Diagnóstico: as perguntas do questionário configurável
// pela Direção (F2b, bmg_quest_ler_lead, na versão da lead), em cartões, respondidas uma a uma por bmg_quest_responder, com as
// condições de visibilidade ao vivo; «Não qualificada» com motivo, a data da R1 e a visita (só se agenda com SQL).
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Carregando, ErroLeitura, fDataHora } from "../pecas";
import { usePessoasResumo } from "@/hooks/bmg/useOcorrencias";
import { useApagarLead, useNaoQualificar, type DadosGuardarLead } from "@/hooks/bmg/useLeads";
import type { DetalheLead, EstadoChecklist } from "@/hooks/bmg/tiposF2";
import { Bloco, Campo, Estado, Regra, nulo, num, txt, useConfirmarLead } from "./pecasLead";
import { rpcLead, useGravacao } from "./autoGravar";
import { ChipsAuto, ComboAuto, NumeroAuto, TextoAuto, type Gravar } from "./camposAuto";
import { CartoesPerguntas } from "./perguntas";
import { useQuestFicha } from "./contextoQuest";
import type { QuestionarioLead } from "@/hooks/bmg/tiposQuest";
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

  const { q } = useQuestFicha();
  const estadoIcp = q?.estados.icp ?? d.qualificacao.icp_estado;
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
            <span>{estadoIcp === "ok" ? <Estado tom="bom">Sim · cumpre os critérios</Estado> : estadoIcp === "falha" ? <Estado tom="mau">Não</Estado> : <Estado tom="sem">Por responder</Estado>}</span>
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

/** Enquanto o questionário da lead não chega (ou se a leitura falhar). */
export function SemQuest({ carregando, erro }: { carregando: boolean; erro: unknown }) {
  if (erro) return <ErroLeitura erro={erro} />;
  return carregando ? <Carregando texto="A carregar as perguntas…" /> : <p className="text-sm text-muted-foreground">Sem questionário validado pela Direção.</p>;
}

/** As secções visíveis de um questionário em cartões (ICP, SQL, diagnóstico). Com mais de uma secção, cada uma com o seu título. */
function QuestionarioEmCartoes({ qn, alvo, testid }: { qn: QuestionarioLead; alvo: string; testid?: string }) {
  const { fonte, seccaoVisivel, perguntasVisiveis } = useQuestFicha();
  const f = fonte(qn);
  const seccoes = qn.seccoes.filter(seccaoVisivel);
  if (!seccoes.length) return <p className="text-sm text-muted-foreground">Sem perguntas nesta versão do questionário.</p>;
  return (
    <div className="space-y-4">
      {seccoes.map((s, k) => (
        <div key={s.id} className="space-y-2" data-seccao={s.chave}>
          {seccoes.length > 1 || k > 0 ? <h4 className="text-sm font-semibold">{s.titulo}{s.ajuda ? <span className="block text-xs font-normal text-muted-foreground">{s.ajuda}</span> : null}</h4> : null}
          <CartoesPerguntas perguntas={perguntasVisiveis(s, null)} fonte={f} alvo={k === 0 ? alvo : undefined} testid={testid} />
        </div>
      ))}
    </div>
  );
}

const SELO_ICP: Record<EstadoChecklist, [string, "bom" | "mau" | "sem"]> = { ok: ["MQL possível", "bom"], falha: ["Não qualificada", "mau"], por: ["Por responder", "sem"] };

/** A versão do questionário a que a lead está presa (e o aviso se já houver outra em vigor). */
function VersaoQuestLead() {
  const { q } = useQuestFicha();
  if (!q?.versao) return null;
  return (
    <p className="text-xs text-muted-foreground" data-testid="bmg-lead-quest-versao">
      Questionário v{q.versao.versao}{q.versao.fixada ? "" : " (em vigor)"}
      {q.desatualizada ? " · esta lead ficou na versão com que começou a ser respondida; as novas usam a versão em vigor." : ""}
    </p>
  );
}

export function PainelQualificacao({ d }: PropsPainel) {
  const l = d.lead;
  const qd = d.qualificacao;
  const { q, carregando, erro, questionario } = useQuestFicha();
  const icp = questionario("icp");
  const sql = questionario("sql");
  const estIcp = q?.estados.icp ?? qd.icp_estado;
  const estSql = q?.estados.sql ?? qd.sql_estado;
  const pode = d.permissoes.pode_editar && !l.resultado;
  const naoQual = useNaoQualificar();
  const gl = useGravarLead(l.id);
  const [motivo, setMotivo] = useState(l.motivo_classificacao ?? "");
  const podeVisita = pode && (qd.pode_agendar_visita || !!l.visita_em) && !d.permissoes.orcamento_bloqueado;

  return (
    <div className="space-y-4">
      <VersaoQuestLead />
      <Bloco titulo={icp?.titulo ?? "Filtro ICP"} texto="Todas «sim» → MQL. Alguma «não» → Não qualificada, com motivo."
        acoes={<Estado tom={SELO_ICP[estIcp][1]}>{SELO_ICP[estIcp][0]}</Estado>}>
        {icp ? <QuestionarioEmCartoes qn={icp} alvo="icp" /> : <SemQuest carregando={carregando} erro={erro} />}
        {estIcp === "falha" ? (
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
      <Bloco titulo={sql?.titulo ?? "Critérios SQL na R1"} texto="Todos os critérios têm de ser «sim». A visita de levantamento só se agenda com SQL."
        acoes={estSql === "ok" ? <Estado tom="bom">SQL</Estado> : <Estado tom="medio">MQL em nutrição</Estado>}>
        <div className="bmg-fl-grade">
          <TextoAuto rotulo="Data da R1" tipo="data" pode={pode} servidor={txt(l.r1_em)} gravar={gl("r1_em", "Data da R1", (v) => v || null)} />
          <TextoAuto rotulo="Visita de levantamento" tipo="data" alvo="visita" pode={podeVisita} servidor={txt(l.visita_em)} gravar={gl("visita_em", "Visita de levantamento", (v) => v || null)}
            ajuda={qd.pode_agendar_visita ? "O orçamento só se calcula a partir do dia da visita." : "Só se agenda com todos os critérios SQL a «sim»."} />
        </div>
        {sql ? <QuestionarioEmCartoes qn={sql} alvo="sql" /> : <SemQuest carregando={carregando} erro={erro} />}
        {estSql !== "ok" ? <p className="text-sm text-muted-foreground">Se algum critério falhar, a lead fica MQL em nutrição e não se agenda a visita.</p> : null}
      </Bloco>
    </div>
  );
}

export function PainelDiagnostico({ d }: PropsPainel) {
  const l = d.lead;
  const { q, carregando, erro, questionario, fonte, seccaoVisivel, perguntasVisiveis } = useQuestFicha();
  const qn = questionario("diagnostico");
  const ok = q ? q.estados.diagnostico === "ok" : d.diagnostico.ok;
  const gate = qn ? qn.seccoes.filter(seccaoVisivel).flatMap((s) => perguntasVisiveis(s, null)).filter((p) => p.papel_gate) : [];
  const f = qn ? fonte(qn) : null;
  const feitos = f ? gate.filter((p) => f.texto(p, null).trim()).length : 0;
  return (
    <Bloco titulo={qn?.titulo ?? "Diagnóstico"} texto="O que ouvimos e vimos no levantamento. Alimenta o diapositivo 04 da proposta: Problemas → Solução → Resultado."
      acoes={ok ? <Estado tom="bom">Completo</Estado> : <Estado tom="sem">Por completar</Estado>}>
      <VersaoQuestLead />
      {qn ? <QuestionarioEmCartoes qn={qn} alvo="diagnostico" testid="bmg-lead-diag" /> : <SemQuest carregando={carregando} erro={erro} />}
      <p className="text-xs text-muted-foreground">
        Etapa atual: {rotuloEtapa(l.etapa)}. {gate.length ? <>Para chegar a Orçamento, as {gate.length} perguntas obrigatórias têm de estar preenchidas (<span className="bmg-num">{feitos} de {gate.length}</span>).</> : null}
      </p>
    </Bloco>
  );
}
