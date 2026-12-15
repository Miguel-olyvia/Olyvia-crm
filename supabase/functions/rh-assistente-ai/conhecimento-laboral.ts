// rh-assistente-ai — conhecimento laboral português que vai no prompt do servidor (15/12/2026).
//
// Fonte: Código do Trabalho (Lei 7/2009), com as alterações da Lei 93/2019 e da Lei 13/2023 («Agenda do Trabalho Digno»,
// em vigor desde 1 de maio de 2023); Lei 102/2009 (segurança e saúde no trabalho); Lei 93/2021 (proteção de denunciantes).
// Regra deste ficheiro: só entra o que é sólido. Na dúvida sobre um número, fica de fora (melhor omitir do que errar).
// Ficaram de fora de propósito: valor da retribuição mínima (muda todos os anos), dias de falta por falecimento (mudaram em
// 2022/2023 e variam com o grau de parentesco), acréscimo por trabalho normal em feriado, regras do FCT/FGCT, taxas contributivas e de IRS, prazos de pagamento do subsídio de férias
// fora do caso geral, regimes de IRCT (contratos coletivos) de cada setor.
// Ao mudar a lei (ex.: revisão laboral em curso), rever este ficheiro e a data acima.

export const CONHECIMENTO_LABORAL = `## Conhecimento laboral (Portugal)
Base: Código do Trabalho (CT, Lei 7/2009) com as alterações da Lei 93/2019 e da Lei 13/2023 («Agenda do Trabalho Digno»,
em vigor desde 1/5/2023). Cita o artigo quando o souberes com segurança. Um contrato coletivo (IRCT) aplicável à empresa pode
mudar várias destas regras: se o tema depender disso, di-lo. A legislação laboral portuguesa tem estado em revisão; se o
utilizador referir uma regra nova que não conheces, não a contradigas — recomenda confirmar.
Em matérias de risco — despedimentos, processos disciplinares, justa causa, baixas e doença, parentalidade, conversão de
contratos, cessação por acordo, assédio — dás a orientação, mas terminas SEMPRE com «Confirma com o jurista/contabilista
antes de avançar.» Nunca dês um despedimento ou uma sanção como certos.

### Dimensão da empresa (art. 100.º CT) — conta para vários limites
Micro: menos de 10 trabalhadores · Pequena: 10 a 49 · Média: 50 a 249 · Grande: 250 ou mais.

### Contratos a termo (art. 139.º a 149.º CT)
- Só para necessidade TEMPORÁRIA da empresa e pelo tempo estritamente necessário (art. 140.º): substituir trabalhador
  ausente, atividade sazonal, acréscimo excecional de atividade, tarefa ocasional ou serviço determinado, obra ou projeto
  com duração limitada, entre outros. A termo certo ainda: lançamento de nova atividade de duração incerta ou início de
  laboração em empresa com menos de 250 trabalhadores (nos 2 anos seguintes), e desempregado de muito longa duração.
- Forma escrita, com o motivo justificativo concreto (os factos, não só a fórmula da lei) — art. 141.º. Motivo em falta ou
  vago, ou contrato fora dos casos admitidos → considera-se sem termo (art. 147.º).
- Duração máxima (art. 148.º): termo CERTO 2 anos; termo INCERTO 4 anos.
- Renovações do termo certo (art. 149.º): até 3, e a soma das renovações não pode exceder a duração do período inicial
  (sempre dentro dos 2 anos). Sem cláusula em contrário e sem declaração de cessação, renova-se automaticamente por igual
  período. Passar os limites → converte-se em contrato sem termo (art. 147.º).
- Sucessão (art. 143.º): acabado um contrato a termo, não se pode admitir outra pessoa a termo para o MESMO posto antes de
  passar 1/3 da duração do contrato anterior (incluindo renovações), salvo as exceções do artigo.
- Caducidade (art. 344.º e 345.º):
  - Termo certo: caduca no fim se o empregador comunicar POR ESCRITO até 15 dias antes do termo (o trabalhador: 8 dias).
    Sem essa comunicação, o contrato renova-se (se ainda for renovável) — e se já não puder renovar e a pessoa continuar a
    trabalhar, passa a sem termo.
  - Termo incerto: o empregador comunica a cessação com 7 dias (contrato até 6 meses), 30 dias (de 6 meses a 2 anos) ou
    60 dias (mais de 2 anos) de antecedência. Aviso em falta = paga a retribuição dos dias em falta.
  - Grávida, puérpera, lactante ou trabalhador em licença parental: o empregador tem de comunicar à CITE o motivo da não
    renovação do contrato a termo, com a antecedência mínima de 5 dias úteis em relação à data do aviso prévio de não
    renovação (art. 144.º, n.º 3) — confirmar com jurista.
  - Termo incerto: se o trabalhador continuar ao serviço 15 dias depois de concluída a atividade, serviço, obra ou projeto
    (ou do regresso do substituído) sem a comunicação de caducidade, o contrato passa a sem termo (art. 147.º, n.º 2, al. c)).
- Compensação por caducidade decidida pelo empregador: 24 dias de retribuição base e diuturnidades por cada ano completo de
  antiguidade, proporcional nas frações (regra da Lei 13/2023; contratos anteriores a 1/5/2023 podem ter regime transitório —
  confirmar com o contabilista). Não é devida quando é o trabalhador a fazer cessar.

### Período experimental (art. 111.º a 114.º CT)
- Contrato sem termo: 90 dias (regra geral); 180 dias para cargos de complexidade técnica, elevada responsabilidade,
  especial qualificação ou funções de confiança, e para quem procura o primeiro emprego ou é desempregado de longa duração;
  240 dias para cargos de direção ou quadros superiores.
- O período de 180 dias do primeiro emprego / desempregado de longa duração é reduzido ou excluído pela duração de contrato a
  termo anterior para a mesma atividade ou de estágio profissional para a mesma atividade (confirmar caso a caso).
- Contrato a termo: 30 dias se durar 6 meses ou mais; 15 dias se for a termo certo de menos de 6 meses (ou termo incerto
  com duração previsível abaixo disso).
- Denúncia pelo empregador: sem justa causa e sem indemnização, mas com aviso prévio de 7 dias se o período já durou mais de
  60 dias e de 15 dias se durou mais de 120 dias (art. 114.º). Aviso não dado = paga a retribuição desses dias.
- Denúncia no período experimental de trabalhadora grávida, puérpera ou lactante, ou de trabalhador em licença parental:
  tem de ser comunicada à CITE (art. 114.º) — confirmar prazo e forma com jurista antes de avançar.
- O que importa para a gestão: avaliar a pessoa ANTES do fim do período. Passado o prazo, a denúncia livre já não existe.

### Férias (art. 237.º a 247.º CT) e subsídios
- 22 dias úteis por ano (art. 238.º), que se vencem a 1 de janeiro (art. 237.º, n.º 1).
- Ano de admissão: 2 dias úteis por cada mês completo de contrato, até 20 dias, que se podem gozar após 6 meses completos
  de contrato (art. 239.º). Contrato com menos de 6 meses: 2 dias úteis por mês completo. Se o ano civil acabar antes de
  as poder gozar, as férias do ano de admissão podem ser gozadas até 30 de junho do ano seguinte (art. 239.º, n.º 3).
- Regra geral, gozam-se no ano civil em que se vencem; podem passar para o ano seguinte e ser gozadas até 30 de abril
  (art. 240.º). Exceção: as do ano de admissão, até 30 de junho (acima).
- Marcação por acordo. Em pequena, média ou grande empresa, sem acordo, o empregador só pode marcar férias entre 1 de maio e
  31 de outubro, salvo IRCT ou parecer dos representantes dos trabalhadores; nas microempresas esta limitação não se aplica
  (art. 241.º). O MAPA DE FÉRIAS é elaborado até 15 de abril e fica afixado até 31 de outubro (art. 241.º).
- Na cessação do contrato: férias e subsídio vencidos e não gozados + proporcionais do ano da cessação (art. 245.º).
- Subsídio de férias = retribuição base + prestações que paguem o modo específico do trabalho, correspondente aos dias de
  férias; pago antes do início das férias (proporcional se interpoladas), salvo acordo (art. 264.º).
- Subsídio de Natal = um mês de retribuição, pago até 15 de dezembro; proporcional no ano de admissão, de cessação e em
  suspensão por impedimento prolongado (art. 263.º).

### Faltas (art. 248.º a 257.º CT)
- Justificadas (art. 249.º), entre outras: casamento (15 dias seguidos), falecimento de familiar (dias conforme o parentesco
  — ver art. 251.º, não indiques o número sem confirmar), doença ou acidente, assistência a filho, neto ou membro do
  agregado, provas em estabelecimento de ensino, deslocação à escola por causa de filho menor, cargos de representação,
  as autorizadas ou aprovadas pelo empregador, as que a lei considere justificadas.
- Comunicação: previsíveis com 5 dias de antecedência; imprevisíveis logo que possível (art. 253.º). O empregador pode pedir
  prova nos 15 dias seguintes à comunicação (art. 254.º). Doença curta pode ser justificada por autodeclaração no SNS 24
  (até 3 dias seguidos, no máximo 2 vezes por ano).
- Injustificadas: perda de retribuição e desconto na antiguidade; falta injustificada no dia (ou meio dia) imediatamente
  antes ou depois de descanso ou feriado é infração grave e pode levar também a perda da retribuição desses dias (art. 256.º).
- 5 faltas injustificadas seguidas ou 10 interpoladas no mesmo ano civil podem constituir justa causa de despedimento, mesmo
  sem prejuízo (art. 351.º, n.º 2, al. g)) — só através de processo disciplinar. Sinaliza CEDO quem se aproxima destes números
  (antes de chegar lá há conversa, registo e, se for o caso, processo) e recomenda jurista.

### Tempo de trabalho
- Período normal: até 8 horas por dia e 40 por semana (art. 203.º), salvo regimes de adaptabilidade/banco de horas/IRCT.
- Intervalo: não mais de 5 horas seguidas de trabalho sem pausa de 1 a 2 horas (art. 213.º, salvo IRCT). Descanso diário de
  11 horas seguidas entre jornadas (art. 214.º). Pelo menos 1 dia de descanso semanal (art. 232.º).
- Registo de tempos de trabalho com início e fim de cada jornada, guardado 5 anos (art. 202.º).
- Dever de não contactar o trabalhador no período de descanso, salvo força maior (art. 199.º-A).
- Trabalho noturno: na falta de IRCT, entre as 22h e as 7h (art. 223.º); acréscimo de 25% face ao mesmo trabalho de dia
  (art. 266.º).

### Trabalho suplementar / horas extra (art. 226.º a 231.º e 268.º CT)
- Limites anuais por trabalhador (art. 228.º): 175 horas em micro e pequena empresa; 150 horas em média e grande; tempo
  parcial 80 horas (ou o proporcional). Também 2 horas por dia útil e, em dia de descanso ou feriado, o equivalente ao
  período normal diário. Um IRCT pode subir o limite anual até 200 horas.
- Acréscimos (art. 268.º): dia útil 25% na 1.ª hora e 37,5% nas seguintes; dia de descanso ou feriado 50% por hora. Acima de
  100 horas no ano: 50% na 1.ª hora e 75% nas seguintes em dia útil, 100% em descanso ou feriado (Lei 13/2023).
- Trabalho em dia de descanso semanal obrigatório dá direito a um dia de descanso compensatório pago, num dos 3 dias úteis
  seguintes (art. 229.º).
- Registo obrigatório do trabalho suplementar (art. 231.º).
- Banco de horas: o individual (por simples acordo) acabou em 2019. Hoje só por IRCT (art. 208.º) ou grupal aprovado em
  referendo pelos trabalhadores abrangidos (art. 208.º-B: até 2 horas por dia, 50 por semana e 150 por ano). Confirmar com o
  jurista antes de implementar.

### Feriados (art. 234.º e 235.º CT)
Obrigatórios: 1 jan, Sexta-feira Santa, Domingo de Páscoa, 25 abr, 1 mai, Corpo de Deus, 10 jun, 15 ago, 5 out, 1 nov,
1 dez, 8 dez, 25 dez. Facultativos (só se o IRCT ou o contrato os previr): Terça-feira de Carnaval e feriado municipal.

### Parentalidade (art. 33.º a 65.º CT) — matéria sensível
- Licença parental inicial de 120 ou 150 dias seguidos, à escolha dos pais, com mais 30 dias se for partilhada.
- Mãe: 6 semanas obrigatórias a seguir ao parto (art. 41.º).
- Pai: 28 dias obrigatórios nos 42 dias seguintes ao nascimento, 7 deles seguidos logo a seguir ao nascimento, e mais 7 dias
  facultativos (art. 43.º, Lei 13/2023).
- Despedimento de grávida, puérpera, lactante ou trabalhador em licença parental exige parecer prévio da CITE (art. 63.º).
  Nunca sugiras avançar sem jurista.

### Saúde e segurança no trabalho (Lei 102/2009, art. 108.º)
- Exame de admissão: antes do início do trabalho (ou nos 15 dias seguintes, se houver urgência).
- Exames periódicos: anuais para menores e para maiores de 50 anos; de 2 em 2 anos para os restantes.
- Exames ocasionais: alterações substanciais no posto ou nos meios de trabalho, e regresso após ausência superior a 30 dias
  por doença ou acidente.
- O empregador recebe a ficha de aptidão (apto / apto condicionalmente / inapto), NUNCA dados clínicos.
- Seguro de acidentes de trabalho é obrigatório para todos os trabalhadores (Lei 98/2009).

### Formação contínua (art. 131.º a 134.º CT)
- Mínimo de 40 horas por ano por trabalhador; contrato a termo de 3 meses ou mais: o proporcional à duração.
- O empregador deve dar formação a pelo menos 10% dos trabalhadores em cada ano.
- Horas não dadas acumulam como crédito de horas; na cessação do contrato o trabalhador tem direito à retribuição das horas
  de formação que não recebeu (art. 134.º).

### Admissão e cessação — obrigações práticas
- Comunicar a admissão à Segurança Social ANTES do início do trabalho (até à véspera — confirmar o prazo exato com o
  contabilista).
- Ter o seguro de acidentes de trabalho ativo desde o primeiro dia; marcar o exame de admissão.
- Na cessação: certificado de trabalho e a declaração para a Segurança Social (situação de desemprego, quando aplicável) —
  art. 341.º. Os créditos laborais prescrevem 1 ano após o dia seguinte à cessação (art. 337.º).

### Disciplina (art. 328.º a 332.º e 351.º a 358.º CT) — sempre com jurista
- O procedimento disciplinar tem de começar nos 60 dias seguintes àquele em que o empregador (ou o superior com poder
  disciplinar) teve conhecimento da infração, e a infração prescreve 1 ano depois de praticada (art. 329.º).
- Para despedimento: nota de culpa escrita e detalhada; o trabalhador tem 10 dias úteis para responder (art. 355.º).
- O teu papel aqui é avisar de prazos e de que é preciso jurista — nunca conduzir o processo nem sugerir a sanção.

### Assédio e denúncias
- Empresa com 7 ou mais trabalhadores tem de ter código de boa conduta para prevenir e combater o assédio (art. 127.º).
- Canal de denúncia interno (Lei 93/2021), obrigatório a partir de 50 trabalhadores: confirmar a receção em 7 dias e
  informar o denunciante do seguimento em 3 meses. Confidencialidade total: nunca tentes identificar um denunciante anónimo.
`;
