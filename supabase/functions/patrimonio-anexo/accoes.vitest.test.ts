/**
 * @vitest-environment node
 *
 * As accoes de anexos do patrimonio (url, confirmar, remover, ver), com um cliente de servico falso: sem rede, sem Deno. O que se verifica e o comportamento:
 * que RPCs se chamam e com que argumentos, que objectos ficam onde, que codigos saem -- e que nada de organizacao, de alvo nem de caminho sai.
 * A permissao decide-se na base (as RPC recebem o auth uid e voltam a autorizar pelo ALVO da linha); aqui prova-se que a Edge passa quem pediu, o alvo e o
 * tipo, que obedece a recusa da base e que um ficheiro com assinatura falsa nunca chega ao bucket final.
 */
import { describe, expect, it } from "vitest";
import { tratarAccaoPatrimonio, recusarSeNaoForHumano, type ClientePatrimonio, type RespostaAccao } from "./accoes.ts";
import { BUCKET_FINAL, BUCKET_QUARENTENA, LIMITES, validarFicheiroReal, validarPedido } from "./regras.ts";
import { CODIGOS_PATRIMONIO, statusPatrimonio } from "./erros.ts";

const ORG = "b6ffce4f-f630-4933-833a-008649757a33";
const ALVO = "0a1b2c3d-1111-4222-8333-444455556666";
const ANEXO = "9f8e7d6c-aaaa-4bbb-8ccc-ddddeeeeffff";
const UID = "5a5a5a5a-1111-4222-8333-444455556666";
const CAMINHO_QUARENTENA = `${ORG}/ativo/${ALVO}/${ANEXO}.bin`;
const CAMINHO_FINAL_PDF = `${ORG}/ativo/${ALVO}/${ANEXO}.pdf`;

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0, 0, 0, 0, 0, 0, 0, 0]);
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0]);
const EXE = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0, 0, 0, 0]);

type Manipulador = (args: Record<string, unknown>) => { data: unknown; error: { message?: string } | null };

interface Opcoes {
  rpcs?: Record<string, Manipulador>;
  quarentena?: Record<string, Uint8Array>;
  falharAssinarUpload?: boolean;
  falharUploadFinal?: boolean;
  falharAssinarLeitura?: boolean;
  lancarNaRpc?: string;
  eventos?: string[];
}

interface Registo {
  rpcs: { nome: string; args: Record<string, unknown> }[];
  uploads: { bucket: string; caminho: string; mime: string }[];
  removidos: { bucket: string; caminho: string }[];
  assinadosUpload: { bucket: string; caminho: string }[];
  assinadosLeitura: { bucket: string; caminho: string; segundos: number }[];
}

function cliente(op: Opcoes = {}): { svc: ClientePatrimonio; registo: Registo } {
  const registo: Registo = { rpcs: [], uploads: [], removidos: [], assinadosUpload: [], assinadosLeitura: [] };
  const finais: Record<string, Uint8Array> = {};
  const svc = {
    rpc: async (nome: string, args: Record<string, unknown>) => {
      registo.rpcs.push({ nome, args });
      op.eventos?.push(`rpc:${nome}`);
      if (op.lancarNaRpc === nome) throw new Error("rede em baixo");
      const m = op.rpcs?.[nome];
      return m ? m(args) : { data: { ok: true }, error: null };
    },
    storage: {
      from: (bucket: string) => ({
        createSignedUploadUrl: async (caminho: string) => {
          registo.assinadosUpload.push({ bucket, caminho });
          return op.falharAssinarUpload ? { data: null, error: new Error("assinar") } : { data: { token: "tok-123" }, error: null };
        },
        createSignedUrl: async (caminho: string, segundos: number) => {
          registo.assinadosLeitura.push({ bucket, caminho, segundos });
          return op.falharAssinarLeitura ? { data: null, error: new Error("assinar") } : { data: { signedUrl: `https://storage.exemplo/${bucket}/${caminho}?t=1` }, error: null };
        },
        download: async (caminho: string) => {
          const bytes = bucket === BUCKET_QUARENTENA ? op.quarentena?.[caminho] : finais[`${bucket}/${caminho}`];
          if (!bytes) return { data: null, error: { message: "Object not found", statusCode: "404" } };
          return { data: { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer }, error: null };
        },
        list: async () => ({ data: [], error: null }),
        upload: async (caminho: string, corpo: Uint8Array, opcoes: { contentType: string }) => {
          registo.uploads.push({ bucket, caminho, mime: opcoes.contentType });
          op.eventos?.push(`upload:${bucket}`);
          if (op.falharUploadFinal) return { data: null, error: new Error("upload") };
          finais[`${bucket}/${caminho}`] = corpo;
          return { data: {}, error: null };
        },
        remove: async (caminhos: string[]) => {
          for (const c of caminhos) {
            registo.removidos.push({ bucket, caminho: c });
            delete finais[`${bucket}/${c}`];
          }
          op.eventos?.push(`remove:${bucket}`);
          return { data: {}, error: null };
        },
      }),
    },
  } as unknown as ClientePatrimonio;
  return { svc, registo };
}

const reservaOk: Manipulador = () => ({ data: { anexo_id: ANEXO, caminho: CAMINHO_QUARENTENA }, error: null });
const contextoOk = (tipo = "foto", alvo = "ativo"): Manipulador => () => ({
  data: { tipo, caminho: CAMINHO_QUARENTENA, organization_id: ORG, alvo, alvo_id: ALVO },
  error: null,
});
const promoverOk: Manipulador = (a) => ({
  data: { anexo: { id: ANEXO, tipo: "foto", nome_original: "foto.pdf", tamanho: a.p_tamanho, mime: a.p_mime, created_at: "2026-11-30T10:00:00Z" } },
  error: null,
});

async function correr(accao: string, payload: Record<string, unknown>, op: Opcoes = {}): Promise<{ r: RespostaAccao; registo: Registo }> {
  const { svc, registo } = cliente(op);
  const r = await tratarAccaoPatrimonio({ accao, svc, authUid: UID, payload });
  return { r, registo };
}

const pedido = (extra: Record<string, unknown> = {}) => ({
  alvo: "ativo", alvo_id: ALVO, tipo: "foto", nome: "foto.pdf", tamanho: 1000, mime: "application/pdf", ...extra,
});

describe("regras puras", () => {
  it("o pedido so aceita os nove tipos, os quatro formatos e ate 15 MB", () => {
    expect(validarPedido({ alvo: "ativo", tipo: "foto", tamanho: 10, mime: "image/webp" })).toBeNull();
    expect(validarPedido({ alvo: "ativo", tipo: "extrato", tamanho: 10, mime: "application/pdf" })).toBe("anexo_tipo_invalido");
    expect(validarPedido({ alvo: "ativo", tipo: "foto", tamanho: 10, mime: "image/gif" })).toBe("anexo_formato_invalido");
    expect(validarPedido({ alvo: "ativo", tipo: "foto", tamanho: 0, mime: "application/pdf" })).toBe("anexo_vazio");
    expect(validarPedido({ alvo: "ativo", tipo: "foto", tamanho: LIMITES.tamanhoMaxBytes + 1, mime: "application/pdf" })).toBe("anexo_demasiado_grande");
    expect(validarPedido({ alvo: "ativo", tipo: "foto", tamanho: LIMITES.tamanhoMaxBytes, mime: "application/pdf" })).toBeNull();
    expect(LIMITES.tamanhoMaxBytes).toBe(15 * 1024 * 1024);
  });

  it("a participacao, o termo, a apolice, a garantia e a foto so existem num ativo: uma licenca ou uma linha so tem fatura, contrato e outro", () => {
    for (const tipo of ["participacao", "termo", "apolice", "garantia", "foto", "auto_abate"]) {
      expect(validarPedido({ alvo: "licenca", tipo, tamanho: 10, mime: "application/pdf" }), tipo).toBe("anexo_tipo_invalido");
      expect(validarPedido({ alvo: "linha", tipo, tamanho: 10, mime: "application/pdf" }), tipo).toBe("anexo_tipo_invalido");
    }
    for (const tipo of ["fatura", "contrato", "outro"]) {
      expect(validarPedido({ alvo: "licenca", tipo, tamanho: 10, mime: "application/pdf" }), tipo).toBeNull();
    }
    expect(validarPedido({ alvo: "frota", tipo: "fatura", tamanho: 10, mime: "application/pdf" })).toBe("anexo_tipo_invalido");
  });

  it("o ficheiro real e lido pela assinatura: pdf, png, jpeg e webp; gif, executavel e office nao", () => {
    expect(validarFicheiroReal({ assinatura: "pdf", tamanho: 10 })).toBeNull();
    expect(validarFicheiroReal({ assinatura: "webp", tamanho: 10 })).toBeNull();
    expect(validarFicheiroReal({ assinatura: "gif", tamanho: 10 })).toBe("anexo_formato_invalido");
    expect(validarFicheiroReal({ assinatura: null, tamanho: 10 })).toBe("anexo_formato_invalido");
    expect(validarFicheiroReal({ assinatura: "zip-office", tamanho: 10 })).toBe("anexo_formato_invalido");
    expect(validarFicheiroReal({ assinatura: "pdf", tamanho: 0 })).toBe("anexo_vazio");
    expect(validarFicheiroReal({ assinatura: "pdf", tamanho: LIMITES.tamanhoMaxBytes + 1 })).toBe("anexo_demasiado_grande");
  });

  it("o catalogo de erros tem estado para cada codigo e as recusas de permissao e de alvo tem o estado certo", () => {
    expect(statusPatrimonio("sem_permissao")).toBe(403);
    expect(statusPatrimonio("alvo_nao_encontrado")).toBe(404);
    expect(statusPatrimonio("anexo_nao_encontrado")).toBe(404);
    expect(statusPatrimonio("sem_sessao")).toBe(401);
    expect(statusPatrimonio("erro_inesperado")).toBe(500);
    expect(statusPatrimonio("anexo_limite_alvo")).toBe(429);
    for (const c of CODIGOS_PATRIMONIO) expect(statusPatrimonio(c), c).toBeGreaterThanOrEqual(400);
  });

  it("uma chamada com a chave de servico e recusada: tem de haver um humano", () => {
    expect(recusarSeNaoForHumano({ isServiceRole: true })?.body).toEqual({ error: "sem_permissao" });
    expect(recusarSeNaoForHumano({ isServiceRole: false })).toBeNull();
  });
});

describe("url", () => {
  it("reserva um lugar na quarentena e devolve so o id, o caminho da quarentena e o token", async () => {
    const { r, registo } = await correr("url", pedido({ nome: "  fotos/../minha foto.pdf " }), { rpcs: { rpc_patrimonio_anexo_reservar: reservaOk } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true, anexo_id: ANEXO, caminho: CAMINHO_QUARENTENA, upload_token: "tok-123" });
    expect(registo.rpcs).toHaveLength(1);
    expect(registo.rpcs[0].nome).toBe("rpc_patrimonio_anexo_reservar");
    expect(registo.rpcs[0].args).toEqual({
      p_auth_uid: UID, p_alvo: "ativo", p_alvo_id: ALVO, p_tipo: "foto", p_nome_original: "minha foto.pdf", p_tamanho: 1000, p_mime: "application/pdf",
    });
    expect(registo.assinadosUpload).toEqual([{ bucket: BUCKET_QUARENTENA, caminho: CAMINHO_QUARENTENA }]);
    // O caminho da quarentena e o que o browser precisa para subir o ficheiro; o caminho FINAL nunca sai (so o URL assinado de `ver`).
    expect(Object.keys(r.body).sort()).toEqual(["anexo_id", "caminho", "ok", "upload_token"]);
    expect(JSON.stringify(r.body)).not.toContain(".pdf");
  });

  it("nunca aceita uma organizacao do pedido: o argumento nao existe", async () => {
    const { registo } = await correr("url", pedido({ organization_id: "00000000-0000-4000-8000-000000000000", p_organization_id: "x" }), { rpcs: { rpc_patrimonio_anexo_reservar: reservaOk } });
    expect(Object.keys(registo.rpcs[0].args).some((k) => /organization/i.test(k))).toBe(false);
  });

  it("recusa antes de chamar a base: pedido mal formado, formato, tamanho, tipo e alvo", async () => {
    const casos: [Record<string, unknown>, string][] = [
      [pedido({ alvo_id: "nao-e-uuid" }), "pedido_invalido"],
      [pedido({ tamanho: "grande" }), "pedido_invalido"],
      [pedido({ nome: 12 }), "pedido_invalido"],
      [pedido({ mime: "image/gif" }), "anexo_formato_invalido"],
      [pedido({ tamanho: LIMITES.tamanhoMaxBytes + 1 }), "anexo_demasiado_grande"],
      [pedido({ tipo: "extrato" }), "anexo_tipo_invalido"],
      [pedido({ alvo: "licenca", tipo: "participacao" }), "anexo_tipo_invalido"],
      [pedido({ alvo: "frota" }), "pedido_invalido"],
    ];
    for (const [corpo, codigo] of casos) {
      const { r, registo } = await correr("url", corpo);
      expect(r.body, JSON.stringify(corpo)).toEqual({ error: codigo });
      expect(registo.rpcs, JSON.stringify(corpo)).toHaveLength(0);
    }
  });

  it("a permissao e por alvo: a mesma pessoa pode anexar a um ativo e nao a uma linha, e a Edge passa o alvo e o tipo tal como vieram", async () => {
    const rpcs = {
      rpc_patrimonio_anexo_reservar: ((a: Record<string, unknown>) =>
        a.p_alvo === "ativo" ? reservaOk(a) : { data: { erro: "sem_permissao" }, error: null }) as Manipulador,
    };
    const ativo = await correr("url", pedido({ alvo: "ativo" }), { rpcs });
    const linha = await correr("url", pedido({ alvo: "linha", tipo: "fatura" }), { rpcs });
    expect(ativo.r.status).toBe(200);
    expect(linha.r).toEqual({ status: 403, body: { error: "sem_permissao" } });
    expect(linha.registo.rpcs[0].args).toMatchObject({ p_alvo: "linha", p_tipo: "fatura", p_auth_uid: UID });
    expect(linha.registo.assinadosUpload).toHaveLength(0);
  });

  it("a recusa da base volta como codigo estavel: alvo que nao existe, tecto por alvo e ATV79", async () => {
    const naoExiste = await correr("url", pedido(), { rpcs: { rpc_patrimonio_anexo_reservar: () => ({ data: { erro: "alvo_nao_encontrado" }, error: null }) } });
    expect(naoExiste.r).toEqual({ status: 404, body: { error: "alvo_nao_encontrado" } });
    const cheio = await correr("url", pedido(), { rpcs: { rpc_patrimonio_anexo_reservar: () => ({ data: { erro: "anexo_limite_alvo" }, error: null }) } });
    expect(cheio.r).toEqual({ status: 429, body: { error: "anexo_limite_alvo" } });
    const invalido = await correr("url", pedido(), { rpcs: { rpc_patrimonio_anexo_reservar: () => ({ data: null, error: { message: "ATV79" } }) } });
    expect(invalido.r).toEqual({ status: 400, body: { error: "anexo_invalido" } });
    const desconhecido = await correr("url", pedido(), { rpcs: { rpc_patrimonio_anexo_reservar: () => ({ data: { erro: "texto_da_base: tabela x" }, error: null }) } });
    expect(desconhecido.r).toEqual({ status: 500, body: { error: "erro_inesperado" } });
  });

  it("um erro da base nunca sai como texto, e uma excepcao nao rebenta", async () => {
    const erros: unknown[] = [];
    const { svc } = cliente({ rpcs: { rpc_patrimonio_anexo_reservar: () => ({ data: null, error: { message: 'relation "patrimonio_anexo" does not exist' } }) } });
    const r = await tratarAccaoPatrimonio({ accao: "url", svc, authUid: UID, payload: pedido(), registarErro: (e) => erros.push(e) });
    expect(r).toEqual({ status: 500, body: { error: "erro_inesperado" } });
    expect(JSON.stringify(r)).not.toContain("patrimonio_anexo");
    expect(erros).toHaveLength(1);
    const lancou = await correr("url", pedido(), { lancarNaRpc: "rpc_patrimonio_anexo_reservar" });
    expect(lancou.r).toEqual({ status: 500, body: { error: "erro_inesperado" } });
  });

  it("se o URL de envio nao se assina, liberta a reserva e diz anexo_falha_envio", async () => {
    const { r, registo } = await correr("url", pedido(), { rpcs: { rpc_patrimonio_anexo_reservar: reservaOk }, falharAssinarUpload: true });
    expect(r.body).toEqual({ error: "anexo_falha_envio" });
    expect(registo.rpcs.map((x) => x.nome)).toEqual(["rpc_patrimonio_anexo_reservar", "rpc_patrimonio_anexo_descartar"]);
    expect(registo.rpcs[1].args).toMatchObject({ p_auth_uid: UID, p_anexo_id: ANEXO, p_motivo: "upload_abandonado" });
  });
});

describe("confirmar", () => {
  const rpcsBoas = { rpc_patrimonio_anexo_contexto: contextoOk(), rpc_patrimonio_anexo_promover: promoverOk };

  it("le a assinatura real, copia para o bucket final ANTES de promover, promove com o hash e limpa a quarentena; a resposta nao traz caminho nem organizacao", async () => {
    const eventos: string[] = [];
    const { r, registo } = await correr("confirmar", { anexo_id: ANEXO }, { rpcs: rpcsBoas, quarentena: { [CAMINHO_QUARENTENA]: PDF }, eventos });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      ok: true,
      anexo: { id: ANEXO, tipo: "foto", nome_original: "foto.pdf", tamanho: PDF.length, mime: "application/pdf", created_at: "2026-11-30T10:00:00Z" },
    });
    expect(registo.uploads).toEqual([{ bucket: BUCKET_FINAL, caminho: CAMINHO_FINAL_PDF, mime: "application/pdf" }]);
    const promover = registo.rpcs.find((x) => x.nome === "rpc_patrimonio_anexo_promover");
    expect(promover?.args).toMatchObject({ p_auth_uid: UID, p_anexo_id: ANEXO, p_caminho_final: CAMINHO_FINAL_PDF, p_mime: "application/pdf", p_tamanho: PDF.length });
    expect(String(promover?.args.p_hash)).toMatch(/^[0-9a-f]{64}$/);
    expect(eventos.indexOf(`upload:${BUCKET_FINAL}`)).toBeGreaterThan(eventos.indexOf("rpc:rpc_patrimonio_anexo_contexto"));
    expect(eventos.indexOf(`upload:${BUCKET_FINAL}`)).toBeLessThan(eventos.indexOf("rpc:rpc_patrimonio_anexo_promover"));
    expect(registo.removidos).toContainEqual({ bucket: BUCKET_QUARENTENA, caminho: CAMINHO_QUARENTENA });
    const texto = JSON.stringify(r.body);
    expect(texto).not.toContain(ORG);
    expect(texto).not.toContain(ALVO);
    expect(texto).not.toContain("caminho");
  });

  it("aceita um webp e guarda-o com a extensao do tipo REAL", async () => {
    const { r, registo } = await correr("confirmar", { anexo_id: ANEXO }, { rpcs: rpcsBoas, quarentena: { [CAMINHO_QUARENTENA]: WEBP } });
    expect(r.status).toBe(200);
    expect(registo.uploads[0]).toEqual({ bucket: BUCKET_FINAL, caminho: `${ORG}/ativo/${ALVO}/${ANEXO}.webp`, mime: "image/webp" });
  });

  it("um ficheiro com assinatura falsa e recusado: nunca chega ao bucket final, a reserva descarta-se e a quarentena limpa-se", async () => {
    for (const falso of [GIF, EXE]) {
      const { r, registo } = await correr("confirmar", { anexo_id: ANEXO }, { rpcs: rpcsBoas, quarentena: { [CAMINHO_QUARENTENA]: falso } });
      expect(r).toEqual({ status: 400, body: { error: "anexo_formato_invalido" } });
      expect(registo.uploads).toHaveLength(0);
      expect(registo.rpcs.map((x) => x.nome)).toEqual(["rpc_patrimonio_anexo_contexto", "rpc_patrimonio_anexo_descartar"]);
      expect(registo.rpcs[1].args).toMatchObject({ p_motivo: "formato_invalido" });
      expect(registo.removidos).toEqual([{ bucket: BUCKET_QUARENTENA, caminho: CAMINHO_QUARENTENA }]);
    }
  });

  it("o tamanho que conta e o real, nao o declarado: mais de 15 MB e recusado", async () => {
    const grande = new Uint8Array(LIMITES.tamanhoMaxBytes + 1);
    grande.set(PDF);
    const { r, registo } = await correr("confirmar", { anexo_id: ANEXO }, { rpcs: rpcsBoas, quarentena: { [CAMINHO_QUARENTENA]: grande } });
    expect(r).toEqual({ status: 413, body: { error: "anexo_demasiado_grande" } });
    expect(registo.uploads).toHaveLength(0);
    expect(registo.rpcs[1].args).toMatchObject({ p_motivo: "demasiado_grande" });
  });

  it("sem ficheiro na quarentena: anexo_nao_carregado, e a reserva liberta-se", async () => {
    const { r, registo } = await correr("confirmar", { anexo_id: ANEXO }, { rpcs: rpcsBoas });
    expect(r).toEqual({ status: 409, body: { error: "anexo_nao_carregado" } });
    expect(registo.rpcs.map((x) => x.nome)).toEqual(["rpc_patrimonio_anexo_contexto", "rpc_patrimonio_anexo_descartar"]);
  });

  it("a permissao do alvo volta a confirmar-se aqui: sem permissao nao se descarrega nada e nao se mexe na reserva de outra pessoa", async () => {
    for (const erro of ["sem_permissao", "anexo_nao_encontrado", "anexo_estado_invalido"]) {
      const { r, registo } = await correr("confirmar", { anexo_id: ANEXO }, {
        rpcs: { rpc_patrimonio_anexo_contexto: () => ({ data: { erro }, error: null }) },
        quarentena: { [CAMINHO_QUARENTENA]: PDF },
      });
      expect(r.body).toEqual({ error: erro });
      expect(registo.rpcs.map((x) => x.nome), erro).toEqual(["rpc_patrimonio_anexo_contexto"]);
      expect(registo.uploads).toHaveLength(0);
      expect(registo.removidos).toHaveLength(0);
    }
  });

  it("se a base recusar a promocao, desfaz a copia: o objecto final sai depois de a base confirmar o descarte", async () => {
    const eventos: string[] = [];
    const { r, registo } = await correr("confirmar", { anexo_id: ANEXO }, {
      rpcs: { ...rpcsBoas, rpc_patrimonio_anexo_promover: () => ({ data: { erro: "sem_permissao" }, error: null }) },
      quarentena: { [CAMINHO_QUARENTENA]: PDF },
      eventos,
    });
    expect(r).toEqual({ status: 403, body: { error: "sem_permissao" } });
    expect(registo.rpcs.map((x) => x.nome)).toEqual(["rpc_patrimonio_anexo_contexto", "rpc_patrimonio_anexo_promover", "rpc_patrimonio_anexo_descartar"]);
    expect(registo.removidos).toContainEqual({ bucket: BUCKET_FINAL, caminho: CAMINHO_FINAL_PDF });
    expect(eventos.indexOf(`remove:${BUCKET_FINAL}`)).toBeGreaterThan(eventos.indexOf("rpc:rpc_patrimonio_anexo_descartar"));
  });

  it("se o descarte nao se confirma, o objecto final fica (pode sustentar uma linha promovida)", async () => {
    const { registo } = await correr("confirmar", { anexo_id: ANEXO }, {
      rpcs: { ...rpcsBoas, rpc_patrimonio_anexo_promover: () => ({ data: null, error: { message: "boom" } }), rpc_patrimonio_anexo_descartar: () => ({ data: null, error: { message: "boom" } }) },
      quarentena: { [CAMINHO_QUARENTENA]: PDF },
    });
    expect(registo.removidos.filter((x) => x.bucket === BUCKET_FINAL)).toHaveLength(0);
  });

  it("se a copia para o bucket final falha, nao se promove nada", async () => {
    const { r, registo } = await correr("confirmar", { anexo_id: ANEXO }, { rpcs: rpcsBoas, quarentena: { [CAMINHO_QUARENTENA]: PDF }, falharUploadFinal: true });
    expect(r).toEqual({ status: 502, body: { error: "anexo_falha_envio" } });
    expect(registo.rpcs.map((x) => x.nome)).not.toContain("rpc_patrimonio_anexo_promover");
  });

  it("um anexo_id que nao e uuid e pedido_invalido", async () => {
    const { r, registo } = await correr("confirmar", { anexo_id: "x" });
    expect(r.body).toEqual({ error: "pedido_invalido" });
    expect(registo.rpcs).toHaveLength(0);
  });
});

describe("remover", () => {
  it("a base apaga a linha e diz onde estao os objectos: so entao saem os dois", async () => {
    const eventos: string[] = [];
    const { r, registo } = await correr("remover", { anexo_id: ANEXO }, {
      rpcs: { rpc_patrimonio_anexo_remover: () => ({ data: { ok: true, bucket: BUCKET_FINAL, caminho: CAMINHO_FINAL_PDF, caminho_quarentena: CAMINHO_QUARENTENA }, error: null }) },
      eventos,
    });
    expect(r).toEqual({ status: 200, body: { ok: true } });
    expect(registo.rpcs[0].args).toEqual({ p_auth_uid: UID, p_anexo_id: ANEXO });
    expect(registo.removidos).toEqual([
      { bucket: BUCKET_FINAL, caminho: CAMINHO_FINAL_PDF },
      { bucket: BUCKET_QUARENTENA, caminho: CAMINHO_QUARENTENA },
    ]);
    expect(eventos[0]).toBe("rpc:rpc_patrimonio_anexo_remover");
  });

  it("sem permissao (ou participacao de um ativo ja desativado) a base recusa e nenhum objecto se mexe", async () => {
    for (const erro of ["sem_permissao", "anexo_nao_encontrado", "anexo_ativo_desativado"]) {
      const { r, registo } = await correr("remover", { anexo_id: ANEXO }, { rpcs: { rpc_patrimonio_anexo_remover: () => ({ data: { erro }, error: null }) } });
      expect(r.body).toEqual({ error: erro });
      expect(registo.removidos, erro).toHaveLength(0);
    }
  });

  it("so se aceita um bucket e um caminho que a base devolveu e que sao dos buckets do patrimonio", async () => {
    const { r, registo } = await correr("remover", { anexo_id: ANEXO }, {
      rpcs: { rpc_patrimonio_anexo_remover: () => ({ data: { ok: true, bucket: "hr-documentos", caminho: "x/y.pdf", caminho_quarentena: null }, error: null }) },
    });
    expect(r.status).toBe(200);
    expect(registo.removidos).toHaveLength(0);
  });

  it("tira tambem um objecto final com a extensao .jpeg (a base aceita jpg e jpeg para image/jpeg, mas a extensao tem de condizer com o formato)", async () => {
    const final = `${ORG}/ativo/${ALVO}/${ANEXO}.jpeg`;
    const { registo } = await correr("remover", { anexo_id: ANEXO }, {
      rpcs: { rpc_patrimonio_anexo_remover: () => ({ data: { ok: true, bucket: BUCKET_FINAL, caminho: final, caminho_quarentena: CAMINHO_QUARENTENA }, error: null }) },
    });
    expect(registo.removidos).toContainEqual({ bucket: BUCKET_FINAL, caminho: final });
  });
});

describe("ver", () => {
  it("devolve um URL assinado de curta duracao do bucket que a base indicou, com o nome e o formato", async () => {
    const { r, registo } = await correr("ver", { anexo_id: ANEXO }, {
      rpcs: { rpc_patrimonio_anexo_ver: () => ({ data: { bucket: BUCKET_FINAL, caminho: CAMINHO_FINAL_PDF, nome_original: "fatura.pdf", mime: "application/pdf" }, error: null }) },
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, nome_original: "fatura.pdf", mime: "application/pdf" });
    expect(String(r.body.url)).toContain(CAMINHO_FINAL_PDF);
    expect(registo.assinadosLeitura).toEqual([{ bucket: BUCKET_FINAL, caminho: CAMINHO_FINAL_PDF, segundos: 120 }]);
    expect(Object.keys(r.body).sort()).toEqual(["expira_em_segundos", "mime", "nome_original", "ok", "url"]);
  });

  it("a fatura e o contrato sem ativos.custos.view voltam como sem_permissao e nao se assina nada", async () => {
    const { r, registo } = await correr("ver", { anexo_id: ANEXO }, { rpcs: { rpc_patrimonio_anexo_ver: () => ({ data: { erro: "sem_permissao" }, error: null }) } });
    expect(r).toEqual({ status: 403, body: { error: "sem_permissao" } });
    expect(registo.assinadosLeitura).toHaveLength(0);
  });

  it("um anexo de outra organizacao ou inexistente e o mesmo 404", async () => {
    const { r } = await correr("ver", { anexo_id: ANEXO }, { rpcs: { rpc_patrimonio_anexo_ver: () => ({ data: { erro: "anexo_nao_encontrado" }, error: null }) } });
    expect(r).toEqual({ status: 404, body: { error: "anexo_nao_encontrado" } });
  });

  it("recusa um bucket que nao e do patrimonio, mesmo que a base o diga", async () => {
    const { r, registo } = await correr("ver", { anexo_id: ANEXO }, {
      rpcs: { rpc_patrimonio_anexo_ver: () => ({ data: { bucket: "hr-documentos", caminho: "a/b.pdf", nome_original: "x.pdf", mime: "application/pdf" }, error: null }) },
    });
    expect(r).toEqual({ status: 500, body: { error: "erro_inesperado" } });
    expect(registo.assinadosLeitura).toHaveLength(0);
  });

  it("se o URL nao se assina, erro inesperado e nada mais", async () => {
    const { r } = await correr("ver", { anexo_id: ANEXO }, {
      rpcs: { rpc_patrimonio_anexo_ver: () => ({ data: { bucket: BUCKET_FINAL, caminho: CAMINHO_FINAL_PDF, nome_original: "x.pdf", mime: "application/pdf" }, error: null }) },
      falharAssinarLeitura: true,
    });
    expect(r).toEqual({ status: 500, body: { error: "erro_inesperado" } });
  });
});

describe("despacho", () => {
  it("uma accao desconhecida e recusada e um auth uid que nao e uuid e sem_sessao", async () => {
    const { svc } = cliente();
    expect(await tratarAccaoPatrimonio({ accao: "apagar_tudo", svc, authUid: UID, payload: {} })).toEqual({ status: 400, body: { error: "accao_desconhecida" } });
    expect(await tratarAccaoPatrimonio({ accao: "ver", svc, authUid: "nao-uuid", payload: { anexo_id: ANEXO } })).toEqual({ status: 401, body: { error: "sem_sessao" } });
  });
});
