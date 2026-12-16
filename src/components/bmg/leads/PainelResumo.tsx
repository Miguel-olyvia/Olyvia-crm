// BMG-Services (fase 2): os separadores Resumo, Qualificação e Diagnóstico da ficha da lead (lResumo, lQualif, lDiag do protótipo).
// Resumo: os 5 campos obrigatórios, o perfil, os serviços de interesse (S1 sempre), as notas, o histórico e «Apagar lead». Guarda só
// o que mudou (bmg_guardar_lead). Qualificação: ICP e SQL respondidos um a um (bmg_responder_checklist), «Não qualificada» com
// motivo, a data da R1 e a visita (só se agenda com SQL). Diagnóstico: problemas, solução e resultado (diapositivo 04).
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fDataHora } from "../pecas";
import { usePessoasResumo } from "@/hooks/bmg/useOcorrencias";
import {
  useApagarLead, useGuardarLead, useNaoQualificar, useResponderChecklist, type DadosGuardarLead,
} from "@/hooks/bmg/useLeads";
import type { DetalheLead, EstadoChecklist, PerguntaChecklist, ServicoPedido } from "@/hooks/bmg/tiposF2";
import { Bloco, Campo, Estado, Grelha, Regra, nulo, num, txt, useConfirmarLead } from "./pecasLead";
import {
  DECISORES, ESTILOS, NICHOS, ORIGENS, ROTULO_CLASSIFICACAO, ROTULO_RESULTADO, SERVICOS_LEAD, rotuloEtapa, type SeparadorLead,
} from "./regrasLeads";

export interface PropsPainel { d: DetalheLead; irPara: (s: SeparadorLead) => void }

type FormResumo = Record<
  "nome" | "contacto_nome" | "contacto_funcao" | "telefone" | "email" | "origem" | "direcao" | "decisor_cargo" | "nicho" | "modelo"
  | "localizacao" | "zona" | "responsavel_pessoa_id" | "proxima_acao" | "pisos" | "caves" | "estilo" | "motivo_classificacao" | "notas",
  string
>;

const doServidor = (d: DetalheLead): FormResumo => {
  const l = d.lead;
  return {
    nome: txt(l.nome), contacto_nome: txt(l.contacto_nome), contacto_funcao: txt(l.contacto_funcao), telefone: txt(l.telefone), email: txt(l.email),
    origem: txt(l.origem), direcao: txt(l.direcao), decisor_cargo: txt(l.decisor_cargo), nicho: txt(l.nicho), modelo: txt(l.modelo),
    localizacao: txt(l.localizacao), zona: txt(l.zona), responsavel_pessoa_id: txt(l.responsavel_pessoa_id), proxima_acao: txt(l.proxima_acao),
    pisos: txt(l.pisos), caves: txt(l.caves), estilo: txt(l.estilo), motivo_classificacao: txt(l.motivo_classificacao), notas: txt(l.notas),
  };
};

/** Só os campos que se alteram com a lead fechada (o servidor recusa os outros com BMG054). */
const LIVRES_FECHADA = new Set(["notas", "proxima_acao", "responsavel_pessoa_id"]);

export function PainelResumo({ d }: PropsPainel) {
  const l = d.lead;
  const pode = d.permissoes.pode_editar;
  const fechada = !!l.resultado;
  const [f, setF] = useState<FormResumo>(() => doServidor(d));
  const [serv, setServ] = useState<ServicoPedido[]>(l.servicos);
  const base = doServidor(d);
  const guardar = useGuardarLead();
  const apagar = useApagarLead();
  const navegar = useNavigate();
  const { confirmar, dialogo } = useConfirmarLead();
  const { pessoas } = usePessoasResumo(l.organization_id);
  const m = (k: keyof FormResumo) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const desligado = (k: keyof FormResumo) => !pode || (fechada && !LIVRES_FECHADA.has(k));

  const alterados = (Object.keys(f) as (keyof FormResumo)[]).filter((k) => f[k] !== base[k]);
  const servMudou = serv.slice().sort().join() !== l.servicos.slice().sort().join();

  const submeter = () => {
    const dados: DadosGuardarLead = { id: l.id };
    for (const k of alterados) {
      const v = f[k];
      if (k === "pisos" || k === "caves") (dados as Record<string, unknown>)[k] = num(v);
      else if (k === "nome" || k === "contacto_nome") (dados as Record<string, unknown>)[k] = v.trim();
      else (dados as Record<string, unknown>)[k] = nulo(v);
    }
    if (servMudou) dados.servicos = serv;
    guardar.mutate(dados);
  };

  const pedirApagar = () => confirmar({
    titulo: `Apagar a lead «${l.nome}»?`,
    texto: "A lead deixa de aparecer no funil e nas listas. O histórico fica guardado.",
    acao: "Apagar lead",
    perigo: true,
    aoConfirmar: () => apagar.mutate({ id: l.id }, { onSuccess: () => navegar("/edificios/leads") }),
  });

  const estadoIcp = d.qualificacao.icp_estado;
  return (
    <div className="space-y-4">
      {fechada ? <Regra>A lead está fechada ({ROTULO_RESULTADO[l.resultado!]}): só se alteram as notas, a próxima ação e o responsável.</Regra> : null}
      <Bloco titulo="Os 5 campos obrigatórios" texto="Contactos, origem, filtro ICP, classificação e motivo da classificação.">
        <Grelha>
          <Campo rotulo="Empresa ou edifício" obrigatorio valor={f.nome} aoMudar={m("nome")} desativado={desligado("nome")} />
          <Campo rotulo="Contacto: nome" obrigatorio valor={f.contacto_nome} aoMudar={m("contacto_nome")} desativado={desligado("contacto_nome")} />
          <Campo rotulo="Função" valor={f.contacto_funcao} aoMudar={m("contacto_funcao")} desativado={desligado("contacto_funcao")} />
          <Campo rotulo="Telefone" tipo="tel" valor={f.telefone} aoMudar={m("telefone")} desativado={desligado("telefone")} />
          <Campo rotulo="Email" tipo="email" valor={f.email} aoMudar={m("email")} desativado={desligado("email")} />
          <Campo rotulo="Origem" tipo="lista" opcoes={ORIGENS} obrigatorio valor={f.origem} aoMudar={m("origem")} desativado={desligado("origem")} />
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium">Filtro ICP</span>
            <span>{estadoIcp === "ok" ? <Estado tom="bom">Sim · cumpre os 5 critérios</Estado> : estadoIcp === "falha" ? <Estado tom="mau">Não</Estado> : <Estado tom="sem">Por responder</Estado>}</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium">Classificação</span>
            <span>{l.classificacao ? <Estado tom={l.classificacao === "sql" || l.classificacao === "mql" ? "info" : "mau"}>{ROTULO_CLASSIFICACAO[l.classificacao]}</Estado> : <Estado tom="sem">Por classificar</Estado>}</span>
            <span className="text-xs text-muted-foreground">Muda com a jornada (ICP → MQL, SQL na R1) e com o fecho.</span>
          </div>
          <Campo rotulo="Motivo da classificação" tipo="area" obrigatorio valor={f.motivo_classificacao} aoMudar={m("motivo_classificacao")} desativado={desligado("motivo_classificacao")} />
        </Grelha>
      </Bloco>
      <Bloco titulo="Perfil">
        <Grelha>
          <Campo rotulo="Outbound ou inbound" tipo="lista" vazio={null} opcoes={[{ v: "inbound", l: "Inbound" }, { v: "outbound", l: "Outbound" }]} valor={f.direcao} aoMudar={m("direcao")} desativado={desligado("direcao")} />
          <Campo rotulo="Decisor (cargo)" tipo="lista" opcoes={DECISORES} valor={f.decisor_cargo} aoMudar={m("decisor_cargo")} desativado={desligado("decisor_cargo")} />
          <Campo rotulo="Nicho" tipo="lista" opcoes={NICHOS} valor={f.nicho} aoMudar={m("nicho")} desativado={desligado("nicho")} />
          <Campo rotulo="Modelo" tipo="lista" vazio={null} opcoes={["corporate", "residencial"]} valor={f.modelo} aoMudar={m("modelo")} desativado={desligado("modelo")} />
          <Campo rotulo="Localização (morada)" valor={f.localizacao} aoMudar={m("localizacao")} desativado={desligado("localizacao")} ajuda="É a morada do edifício criado quando a lead é ganha." />
          <Campo rotulo="Zona" valor={f.zona} aoMudar={m("zona")} desativado={desligado("zona")} />
          <Campo rotulo="Comercial responsável" tipo="lista" vazio="Sem responsável" valor={f.responsavel_pessoa_id} aoMudar={m("responsavel_pessoa_id")}
            desativado={desligado("responsavel_pessoa_id")}
            opcoes={[...pessoas.map((p) => ({ v: p.id, l: p.nome })), ...(l.responsavel_pessoa_id && !pessoas.some((p) => p.id === l.responsavel_pessoa_id) ? [{ v: l.responsavel_pessoa_id, l: l.responsavel_nome ?? "Responsável atual" }] : [])]} />
          <Campo rotulo="Próxima ação" tipo="data" valor={f.proxima_acao} aoMudar={m("proxima_acao")} desativado={desligado("proxima_acao")} />
          <Campo rotulo="Pisos" tipo="numero" min={0} max={40} valor={f.pisos} aoMudar={m("pisos")} desativado={desligado("pisos")} />
          <Campo rotulo="Caves" tipo="numero" min={0} max={6} valor={f.caves} aoMudar={m("caves")} desativado={desligado("caves")} />
          <Campo rotulo="Estilo do edifício (maquete)" tipo="lista" vazio={null} opcoes={ESTILOS} valor={f.estilo} aoMudar={m("estilo")} desativado={desligado("estilo")} />
        </Grelha>
        <fieldset className="space-y-2" disabled={!pode || fechada || d.permissoes.orcamento_bloqueado}>
          <legend className="text-sm font-medium">Serviços de interesse (S1 Facility Management está sempre incluído)</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {SERVICOS_LEAD.map((s) => (
              <label key={s.cod} className={cn("flex min-h-6 items-center gap-2", "sempre" in s && "opacity-70")}>
                <input type="checkbox" className="h-4 w-4" disabled={"sempre" in s}
                  checked={"sempre" in s || serv.includes(s.cod as ServicoPedido)}
                  onChange={() => setServ((x) => (x.includes(s.cod as ServicoPedido) ? x.filter((y) => y !== s.cod) : [...x, s.cod as ServicoPedido]))} />
                <span>{s.cod} {s.nome}{"nota" in s ? ` (${s.nota})` : ""}</span>
              </label>
            ))}
          </div>
          {d.permissoes.orcamento_bloqueado && !fechada ? <p className="text-xs text-muted-foreground">Com a proposta apresentada, os serviços não mudam: recue a lead para «Proposta».</p> : null}
        </fieldset>
        <Campo rotulo="Notas" tipo="area" largo valor={f.notas} aoMudar={m("notas")} desativado={desligado("notas")} />
        {pode ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" className="gap-1.5" disabled={guardar.isPending || (!alterados.length && !servMudou)} onClick={submeter}>
              <Save className="h-4 w-4" aria-hidden="true" />Guardar
            </Button>
            {alterados.length || servMudou ? <span className="text-xs text-muted-foreground">Alterações por guardar.</span> : null}
          </div>
        ) : null}
      </Bloco>
      <Bloco titulo="Histórico" texto="Tudo o que aconteceu à lead, do mais recente para o mais antigo.">
        {d.historico.length ? (
          <ol className="max-h-72 space-y-1.5 overflow-y-auto text-sm">
            {d.historico.map((h, k) => (
              <li key={`${h.em}-${k}`} className="flex flex-wrap gap-x-2">
                <span className="bmg-num text-muted-foreground">{fDataHora(h.em)}</span>
                <span>{h.texto ?? h.tipo}</span>
                {h.por_nome ? <span className="text-muted-foreground">· {h.por_nome}</span> : null}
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

function Perguntas({ itens, nome, desativado, aoResponder }: {
  itens: PerguntaChecklist[]; nome: string; desativado: boolean; aoResponder: (chave: string, r: "sim" | "nao") => void;
}) {
  return (
    <ol className="divide-y rounded-xl border">
      {itens.map((p, n) => (
        <li key={p.chave} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
          <span className="bmg-num grid h-6 w-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold" aria-hidden="true">{n + 1}</span>
          <span className="min-w-0 flex-1 text-sm">{p.texto}</span>
          <fieldset className="flex gap-3 text-sm" disabled={desativado}>
            <legend className="sr-only">{`${nome} ${n + 1}: ${p.texto}`}</legend>
            {(["sim", "nao"] as const).map((r) => (
              <label key={r} className="flex min-h-6 items-center gap-1.5">
                <input type="radio" name={`${nome}-${p.chave}`} value={r} checked={p.resposta === r} onChange={() => aoResponder(p.chave, r)} />
                {r === "sim" ? "Sim" : "Não"}
              </label>
            ))}
          </fieldset>
        </li>
      ))}
    </ol>
  );
}

const SELO_ICP: Record<EstadoChecklist, [string, "bom" | "mau" | "sem"]> = { ok: ["MQL possível", "bom"], falha: ["Não qualificada", "mau"], por: ["Por responder", "sem"] };

export function PainelQualificacao({ d }: PropsPainel) {
  const l = d.lead;
  const q = d.qualificacao;
  const pode = d.permissoes.pode_editar && !l.resultado;
  const responder = useResponderChecklist();
  const naoQual = useNaoQualificar();
  const guardar = useGuardarLead();
  const [motivo, setMotivo] = useState(l.motivo_classificacao ?? "");
  const [r1, setR1] = useState(txt(l.r1_em));
  const [visita, setVisita] = useState(txt(l.visita_em));
  const datasMudaram = r1 !== txt(l.r1_em) || visita !== txt(l.visita_em);

  const resp = (tipo: "icp" | "sql") => (chave: string, r: "sim" | "nao") => responder.mutate({ id: l.id, tipo, respostas: { [chave]: r } });
  const guardarDatas = () => {
    const dados: DadosGuardarLead = { id: l.id };
    if (r1 !== txt(l.r1_em)) dados.r1_em = r1 || null;
    if (visita !== txt(l.visita_em)) dados.visita_em = visita || null;
    guardar.mutate(dados);
  };

  return (
    <div className="space-y-4">
      <Bloco titulo="Filtro ICP" texto="Todas «sim» → MQL. Alguma «não» → Não qualificada, com motivo."
        acoes={<Estado tom={SELO_ICP[q.icp_estado][1]}>{SELO_ICP[q.icp_estado][0]}</Estado>}>
        <Perguntas itens={q.icp} nome="Pergunta ICP" desativado={!pode || responder.isPending} aoResponder={resp("icp")} />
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
        <Grelha>
          <Campo rotulo="Data da R1" tipo="data" valor={r1} aoMudar={setR1} desativado={!pode} />
          <Campo rotulo="Visita de levantamento" tipo="data" valor={visita} aoMudar={setVisita}
            desativado={!pode || (!q.pode_agendar_visita && !l.visita_em) || d.permissoes.orcamento_bloqueado}
            ajuda={q.pode_agendar_visita ? "O orçamento só se calcula a partir do dia da visita." : "Só se agenda com os cinco critérios SQL a «sim»."} />
          {pode ? (
            <div className="flex items-end">
              <Button type="button" variant="outline" className="gap-1.5" disabled={!datasMudaram || guardar.isPending} onClick={guardarDatas}>
                <Save className="h-4 w-4" aria-hidden="true" />Guardar datas
              </Button>
            </div>
          ) : null}
        </Grelha>
        <Perguntas itens={q.sql} nome="Critério SQL" desativado={!pode || responder.isPending} aoResponder={resp("sql")} />
        {q.sql_estado !== "ok" ? <p className="text-sm text-muted-foreground">Se algum critério falhar, a lead fica MQL em nutrição e não se agenda a visita.</p> : null}
      </Bloco>
    </div>
  );
}

export function PainelDiagnostico({ d }: PropsPainel) {
  const l = d.lead;
  const pode = d.permissoes.pode_editar && !l.resultado;
  const guardar = useGuardarLead();
  const [p, setP] = useState(txt(d.diagnostico.problemas));
  const [s, setS] = useState(txt(d.diagnostico.solucao));
  const [r, setR] = useState(txt(d.diagnostico.resultado));
  const mudou = p !== txt(d.diagnostico.problemas) || s !== txt(d.diagnostico.solucao) || r !== txt(d.diagnostico.resultado);
  return (
    <Bloco titulo="Diagnóstico" texto="O que ouvimos e vimos no levantamento. Alimenta o diapositivo 04 da proposta: Problemas → Solução → Resultado."
      acoes={d.diagnostico.ok ? <Estado tom="bom">Completo</Estado> : <Estado tom="sem">Por completar</Estado>}>
      <Grelha>
        <Campo rotulo="Problemas" tipo="area" valor={p} aoMudar={setP} desativado={!pode} />
        <Campo rotulo="Solução" tipo="area" valor={s} aoMudar={setS} desativado={!pode} />
        <Campo rotulo="Resultado" tipo="area" valor={r} aoMudar={setR} desativado={!pode} />
      </Grelha>
      {pode ? (
        <Button type="button" className="gap-1.5" disabled={!mudou || guardar.isPending}
          onClick={() => guardar.mutate({ id: l.id, diag_problemas: nulo(p), diag_solucao: nulo(s), diag_resultado: nulo(r) })}>
          <Save className="h-4 w-4" aria-hidden="true" />Guardar diagnóstico
        </Button>
      ) : null}
      <p className="text-xs text-muted-foreground">Etapa atual: {rotuloEtapa(l.etapa)}. Para chegar a Orçamento, os três campos têm de estar preenchidos.</p>
    </Bloco>
  );
}
