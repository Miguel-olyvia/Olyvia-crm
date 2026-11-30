/**
 * O estado dos campos por tipo no painel de registar e editar um ativo (P3b): lê as definições (`useCamposTipo`), guarda o subtipo escolhido e o que se escreveu em cada
 * campo, valida (espelho de `patrimonio_campos_aplicar`) e calcula o que segue na `p_detalhes` (`subtipo_id` e `campos_tipo`, só o que mudou, com `null` em todas as
 * chaves que deixam de servir quando muda o tipo ou o subtipo). Sem as definições lidas (a carregar, recusadas ou a RPC por aplicar) nada se envia: nunca se apaga um
 * valor por não se saber que campos há. `AtivoSheet.tsx` só usa este gancho e põe `CamposTipoNoPainel` na secção recolhida.
 */
import { useEffect, useMemo, useState } from "react";
import { useCamposTipo } from "@/hooks/ativos/useCamposTipo";
import {
  camposTipoParaEnviar, chavesQueSePerdem, defsDesativadasDoAtivo, defsDoAtivo, rotuloDoCampo, validarCamposTipo, valoresDoAtivo, type DefCampo, type Lingua, type Subtipo, type ValorForm, type ValoresForm,
} from "./lib/camposTipo";
import type { Ativo, GrupoAtivo } from "./lib/tipos";

interface Entrada {
  ativo: Ativo | null;
  grupo: GrupoAtivo;
  /** O tipo escolhido (vazio enquanto não se escolhe); as máquinas de serviço não têm tipo. */
  tipo: string;
  /** Só se lê com o painel aberto. */
  ligado: boolean;
  lingua: Lingua;
}

export interface CamposTipoFormulario {
  /** Há definições para este tipo (ou o ativo já tem valores): o painel mostra a secção. */
  temCampos: boolean;
  subtipos: readonly Subtipo[];
  subtipoId: string;
  escolherSubtipo: (id: string) => void;
  /** As definições ativas que servem ao ativo, por ordem. */
  defs: readonly DefCampo[];
  valores: ValoresForm;
  mudarValor: (chave: string, valor: ValorForm) => void;
  /** Os erros por chave: os da validação do ecrã e, depois de gravar, os que a base pôs no campo. */
  erros: Record<string, string>;
  /** Corre a validação: devolve se NÃO há erros e mostra-os. Num ativo novo (ou se algum valor mudou) exige os obrigatórios; `forcar` exige-os sempre (o diálogo «Editar características»). */
  validar: (forcar?: boolean) => boolean;
  /** Põe o erro que a base devolveu (ATV86 a ATV89) no campo da chave; devolve se a chave é de um campo deste painel. */
  erroDaBase: (chave: string, mensagem: string) => boolean;
  /** O que acrescenta à `p_detalhes` (`subtipo_id` e `campos_tipo`), só com o que mudou. Vazio se nada mudou ou se as definições não foram lidas. */
  envio: Record<string, unknown>;
  /** Os rótulos dos campos cujo valor se perde ao gravar (mudou o tipo ou o subtipo). */
  perdem: string[];
  /** As definições do tipo escolhido ainda se leem: nada se grava enquanto não chegam (um obrigatório ou um valor guardado ficaria às cegas). */
  aCarregar: boolean;
  /** A leitura das definições do tipo escolhido falhou (um defeito, não uma recusa nem uma base sem a função): também não se grava, e `refazer` tenta de novo. */
  falhou: boolean;
  /** `aCarregar` ou `falhou`: o botão de gravar fica desligado e `guardar` não faz nada. */
  bloqueado: boolean;
  refazer: () => void;
}

export function useCamposTipoFormulario({ ativo, grupo, tipo, ligado, lingua }: Entrada): CamposTipoFormulario {
  const leitura = useCamposTipo(ligado);
  const lidas = leitura.dados;
  const tipoEfetivo = grupo === "servico" ? null : tipo === "" ? null : tipo;
  const escolhido = grupo === "servico" || tipo !== "";
  const [subtipoId, setSubtipoId] = useState(ativo?.subtipoId ?? "");
  const [edicoes, setEdicoes] = useState<ValoresForm>({});
  const [erros, setErros] = useState<Record<string, string>>({});

  const todas = useMemo(() => lidas?.defs ?? [], [lidas]);
  const subtipos = useMemo(
    () => (escolhido ? (lidas?.subtipos ?? []).filter((s) => s.grupo === grupo && s.tipo === tipoEfetivo) : []),
    [lidas, escolhido, grupo, tipoEfetivo],
  );
  // O subtipo de outro tipo não serve: ao mudar o tipo (e já com os subtipos lidos) limpa-se.
  useEffect(() => {
    if (lidas && subtipoId !== "" && !subtipos.some((s) => s.id === subtipoId)) setSubtipoId("");
  }, [lidas, subtipos, subtipoId]);

  const inicial = useMemo(() => ativo?.camposTipo ?? {}, [ativo]);
  const defs = useMemo(() => (lidas && escolhido ? defsDoAtivo(todas, grupo, tipoEfetivo, subtipoId === "" ? null : subtipoId) : []), [lidas, escolhido, todas, grupo, tipoEfetivo, subtipoId]);
  const mantidas = useMemo(() => (lidas && escolhido ? defsDesativadasDoAtivo(todas, grupo, tipoEfetivo, subtipoId === "" ? null : subtipoId) : []), [lidas, escolhido, todas, grupo, tipoEfetivo, subtipoId]);
  const valores = useMemo<ValoresForm>(() => {
    const doAtivo = valoresDoAtivo(inicial, defs);
    const r: ValoresForm = {};
    for (const d of defs) {
      const v = d.chave in edicoes ? edicoes[d.chave] : doAtivo[d.chave];
      if (v !== undefined) r[d.chave] = v;
    }
    return r;
  }, [inicial, defs, edicoes]);

  const edicao = ativo !== null;
  const envioValores = useMemo(() => (lidas ? camposTipoParaEnviar(inicial, valores, defs, mantidas) : {}), [lidas, inicial, valores, defs, mantidas]);
  const subtipoMudou = (subtipoId === "" ? null : subtipoId) !== (ativo?.subtipoId ?? null);
  const envio = useMemo<Record<string, unknown>>(
    () => (lidas ? { ...(subtipoMudou ? { subtipo_id: subtipoId === "" ? null : subtipoId } : {}), ...(Object.keys(envioValores).length > 0 ? { campos_tipo: envioValores } : {}) } : {}),
    [lidas, subtipoMudou, subtipoId, envioValores],
  );
  const perdem = useMemo(() => (lidas ? chavesQueSePerdem(inicial, defs, todas, mantidas).map((d) => rotuloDoCampo(d, lingua)) : []), [lidas, inicial, defs, todas, mantidas, lingua]);

  const mudarValor = (chave: string, valor: ValorForm) => {
    setEdicoes((e) => ({ ...e, [chave]: valor }));
    setErros((e) => (chave in e ? Object.fromEntries(Object.entries(e).filter(([k]) => k !== chave)) : e));
  };
  const validar = (forcar = false): boolean => {
    const exigir = forcar || !edicao || Object.prototype.hasOwnProperty.call(envio, "campos_tipo");
    const e = validarCamposTipo(defs, valores, { exigirObrigatorios: exigir, inicial: valoresDoAtivo(inicial, defs) });
    setErros(e);
    return Object.keys(e).length === 0;
  };
  const erroDaBase = (chave: string, mensagem: string): boolean => {
    if (!defs.some((d) => d.chave === chave)) return false;
    setErros((e) => ({ ...e, [chave]: mensagem }));
    return true;
  };

  // Só conta com um tipo escolhido (sem ele não há definições a pedir). «Indisponível» (a base ainda sem a função) e «recusado» não bloqueiam: sem definições nada se envia.
  const aCarregar = ligado && escolhido && leitura.estado === "a_carregar";
  const falhou = ligado && escolhido && leitura.estado === "erro";

  return {
    temCampos: defs.length > 0 || subtipos.some((s) => s.ativo || s.id === subtipoId) || perdem.length > 0,
    subtipos, subtipoId, escolherSubtipo: setSubtipoId, defs, valores, mudarValor, erros, validar, erroDaBase, envio, perdem,
    aCarregar, falhou, bloqueado: aCarregar || falhou, refazer: leitura.refazer,
  };
}
