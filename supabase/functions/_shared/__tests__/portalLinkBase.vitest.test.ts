// As Edge Functions (Deno) nao correm no vitest: este teste le o codigo-fonte e falha se o link que leva o
// cliente ao portal voltar a vir do SITE_URL ou do login_url enviado pelo browser (endereco de quem envia).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const FUNCTIONS = resolve(__dirname, '../..');
const ler = (nome: string): string => readFileSync(resolve(FUNCTIONS, nome, 'index.ts'), 'utf8').split('\r\n').join('\n');

describe('create-client-portal-access: link do email', () => {
  const src = ler('create-client-portal-access');
  it('usa o resolveAppBaseUrl partilhado', () => {
    expect(src).toContain('../_shared/appBaseUrl.ts');
    expect(src).toMatch(/resolveAppBaseUrl\(\)\}\/auth/);
  });
  it('nao le SITE_URL', () => {
    expect(src).not.toContain('SITE_URL');
  });
  it('nao usa o login_url do pedido para o link', () => {
    expect(src).not.toContain('body.login_url');
    expect(src).not.toMatch(/const \{[^}]*\blogin_url\b[^}]*\} = parsedBody\.data/);
  });
  it('mantem login_url opcional no schema (browsers com a versao antiga)', () => {
    expect(src).toMatch(/login_url: z\.string\(\)\.optional\(\)/);
  });
});

describe('send-proposal-email: link da proposta', () => {
  const src = ler('send-proposal-email');
  it('usa o resolveAppBaseUrl partilhado', () => {
    expect(src).toContain('../_shared/appBaseUrl.ts');
    expect(src).toMatch(/baseUrl = resolveAppBaseUrl\(\)/);
  });
  it('nao le SITE_URL nem tem o dominio lovable de reserva', () => {
    expect(src).not.toContain('SITE_URL');
    expect(src).not.toContain('olyvia.lovable.app');
  });
});
