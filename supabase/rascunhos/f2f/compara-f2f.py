# compara-f2f.py — compara duas capturas de CAPTURA-f2f.sql (JSON já descodificado do base64).
# Uso: python -I compara-f2f.py antes.json depois.json
# Mascara uuids, horas e números de documentos gerados nas simulações (as sequências não voltam atrás com o ROLLBACK).
# Diferenças ESPERADAS na F2f (contadas à parte): na secção dos sistemas de bmg_quest_ler_lead, as chaves novas
# «aceita_outros» (true) e «por_verificar» ([] — ninguém usou ainda o estado novo); nas linhas do rascunho, meta.sugerir
# (as regras semeadas). Tudo o resto (preços, bloqueios, percentagens, cartões, propostas, Mudelar) tem de ser igual: 0.
import json
import re
import sys

UUID = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
HORA = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}')
DOC = re.compile(r'^(CT|ED|EQ|FT|OC|AV|RL)-\d{4}-\d+$')


def mascara(x):
    if isinstance(x, dict):
        # a ordem das entradas do histórico com a mesma hora não é determinística (já não era antes da F2b): ordena-se
        return {k: (sorted(mascara(v), key=lambda e: json.dumps(e, sort_keys=True, ensure_ascii=False))
                    if k == 'historico' and isinstance(v, list) else mascara(v)) for k, v in x.items()}
    if isinstance(x, list):
        return [mascara(v) for v in x]
    if isinstance(x, str):
        if UUID.match(x):
            return '<uuid>'
        if HORA.match(x):
            return '<hora>'
        if DOC.match(x):
            return '<doc>'
    return x


def diffs(a, b, caminho=''):
    if type(a) is not type(b):
        yield caminho, a, b
    elif isinstance(a, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a or k not in b:
                yield caminho + '/' + k, a.get(k, '<falta>'), b.get(k, '<falta>')
            else:
                yield from diffs(a[k], b[k], caminho + '/' + k)
    elif isinstance(a, list):
        if len(a) != len(b):
            yield caminho + '[len]', len(a), len(b)
        for i, (x, y) in enumerate(zip(a, b)):
            yield from diffs(x, y, caminho + '[%d]' % i)
    elif a != b:
        yield caminho, a, b


def esperada(c, x, y):
    if x == '<falta>' and c.endswith('/aceita_outros') and y is True:
        return True
    if x == '<falta>' and c.endswith('/por_verificar') and y == []:
        return True
    if c.startswith('/quest_ler_rascunho/') and c.endswith('/meta/sugerir') and x == '<falta>':
        return True
    return False


def main():
    a = mascara(json.load(open(sys.argv[1], encoding='utf-8')))
    b = mascara(json.load(open(sys.argv[2], encoding='utf-8')))
    tudo = list(diffs(a, b))
    esp = [d for d in tudo if esperada(*d)]
    outras = [d for d in tudo if not esperada(*d)]
    tipos = {}
    for c, _, _ in esp:
        k = c.rsplit('/', 1)[-1]
        tipos[k] = tipos.get(k, 0) + 1
    print('diferenças esperadas (chaves novas): %d %s' % (len(esp), tipos))
    print('OUTRAS diferenças (têm de ser 0): %d' % len(outras))
    for c, x, y in outras[:60]:
        print('  X %s\n      antes:  %s\n      depois: %s' % (c, json.dumps(x, ensure_ascii=False)[:300], json.dumps(y, ensure_ascii=False)[:300]))
    sys.exit(1 if outras else 0)


if __name__ == '__main__':
    main()
