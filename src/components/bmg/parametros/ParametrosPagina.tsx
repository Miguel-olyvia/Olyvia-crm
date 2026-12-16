// BMG-Services (16/12): Parâmetros do Método BMG (/edificios/parametros, no menu Catálogo e custos), com a estrutura do protótipo
// (vParametros): cabeçalho «Orçamento · Método BMG», o aviso, os 7 grupos de parâmetros (margens, rácios de limpeza, €/h por
// perfil, uplift por nível, cobertura e calendário, descontos de integração, piquete e deslocação), a composição dos pacotes
// Good/Better/Best e a validação pela Direção; mais a lista de versões do modelo de dados (bmg_metodo_versoes).
// SEM base de dados: os valores ficam a «—» (os do protótipo eram de exemplo; os reais ainda estão por decidir) e as ações
// (nova versão, editar pacotes, validar) desativadas com «Disponível na fase 2». Nada de dados de exemplo.
import { useEffect, useId, type CSSProperties } from "react";
import { CopyPlus, Pencil, ShieldCheck, TriangleAlert } from "lucide-react";
import { Cabecalho, ChipEmpresa, Seccao } from "../pecas";
import { BotaoFase, NotaApoio, TabelaVazia } from "../contratos/pecasSemDados";
import {
  COLUNAS_VERSOES, FASE_PARAMETROS, GRUPOS_PARAMETROS, PACOTES_METODO, SERVICOS_PACOTE, type ParametroDef,
} from "./regrasParametros";

const CAMPO = "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm disabled:cursor-not-allowed disabled:opacity-70";

/** Um parâmetro: o rótulo, o campo vazio e desativado («—») e a unidade. */
function CampoParametro({ p }: { p: ParametroDef }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1" data-parametro={p.chave}>
      <label htmlFor={id} className="text-sm font-medium">{p.rotulo}</label>
      <div className="flex items-center gap-2">
        <input id={id} type="text" inputMode="decimal" disabled placeholder="—" value="" readOnly className={CAMPO}
          aria-describedby={p.unidade ? `${id}-un` : undefined} />
        {p.unidade ? <span id={`${id}-un`} className="min-w-[3.5rem] text-sm text-muted-foreground">{p.unidade}</span> : null}
      </div>
    </div>
  );
}

/** Um campo da validação, vazio e desativado. */
function CampoValidacao({ rotulo, tipo }: { rotulo: string; tipo: "text" | "date" }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">{rotulo}</label>
      <input id={id} type={tipo} disabled value="" readOnly className={CAMPO} />
    </div>
  );
}

const DESCRICAO_AUTOMATICA: Record<(typeof PACOTES_METODO)[number], string> = {
  Good: "1.º serviço pedido",
  Better: "2 primeiros serviços pedidos",
  Best: "todos os serviços pedidos",
};

export function ParametrosPagina() {
  const idValidado = useId();

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Parâmetros do Método BMG"; return () => { document.title = antes; }; }, []);

  return (
    <div className="space-y-6" data-testid="bmg-parametros">
      <Cabecalho
        migalha="Orçamento · Método BMG"
        titulo="Parâmetros do Método BMG"
        texto="O orçamento de todas as leads lê só estes valores. Alterar aqui recalcula logo os pacotes e a folha CONTROLO."
        acoes={<BotaoFase fase={FASE_PARAMETROS} icone={CopyPlus} className="bmg-btn-pri">Nova versão</BotaoFase>}
      />

      <NotaApoio icone={TriangleAlert}>
        <b className="font-semibold text-foreground">Ainda sem parâmetros.</b> Os parâmetros chegam na fase {FASE_PARAMETROS}. Depois, a Direção
        valida cada versão no fim desta página; enquanto não houver uma versão validada, os orçamentos mostram o aviso.
      </NotaApoio>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="bmg-parametros-grupos">
        {GRUPOS_PARAMETROS.map((g, i) => (
          <section key={g.titulo} aria-label={g.titulo} className="bmg-cartao bmg-cascata space-y-3 p-5" style={{ "--i": i } as CSSProperties}>
            <h2 className="text-base font-semibold">{g.titulo}</h2>
            <div className="grid gap-3">
              {g.parametros.map((p) => <CampoParametro key={p.chave} p={p} />)}
            </div>
          </section>
        ))}
      </div>

      <Seccao titulo="Composição dos pacotes"
        texto="O FM entra sempre. «Automática»: Good leva o 1.º serviço pedido pela lead, Better os dois primeiros, Best todos. Cada lead pode ainda ajustar os seus pacotes."
        acoes={<BotaoFase fase={FASE_PARAMETROS} icone={Pencil} tamanho="sm" variante="outline">Editar pacotes</BotaoFase>}>
        <div className="grid gap-3 md:grid-cols-3" role="list" aria-label="Composição dos pacotes">
          {PACOTES_METODO.map((n) => (
            <article key={n} role="listitem" data-pacote={n} className="bmg-cartao space-y-2 p-4">
              <h3 className="font-semibold">{n}</h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="bmg-chip e-gest">Facility Management</span>
                <span className="text-sm text-muted-foreground">+ {DESCRICAO_AUTOMATICA[n]}</span>
              </div>
              <p className="text-sm text-muted-foreground">Ainda sem composição definida.</p>
            </article>
          ))}
        </div>
        <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
          <span>Serviços que um pacote pode levar além do FM:</span>
          {SERVICOS_PACOTE.map((s) => <ChipEmpresa key={s.codigo} nome={s.empresa} className="whitespace-nowrap" />)}
          <span className="sr-only">({SERVICOS_PACOTE.map((s) => `${s.codigo} ${s.nome}`).join(", ")})</span>
        </p>
      </Seccao>

      <Seccao titulo="Validação" texto="Enquanto não estiver marcado, os ecrãs de orçamento mostram o aviso. Só a Direção valida; uma versão validada já não se altera (muda-se com uma nova versão)."
        acoes={<BotaoFase fase={FASE_PARAMETROS} icone={ShieldCheck} tamanho="sm" variante="outline">Validar esta versão</BotaoFase>}>
        <div className="bmg-cartao space-y-3 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <CampoValidacao rotulo="Validado por" tipo="text" />
            <CampoValidacao rotulo="Data" tipo="date" />
          </div>
          <div className="flex items-center gap-2">
            <input id={idValidado} type="checkbox" disabled checked={false} readOnly className="h-4 w-4 cursor-not-allowed" />
            <label htmlFor={idValidado} className="text-sm font-medium text-muted-foreground">Valores validados pela Direção</label>
          </div>
        </div>
      </Seccao>

      <Seccao titulo="Versões" texto="Cada versão nasce em rascunho e fica em vigor quando a Direção a valida; a anterior passa a substituída. Cada orçamento guarda a versão com que foi calculado.">
        <TabelaVazia
          rotulo="Versões dos parâmetros do Método BMG"
          colunas={COLUNAS_VERSOES}
          titulo="Ainda sem versões dos parâmetros."
          texto={`As versões chegam na fase ${FASE_PARAMETROS}.`}
        />
      </Seccao>
    </div>
  );
}

export default ParametrosPagina;
