# TOConline no lugar da Eticadata (3 de dezembro de 2026)

Pedido do Rúben: «no passo dos pagamentos, ligar a fatura e as várias faturas e saber se já foi paga; se houver forma mais direta, emitir logo; também as notas de crédito».

## A escolha: emitir na Olyvia

O TOConline tem uma API (OAuth2) que emite e certifica faturas e notas de crédito. Por isso a ligação não é feita por referência. A Olyvia **emite o documento no TOConline** e guarda o número e o id (`erp_ref = toconline:<id>`).

O estado pago ou por pagar lê-se **no servidor**, pelo id. É a mesma verificação automática de 10 em 10 minutos que havia para a Eticadata: pg_cron → `erp-verificar-pagamentos` → `neg_erp_registar_leitura`. Só muda de onde vem a leitura.

| O quê | Como fica |
|---|---|
| Fatura de cada parcela (contrato e adendas) | Botão «Emitir a fatura no TOConline» no passo dos pagamentos. As linhas vão por taxa de IVA (6%, 23%, 0% autoliquidação) e o total bate ao cêntimo com o que a base espera. Se não bater, a emissão é recusada. |
| Nota de crédito | No mesmo passo: escolhe-se a fatura a corrigir, o valor sem IVA, a taxa e o motivo. A nota liga-se à fatura no TOConline e o PDF vai para o portal do cliente. |
| Saber se está paga | Automático, no servidor, a cada 10 minutos. Lê o valor em falta e os recibos do TOConline. |
| Teste sem valor fiscal | «Testar sem emitir»: cria um rascunho no TOConline, lê o total e apaga o rascunho. |
| Fatura já emitida à mão no TOConline | «Já emitiu no TOConline? Escrever o número». A verificação procura-a pelo número. |
| Emitir duas vezes | Não acontece. Cada pagamento tem uma chave única (`erp_documentos`). Um duplo clique ou uma falha de rede a meio devolve o mesmo documento. |

## Onde está

- Ramo `feat/toconline`, worktree `D:\Olyvia\wt-toconline`. Commits b4da4228, 0de15124 e e05c1213. **Sem push**, porque o Rúben pediu às 12h de 3 de dezembro para não publicar em `feature/rh-pessoas` por agora.
- Migração `20270134200000_erp_toconline.sql`: **aplicada e verificada na base de teste uetjgh** a 3 de dezembro. Na produção (tzbf) não foi aplicada.
- Edge Functions novas ou mudadas: `erp-toconline` (nova), `erp-fatura` e `erp-verificar-pagamentos`. **Por publicar.**
- Ecrã da ligação: Pessoas › Workflow › Pagamentos › TOConline.

## O que o Rúben faz (teste)

1. **Publicar as três funções na uetjgh.** A CLI deste PC está com outra conta (só vê o projeto «Quackdo»). Num terminal, na pasta `D:\Olyvia\wt-toconline`:
   - `npx supabase login` (escolher a conta que tem a Olyvia)
   - `npx supabase functions deploy erp-toconline --project-ref uetjghdkwbywbftedtth`
   - `npx supabase functions deploy erp-fatura --project-ref uetjghdkwbywbftedtth`
   - `npx supabase functions deploy erp-verificar-pagamentos --project-ref uetjghdkwbywbftedtth --no-verify-jwt`
2. **Criar o acesso à API no TOConline**, na empresa «OCC - Empresa de demonstração - TOConline» (a única da conta, servidor app92):
   - Empresa › Configurações › **Dados API**. O TOConline pede um código de 6 dígitos, enviado para o email da conta.
   - Preencher o nome do integrador («Olyvia») e o email. O TOConline manda um link válido por 72 horas com quatro valores: identificador (client_id), segredo, endereço OAuth e endereço da API.
3. **Ligar na Olyvia.** Abrir `http://127.0.0.1:8094` (o servidor local deste ramo, ligado à base de teste) e entrar. Depois Pessoas › Workflow › Pagamentos › TOConline: colar os quatro valores e carregar em «Ligar e testar». A Olyvia mostra as séries de faturas e notas de crédito da empresa.
4. **Testar sem emitir** num negócio de teste com contrato aceite e NIF de faturação válido (9 dígitos): passo dos pagamentos › «Testar sem emitir». Deve dizer que o total bate.
5. **Emitir a sério só com o OK do Rúben**, e só na empresa de demonstração. Todo o documento emitido pela API fica certificado e não se apaga.
6. Depois de emitir: passar um recibo a essa fatura no TOConline e ver a Olyvia pô-la como paga (até 10 minutos). Emitir uma nota de crédito parcial contra ela.

## Plano para tirar a Eticadata

### Fase 1. Teste (base uetjgh, empresa de demonstração)

Os passos de cima. Feito quando a fatura, a nota de crédito e o pago automático funcionarem no testarh.

### Fase 2. Empresas reais (quando o Rúben disser)

1. Cada empresa do grupo cria o seu Dados API no TOConline. Cada organização na Olyvia liga-se à sua, porque a ligação é por organização.
2. O contabilista confirma:
   - as séries de faturas e de notas de crédito (comunicadas à AT);
   - o motivo das linhas a 0%: M31 ou M35 (autoliquidação na construção);
   - se a fatura leva vencimento (hoje é o `vencimento_dias` do negócio).
3. Aplicar a migração `20270134200000` na produção (tzbf) e publicar as três funções na tzbf.
4. **Faturas antigas da Eticadata por pagar.** Quando uma organização passa ao TOConline, a verificação deixa de as encontrar. Ficam só marcadas como lidas, sem mudar de estado. Antes de ligar cada organização, listar as faturas por pagar com número da Eticadata e validar o pagamento delas à mão no passo dos pagamentos.

### Fase 3. Tirar a Eticadata do código (quando já não houver faturas dela por pagar)

1. Desligar a ponte no BMINVESTE-SRV (o túnel) e apagar os segredos `ERP_PONTE_URL`, `ERP_PONTE_TOKEN`, `ERP_PONTE_ORGS`, `ERP_PONTE_CF_ID` e `ERP_PONTE_CF_SECRET` das Edge Functions.
2. Tirar o caminho da ponte de `erp-fatura`, `erp-verificar-pagamentos` e `_shared/erpVerificar.ts`.
3. Mudar o nome de `src/emylia/erpEticadata.ts` (hoje já diz «TOConline» nos textos) para um nome neutro, por exemplo `erpLeitura.ts`.
4. Limpar os textos que ainda falam da Eticadata: `src/emylia/real/financeiroReal.ts`, `src/emylia/real/negocioBase.ts` e `src/emylia/controloGestao/*.json`.
5. Mudar o nome por omissão em `neg_erp_registar_leitura` de «Eticadata» para «ERP», numa migração nova.
6. Rever os testes SQL `supabase/tests/erp_valida_so_com_nif_e_valor.test.sql`.

## Fica por decidir ou fazer depois

- **ATCUD.** A API do TOConline não devolve o ATCUD no documento. A Olyvia guarda-o vazio. Pode calcular-se pelo prefixo ATCUD da série mais o número.
- **PDF da fatura no portal do cliente.** A nota de crédito já leva o PDF. A fatura podia levar também, pelo mesmo caminho (`pdf`).
- **Fatura-recibo (FR).** A função aceita-a, mas ainda não há botão.
