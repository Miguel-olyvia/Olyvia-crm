/**
 * Para onde vai o foco quando se fecha o diálogo de «Libertar lugar» ou «Reatribuir» (P4). Um diálogo controlado (sem `DialogTrigger`) não devolve o foco a quem o
 * abriu: o Radix só o devolve ao seu próprio gatilho, que aqui não existe, e o foco caía no `body`. Duas saídas:
 * - desistir (Cancelar, Escape): o foco volta ao botão que abriu o diálogo;
 * - gravar: esse lugar sai da lista de abertos (e o botão desaparece com ele), por isso o foco vai ao botão do lugar SEGUINTE (o que estava logo a seguir, ou o
 *   anterior se era o último) e, se já não há nenhum, ao elemento de reserva (o título da lista ou o aviso). Só se foca quando o diálogo já fechou E o lugar já
 *   saiu da lista (a leitura refaz-se depois de gravar, e pode chegar antes ou depois de o diálogo fechar).
 * Os botões de libertar levam `data-lugar-id` com o id do lugar (`ATRIBUTO_LUGAR`).
 */
import { useCallback, useEffect, useRef, useState } from "react";

export const ATRIBUTO_LUGAR = "data-lugar-id";

interface Pendente {
  fechadoId: string;
  seguinteId: string | null;
  /** O diálogo já fechou (o Radix já largou o foco). */
  fechou: boolean;
}

interface Opcoes {
  /** Os ids dos lugares abertos que o ecrã mostra agora, pela ordem em que aparecem. */
  idsAbertos: readonly string[];
  /** O elemento de reserva, quando já não há lugar seguinte. */
  aoSemSeguinte: () => HTMLElement | null;
}

export interface FocoAposFecho {
  /** Ao abrir o diálogo: o botão que o abriu e o lugar a seguir ao que se vai fechar (`null` se não há). */
  abrir: (origem: HTMLElement, seguinteId: string | null) => void;
  /** Depois de gravar: o lugar que se fechou. */
  gravado: (fechadoId: string) => void;
  /** O `onCloseAutoFocus` do diálogo. */
  aoFecharFoco: (e: Event) => void;
}

/** O id do lugar que vem a seguir ao `id` na lista (ou o anterior, se era o último); `null` se não há outro. */
export function seguinteNaLista(ids: readonly string[], id: string): string | null {
  const i = ids.indexOf(id);
  if (i < 0) return null;
  return ids[i + 1] ?? ids[i - 1] ?? null;
}

export function useFocoAposFecho({ idsAbertos, aoSemSeguinte }: Opcoes): FocoAposFecho {
  const origem = useRef<HTMLElement | null>(null);
  const seguinte = useRef<string | null>(null);
  const gravou = useRef(false);
  const reserva = useRef(aoSemSeguinte);
  reserva.current = aoSemSeguinte;
  const [pendente, setPendente] = useState<Pendente | null>(null);

  const abrir = useCallback((el: HTMLElement, seguinteId: string | null) => {
    origem.current = el;
    seguinte.current = seguinteId;
    gravou.current = false;
    setPendente(null);
  }, []);

  const gravado = useCallback((fechadoId: string) => {
    gravou.current = true;
    setPendente({ fechadoId, seguinteId: seguinte.current, fechou: false });
  }, []);

  const aoFecharFoco = useCallback((e: Event) => {
    // O foco decide-se aqui: o do Radix iria para o `body`.
    e.preventDefault();
    if (gravou.current) {
      gravou.current = false;
      setPendente((p) => (p ? { ...p, fechou: true } : p));
      return;
    }
    if (origem.current?.isConnected) origem.current.focus();
  }, []);

  useEffect(() => {
    if (!pendente?.fechou || idsAbertos.includes(pendente.fechadoId)) return;
    const botao = pendente.seguinteId ? document.querySelector<HTMLElement>(`[${ATRIBUTO_LUGAR}="${pendente.seguinteId.replace(/"/g, "")}"]`) : null;
    (botao ?? reserva.current())?.focus();
    setPendente(null);
  }, [pendente, idsAbertos]);

  return { abrir, gravado, aoFecharFoco };
}
