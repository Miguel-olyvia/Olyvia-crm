// contactos-notas: regras e handler com base simulada. Nada toca na base.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { camposDaNota, fichaDaPessoa, lerNotas, problemaDaChave, textoDaNota } from './notas.ts';

vi.mock('https://esm.sh/@supabase/supabase-js@2.80.0', () => ({ createClient: () => estado.client }));
vi.mock('../_shared/sentry.ts', () => ({ initSentry: () => undefined, captureError: async (e: unknown) => { estado.erro = e; } }));
vi.mock('../_shared/rateLimit.ts', () => ({
  getClientIp: () => '1.2.3.4',
  checkRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
  recordRateLimitAttempt: async () => undefined,
  rateLimitResponse: () => new Response(null, { status: 429 }),
}));

type Linha = Record<string, unknown>;
const estado = vi.hoisted(() => ({ client: null as unknown, tabelas: {} as Record<string, Linha[]>, erro: null as unknown, n: 0 }));

const GRUPO = 'cccccccc-0000-4000-8000-000000000003';
const ORG = 'aaaaaaaa-0000-4000-8000-000000000001';
const OUTRA = 'bbbbbbbb-0000-4000-8000-000000000002';
const ALHEIA = 'dddddddd-0000-4000-8000-000000000004';
const id = (n: number) => `eeeeeeee-0000-4000-8000-${String(n).padStart(12, '0')}`;
const AGORA = new Date('2026-12-03T12:00:00Z');

function clienteSimulado() {
  return {
    from(tabela: string) {
      const fs: ((l: Linha) => boolean)[] = [];
      let unico = false;
      let op: { tipo: 'ler' } | { tipo: 'inserir'; linha: Linha } | { tipo: 'atualizar'; campos: Linha } = { tipo: 'ler' };
      const b: Record<string, unknown> = {
        select: () => b, order: () => b,
        insert: (linha: Linha) => { op = { tipo: 'inserir', linha }; return b; },
        update: (campos: Linha) => { op = { tipo: 'atualizar', campos }; return b; },
        eq: (c: string, v: unknown) => { fs.push((l) => l[c] === v); return b; },
        neq: (c: string, v: unknown) => { fs.push((l) => l[c] !== v); return b; },
        is: (c: string, v: unknown) => { fs.push((l) => (l[c] ?? null) === v); return b; },
        in: (c: string, vs: unknown[]) => { fs.push((l) => vs.includes(l[c])); return b; },
        ilike: (c: string, v: string) => { fs.push((l) => String(l[c]).toLowerCase() === v.replace(/\\(.)/g, '$1').toLowerCase()); return b; },
        maybeSingle: () => { unico = true; return b; },
        then: (r: (v: unknown) => unknown) => {
          const t = (estado.tabelas[tabela] ??= []);
          if (op.tipo === 'inserir') {
            const nova = { id: `nota-${++estado.n}`, ...op.linha };
            t.push(nova);
            return Promise.resolve({ data: unico ? { id: nova.id } : [nova], error: null }).then(r);
          }
          const linhas = t.filter((l) => fs.every((f) => f(l)));
          if (op.tipo === 'atualizar') { for (const l of linhas) Object.assign(l, (op as { campos: Linha }).campos); return Promise.resolve({ data: null, error: null }).then(r); }
          return Promise.resolve({ data: unico ? linhas[0] ?? null : linhas, error: null }).then(r);
        },
      };
      return b;
    },
  };
}

let handler: (req: Request) => Promise<Response>;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AGORA);
  estado.client = clienteSimulado();
  estado.erro = null;
  estado.n = 0;
  const reg = (e: number, org: string, o: Linha = {}) => ({ entity_id: id(e), organization_id: org, root_organization_id: GRUPO, deleted_at: null, created_at: '2026-09-01T00:00:00Z', ...o });
  estado.tabelas = {
    scoped_api_tokens: [
      { id: 't1', token_key: 'notas', organization_id: ORG, is_active: true, expires_at: null, scopes: ['contacts.notes'], usage_count: 0 },
      { id: 't2', token_key: 'grupo', organization_id: GRUPO, is_active: true, expires_at: null, scopes: ['contacts.notes_group'], usage_count: 0 },
      { id: 't3', token_key: 'ler', organization_id: ORG, is_active: true, expires_at: null, scopes: ['contacts.read', 'contacts.read_group'], usage_count: 0 },
    ],
    anew_hierarchy: [{ id: 1, parent_org_id: GRUPO, child_org_id: ORG }, { id: 2, parent_org_id: GRUPO, child_org_id: OUTRA }],
    anew_leads: [reg(1, ORG), reg(2, OUTRA), reg(3, ALHEIA), reg(4, ORG, { deleted_at: '2026-10-01T00:00:00Z' }), reg(5, ORG), reg(6, ORG)],
    anew_clients: [reg(5, ORG, { created_at: '2026-11-01T00:00:00Z' })],
    anew_entity_emails: [{ entity_id: id(1), email: 'Ana@Exemplo.pt' }],
    data_erasure_requests: [{ entity_id: id(6), status: 'pending' }],
    entity_interactions: [],
  };
  vi.resetModules();
  const servidos: ((r: Request) => Promise<Response>)[] = [];
  (globalThis as unknown as { Deno: unknown }).Deno = {
    env: { get: (k: string) => ({ SUPABASE_URL: 'http://x', SUPABASE_SERVICE_ROLE_KEY: 'k' } as Record<string, string>)[k] },
    serve: (h: (r: Request) => Promise<Response>) => { servidos.push(h); },
  };
  await import('./index.ts');
  handler = servidos[0];
});

const post = (corpo: unknown, chave = 'notas') => handler(new Request('http://x/contactos-notas', {
  method: 'POST', headers: { 'X-API-Key': chave, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
}));
const notas = () => estado.tabelas.entity_interactions;

describe('regras', () => {
  it('a chave tem de ter o âmbito das notas', () => {
    const base = { id: 'x', organization_id: ORG, is_active: true, expires_at: null };
    expect(problemaDaChave({ ...base, scopes: ['contacts.read'] }, AGORA)?.status).toBe(403);
    expect(problemaDaChave({ ...base, scopes: ['contacts.notes'] }, AGORA)).toBeNull();
    expect(problemaDaChave({ ...base, scopes: ['contacts.notes_group'] }, AGORA)).toBeNull();
    expect(problemaDaChave({ ...base, is_active: false, scopes: ['contacts.notes'] }, AGORA)?.status).toBe(401);
  });

  it('lê uma nota, uma lista ou { notes }', () => {
    const n = { id: 'call-1', external_id: id(1), outcome: 'adiou' };
    for (const corpo of [n, [n], { notes: [n] }]) {
      const r = lerNotas(corpo, AGORA);
      expect('notas' in r && r.notas[0].pedida?.tipo).toBe('call');
    }
    expect(lerNotas([], AGORA)).toEqual({ error: 'Não veio nenhuma nota.' });
    expect('error' in lerNotas('texto', AGORA)).toBe(true);
  });

  it('recusa notas incompletas, com uma razão clara', () => {
    const erro = (n: unknown) => { const r = lerNotas([n], AGORA); return 'notas' in r ? r.notas[0].erro : r.error; };
    expect(erro({ external_id: id(1), notes: 'x' })).toMatch(/id da nota/);
    expect(erro({ id: 'a', notes: 'x' })).toMatch(/external_id ou email/);
    expect(erro({ id: 'a', external_id: '123', notes: 'x' })).toMatch(/não é um id/);
    expect(erro({ id: 'a', external_id: id(1) })).toMatch(/sem texto|não tem texto/);
    expect(erro({ id: 'a', external_id: id(1), outcome: 'talvez' })).toMatch(/desconhecido/);
    expect(erro({ id: 'a', external_id: id(1), notes: 'x', at: 'ontem' })).toMatch(/data/);
    expect(erro({ id: 'a', external_id: id(1), notes: 'x', type: 'visita' })).toMatch(/type/);
  });

  it('a data no futuro passa a ser agora; sem resultado é nota, com resultado é chamada', () => {
    const r = lerNotas([{ id: 'a', email: ' ANA@exemplo.pt ', notes: 'x', at: '2027-01-01T00:00:00Z' }], AGORA);
    expect('notas' in r && r.notas[0].pedida).toMatchObject({ email: 'ana@exemplo.pt', tipo: 'note', data: AGORA.toISOString() });
  });

  it('o texto junta resultado, nota e autor; o resultado vira result e sentiment', () => {
    const r = lerNotas([{ id: 'call-9', external_id: id(1), outcome: 'sem_resposta', notes: '  ligar  depois das 18h ', author: 'Catarina' }], AGORA);
    const p = 'notas' in r ? r.notas[0].pedida! : null;
    expect(textoDaNota(p!)).toBe('Não atendeu. ligar depois das 18h (Registado por Catarina na plataforma de emails.)');
    expect(camposDaNota(p!)).toMatchObject({ interaction_type: 'call', result: 'no_answer', sentiment: null, subject: 'Plataforma de emails · call-9' });
    const m = lerNotas([{ id: 'c', external_id: id(1), outcome: 'marcou' }], AGORA);
    expect(camposDaNota('notas' in m ? m.notas[0].pedida! : p!)).toMatchObject({ result: 'answered', sentiment: 'positive' });
  });

  it('cliente antes de lead, e só nas empresas da chave', () => {
    const r = (o: Partial<Parameters<typeof fichaDaPessoa>[0][0]>) => ({ entity_id: id(1), organization_id: ORG, root_organization_id: GRUPO, created_at: '2026-01-01', cliente: false, ...o });
    expect(fichaDaPessoa([r({ created_at: '2026-12-01' }), r({ cliente: true })], [ORG])?.cliente).toBe(true);
    expect(fichaDaPessoa([r({ organization_id: ALHEIA })], [ORG])).toBeNull();
  });
});

describe('handler', () => {
  it('só aceita POST com chave de notas', async () => {
    expect((await handler(new Request('http://x', { method: 'GET' }))).status).toBe(405);
    expect((await handler(new Request('http://x', { method: 'POST', body: '{}' }))).status).toBe(401);
    expect((await post({ id: 'a', external_id: id(1), notes: 'x' }, 'ler')).status).toBe(403);
    expect((await handler(new Request('http://x', { method: 'POST', headers: { 'X-API-Key': 'notas' }, body: 'não é json' }))).status).toBe(400);
    expect(notas()).toHaveLength(0);
  });

  it('grava a chamada na lead, com a organização da lead, e reenviar atualiza em vez de duplicar', async () => {
    const r = await post({ id: 'call-1', external_id: id(1), outcome: 'adiou', notes: 'Ligar em janeiro', author: 'Catarina', at: '2026-12-02T15:00:00Z' });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, results: [{ id: 'call-1', status: 'criada', external_id: id(1), record: 'lead' }] });
    expect(notas()).toHaveLength(1);
    expect(notas()[0]).toMatchObject({
      entity_id: id(1), organization_id: ORG, root_organization_id: GRUPO, created_by: null,
      interaction_type: 'call', result: 'answered', sentiment: 'neutral', interaction_at: '2026-12-02T15:00:00.000Z',
      notes: 'Adiou, voltar a ligar. Ligar em janeiro (Registado por Catarina na plataforma de emails.)',
    });

    const r2 = await post({ id: 'call-1', external_id: id(1), outcome: 'marcou', notes: 'Visita marcada', author: 'Catarina' });
    expect((await r2.json()).results[0].status).toBe('atualizada');
    expect(notas()).toHaveLength(1);
    expect(notas()[0]).toMatchObject({ result: 'answered', sentiment: 'positive', notes: expect.stringMatching(/^Marcou visita/) });
  });

  it('encontra a pessoa pelo email, sem olhar a maiúsculas', async () => {
    const r = await post({ id: 'n-1', email: 'ana@exemplo.PT', notes: 'Pediu orçamento de cozinha' });
    expect((await r.json()).results[0]).toMatchObject({ status: 'criada', external_id: id(1) });
    expect(notas()[0]).toMatchObject({ interaction_type: 'note', result: null });
  });

  it('não escreve fora das empresas da chave, em leads apagadas nem em quem pediu para apagar os dados', async () => {
    const r = await post([
      { id: 'a', external_id: id(2), notes: 'outra empresa' },
      { id: 'b', external_id: id(3), notes: 'empresa alheia' },
      { id: 'c', external_id: id(4), notes: 'lead apagada' },
      { id: 'd', external_id: id(6), notes: 'pediu para apagar' },
      { id: 'e', email: 'ninguem@exemplo.pt', notes: 'sem ficha' },
    ]);
    expect(r.status).toBe(422);
    const b = await r.json();
    expect(b.ok).toBe(false);
    expect(b.results.map((x: { status: string }) => x.status)).toEqual(['erro', 'erro', 'erro', 'erro', 'erro']);
    expect(b.results[3].error).toMatch(/apagar/);
    expect(notas()).toHaveLength(0);
  });

  it('a chave de grupo alcança as empresas abaixo, e a nota vai para a ficha de cliente', async () => {
    const r = await post([{ id: 'a', external_id: id(2), notes: 'BMGest' }, { id: 'b', external_id: id(5), outcome: 'nao_interessa' }, { id: 'c', external_id: id(3), notes: 'alheia' }], 'grupo');
    const b = await r.json();
    expect(r.status).toBe(200);
    expect(b.results.map((x: { status: string; record?: string }) => `${x.status}:${x.record ?? '-'}`)).toEqual(['criada:lead', 'criada:client', 'erro:-']);
    expect(notas().map((n) => n.organization_id)).toEqual([OUTRA, ORG]);
  });

  it('uma nota com erro não impede as outras', async () => {
    const b = await (await post([{ id: 'a', notes: 'sem pessoa' }, { id: 'b', external_id: id(1), notes: 'boa' }])).json();
    expect(b.results.map((x: { status: string }) => x.status)).toEqual(['erro', 'criada']);
    expect(notas()).toHaveLength(1);
  });
});
