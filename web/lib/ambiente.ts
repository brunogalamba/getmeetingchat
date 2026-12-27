import { ErroConfig } from './erros.ts';

const NOMES = ['SENHA_PAINEL', 'SEGREDO_SESSAO', 'CHAVE_CAPTURA', 'CHAVE_GC'] as const;
type Nome = (typeof NOMES)[number];

/** Lê as variáveis. Falta de qualquer uma bloqueia tudo: nunca libera o acesso. */
export function ambiente(): Record<Nome, string> {
  const faltando = NOMES.filter((n) => !process.env[n]);
  if (faltando.length) {
    throw new ErroConfig(`Configuração incompleta no servidor. Falta: ${faltando.join(', ')}.`);
  }
  const v = Object.fromEntries(NOMES.map((n) => [n, process.env[n]!])) as Record<Nome, string>;
  const chaves = [v.SEGREDO_SESSAO, v.CHAVE_CAPTURA, v.CHAVE_GC];
  if (new Set([...chaves, v.SENHA_PAINEL]).size !== 4) {
    throw new ErroConfig('SENHA_PAINEL, SEGREDO_SESSAO, CHAVE_CAPTURA e CHAVE_GC precisam ser diferentes entre si.');
  }
  if (chaves.some((c) => c.length < 32)) {
    throw new ErroConfig('SEGREDO_SESSAO, CHAVE_CAPTURA e CHAVE_GC precisam ter pelo menos 32 caracteres.');
  }
  // Só em produção: no computador, a senha pode ser curta.
  if (process.env.NODE_ENV === 'production' && v.SENHA_PAINEL.length < 16) {
    throw new ErroConfig('SENHA_PAINEL precisa ter pelo menos 16 caracteres.');
  }
  return v;
}
