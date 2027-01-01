import { cookies } from 'next/headers';
import { armazenamento } from '../../../lib/armazenamento.ts';
import { ambiente } from '../../../lib/ambiente.ts';
import { COOKIE, criarSessao, DURACAO, iguais } from '../../../lib/auth.ts';
import { ErroHttp } from '../../../lib/erros.ts';
import { contarTentativa, zerarTentativas } from '../../../lib/fila.ts';
import { corpo, json, rota } from '../../../lib/rota.ts';
import { objeto } from '../../../lib/validar.ts';

/** Insistência depois do limite é recusada aqui, sem gastar comandos do Redis. */
const bloqueados = new Map<string, number>();

export const POST = rota('livre', async (req) => {
  const { senha } = objeto(await corpo(req));
  // Só na Vercel o cabeçalho vem da plataforma. Fora dela o visitante poderia forjá-lo: contador único.
  const ip = (process.env.VERCEL && req.headers.get('x-forwarded-for')?.split(',')[0].trim()) || 'local';
  const muitas = () => new ErroHttp(429, 'Muitas tentativas. Espere 15 minutos.');
  if ((bloqueados.get(ip) ?? 0) > Date.now()) throw muitas();
  const db = armazenamento();
  if (!(await contarTentativa(db, ip))) {
    if (bloqueados.size >= 10_000) bloqueados.clear();
    bloqueados.set(ip, Date.now() + 60_000);
    throw muitas();
  }
  if (typeof senha !== 'string' || !iguais(senha, ambiente().SENHA_PAINEL)) throw new ErroHttp(401, 'Senha incorreta.');
  await zerarTentativas(db, ip);
  (await cookies()).set(COOKIE, criarSessao(), {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', maxAge: DURACAO,
  });
  return json({ ok: true });
});

/** Sair: apaga o cookie deste navegador. Não mexe no que está no ar. */
export const DELETE = rota('livre', async () => {
  (await cookies()).delete(COOKIE);
  return json({ ok: true });
});
