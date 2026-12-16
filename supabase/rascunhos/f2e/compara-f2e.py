# compara-f2e.py — compara duas capturas de CAPTURA-f2e.sql (JSON já descodificado do base64).
# Uso: python -I compara-f2e.py antes.json depois.json
# Mascara uuids, horas e números de documentos gerados nas simulações (as sequências não voltam atrás com o ROLLBACK).
# Mostra as partes do diagnóstico que mudaram (esperado na F2e) e conta as OUTRAS diferenças (têm de ser zero).
import json
import re
import sys

UUID = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
HORA = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}')
DOC = re.compile(r'^(CT|ED|EQ|FT|OC|AV|RL)-\d{4}-\d+$')


def mascara(x):
    if isinstance(x, dict):
        return {k: mascara(v) for k, v in x.items()}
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


def sem_aviso_diag(e):
    """«Lead em «fecho»: avançou com 1 condição por cumprir: Diagnóstico (…)» → «Lead em «fecho»» (só o aviso do diagnóstico)."""
    if isinstance(e, dict) and isinstance(e.get('texto'), str):
        m = re.match(r'^(.*?): avançou com 1 condição por cumprir: Diagnóstico \(.*\)$', e['texto'])
        if m:
            return dict(e, texto=m.group(1))
    return e


def sem_diag(x, chave=None):
    """Tira tudo o que é do diagnóstico (o que a F2e muda de propósito); o resto tem de ficar igual."""
    if isinstance(x, dict):
        return {k: sem_diag(v, k) for k, v in x.items() if k != 'diagnostico'}
    if isinstance(x, list):
        if chave in ('bloqueios', 'bloqueios_avancar', 'avisos'):
            x = [e for e in x if not (isinstance(e, dict) and e.get('codigo') == 'diagnostico')]
        elif chave == 'questionarios':
            x = [e for e in x if not (isinstance(e, dict) and e.get('chave') == 'diagnostico')]
        elif chave == 'variaveis':
            x = [e for e in x if not (isinstance(e, dict) and str(e.get('chave', '')).startswith('diag.'))]
        elif chave == 'historico':
            # «avançou com N condições por cumprir: …» muda com a condição do diagnóstico; e a ordem das entradas com a
            # mesma hora não é determinística (já não era antes da F2b)
            x = sorted([sem_aviso_diag(e) for e in x if not (isinstance(e, dict) and str(e.get('texto')).startswith('Diagnóstico'))],
                       key=lambda e: json.dumps(e, sort_keys=True, ensure_ascii=False))
        # «bloqueios» da captura é uma lista (etapas 0–10) de listas de condições: a chave desce às listas de dentro
        return [sem_diag(v, chave if isinstance(v, list) else None) for v in x]
    return x


def so_diag(x, chave=None, caminho=''):
    """As partes do diagnóstico, para mostrar o que mudou."""
    if isinstance(x, dict):
        for k, v in x.items():
            if k == 'diagnostico':
                yield caminho + '/' + k, v
            else:
                yield from so_diag(v, k, caminho + '/' + k)
    elif isinstance(x, list):
        if chave in ('bloqueios', 'bloqueios_avancar', 'avisos'):
            d = [e for e in x if isinstance(e, dict) and e.get('codigo') == 'diagnostico']
            if d:
                yield caminho + '{diag}', d
        for i, v in enumerate(x):
            if isinstance(v, list):
                yield from so_diag(v, chave, caminho + '[%d]' % i)
            elif chave not in ('bloqueios', 'bloqueios_avancar', 'avisos'):
                yield from so_diag(v, None, caminho + '[%d]' % i)


def main():
    a = mascara(json.load(open(sys.argv[1], encoding='utf-8')))
    b = mascara(json.load(open(sys.argv[2], encoding='utf-8')))
    da, db = dict(so_diag(a)), dict(so_diag(b))
    mud = [(k, da.get(k, '<falta>'), db.get(k, '<falta>')) for k in sorted(set(da) | set(db)) if da.get(k) != db.get(k)]
    print('partes do diagnóstico que mudaram (esperado): %d' % len(mud))
    for c, x, y in mud[:int(sys.argv[3]) if len(sys.argv) > 3 else 30]:
        print('  D %s\n      antes:  %s\n      depois: %s' % (c, json.dumps(x, ensure_ascii=False)[:260], json.dumps(y, ensure_ascii=False)[:260]))
    outras = list(diffs(sem_diag(a), sem_diag(b)))
    print('OUTRAS diferenças, fora do diagnóstico (têm de ser 0): %d' % len(outras))
    for c, x, y in outras[:60]:
        print('  X %s\n      antes:  %s\n      depois: %s' % (c, json.dumps(x, ensure_ascii=False)[:300], json.dumps(y, ensure_ascii=False)[:300]))
    sys.exit(1 if outras else 0)


if __name__ == '__main__':
    main()
