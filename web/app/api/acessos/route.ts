import { armazenamento } from '../../../lib/armazenamento.ts';
import { chaveModerador } from '../../../lib/auth.ts';
import { ErroHttp } from '../../../lib/erros.ts';
import { acessos, cancelarAcesso, criarAcesso } from '../../../lib/fila.ts';
import { corpo, json, rota } from '../../../lib/rota.ts';
import type { Acesso } from '../../../lib/tipos.ts';
import { acesso, objeto } from '../../../lib/validar.ts';

const comChave = (a: Acesso) => ({ ...a, chave: chaveModerador(a.numero, a.id) });

export const GET = rota('sessao', async () => json({ acessos: (await acessos(armazenamento())).map(comChave) }));

export const POST = rota('sessao', async (req) =>
  json(comChave(await criarAcesso(armazenamento(), acesso(objeto(await corpo(req)))))));

export const DELETE = rota('sessao', async (req) => {
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new ErroHttp(400, 'Link inválido.');
  await cancelarAcesso(armazenamento(), id);
  return json({ ok: true });
});
