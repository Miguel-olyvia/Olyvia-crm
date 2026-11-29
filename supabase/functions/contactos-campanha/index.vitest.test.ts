// contactos-campanha (base principal, handler): chave, filtro, páginas. Base simulada; nada toca na base.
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
const estado = vi.hoisted(() => ({ client: null as unknown, tabelas: {} as Record<string, Linha[]>, tabelasLidas: [] as string[] }));

const ORG = 'aaaaaaaa-0000-4000-8000-000000000001';
const OUTRA = 'bbbbbbbb-0000-4000-8000-000000000002';
const id = (n: number) => `eeeeeeee-0000-4000-8000-${String(n).padStart(12, '0')}`;

function clienteSimulado() {
  return {
    from(tabela: string) {
      estado.tabelasLidas.push(tabela);
      const fs: ((l: Linha) => boolean)[] = [];
      let de = 0, ate = Infinity, unico = false;
      const b: Record<string, unknown> = {
        select: () => b, order: () => b, update: () => b,
        eq: (c: string, v: unknown) => { fs.push((l) => l[c] === v); return b; },
        neq: (c: string, v: unknown) => { fs.push((l) => l[c] !== v); return b; },
        is: (c: string, v: unknown) => { fs.push((l) => (l[c] ?? null) === v); return b; },
        not: (c: string) => { fs.push((l) => l[c] != null); return b; },
        in: (c: string, vs: unknown[]) => { fs.push((l) => vs.includes(l[c])); return b; },
        range: (a: number, z: number) => { de = a; ate = z; return b; },
        maybeSingle: () => { unico = true; return b; },
        then: (r: (v: unknown) => unknown) => {
          const linhas = (estado.tabelas[tabela] ?? []).filter((l) => fs.every((f) => f(l))).slice(de, ate + 1);
          return Promise.resolve({ data: unico ? linhas[0] ?? null : linhas, error: null }).then(r);
        },
      };
      return b;
    },
  };
}

let handler: (req: Request) => Promise<Response>;

beforeEach(async () => {
  estado.client = clienteSimulado();
  estado.tabelasLidas = [];
  const q = (e: number, est: string, o: Linha = {}) => ({ entity_id: id(e), organization_id: ORG, deleted_at: null, estado: est, is_internal: false, created_at: '2026-09-02T10:00:00Z', request_date: null, ...o });
  estado.tabelas = {
    scoped_api_tokens: [
      { id: 't1', token_key: 'ler', organization_id: ORG, is_active: true, expires_at: null, scopes: ['contacts.read'], usage_count: 0 },
      { id: 't2', token_key: 'leads', organization_id: ORG, is_active: true, expires_at: null, scopes: ['leads.write'], usage_count: 0 },
    ],
    anew_organizations: [{ id: ORG, name: 'Mudelar' }],
    quotes: [q(1, 'enviado'), q(2, 'rejeitado'), q(3, 'enviado'), q(3, 'aceite'), q(4, 'perdido'), q(5, 'enviado', { organization_id: OUTRA }), q(6, 'enviado')],
    anew_clients: [{ entity_id: id(4), organization_id: ORG, deleted_at: null, created_at: '2026-08-01T00:00:00Z' }],
    anew_leads: [1, 2, 3, 7].map((n) => ({ id: `l${n}`, entity_id: id(n), organization_id: ORG, deleted_at: null, created_at: '2026-07-01T00:00:00Z' })),
    data_erasure_requests: [{ entity_id: id(6), organization_id: ORG, status: 'pending' }],
    scheduling_invites: [{ lead_id: 'l2', organization_id: ORG, unsubscribed_at: '2026-10-01T00:00:00Z' }],
    anew_entities: [1, 2, 3, 4, 6, 7].map((n) => ({ id: id(n), display_name: `Pessoa ${n}`, first_name: null, last_name: null, company_name: null })),
    anew_entity_emails: [1, 2, 3, 4, 6].map((n) => ({ entity_id: id(n), email: `p${n}@exemplo.pt`, is_primary: true })),
    anew_entity_phones: [],
  };
  (globalThis as Record<string, unknown>).Deno = { serve: (h: (req: Request) => Promise<Response>) => { handler = h; }, env: { get: () => 'x' } };
  vi.resetModules();
  await import('./index.ts');
});

const pedir = (q = '', chave: string | null = 'ler') =>
  handler(new Request(`http://localhost/contactos-campanha${q}`, { headers: chave ? { 'x-api-key': chave } : {} }));
const ids = (b: { contacts: Linha[] }) => b.contacts.map((c) => c.external_id);

describe('contactos-campanha (principal)', () => {
  it('chave: sem chave 401, só leads.write 403 sem ler dados', async () => {
    expect((await pedir('', null)).status).toBe(401);
    expect((await pedir('', 'leads')).status).toBe(403);
    expect(estado.tabelasLidas).not.toContain('quotes');
  });
  it('proposta_sem_avanco: enviado/recusado sem aceite, não cliente, não a apagar, só da organização', async () => {
    const b = await (await pedir('?filter=proposta_sem_avanco')).json();
    expect(b.organization).toEqual({ id: ORG, name: 'Mudelar' });
    expect(ids(b)).toEqual([id(1), id(2)]);
    expect(b.contacts[0]).toEqual({ external_id: id(1), name: 'Pessoa 1', email: 'p1@exemplo.pt', phone: null, company: null, project: null, month: 'setembro', consent: false });
    expect(b.contacts[1].unsubscribed).toBe(true);
  });
  it('sem filtro: leads e clientes com email (7 não tem email; 6 está a apagar)', async () => {
    const b = await (await pedir()).json();
    expect(ids(b)).toEqual([id(1), id(2), id(3), id(4)]);
    expect(b.next_cursor).toBeNull();
  });
  it('páginas', async () => {
    const a = await (await pedir('?limit=3')).json();
    expect(ids(a)).toEqual([id(1), id(2), id(3)]);
    expect(a.next_cursor).toBe(id(3));
    const z = await (await pedir(`?limit=3&after=${a.next_cursor}`)).json();
    expect(ids(z)).toEqual([id(4)]);
    expect(z.next_cursor).toBeNull();
  });
});
