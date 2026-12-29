/**
 * Os dados do contrato de uma admissão (janela «Enviar contrato»): ler, guardar as condições, guardar os dados legais da empresa e
 * ver o contrato já preenchido. As permissões e o estado da admissão são decididos na base. `semSuporte`: a base ainda não tem estas
 * funções, ou a empresa não tem modelos por tipo de contrato; o ecrã usa então a escolha simples do modelo.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { hrRpc } from "@/lib/hr/hrDb";
import { chaveDoErro, codigoDeErroRpc } from "@/lib/hr/admissaoPipeline";
import type { DadosContrato } from "@/lib/hr/contratoAdmissao";
import { getLocalizedFallback } from "@/utils/friendlyError";

export interface VerContrato { html: string | null; falta: string[] }

function textoDaFalha(erro: unknown): string {
  const codigo = codigoDeErroRpc(erro);
  if (codigo === null) captureFlowError(erro, "hr-contrato-admissao");
  return getLocalizedFallback(chaveDoErro(codigo, "hr.convite.erro.accaoFalhou"));
}
const naoExiste = (erro: unknown): boolean => ["PGRST202", "42883"].includes(String((erro as { code?: unknown } | null)?.code ?? ""));

export function useContratoAdmissao(conviteId: string | null, aberto: boolean) {
  const [dados, setDados] = useState<DadosContrato | null>(null);
  const [semSuporte, setSemSuporte] = useState(false);
  const [aCarregar, setACarregar] = useState(false);
  const [aGuardar, setAGuardar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const pedido = useRef(0);

  const ler = useCallback(async () => {
    if (!conviteId) return;
    const meu = ++pedido.current;
    setACarregar(true);
    setErro(null);
    try {
      const { data, error } = await hrRpc("rpc_hr_contrato_dados", { p_convite_id: conviteId });
      if (meu !== pedido.current) return;
      if (error && naoExiste(error)) setSemSuporte(true);
      else if (error) setErro(textoDaFalha(error));
      else if (!data?.modelos?.length) setSemSuporte(true);
      else setDados(data as DadosContrato);
    } catch (e) {
      if (meu === pedido.current) setErro(textoDaFalha(e));
    } finally {
      if (meu === pedido.current) setACarregar(false);
    }
  }, [conviteId]);

  useEffect(() => {
    pedido.current += 1;
    setDados(null);
    setSemSuporte(false);
    setErro(null);
    setACarregar(false);
    if (aberto) void ler();
  }, [aberto, ler]);

  /** Guarda e fica com o que a base devolveu. Devolve o texto do erro, ou `null` se correu bem. */
  const guardar = useCallback(async (fn: "rpc_hr_contrato_guardar" | "rpc_hr_contrato_empresa_guardar", args: Record<string, unknown>): Promise<string | null> => {
    setAGuardar(true);
    try {
      const { data, error } = await hrRpc(fn, { p_convite_id: conviteId, ...args });
      if (error) return textoDaFalha(error);
      setDados(data as DadosContrato);
      return null;
    } catch (e) {
      return textoDaFalha(e);
    } finally {
      setAGuardar(false);
    }
  }, [conviteId]);

  const ver = useCallback(async (modeloId: string): Promise<{ contrato: VerContrato | null; erro: string | null }> => {
    setAGuardar(true);
    try {
      const { data, error } = await hrRpc("rpc_hr_contrato_ver", { p_convite_id: conviteId, p_modelo_id: modeloId });
      if (error) return { contrato: null, erro: textoDaFalha(error) };
      return { contrato: { html: data?.html ?? null, falta: data?.falta ?? [] }, erro: null };
    } catch (e) {
      return { contrato: null, erro: textoDaFalha(e) };
    } finally {
      setAGuardar(false);
    }
  }, [conviteId]);

  return {
    dados, semSuporte, aCarregar, aGuardar, erro, ler, ver,
    guardarCondicoes: useCallback((p: Record<string, unknown>) => guardar("rpc_hr_contrato_guardar", { p_dados: p }), [guardar]),
    guardarEmpresa: useCallback((p: Record<string, unknown>) => guardar("rpc_hr_contrato_empresa_guardar", { p_empresa: p }), [guardar]),
  };
}
