// O que o mapa de orçamento lê e escreve (28/12/2026, migração 20270174000000): as rotinas, os custos previstos e a soma do que custam as pessoas em
// cada edifício. Os contratos já vêm do Controlo de Gestão. Só para quem vê custos na BMG Services; o cliente e o fornecedor nunca chegam aqui.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { DadosGestao } from "@/components/bms/gestao/contasGestao";
import { erroCusto, lerValor, type CustoPessoas, type CustoPrevisto, type DadosMapa, type FormCusto, type RotinaMapa } from "@/components/bms/gestao/mapaOrcamento";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { mensagemErro, useEscopoBms } from "@/hooks/bms/useBms";
import { paginas } from "@/hooks/bms/useHojeBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import type { Servico } from "@/lib/bms/tipos";

const COLUNAS = "id, cliente_id, servico, tipo, nome, valor, cada, fornecedor_id, faz_tudo, desde, ate, notas";

export function useMapaOrcamento(gestao: DadosGestao | null, taxas: Partial<Record<Servico, number>>, ativo: boolean) {
  const { org, ehMae, pronto } = useEscopoBms(), veCustos = gestao?.veCustos !== false;
  const q = useQuery({
    queryKey: [CHAVE_BMS, org, "mapa-orcamento"], enabled: ativo && pronto && ehMae && !!gestao && veCustos, staleTime: 60_000,
    queryFn: async () => {
      const da = (t: string, c: string) => dbBms.from(`bmg_beta_${t}`).select(c).eq("organization_id", org).is("deleted_at", null).order("id");
      const lerRotinas = (mais: string) => paginas<RotinaMapa>((a, b) => da("rotinas", `contrato_id, servico, frequencia, dias_semana, duracao_min, data_inicio, data_fim${mais}`).eq("ativa", true).range(a, b));
      const [rotinas, custos, pessoas] = await Promise.all([
        lerRotinas(", feriados, pausa_min").catch((e) => { if (faltaSqlDoPercurso(e)) return lerRotinas(""); throw e; }),
        // sem o SQL o mapa abre na mesma, só com o que as rotinas dizem; qualquer outro erro mostra-se
        paginas<CustoPrevisto>((a, b) => da("custos", COLUNAS).range(a, b)).catch((e) => { if (faltaSqlDoPercurso(e)) return null; throw e; }),
        // o custo das pessoas depende do RH: se falhar, o resto não pára, mas diz-se porquê
        lerBms<CustoPessoas | null>(dbBms.rpc("bmg_beta_custo_pessoas", { p_org: org })).then((v) => ({ v, erro: null as string | null }), (e) => ({ v: null, erro: faltaSqlDoPercurso(e) ? null : mensagemErro(e) })),
      ]);
      return { rotinas, custos: (custos ?? []).map((c) => ({ ...c, valor: Number(c.valor) })), semSql: custos === null, pessoas: pessoas.v, erroPessoas: pessoas.erro };
    },
  });
  const dados = useMemo((): DadosMapa | null => (q.data && gestao ? { contratos: gestao.contratos, rotinas: q.data.rotinas, custos: q.data.custos, pessoas: q.data.pessoas, taxas, hoje: gestao.hoje } : null), [q.data, gestao, taxas]);
  return { dados, veCustos, semSql: q.data?.semSql ?? false, erroPessoas: q.data?.erroPessoas ?? null, erro: q.error, aLer: q.isLoading };
}

export const useGravarCusto = () => useEscreverBms<{ id: string | null; cliente: string | null; form: FormCusto }, unknown>(({ id, cliente, form: f }, org) => {
  const falta = erroCusto(f); if (falta) throw new Error(falta);
  const v = { servico: cliente ? f.servico : null, tipo: f.tipo, nome: f.nome.trim(), valor: lerValor(f.valor), cada: f.cada, fornecedor_id: f.tipo === "fora" ? f.fornecedor_id : null, faz_tudo: f.tipo === "fora" && !!cliente && f.faz_tudo, desde: f.desde, ate: f.ate || null, notas: f.notas.trim() || null };
  return lerBms((id ? dbBms.from("bmg_beta_custos").update(v).eq("id", id) : dbBms.from("bmg_beta_custos").insert({ ...v, organization_id: org, cliente_id: cliente })).select("id").single());
}, "Custo gravado");
export const useApagarCusto = () => useEscreverBms<string, unknown>((id) => lerBms(dbBms.from("bmg_beta_custos").update({ deleted_at: new Date().toISOString() }).eq("id", id).select("id").single()), "Custo apagado");
