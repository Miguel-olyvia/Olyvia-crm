import { describe, expect, it } from "vitest";
import { ESTADOS_PEDIDO, PASSAGENS_PEDIDO, type EstadoPedido } from "@/lib/bms/tiposOperacao";
import {
  COLUNAS_ATIVO, COLUNAS_CLIENTE, COLUNAS_CONTRATO, COLUNAS_EDIFICIO, COLUNAS_PEDIDO, COLUNAS_ROTINA, ESTADO_DA_ACAO, ESTADO_PARA_CLIENTE,
  MAX_FOTOS_AVARIA, MAX_TITULO, acoesDoCliente, contratosVisiveis, destinoAoAceitar, filtrarAtivos, lerSeparador, linhasComValor, pedidoParaCliente,
  pedidosAbertos, pedidosFechados, rotinasVisiveis, servicoDoAtivo, soDoCliente, tituloAvaria, validarAvaria, validarMotivoCliente,
  validarPedidoPortal, valorVisivel, type FormPedidoPortal,
} from "./regrasPortal";

const ESTADOS = ESTADOS_PEDIDO.map((e) => e.id);

describe("separadores", () => {
  it("lê o separador do endereço e cai nos edifícios", () => {
    expect(lerSeparador("pedidos")).toBe("pedidos");
    expect(lerSeparador("avenca")).toBe("avenca");
    expect(lerSeparador("dados")).toBe("dados");
    expect(lerSeparador(null)).toBe("edificios");
    expect(lerSeparador("faturas")).toBe("edificios");
    expect(lerSeparador("outra-coisa")).toBe("edificios");
  });
});

describe("o que sai da base para o portal", () => {
  const colunas = (s: string) => s.split(",").map((c) => c.trim());
  const proibidas = ["*", "notas", "custo", "custo_hora", "margem", "preco", "empresa_responsavel_id", "created_by", "especialidade", "notas_acesso", "organization_id"];
  it("nenhuma leitura pede tudo, notas internas, custos ou empresas", () => {
    for (const s of [COLUNAS_CLIENTE, COLUNAS_EDIFICIO, COLUNAS_ATIVO, COLUNAS_CONTRATO, COLUNAS_ROTINA, COLUNAS_PEDIDO]) {
      for (const c of colunas(s)) expect(proibidas).not.toContain(c);
    }
  });
  it("o contrato traz o valor da avença e a periodicidade; o pedido traz o cliente para filtrar", () => {
    expect(colunas(COLUNAS_CONTRATO)).toEqual(expect.arrayContaining(["cliente_id", "valor_avenca", "periodicidade_pagamento"]));
    expect(colunas(COLUNAS_PEDIDO)).toContain("cliente_id");
  });
});

describe("só o que é do cliente", () => {
  it("tira linhas de outros clientes", () => {
    expect(soDoCliente([{ cliente_id: "c1", n: 1 }, { cliente_id: "c2", n: 2 }], "c1")).toEqual([{ cliente_id: "c1", n: 1 }]);
  });
  it("contratos em rascunho não aparecem", () => {
    const cs = [{ estado: "rascunho" as const }, { estado: "ativo" as const }, { estado: "suspenso" as const }, { estado: "terminado" as const }];
    expect(contratosVisiveis(cs).map((c) => c.estado)).toEqual(["ativo", "suspenso", "terminado"]);
  });
  it("só rotinas ativas dos contratos visíveis", () => {
    const rs = [
      { id: "1", ativa: true, contrato_id: "k1" },
      { id: "2", ativa: false, contrato_id: "k1" },
      { id: "3", ativa: true, contrato_id: "outro" },
    ];
    expect(rotinasVisiveis(rs, ["k1"]).map((r) => r.id)).toEqual(["1"]);
  });
});

describe("preços: só nas propostas", () => {
  it("o valor só se vê numa proposta enviada, aceite, ou marcada depois de aceite", () => {
    const com = (estado: EstadoPedido, destino: "avenca" | "fatura" | null = null) => valorVisivel({ estado, valor_proposto: 120, destino });
    expect(com("proposta_enviada")).toBe(true);
    expect(com("aceite")).toBe(true);
    expect(com("tarefa_criada", "fatura")).toBe(true);
    expect(com("tarefa_criada")).toBe(false);
    for (const e of ["recebido", "em_analise", "incluido", "a_orcamentar", "recusado"] as EstadoPedido[]) expect(com(e)).toBe(false);
    expect(valorVisivel({ estado: "proposta_enviada", valor_proposto: null, destino: null })).toBe(false);
  });
  it("pedidoParaCliente apaga o valor fora da proposta e o destino interno", () => {
    expect(pedidoParaCliente({ estado: "a_orcamentar", valor_proposto: 500, destino: null })).toEqual({ estado: "a_orcamentar", valor_proposto: null, destino: null });
    expect(pedidoParaCliente({ estado: "recusado", valor_proposto: 500, destino: null }).valor_proposto).toBeNull();
    expect(pedidoParaCliente({ estado: "proposta_enviada", valor_proposto: 500, destino: null }).valor_proposto).toBe(500);
    expect(pedidoParaCliente({ estado: "aceite", valor_proposto: 500, destino: "fatura" }).destino).toBeNull();
  });
});

describe("estado em palavras simples", () => {
  it("todos os estados têm rótulo e texto, sem travessões", () => {
    for (const e of ESTADOS) {
      expect(ESTADO_PARA_CLIENTE[e].rotulo.length).toBeGreaterThan(0);
      expect(ESTADO_PARA_CLIENTE[e].texto.length).toBeGreaterThan(0);
      expect(ESTADO_PARA_CLIENTE[e].texto).not.toMatch(/[—–]/);
    }
  });
  it("a proposta pede resposta; recusado diz que não avança", () => {
    expect(ESTADO_PARA_CLIENTE.proposta_enviada.rotulo).toBe("Proposta para responder");
    expect(ESTADO_PARA_CLIENTE.recusado.rotulo).toBe("Não avança");
  });
});

describe("o que o cliente pode fazer", () => {
  it("só responde a uma proposta enviada", () => {
    expect(acoesDoCliente("proposta_enviada")).toEqual(["aceitar", "recusar"]);
    for (const e of ESTADOS.filter((x) => x !== "proposta_enviada")) expect(acoesDoCliente(e)).toEqual([]);
  });
  it("as respostas são passagens permitidas", () => {
    for (const a of acoesDoCliente("proposta_enviada")) expect(PASSAGENS_PEDIDO.proposta_enviada).toContain(ESTADO_DA_ACAO[a]);
  });
  it("ao aceitar: rotina nova com avença ativa entra na avença; o resto fatura-se", () => {
    const comAvenca = [{ estado: "ativo" as const, tem_avenca: true }];
    expect(destinoAoAceitar("rotina_nova", comAvenca)).toBe("avenca");
    expect(destinoAoAceitar("servico_pontual", comAvenca)).toBe("fatura");
    expect(destinoAoAceitar("avaria", comAvenca)).toBe("fatura");
    expect(destinoAoAceitar("rotina_nova", [{ estado: "suspenso", tem_avenca: true }])).toBe("fatura");
    expect(destinoAoAceitar("rotina_nova", [{ estado: "ativo", tem_avenca: false }])).toBe("fatura");
    expect(destinoAoAceitar("rotina_nova", [])).toBe("fatura");
  });
  it("separa abertos e fechados", () => {
    const ps = ESTADOS.map((estado) => ({ estado }));
    expect(pedidosFechados(ps).map((p) => p.estado)).toEqual(["recusado", "tarefa_criada"]);
    expect(pedidosAbertos(ps)).toHaveLength(ESTADOS.length - 2);
  });
});

describe("formulário do novo pedido", () => {
  const ok: FormPedidoPortal = { tipo: "rotina_nova", edificio_id: "e1", servico: "limpeza", titulo: "Limpar a sala nova", descricao: "" };
  it("aceita um pedido completo", () => expect(validarPedidoPortal(ok, ["e1"])).toBeNull());
  it("pede tipo, edifício do cliente, serviço e o que precisa", () => {
    expect(validarPedidoPortal({ ...ok, tipo: "" }, ["e1"])).toMatch(/rotina nova/);
    expect(validarPedidoPortal({ ...ok, edificio_id: "" }, ["e1"])).toMatch(/edifício/);
    expect(validarPedidoPortal(ok, ["e2"])).toMatch(/não é deste cliente/);
    expect(validarPedidoPortal({ ...ok, servico: "" }, ["e1"])).toMatch(/serviço/);
    expect(validarPedidoPortal({ ...ok, titulo: "   " }, ["e1"])).toMatch(/o que precisa/);
    expect(validarPedidoPortal({ ...ok, titulo: "x".repeat(MAX_TITULO + 1) }, ["e1"])).toMatch(/caber/);
  });
});

describe("formulário da avaria", () => {
  const ativos = [{ id: "a1", edificio_id: "e1" }, { id: "a2", edificio_id: "e2" }];
  const ok = { edificio_id: "e1", ativo_id: "a1", descricao: "Não arrefece", fotos: 0 };
  it("aceita uma avaria completa", () => expect(validarAvaria(ok, ativos)).toBeNull());
  it("pede edifício, equipamento desse edifício, descrição e limita as fotos", () => {
    expect(validarAvaria({ ...ok, edificio_id: "" }, ativos)).toMatch(/edifício/);
    expect(validarAvaria({ ...ok, ativo_id: "" }, ativos)).toMatch(/equipamento/);
    expect(validarAvaria({ ...ok, ativo_id: "a2" }, ativos)).toMatch(/não é deste edifício/);
    expect(validarAvaria({ ...ok, ativo_id: "xx" }, ativos)).toMatch(/não é deste edifício/);
    expect(validarAvaria({ ...ok, descricao: " ab " }, ativos)).toMatch(/Descreva/);
    expect(validarAvaria({ ...ok, fotos: MAX_FOTOS_AVARIA + 1 }, ativos)).toMatch(/fotos/);
  });
  it("título e serviço da avaria", () => {
    expect(tituloAvaria({ nome: "Ar condicionado sala 2", codigo: "AC-02" })).toBe("Avaria: Ar condicionado sala 2 (AC-02)");
    expect(tituloAvaria({ nome: "Porta", codigo: null })).toBe("Avaria: Porta");
    expect(tituloAvaria({ nome: "x".repeat(300), codigo: null })).toHaveLength(MAX_TITULO);
    expect(servicoDoAtivo({ tipo: "equipamento" })).toBe("manutencao");
    expect(servicoDoAtivo({ tipo: "espaco" })).toBe("limpeza");
    expect(servicoDoAtivo({ tipo: "posto" })).toBe("concierge");
  });
  it("motivo da recusa", () => {
    expect(validarMotivoCliente("  ")).toMatch(/porque/);
    expect(validarMotivoCliente("Fica caro")).toBeNull();
    expect(validarMotivoCliente("x".repeat(1001))).toMatch(/caber/);
  });
});

describe("pesquisa e dados", () => {
  const base = { codigo: null, categoria: null, piso: null, marca: null, modelo: null };
  const ativos = [
    { ...base, nome: "Ar condicionado", codigo: "AC-01", piso: "Piso 2" },
    { ...base, nome: "Elevador", marca: "Schindler" },
    { ...base, nome: "Receção" },
  ];
  it("pesquisa sem acentos nem maiúsculas em vários campos", () => {
    expect(filtrarAtivos(ativos, "ac-01").map((a) => a.nome)).toEqual(["Ar condicionado"]);
    expect(filtrarAtivos(ativos, "schindler").map((a) => a.nome)).toEqual(["Elevador"]);
    expect(filtrarAtivos(ativos, "rececao").map((a) => a.nome)).toEqual(["Receção"]);
    expect(filtrarAtivos(ativos, "piso 2").map((a) => a.nome)).toEqual(["Ar condicionado"]);
    expect(filtrarAtivos(ativos, "  ")).toHaveLength(3);
  });
  it("esconde as linhas vazias", () => {
    expect(linhasComValor([{ rotulo: "NIF", valor: null }, { rotulo: "Nome", valor: " Acme " }, { rotulo: "Email", valor: "" }])).toEqual([{ rotulo: "Nome", valor: "Acme" }]);
  });
});
