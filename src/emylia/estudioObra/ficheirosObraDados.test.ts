// 10/12: as fotografias e os ficheiros da obra (Estúdio da obra › Documentos): as peças puras de ficheirosObraDados.ts.
import { describe, expect, it } from "vitest";
import { caminhoMini, formatoDe, medidasReduzidas, nomeJpeg, ordenar, tamanhoLegivel, tipoDoFicheiro, type FicheiroObra } from "./ficheirosObraDados";

const F = (id: string, quando: string, nome = id): FicheiroObra => ({ id, nome, caminho: id, mime: "", tamanho: 0, tipo: "foto", nota: null, quando, deInfraspeak: false, autor: null });

describe("ficheiros da obra", () => {
  it("fotografia pelo tipo ou, sem tipo, pela extensão", () => {
    expect(tipoDoFicheiro("image/jpeg", "x.bin")).toBe("foto");
    expect(tipoDoFicheiro("application/pdf", "planta.pdf")).toBe("ficheiro");
    expect(tipoDoFicheiro("", "IMG_0001.HEIC")).toBe("foto");
    expect(tipoDoFicheiro("application/octet-stream", "foto.jpg")).toBe("foto");
    expect(tipoDoFicheiro(null, "orcamento.xlsx")).toBe("ficheiro");
    expect(tipoDoFicheiro("video/mp4", "Video 2026")).toBe("video");
    expect(tipoDoFicheiro("video/quicktime", "IMG_3175.MOV")).toBe("video");
    expect(tipoDoFicheiro("", "VID_20260330_101808.mp4")).toBe("video");
  });
  it("tamanhos legíveis em português", () => {
    expect(tamanhoLegivel(0)).toBe("0 B");
    expect(tamanhoLegivel(340 * 1024)).toBe("340 KB");
    expect(tamanhoLegivel(1.25 * 1024 * 1024)).toBe("1,3 MB");
  });
  it("o formato curto", () => {
    expect(formatoDe("Contrato.PDF")).toBe("PDF");
    expect(formatoDe("medidas.docx")).toBe("Word");
    expect(formatoDe("mapa.xls")).toBe("Excel");
    expect(formatoDe("a.jpeg")).toBe("JPEG");
    expect(formatoDe("semextensao")).toBe("SEMEXTENSAO");
  });
  it("reduz o lado maior até 2400 px, sem aumentar", () => {
    expect(medidasReduzidas(4032, 3024)).toEqual({ w: 2400, h: 1800 });
    expect(medidasReduzidas(3024, 4032)).toEqual({ w: 1800, h: 2400 });
    expect(medidasReduzidas(800, 600)).toEqual({ w: 800, h: 600 });
  });
  it("o nome da fotografia reduzida acaba em .jpg", () => {
    expect(nomeJpeg("IMG_0001.HEIC")).toBe("IMG_0001.jpg");
    expect(nomeJpeg("parede.png")).toBe("parede.jpg");
  });
  it("as mais recentes primeiro", () => {
    expect(ordenar([F("a", "2026-03-01T10:00:00Z"), F("b", "2026-12-10T09:00:00Z"), F("c", "2026-05-02T00:00:00Z")]).map((x) => x.id)).toEqual(["b", "c", "a"]);
  });
});

describe("caminhoMini", () => {
  it("põe a miniatura ao lado do ficheiro, com .mini.jpg no lugar da extensão", () => {
    expect(caminhoMini("org/negocio/n/abc.jpg")).toBe("org/negocio/n/abc.mini.jpg");
    expect(caminhoMini("org/negocio/n/abc.mp4")).toBe("org/negocio/n/abc.mini.jpg");
    expect(caminhoMini("org/negocio/n.x/abc")).toBe("org/negocio/n.x/abc.mini.jpg");
  });
});
