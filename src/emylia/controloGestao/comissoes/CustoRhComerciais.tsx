/**
 * Controlo de Gestão · comissões (S4) · ponte só de leitura para o custo do RH dos comerciais num mês.
 *
 * Os números têm de ser os MESMOS do RH › Custos (e da aba Custo da ficha): por isso usa o próprio motor do RH, como a página
 * src/pages/rh-exemplo/RhCustos.tsx — `useCustoDaOrganizacao(mes)` + `<RecolhaDeAssiduidade>` (as instâncias ocultas que lêem a
 * assiduidade de cada pessoa ativa num mês aberto). Nada do RH é alterado: só se lê e se passa à maquete, filtrado aos comerciais.
 * Só se monta quando a maquete pede um mês (opts.comissoes.custoRh). Sem a permissão de ver retribuições: `recusado`.
 * Se o RH rebentar, a ponte cala-se (ErroDaPonte) e a maquete mostra «sem acesso» nessas células, sem derrubar o painel.
 */
import { Component, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useCustoDaOrganizacao } from "@/components/rh-exemplo/custo/useCustoDaPessoa";
import { RecolhaDeAssiduidade } from "@/components/rh-exemplo/processamento/useCalculoReal";
import type { CustoRh, CustoRhLinha } from "./apiComissoes";

interface Props {
  mes: string;
  /** As pessoas (pessoa_id) que interessam: os comerciais. Vazio = nenhuma linha passa. */
  pessoaIds: readonly string[];
  aoChegar: (c: CustoRh) => void;
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function Ponte({ mes, pessoaIds, aoChegar }: Props) {
  const r = useCustoDaOrganizacao(mes);
  const { calculo } = r;
  const recusado = r.semPermissaoCusto || calculo.retribuicoesHook.recusado;
  const aCarregar = !recusado && (r.baseACarregar || calculo.pessoasACarregar || calculo.aCarregar || r.gravadosACarregar
    || (!r.fechado && calculo.pendentes > 0));
  const ids = useMemo(() => new Set(pessoaIds), [pessoaIds]);
  const linhas = useMemo<CustoRhLinha[]>(() => (recusado ? [] : r.linhas)
    .filter((l) => ids.has(l.pessoaId))
    .map((l) => {
      return {
        pessoaId: l.pessoaId,
        retribuicao: l.retribuicao,
        estimado: l.estimadoPeloCargo !== undefined,
        encargos: n(l.encargos),
        seguro: n(l.seguro),
        // a provisao de ferias e Natal faz parte do custo mensal do RH (cg_custo_mensal_pessoa tambem a conta)
        provisao: n(l.provisaoMes),
        avulsosMes: n(l.avulsosMes),
        equipamentosMes: n(l.equipamentosMes),
        total: l.total,
        // a comissao que o RH JA somou ao total (`comissaoMes`): a maquete tira-a para nao a contar duas vezes
        ...(l.comissaoMes !== undefined ? { comissao: n(l.comissaoMes) } : {}),
      };
    }), [r.linhas, ids, recusado]);

  const aoChegarRef = useRef(aoChegar);
  aoChegarRef.current = aoChegar;
  const ultimo = useRef("");
  useEffect(() => {
    const c: CustoRh = { mes, recusado, aCarregar, linhas };
    const chave = JSON.stringify(c);
    if (chave === ultimo.current) return;
    ultimo.current = chave;
    aoChegarRef.current(c);
  }, [mes, recusado, aCarregar, linhas]);

  // mês fechado: os valores são os gravados no fecho e o cálculo vivo nem se monta (como no RH › Custos)
  return !r.fechado && !recusado ? <RecolhaDeAssiduidade calculo={calculo} ano={r.ano} mes={r.mesNum} /> : null;
}

class ErroDaPonte extends Component<{ mes: string; aoChegar: Props["aoChegar"]; children: ReactNode }, { falhou: boolean }> {
  state = { falhou: false };
  static getDerivedStateFromError() {
    return { falhou: true };
  }
  componentDidCatch(e: unknown) {
    console.error("controlo-gestao: o custo do RH dos comerciais falhou", e);
    this.props.aoChegar({ mes: this.props.mes, recusado: true, aCarregar: false, linhas: [] });
  }
  render() {
    return this.state.falhou ? null : this.props.children;
  }
}

export default function CustoRhComerciais(props: Props) {
  return (
    <div hidden aria-hidden="true" data-cg-custo-rh={props.mes}>
      <ErroDaPonte mes={props.mes} aoChegar={props.aoChegar}>
        <Ponte {...props} />
      </ErroDaPonte>
    </div>
  );
}
