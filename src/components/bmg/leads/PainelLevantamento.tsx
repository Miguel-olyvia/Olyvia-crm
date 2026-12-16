// BMG-Services (fase 2; redesenho 16/12; F2b): a ficha de levantamento (lLevant do protótipo), por serviço, feita para o telemóvel
// na visita. As secções e as perguntas vêm do questionário configurável pela Direção (bmg_quest_ler_lead, na versão da lead): só
// aparecem as secções cuja condição se cumpre (p.ex. «só com S3 Limpeza») e abrem ao vivo quando se liga um serviço. Secções
// simples em grelha, linhas fixas (os sistemas da manutenção, por área) e linhas repetíveis (zonas, tarefas, fotografias). Cada
// resposta grava sozinha e só ela (bmg_quest_responder). O anel e o «Falta: …» vêm do servidor. Com a proposta apresentada ou a
// lead fechada, a ficha fica só de leitura.
import { Camera } from "lucide-react";
import { cn } from "@/lib/utils";
import { Anel } from "../pecas";
import { Bloco, Regra } from "./pecasLead";
import { CartoesServicos } from "./contextoFicha";
import { useQuestFicha } from "./contextoQuest";
import { GrelhaPerguntas, LinhasPerguntas, caminhoFoto } from "./perguntas";
import { SemQuest, type PropsPainel } from "./PainelResumo";
import { SistemasManutencao } from "./SistemasManutencao";
import { ehSeccaoSistemas } from "./sistemas";
import type { QuestionarioLead, SeccaoLead } from "@/hooks/bmg/tiposQuest";

function SeccaoLevantamento({ qn, s }: { qn: QuestionarioLead; s: SeccaoLead }) {
  const { fonte, perguntasVisiveis, adicionarLinha, removerLinha, q, vis } = useQuestFicha();
  const f = fonte(qn);
  const nome = s.perguntas[0]?.rotulo ?? "Linha";
  const custos = s.perguntas.some((p) => p.so_custos) && !q?.permissoes.ve_custos;
  const condicional = !!s.visivel_se && "servico" in s.visivel_se && s.visivel_se.servico !== "S1";
  return (
    <Bloco titulo={s.titulo} texto={s.ajuda ?? undefined} className={cn(condicional && "bmg-fl-abre")}>
      <div data-seccao={s.chave} className="space-y-3">
        {custos ? <Regra>Os valores de custo (p.ex. € por visita dos subcontratos) só se veem e preenchem com a permissão de custos.</Regra> : null}
        {s.modo === "simples" ? (
          <GrelhaPerguntas perguntas={perguntasVisiveis(s, null)} fonte={f} />
        ) : ehSeccaoSistemas(s) ? (
          <SistemasManutencao qn={qn} s={s} />
        ) : (
          <LinhasPerguntas modo={s.modo} titulo={s.titulo} nome={nome} fonte={f} podeLinhas={qn.pode_responder}
            linhas={s.linhas.map((l) => ({ ref: (s.modo === "linhas" ? l.chave : l.id) ?? "", rotulo: l.rotulo, grupo: l.grupo }))}
            colunas={(ref) => perguntasVisiveis(s, ref)} vazio={`Sem ${nome.toLocaleLowerCase("pt")}s.`}
            aoAdicionar={() => adicionarLinha(s, nome)} aoRemover={(ref) => removerLinha(s, ref, nome)} />
        )}
        {s.modo === "repetivel" && s.perguntas.some((p) => p.tipo === "foto") && s.linhas.length ? (
          <p className="flex flex-wrap gap-1.5 text-xs text-muted-foreground">
            {s.linhas.map((l, k) => {
              const pf = s.perguntas.find((p) => p.tipo === "foto")!;
              const tem = caminhoFoto(vis.valor(pf, l.id));
              return <span key={l.id ?? k} className="inline-flex items-center gap-1"><Camera className="h-3.5 w-3.5" aria-hidden="true" />{k + 1}: {tem ? "Ficheiro carregado" : "Fotografia por carregar"}</span>;
            })}
          </p>
        ) : null}
      </div>
    </Bloco>
  );
}

export function PainelLevantamento({ d, irPara }: PropsPainel) {
  const l = d.lead;
  const { q, carregando, erro, questionario, seccaoVisivel } = useQuestFicha();
  const qn = questionario("levantamento");
  const comp = q?.estados.ficha ?? d.levantamento.completude;
  const bloqueado = d.permissoes.orcamento_bloqueado;
  const pct = comp.pct;
  const falta = comp.em_falta;
  const seccoes = qn ? qn.seccoes.filter(seccaoVisivel) : [];

  return (
    <div className="space-y-4" data-testid="bmg-lead-levantamento">
      <div className="bmg-cartao bmg-fl-lev-topo" data-alvo="ficha" tabIndex={-1}>
        <Anel pct={pct} tamanho={64} espessura={7} texto={`${pct}%`} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Ficha de levantamento <span className="bmg-num">{pct} %</span> completa</p>
          {falta.length ? (
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
              <span className="text-muted-foreground">Falta:</span>
              {falta.slice(0, 6).map((f) => <span key={f} className="bmg-chip sla-medio">{f}</span>)}
              {falta.length > 6 ? <span className="text-muted-foreground">e mais {falta.length - 6}</span> : null}
            </div>
          ) : <p className="text-sm text-muted-foreground">Pronta para o diagnóstico e o orçamento.</p>}
        </div>
        <div className="bmg-fl-prog w-full sm:w-48" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Ficha completa">
          <i className={cn(pct === 100 && "ok")} style={{ width: `${pct}%` }} />
        </div>
      </div>
      <Regra>Se faltar um elemento, é preferível voltar do que estimar.</Regra>
      {bloqueado ? <Regra>{l.resultado ? "A lead está fechada: a ficha fica só de leitura." : "A proposta já foi apresentada: a ficha fica bloqueada. Para a mudar, recue a lead para «Proposta»."}</Regra> : null}
      {!l.visita_em ? (
        <p className="text-sm text-muted-foreground">
          Preenche-se na visita de levantamento, que só se agenda com a lead em SQL.{" "}
          <button type="button" className="font-semibold text-primary underline underline-offset-2" onClick={() => irPara("qualificacao", "visita")}>Ver qualificação</button>
        </p>
      ) : null}

      <div className="bmg-cartao p-4"><CartoesServicos compacto /></div>

      {qn ? seccoes.map((s) => <SeccaoLevantamento key={s.id} qn={qn} s={s} />)
        : <SemQuest carregando={carregando} erro={erro} />}
    </div>
  );
}
