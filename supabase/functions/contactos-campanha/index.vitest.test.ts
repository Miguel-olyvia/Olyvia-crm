// contactos-campanha (handler): chave, âmbito, filtros e páginas, com a base simulada (nada toca na base).
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('https://esm.sh/@supabase/supabase-js@2.80.0', () => ({ createClient: () => estado.client }));
vi.mock('../_shared/sentry.ts', () => ({ initSentry: () => undefined, captureError: async () => undefined }));
vi.mock('../_shared/rateLimit.ts', () => ({
  getClientIp: () => '1.2.3.4',
  checkRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
  recordRateLimitAttempt: async () => undefined,
  rateLimitResponse: () => new Response(null, { status: 429 }),
}));

type Linha = Record<string, unknown>;
const estado = vi.hoisted(() => ({
  client: null as unknown,
  tabelas: {} as Record<string, Linha[]>,
  pedidos: [] as { tabela: string; filtros: string[] }[],
  updates: [] as { tabela: string; valores: Linha }[],
}));

const ORG = 'aaaaaaaa-0000-4000-8000-000000000001';
const OUTRA = 'bbbbbbbb-0000-4000-8000-000000000002';
const id = (n: number) => `eeeeeeee-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Um query builder que aplica eq, is, not is null, in, neq, gt, order(id) e limit sobre as linhas da tabela. */
function clienteSimulado() {
  return {
    from(tabela: string) {
      const filtros: ((l: Linha) => boolean)[] = [];
      const txt: string[] = [];
      let lim = Infinity;
      let ordenar = false;
      let unico = false;
      const reg = { tabela, filtros: txt };
      estado.pedidos.push(reg);
      const b: Record<string, unknown> = {
        select: () => b,
        eq: (c: string, v: unknown) => { txt.push(`eq:${c}`); filtros.push((l) => l[c] === v); return b; },
        neq: (c: string, v: unknown) => { filtros.push((l) => l[c] !== v); return b; },
        is: (c: string, v: unknown) => { txt.push(`is:${c}`); filtros.push((l) => (l[c] ?? null) === v); return b; },
        not: (c: string, _op: string, _v: unknown) => { txt.push(`not:${c}`); filtros.push((l) => l[c] != null); return b; },
        in: (c: string, vs: unknown[]) => { filtros.push((l) => vs.includes(l[c])); return b; },
        gt: (c: string, v: string) => { filtros.push((l) => String(l[c]) > v); return b; },
        order: () => { ordenar = true; return b; },
        limit: (n: number) => { lim = n; return b; },
        maybeSingle: () => { unico = true; return b; },
        update: (valores: Linha) => { estado.updates.push({ tabela, valores }); return b; },
        then: (r: (v: unknown) => unknown) => {
          let linhas = (estado.tabelas[tabela] ?? []).filter((l) => filtros.every((f) => f(l)));
          if (ordenar) linhas = [...linhas].sort((a, c) => String(a.id).localeCompare(String(c.id)));
          linhas = linhas.slice(0, lim);
          return Promise.resolve({ data: unico ? linhas[0] ?? null : linhas, error: null }).then(r);
        },
      };
      return b;
    },
  };
}

const pessoa = (n: number, o: Linha = {}): Linha => ({
  id: id(n), organization_id: ORG, deleted_at: null, display_name: `Pessoa ${n}`, first_name: null, last_name: null,
  email: `p${n}@exemplo.pt`, phone: null, extra: { notes: 'interno' }, gdpr_consented_at: '2026-11-01T00:00:00Z', ...o,
});

let handler: (req: Request) => Promise<Response>;

beforeEach(async () => {
  estado.client = clienteSimulado();
  estado.pedidos = [];
  estado.updates = [];
  estado.tabelas = {
    scoped_api_tokens: [
      { id: 'tok-ler', token_key: 'chave-ler', organization_id: ORG, is_active: true, expires_at: null, scopes: ['contacts.read'], usage_count: 4 },
      { id: 'tok-leads', token_key: 'chave-leads', organization_id: ORG, is_active: true, expires_at: null, scopes: ['leads.write'], usage_count: 0 },
    ],
    anew_entities: [
      pessoa(1),
      pessoa(2, { gdpr_consented_at: null }),
      pessoa(3, { deleted_at: '2026-11-02T00:00:00Z' }),
      pessoa(4, { organization_id: OUTRA }),
      pessoa(5, { email: null }),
      pessoa(6),
      pessoa(7),
    ],
    anew_organizations: [{ id: ORG, name: 'Mudelar' }, { id: OUTRA, name: 'Outra' }],
    anew_entity_emails: [{ entity_id: id(5), email: 'reserva@exemplo.pt', is_primary: true }],
    anew_entity_phones: [{ entity_id: id(1), phone_number: '912345678', country_code: '+351', is_primary: true }],
    data_erasure_requests: [{ entity_id: id(6), status: 'pending' }, { entity_id: id(7), status: 'rejected' }],
    negocios: [
      { entity_id: id(1), organization_id: ORG, deleted_at: null, fase: 3, estado: 'aberto', fase_perda: null, anulado_em: null, linha: 'coz', servico_pedido: 'Cozinha', pedido_em: '2026-09-02T10:00:00Z', created_at: null },
      { entity_id: id(7), organization_id: ORG, deleted_at: null, fase: 5, estado: 'ganho', fase_perda: null, anulado_em: null, linha: 'wc', servico_pedido: 'Casa de banho', pedido_em: '2026-10-02T10:00:00Z', created_at: null },
    ],
  };
  (globalThis as Record<string, unknown>).Deno = {
    serve: (h: (req: Request) => Promise<Response>) => { handler = h; },
    env: { get: () => 'valor-de-teste' },
  };
  vi.resetModules();
  await import('./index.ts');
});

const pedir = (q = '', chave: string | null = 'chave-ler', metodo = 'GET') =>
  handler(new Request(`http://localhost/contactos-campanha${q}`, { method: metodo, headers: chave ? { 'x-api-key': chave } : {} }));

describe('contactos-campanha: acesso', () => {
  it('sem chave: 401', async () => {
    expect((await pedir('', null)).status).toBe(401);
  });
  it('chave que não existe: 401', async () => {
    expect((await pedir('', 'nao-existe')).status).toBe(401);
  });
  it('chave só de leads.write: 403, sem ler pessoas', async () => {
    expect((await pedir('', 'chave-leads')).status).toBe(403);
    expect(estado.pedidos.some((p) => p.tabela === 'anew_entities')).toBe(false);
  });
  it('só GET', async () => {
    expect((await pedir('', 'chave-ler', 'POST')).status).toBe(405);
  });
  it('parâmetro mau: 400', async () => {
    expect((await pedir('?limit=-1')).status).toBe(400);
  });
});

describe('contactos-campanha: a lista', () => {
  it('só a organização da chave, não apagadas, com consentimento e email, sem pedido de apagamento', async () => {
    const r = await pedir();
    expect(r.status).toBe(200);
    const b = await r.json();
    expect(b.contacts.map((c: Linha) => c.external_id)).toEqual([id(1), id(5), id(7)]);
    expect(b.next_cursor).toBeNull();
    expect(b.organization).toEqual({ id: ORG, name: 'Mudelar' });
    expect(b.contacts[0]).toEqual({
      external_id: id(1), name: 'Pessoa 1', email: 'p1@exemplo.pt', phone: '+351 912345678', company: null,
      project: 'cozinha', month: 'setembro', consent: true, consent_at: '2026-11-01T00:00:00Z',
    });
    expect(b.contacts[1].email).toBe('reserva@exemplo.pt');
    expect(JSON.stringify(b)).not.toContain('interno');
    const ent = estado.pedidos.find((p) => p.tabela === 'anew_entities')!;
    expect(ent.filtros).toEqual(expect.arrayContaining(['eq:organization_id', 'is:deleted_at', 'not:gdpr_consented_at']));
  });
  it('conta o uso da chave', async () => {
    await pedir();
    expect(estado.updates).toEqual([{ tabela: 'scoped_api_tokens', valores: expect.objectContaining({ usage_count: 5 }) }]);
  });
  it('filter=proposta_sem_avanco: só quem tem proposta sem avanço', async () => {
    const b = await (await pedir('?filter=proposta_sem_avanco')).json();
    expect(b.contacts.map((c: Linha) => c.external_id)).toEqual([id(1)]);
  });
  it('por páginas: limit e next_cursor', async () => {
    const p1 = await (await pedir('?limit=2')).json();
    expect(p1.contacts.map((c: Linha) => c.external_id)).toEqual([id(1), id(5)]);
    expect(p1.next_cursor).toBe(id(5));
    const p2 = await (await pedir(`?limit=2&after=${p1.next_cursor}`)).json();
    expect(p2.contacts.map((c: Linha) => c.external_id)).toEqual([id(7)]);
    expect(p2.next_cursor).toBeNull();
  });
});
