/**
 * O espelho, no ecrã, de `patrimonio_texto_segredo` e `patrimonio_valor_segredo` da base (P3b). Os campos por tipo nunca guardam palavras-passe, PIN, PUK,
 * chaves de produto ou de recuperação, números de cartão nem custos: a base recusa-os (ATV86); aqui só se avisa enquanto se escreve. Quem decide é a base.
 */

/** Minúsculas, sem acentos e tudo o que não é letra ou dígito passa a «_»: «Palavra Passe» e «palavra-passe» ficam iguais. */
const normalizar = (texto: string): string =>
  texto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ç/g, "c").replace(/[^a-z0-9]+/g, "_");

const PADRAO_TEXTO = new RegExp(
  [
    "(^|_)(pin|puk|pwd|pass|passwd|password|senha|passe|token|secret|segredo|otp|cvv|cvc|cartao|card|valor|custo|preco|renda|mensalidade|iva|passcode|pincode|price|cost|amount|fee|rent|montante|despesa|pagamento|aluguer|prestacao)(_|$)",
    "palavra_?passe",
    "chave_?(de_?)?(produto|licenca|ativacao|acesso|recuperacao)",
    "product_?key",
    "licen[cs]e_?key",
    "serial_?key",
    "recovery_?key",
    "bitlocker_?key",
    "api_?key",
    "chave_?wi_?fi",
    "wi_?fi_?key",
    "codigo_?(de_?)?(desbloqueio|acesso|ativacao|seguranca)",
  ].join("|"),
);

/** Um nome (chave), um rótulo ou uma ajuda que parece um segredo ou um custo. Token inteiro: «pintura» e «chave_armario» passam. */
export function textoEhSegredo(texto: string): boolean {
  return PADRAO_TEXTO.test(normalizar(texto));
}

/** Passa o algoritmo de Luhn (o dos cartões): `digitos` só tem algarismos. */
function passaLuhn(digitos: string): boolean {
  let soma = 0;
  let duplicar = false;
  for (let i = digitos.length - 1; i >= 0; i -= 1) {
    let x = Number(digitos[i]);
    if (duplicar) {
      x *= 2;
      if (x > 9) x -= 9;
    }
    soma += x;
    duplicar = !duplicar;
  }
  return soma % 10 === 0;
}

/**
 * Um valor escrito num campo de texto que parece uma chave de produto (cinco grupos de cinco, em qualquer ponto), uma chave de recuperação do
 * BitLocker (oito grupos de seis dígitos) ou um número de cartão (16 a 19 dígitos que passam o Luhn, com espaços ou hífenes). Um IMEI (15 dígitos) não.
 */
export function valorEhSegredo(valor: string): boolean {
  if (/[A-Z0-9]{5}(-[A-Z0-9]{5}){4}/i.test(valor) || /[0-9]{6}(-[0-9]{6}){7}/.test(valor)) return true;
  for (const m of valor.matchAll(/(?:^|[^0-9])([0-9](?:[ -]?[0-9]){15,18})(?:[^0-9]|$)/g)) {
    if (passaLuhn(m[1].replace(/[ -]/g, ""))) return true;
  }
  return false;
}
