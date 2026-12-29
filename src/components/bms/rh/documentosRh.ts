// Os documentos do RH que se imprimem e assinam (ou se guardam em PDF). São textos simples, a rever por quem trata da parte legal.
// O HTML é montado aqui com tudo escapado. Puro, menos `imprimir`.
import { dataPorExtenso } from "./regrasAvisos";

const e = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const p = (...t: string[]) => t.map((x) => `<p>${x}</p>`).join("");
const lista = (l: readonly string[]) => `<ul>${l.map((x) => `<li>${e(x)}</li>`).join("")}</ul>`;

export interface Parte { nome: string; empresa: string; cargo: string | null }
export interface DocumentoRh { titulo: string; corpo: string; assinaturas: readonly string[]; paisagem?: boolean }

const quem = (x: Parte) => `<strong>${e(x.nome)}</strong>${x.cargo ? `, ${e(x.cargo)},` : ""}`;
const PESSOA = "A pessoa", EMPRESA = "Pela empresa";

export const termoDeEntrega = (x: Parte, itens: readonly string[], data: string): DocumentoRh => ({
  titulo: "Termo de entrega de farda e equipamento", assinaturas: [PESSOA, EMPRESA],
  corpo: p(`${quem(x)} declara que recebeu da empresa <strong>${e(x.empresa)}</strong>, a ${dataPorExtenso(data, true)}, em bom estado:`) + lista(itens)
    + p("Compromete-se a usar estes bens só no trabalho, a cuidar deles e a avisar logo se algum se perder ou avariar.", "Compromete-se também a devolvê-los quando a empresa pedir e, no máximo, no último dia de trabalho."),
});
export const termoDeDevolucao = (x: Parte, itens: readonly string[], data: string): DocumentoRh => ({
  titulo: "Termo de devolução de farda e equipamento", assinaturas: [PESSOA, EMPRESA],
  corpo: p(`A empresa <strong>${e(x.empresa)}</strong> declara que recebeu de ${quem(x)} a ${dataPorExtenso(data, true)}:`) + lista(itens) + p("Estado em que foram entregues: ______________________________________________"),
});
export const declaracaoDeViatura = (x: Parte, data: string): DocumentoRh => ({
  titulo: "Declaração de uso de viatura", assinaturas: [PESSOA, EMPRESA],
  corpo: p(`${quem(x)} declara que recebeu da empresa <strong>${e(x.empresa)}</strong>, a ${dataPorExtenso(data, true)}, a viatura com a matrícula ____________________ e ____________ quilómetros.`)
    + p("Declara que tem carta de condução válida e que:") + lista(["usa a viatura ao serviço da empresa e cumpre o Código da Estrada;", "verifica com regularidade os pneus, os níveis e as luzes;", "avisa logo a empresa de qualquer avaria, acidente ou multa;", "entrega a viatura, as chaves, os documentos, o cartão de combustível e o identificador da Via Verde quando a empresa pedir."]),
});
export const normasDeVestuario = (x: Parte, data: string): DocumentoRh => ({
  titulo: "Normas de vestuário e termo de responsabilidade", assinaturas: [PESSOA, EMPRESA],
  corpo: p(`${quem(x)} tomou conhecimento das normas de vestuário da empresa <strong>${e(x.empresa)}</strong>:`)
    + lista(["a farda usa-se completa, limpa e em bom estado durante todo o horário de trabalho;", "a farda não se usa fora do trabalho nem se empresta;", "o calçado é fechado e adequado à função;", "o equipamento de proteção é obrigatório sempre que a tarefa o pede;", "quando uma peça se estraga, pede-se a troca ao responsável."])
    + p(`Compromete-se a cumpri-las e a devolver a farda no fim do contrato. ${dataPorExtenso(data, true)}.`),
});
export const declaracaoDeEstrangeiro = (x: Parte, data: string): DocumentoRh => ({
  titulo: "Declaração anexa ao contrato de trabalho de cidadão estrangeiro", assinaturas: [PESSOA],
  corpo: p(`${quem(x)}, com contrato de trabalho com a empresa <strong>${e(x.empresa)}</strong>, declara, nos termos do artigo 5.º do Código do Trabalho, que as pessoas beneficiárias de pensão em caso de morte resultante de acidente de trabalho ou doença profissional são:`)
    + "<table><thead><tr><th>Nome</th><th>Parentesco</th><th>Data de nascimento</th><th>Morada e contacto</th></tr></thead><tbody>" + "<tr><td>&nbsp;</td><td></td><td></td><td></td></tr>".repeat(4) + "</tbody></table>"
    + p(`Data: ${dataPorExtenso(data, true)}.`),
});
export const cartaDeNaoRenovacao = (x: Parte, c: { inicio: string; fim: string }, data: string): DocumentoRh => ({
  titulo: "Comunicação de não renovação do contrato", assinaturas: [EMPRESA, "Recebi em ____ / ____ / ________"],
  corpo: p(`${dataPorExtenso(data, true)}`, `Exmo(a). Sr(a). ${e(x.nome)},`, `Comunicamos que a empresa <strong>${e(x.empresa)}</strong> não vai renovar o contrato de trabalho a termo certo que começou a ${dataPorExtenso(c.inicio, true)}.`,
    `O contrato acaba a <strong>${dataPorExtenso(c.fim, true)}</strong>, por caducidade.`, "Até ao último dia deve devolver a farda, o equipamento e tudo o que for da empresa.", "Agradecemos o seu trabalho."),
});
export const advertencia = (x: Parte, o: { data: string; motivo: string; descricao: string }, data: string): DocumentoRh => ({
  titulo: "Advertência escrita", assinaturas: [EMPRESA, "Tomei conhecimento"],
  corpo: p(`${dataPorExtenso(data, true)}`, `${quem(x)}`, `A empresa <strong>${e(x.empresa)}</strong> chama a sua atenção para o que aconteceu a ${dataPorExtenso(o.data, true)}.`, `<strong>Assunto:</strong> ${e(o.motivo)}`, e(o.descricao).replace(/\n/g, "<br>"), "Pedimos que não volte a acontecer. Uma nova situação pode levar a um processo disciplinar."),
});

export interface LinhaDeFerias { nome: string; periodos: readonly { de: string; ate: string }[] }
export const mapaDeFerias = (empresa: string, ano: number, linhas: readonly LinhaDeFerias[]): DocumentoRh => ({
  titulo: `Mapa de férias de ${ano}`, assinaturas: [EMPRESA],
  corpo: p(`${e(empresa)}. Afixado de 15 de abril a 31 de outubro de ${ano}.`) + `<table><thead><tr><th>Nome</th><th>Férias marcadas</th></tr></thead><tbody>${linhas.map((l) => `<tr><td>${e(l.nome)}</td><td>${l.periodos.length ? l.periodos.map((x) => (x.de === x.ate ? dataPorExtenso(x.de) : `${dataPorExtenso(x.de)} a ${dataPorExtenso(x.ate)}`)).join("; ") : "Por marcar"}</td></tr>`).join("")}</tbody></table>`,
});

export function htmlDoDocumento(d: DocumentoRh): string {
  return `<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>${e(d.titulo)}</title><style>
@page{size:A4 ${d.paisagem ? "landscape" : "portrait"};margin:22mm 20mm}
body{font:12pt/1.6 "Segoe UI",Arial,sans-serif;color:#111;margin:0}h1{font-size:18pt;line-height:1.25;margin:0 0 20px}p{margin:0 0 12px}ul{margin:0 0 14px;padding-left:20px}
table{width:100%;border-collapse:collapse;margin:0 0 16px;font-size:10.5pt}th,td{border-bottom:1px solid #bbb;text-align:left;padding:8px 6px;vertical-align:top}thead{display:table-header-group}tr{break-inside:avoid}
.a{display:flex;gap:40px;margin-top:64px;break-inside:avoid}.a div{flex:1;border-top:1px solid #333;padding-top:6px;font-size:10pt}</style></head>
<body><h1>${e(d.titulo)}</h1>${d.corpo}<div class="a">${d.assinaturas.map((a) => `<div>${e(a)}</div>`).join("")}</div></body></html>`;
}

/** Abre a janela de impressão com o documento (dá para guardar em PDF). A página da Olyvia não muda. */
export function imprimir(d: DocumentoRh): void {
  const f = document.createElement("iframe");
  f.setAttribute("aria-hidden", "true");
  // Sem scripts: o documento é só para imprimir.
  f.setAttribute("sandbox", "allow-same-origin allow-modals");
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  f.srcdoc = htmlDoDocumento(d);
  f.onload = () => {
    const w = f.contentWindow;
    if (!w) return f.remove();
    w.onafterprint = () => setTimeout(() => f.remove(), 500);
    w.focus();
    w.print();
  };
  document.body.appendChild(f);
}
