// O que os agentes do Overview percorrem: as mesmas leituras dos outros ecrãs, por isso os números batem certo com eles.
import { useMemo } from "react";
import { agentes } from "@/components/bms/agentes/regrasAgentes";
import { useClientes, useEdificios } from "@/hooks/bms/useBms";
import { useAtivosDoCatalogo } from "@/hooks/bms/useCatalogoBms";
import { useGestao } from "@/hooks/bms/useGestaoBms";
import { usePorFechar } from "@/hooks/bms/usePorFecharBms";

export function useAgentes() {
  const g = useGestao(), clientes = useClientes(), edificios = useEdificios(), ativos = useAtivosDoCatalogo(), vendas = usePorFechar(true);
  const gestao = g.dados, semCobrancas = g.semCobrancas, porFechar = vendas.lista, semArquivo = vendas.semArquivo;
  const mal = { g: !!g.erro && !gestao, c: !!clientes.error && !clientes.data, a: !!ativos.error && !ativos.data, v: !!vendas.erro && !porFechar };
  return useMemo(() => agentes({
    gestao, semCobrancas, clientes: clientes.data, edificios: edificios.data, ativos: ativos.data, porFechar, semArquivo,
    falhas: { contratos: mal.g, cobrancas: mal.g, agenda: mal.g, vendas: mal.v, equipamentos: mal.a, clientes: mal.c || mal.g },
  }), [gestao, semCobrancas, clientes.data, edificios.data, ativos.data, porFechar, semArquivo, mal.g, mal.c, mal.a, mal.v]);
}
