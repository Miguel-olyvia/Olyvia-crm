/**
 * A pílula do estado do acesso na linha da lista do RH: «Inativo» (conta desativada em Utilizadores, ligação ainda ativa) tem
 * texto próprio e o tom apagado de «Sem conta», nunca o tom cheio de «Ativo».
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/hooks/useTranslation", () => ({
  useTranslation: () => ({ language: "pt", t: (chave: string) => chave }),
}));

import { Table, TableBody } from "@/components/ui/table";
import type { EstadoAcesso, PessoaListItem } from "@/components/rh-exemplo/tipos";
import { LinhaPessoaRh } from "./LinhaPessoaRh";

const pessoa = (estadoAcesso: EstadoAcesso) =>
  ({
    id: "p1", nome_completo: "Armando Correia", cargo: null, email_trabalho: null, local_id: null, local_trabalho: null,
    data_admissao: null, estadoAcesso, estado_contrato_derivado: null,
  }) as unknown as PessoaListItem;

function linha(estadoAcesso: EstadoAcesso) {
  return render(
    <Table>
      <TableBody>
        <LinhaPessoaRh pessoa={pessoa(estadoAcesso)} local={null} comContrato={false} aberta={false} aoAbrir={vi.fn()} />
      </TableBody>
    </Table>,
  );
}

describe("LinhaPessoaRh: estado do acesso", () => {
  it("«Inativo» mostra o texto próprio, no tom apagado de «Sem conta»", () => {
    linha("inativo");
    const inativo = screen.getByText("hr.estadoAcesso.inativo");
    expect(inativo.className).toContain("text-muted-foreground");
    expect(inativo.className).not.toContain("bg-primary");
  });

  it("«Ativo» continua no tom cheio", () => {
    linha("ativo");
    expect(screen.getByText("hr.estadoAcesso.ativo").className).toContain("bg-primary");
  });

  it("«Sem conta» e «Inativo» partilham o tom", () => {
    const { unmount } = linha("semConta");
    const semConta = screen.getByText("hr.estadoAcesso.semConta").className;
    unmount();
    linha("inativo");
    expect(screen.getByText("hr.estadoAcesso.inativo").className).toBe(semConta);
  });
});
