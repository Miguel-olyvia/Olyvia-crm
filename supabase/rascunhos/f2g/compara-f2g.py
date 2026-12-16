# compara-f2g.py — compara duas capturas de CAPTURA-f2g.sql (JSON já descodificado do base64).
# Uso: python -I compara-f2g.py antes.json depois.json      (ou um só ficheiro {"antes": …, "depois": …} do ensaio)
# Mascara uuids, horas e números de documentos gerados nas simulações (as sequências não voltam atrás com o ROLLBACK).
# Diferenças ESPERADAS na F2g (contadas à parte, por decisão):
#   C  a chave nova «controlo» nos cálculos (e os parâmetros novos/chaves omissao, valor_efetivo, por_omissao no Método);
#   B  o nível da lead alinhado com o da ficha (lead/nivel, f2g_niveis, histórico, conteúdo da proposta AO VIVO) nas leads
#      da lista NIVEL e nas simulações que gravam «Nível do edifício» na ficha (S3, S6);
#   A  tudo nas leads [DEMO] revistas (LISTA_A) — mas nenhum bloqueio novo em nenhuma etapa (os gates não pioram).
# Tudo o resto (outras leads, congelados, contratos, edifícios, autorizações, conteúdos do portal, Mudelar) tem de dar 0.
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



LISTA_A = {'LD-2026-0007', 'LD-2026-0008', 'LD-2026-0014'}
NIVEL = {'LD-2026-0001', 'LD-2026-0007', 'LD-2026-0009', 'LD-2026-0010', 'LD-2026-0011', 'LD-2026-0013', 'LD-2026-0014'}
SIM_A = {'S6_orcamento'}                                     # simulação sobre a Arroios (0008)
SIM_NIVEL = {'S2_ganha', 'S3_levantamento', 'S5_icp_sql'}    # Torre Picoas, Oeiras (ficha com nível), Clínica Saldanha


def classe(c, x, y, b):
    partes = c.split('/')
    top = partes[1]
    if '/controlo' in c and not c.endswith('/controlo_verde') and x == '<falta>':
        return 'C'
    if top == 'f2g_metodo':
        if c.endswith('/parametros[len]') or (x == '<falta>' and c.rsplit('/', 1)[-1] in ('omissao', 'valor_efetivo', 'por_omissao')):
            return 'C'
        return None
    if top in LISTA_A or top in SIM_A:
        return 'A'
    if top == 'ler_leads' and len(partes) > 3 and partes[2] == 'leads' and partes[3] in LISTA_A:
        return 'A'
    if top == 'f2g_niveis' and partes[2] in NIVEL:
        return 'B'
    if (top in NIVEL or top in SIM_NIVEL) and ('/historico' in c or c.endswith('/lead/nivel')):
        return 'B'
    return None


def gates_pioraram(a, b):
    """Leads da LISTA_A: em cada etapa alvo (0–10), nenhum código de bloqueio novo."""
    maus = []
    for n in sorted(LISTA_A):
        if n not in a or n not in b:
            continue
        for k, (ba, bb) in enumerate(zip(a[n]['bloqueios'], b[n]['bloqueios'])):
            ca = {x['codigo'] for x in (ba or [])}
            cb = {x['codigo'] for x in (bb or [])}
            if cb - ca:
                maus.append((n, k, sorted(cb - ca)))
    return maus


def main():
    if len(sys.argv) == 2:
        d = json.load(open(sys.argv[1], encoding='utf-8'))
        a, b = mascara(d['antes']), mascara(d['depois'])
    else:
        a = mascara(json.load(open(sys.argv[1], encoding='utf-8')))
        b = mascara(json.load(open(sys.argv[2], encoding='utf-8')))
    # a lista das leads vem ordenada pela última alteração: compara-se por número
    for x in (a, b):
        if isinstance(x.get('ler_leads'), dict) and isinstance(x['ler_leads'].get('leads'), list):
            x['ler_leads']['leads'] = {l['numero']: l for l in x['ler_leads']['leads']}
    tudo = list(diffs(a, b))
    por = {}
    outras = []
    for c, x, y in tudo:
        k = classe(c, x, y, b)
        if k:
            por[k] = por.get(k, 0) + 1
        else:
            outras.append((c, x, y))
    print('diferenças esperadas: C (controlo) %d · B (nível) %d · A (demo revistas) %d'
          % (por.get('C', 0), por.get('B', 0), por.get('A', 0)))
    maus = gates_pioraram(a, b)
    print('bloqueios novos nas leads revistas (têm de ser 0): %d %s' % (len(maus), maus))
    print('OUTRAS diferenças (têm de ser 0): %d' % len(outras))
    for c, x, y in outras[:60]:
        print('  X %s\n      antes:  %s\n      depois: %s' % (c, json.dumps(x, ensure_ascii=False)[:300], json.dumps(y, ensure_ascii=False)[:300]))
    sys.exit(1 if outras or maus else 0)


if __name__ == '__main__':
    main()
