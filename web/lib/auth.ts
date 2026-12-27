import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { ambiente } from './ambiente.ts';

export const COOKIE = 'gmc_sessao';
export const DURACAO = 12 * 60 * 60;

const resumo = (t: string) => createHash('sha256').update(t).digest();

/** Compara em tempo constante, sem revelar nem o tamanho. */
export function iguais(a: string, b: string): boolean {
  return timingSafeEqual(resumo(a), resumo(b));
}

function assinar(expira: number): string {
  const { SEGREDO_SESSAO, SENHA_PAINEL } = ambiente();
  // A senha entra na assinatura: trocar a senha derruba as sessões abertas.
  return createHmac('sha256', SEGREDO_SESSAO)
    .update(`${expira}.${resumo(SENHA_PAINEL).toString('hex')}`)
    .digest('hex');
}

export function criarSessao(agora = Date.now()): string {
  const expira = agora + DURACAO * 1000;
  return `${expira}.${assinar(expira)}`;
}

export function sessaoValida(valor: string | undefined, agora = Date.now()): boolean {
  const { SEGREDO_SESSAO } = ambiente(); // falha cedo se faltar configuração
  if (!valor || !SEGREDO_SESSAO) return false;
  const [expira, assinatura] = valor.split('.');
  if (!/^\d+$/.test(expira) || !assinatura) return false;
  return iguais(assinatura, assinar(Number(expira))) && Number(expira) > agora;
}

const assinarAcesso = (numero: string, id: string) =>
  createHmac('sha256', ambiente().SEGREDO_SESSAO).update(`moderador.${numero}.${id}`).digest('base64url');

/** O segredo do link é recalculado, nunca gravado: quem ler o banco não consegue montar um link. */
export function chaveModerador(numero: string, id: string): string {
  return `${numero}.${id}.${assinarAcesso(numero, id)}`;
}

/** Confere só a assinatura. Se o link foi cancelado ou venceu, quem diz é o armazenamento. */
export function lerChaveModerador(chave: string): { numero: string; id: string } | null {
  const [numero, id, assinatura, sobra] = chave.split('.');
  if (!/^\d{9,12}$/.test(numero) || !id || !assinatura || sobra !== undefined) return null;
  return iguais(assinatura, assinarAcesso(numero, id)) ? { numero, id } : null;
}

export function bearer(cabecalho: string | null): string {
  return cabecalho?.startsWith('Bearer ') ? cabecalho.slice(7).trim() : '';
}
