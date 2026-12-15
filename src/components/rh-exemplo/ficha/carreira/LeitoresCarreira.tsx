// Os leitores da aba «Carreira»: um componente por fonte, que chama o MESMO hook que a aba atual usa e devolve a leitura ao pai.
// Cada um só é montado por quem tem a permissão dessa fonte (os hooks não têm `enabled`: não montar é não pedir nada à base).
// As renovações leem-se só do contrato em vigor (`ctx.vinculoActivoId`), como na aba Contratos: um só leitor, não um por vínculo.
// Nada se desenha aqui. Uma recusa da base é «recusado» (a fonte some-se, sem erro); outra falha é «erro».
import { useEffect } from "react";
import { useEquipamentosCusto } from "@/components/rh-exemplo/hooks/useEquipamentosCusto";
import { usePessoaAnexos } from "@/components/rh-exemplo/hooks/usePessoaAnexos";
import { usePessoaCargo } from "@/components/rh-exemplo/hooks/usePessoaCargo";
import { usePessoaContratoFim } from "@/components/rh-exemplo/hooks/usePessoaContratoFim";
import { usePessoaDocumentos } from "@/components/rh-exemplo/hooks/usePessoaDocumentos";
import { usePessoaRetribuicao } from "@/components/rh-exemplo/hooks/usePessoaRetribuicao";
import { usePessoaVinculoAlteracoes } from "@/components/rh-exemplo/hooks/usePessoaVinculoAlteracoes";
import type {
  AlteracaoLinha, AnexoLinha, CargoLinha, DocumentoLinha, EquipamentoLinha, RenovacaoLinha, RetribuicaoLinha,
} from "./linhaTempo";

export type Leitura<T> = { estado: "carregando" } | { estado: "erro" } | { estado: "recusado" } | { estado: "pronto"; dados: T };

/** As leituras de cada fonte (ausente = ainda não leu, ou não se pode ler). */
export interface LeiturasCarreira {
  cargos?: Leitura<readonly CargoLinha[]>;
  retribuicoes?: Leitura<readonly RetribuicaoLinha[]>;
  alteracoes?: Leitura<readonly AlteracaoLinha[]>;
  equipamentos?: Leitura<readonly EquipamentoLinha[]>;
  documentos?: Leitura<readonly DocumentoLinha[]>;
  anexos?: Leitura<readonly AnexoLinha[]>;
  /** Só as do contrato em vigor. */
  renovacoes?: Leitura<readonly RenovacaoLinha[]>;
}

export type Fonte = keyof LeiturasCarreira;
export type AoLer = <K extends Fonte>(fonte: K, leitura: NonNullable<LeiturasCarreira[K]>) => void;

function leitura<T>(dados: T, o: { aCarregar: boolean; recusado?: boolean; erro?: boolean }): Leitura<T> {
  if (o.recusado) return { estado: "recusado" };
  if (o.erro) return { estado: "erro" };
  if (o.aCarregar) return { estado: "carregando" };
  return { estado: "pronto", dados };
}

interface PessoaDoLeitor {
  pessoaId: string;
  organizationId: string;
  aoLer: AoLer;
}

export function LerCargos({ pessoaId, organizationId, aoLer }: PessoaDoLeitor) {
  const { linhas, loading, recusado, erroLeitura } = usePessoaCargo(pessoaId, organizationId);
  useEffect(() => {
    aoLer("cargos", leitura<readonly CargoLinha[]>(linhas, { aCarregar: loading, recusado, erro: erroLeitura }));
  }, [aoLer, linhas, loading, recusado, erroLeitura]);
  return null;
}

export function LerRetribuicoes({ pessoaId, organizationId, aoLer }: PessoaDoLeitor) {
  const { versoes, loading, recusado } = usePessoaRetribuicao(pessoaId, organizationId);
  useEffect(() => {
    aoLer("retribuicoes", leitura<readonly RetribuicaoLinha[]>(versoes, { aCarregar: loading, recusado }));
  }, [aoLer, versoes, loading, recusado]);
  return null;
}

/** `rpc_hr_vinculo_historico`: a recusa (HRV05) já chega como lista vazia sem erro. */
export function LerAlteracoes({ pessoaId, aoLer }: Omit<PessoaDoLeitor, "organizationId">) {
  const { alteracoes, loading, erro } = usePessoaVinculoAlteracoes(pessoaId);
  useEffect(() => {
    aoLer("alteracoes", leitura<readonly AlteracaoLinha[]>(alteracoes, { aCarregar: loading, erro }));
  }, [aoLer, alteracoes, loading, erro]);
  return null;
}

/** Só se monta com `hr.pessoas.retribuicao.view`, como o cartão da Visão geral (a lista tem valores). */
export function LerEquipamentos({ pessoaId, aoLer }: Omit<PessoaDoLeitor, "organizationId">) {
  const { equipamentos, aCarregar, erro } = useEquipamentosCusto({ pessoaId, enabled: true });
  useEffect(() => {
    aoLer("equipamentos", leitura<readonly EquipamentoLinha[]>(equipamentos ?? [], { aCarregar: aCarregar || (equipamentos === null && !erro), erro: erro !== null }));
  }, [aoLer, equipamentos, aCarregar, erro]);
  return null;
}

export function LerDocumentos({ pessoaId, aoLer }: Omit<PessoaDoLeitor, "organizationId">) {
  const { documentos, loading, recusado } = usePessoaDocumentos(pessoaId, false);
  useEffect(() => {
    aoLer("documentos", leitura<readonly DocumentoLinha[]>(documentos, { aCarregar: loading, recusado }));
  }, [aoLer, documentos, loading, recusado]);
  return null;
}

export function LerAnexos({ pessoaId, organizationId, aoLer }: PessoaDoLeitor) {
  const { anexos, loading, recusado, erroCarregar } = usePessoaAnexos(pessoaId, organizationId);
  useEffect(() => {
    aoLer("anexos", leitura<readonly AnexoLinha[]>(anexos, { aCarregar: loading, recusado, erro: erroCarregar }));
  }, [aoLer, anexos, loading, recusado, erroCarregar]);
  return null;
}

/**
 * As renovações do contrato em vigor (`hr_contrato_renovacoes`, pelo hook do fim de contrato que a aba Contratos usa). Uma recusa
 * é «recusado» (sem contagem, nunca 0); `erroLeitura` cobre as quatro leituras do hook, e qualquer falha tira a contagem.
 */
export function LerRenovacoes({ vinculoId, organizationId, aoLer }: { vinculoId: string; organizationId: string; aoLer: AoLer }) {
  const { renovacoes, loading, erroLeitura, renovacoesRecusadas } = usePessoaContratoFim(vinculoId, organizationId);
  useEffect(() => {
    aoLer("renovacoes", leitura<readonly RenovacaoLinha[]>(renovacoes, { aCarregar: loading, recusado: renovacoesRecusadas, erro: erroLeitura }));
  }, [aoLer, renovacoes, loading, erroLeitura, renovacoesRecusadas]);
  return null;
}
