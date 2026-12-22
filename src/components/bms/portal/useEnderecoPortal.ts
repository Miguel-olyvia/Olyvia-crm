// O estado do portal vive no endereço, para o botão de voltar do browser funcionar:
//   ?sep=  o separador (cada mudança é uma entrada no histórico)
//   ?ed=   o edifício aberto (entrada no histórico: «voltar» fecha-o)
//   ?ativo= o ativo selecionado no 3D e na lista (substitui: não enche o histórico)
//   ?janela=pedido|avaria  a janela aberta (entrada no histórico: «voltar» fecha-a)
// Fechar uma janela volta atrás só se foi esta página que a abriu; se veio numa ligação, limpa-a sem deixar entrada.
import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { lerSeparador, type SeparadorPortal } from "./regrasPortal";

export type JanelaPortal = "pedido" | "avaria";
type Mudancas = Readonly<Record<string, string | null>>;

const MARCA = "portalJanela";

export function useEnderecoPortal() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const navigate = useNavigate();

  const separador = lerSeparador(params.get("sep"));
  const edificioId = params.get("ed");
  const ativoId = params.get("ativo");
  const j = params.get("janela");
  const janela: JanelaPortal | null = j === "pedido" || j === "avaria" ? j : null;

  const mudar = useCallback(
    (m: Mudancas, opcoes: { substituir?: boolean; marcarJanela?: boolean } = {}) => {
      const p = new URLSearchParams(location.search);
      for (const [k, v] of Object.entries(m)) {
        if (v === null || v === "") p.delete(k);
        else p.set(k, v);
      }
      // o que está depois do «#» fica: na página do cliente é o código dele, e sem ele recarregar a página deixava de abrir
      navigate({ search: p.toString(), hash: location.hash }, { replace: !!opcoes.substituir, state: opcoes.marcarJanela ? { [MARCA]: true } : undefined });
    },
    [location.search, location.hash, navigate],
  );

  const irParaSeparador = useCallback(
    (s: SeparadorPortal) => mudar({ sep: s === "edificios" ? null : s, ed: null, ativo: null, janela: null }),
    [mudar],
  );
  const abrirEdificio = useCallback((id: string | null, ativo: string | null = null) => mudar({ sep: null, ed: id, ativo }), [mudar]);
  const selecionarAtivo = useCallback((id: string | null) => mudar({ ativo: id }, { substituir: true }), [mudar]);

  /** Abre uma janela; `extra` muda outros parâmetros na mesma entrada (por exemplo o ativo da avaria). */
  const abrirJanela = useCallback((qual: JanelaPortal, extra: Mudancas = {}) => mudar({ ...extra, janela: qual }, { marcarJanela: true }), [mudar]);

  const fecharJanela = useCallback(() => {
    const abertaAqui = !!(location.state as Record<string, unknown> | null)?.[MARCA];
    if (abertaAqui) navigate(-1);
    else mudar({ janela: null }, { substituir: true });
  }, [location.state, mudar, navigate]);

  return { separador, edificioId, ativoId, janela, irParaSeparador, abrirEdificio, selecionarAtivo, abrirJanela, fecharJanela };
}
