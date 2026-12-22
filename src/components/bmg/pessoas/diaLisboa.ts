// BMG-Services (CRM → Pessoas): o dia em Europe/Lisbon, num módulo puro (sem React, sem Supabase), para as contas e os testes não
// precisarem do cliente nem do .env. escritaPessoas.ts reexporta-o (as importações antigas continuam a funcionar).

/** O dia (AAAA-MM-DD) de um instante em Europe/Lisbon — como o servidor compara a data do próximo passo. */
export const diaLisboa = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
