// Os links dos emails/SMS da Agenda (marcacao, confirmacao, lembrete, reagendamento, cancelamento, convite)
// saem sempre do dominio de producao (resolveAppBaseUrl), nunca do SITE_URL: este apontava para um preview
// protegido do Vercel e o cliente so via um pedido de acesso.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const FUNCTIONS = resolve(__dirname, '../..');
const ler = (rel: string): string => readFileSync(resolve(FUNCTIONS, rel), 'utf8').split('\r\n').join('\n');

const FICHEIROS = [
  'book-slot/index.ts',
  'cancel-booking/index.ts',
  'reschedule-booking/index.ts',
  'notify-schedule-change/index.ts',
  'send-schedule-invite/index.ts',
  'send-visit-confirmation/index.ts',
  '_shared/reminderRunner.ts',
];

describe.each(FICHEIROS)('%s: dominio dos links', (rel) => {
  const src = ler(rel);
  it('usa o resolveAppBaseUrl partilhado', () => {
    expect(src).toMatch(/appBaseUrl\.ts['"]/);
    expect(src).toContain('resolveAppBaseUrl()');
  });
  it('nao le SITE_URL nem tem dominios de reserva antigos', () => {
    expect(src).not.toContain('SITE_URL');
    expect(src).not.toContain('olyvia.lovable.app');
    expect(src).not.toContain('https://olyvia.app');
  });
});

describe('app: links para fora usam o dominio de producao', () => {
  const SRC = resolve(__dirname, '../../../../src');
  const app = (rel: string) => readFileSync(resolve(SRC, rel), 'utf8');
  it('proposal_link e «Copiar link do portal» nao usam o endereco do browser', () => {
    expect(app('utils/emailTemplateVariables.ts')).not.toMatch(/proposal_link[^\n]*window\.location\.origin/);
    expect(app('pages/Proposals.tsx')).not.toContain('${window.location.origin}/auth');
    expect(app('pages/ClientContracts.tsx')).not.toContain('${window.location.origin}/auth');
  });
});
