import { armazenamento } from '../../../lib/armazenamento.ts';
import { painel } from '../../../lib/fila.ts';
import { json, rota } from '../../../lib/rota.ts';
import { idReuniao } from '../../../lib/validar.ts';

export const GET = rota('sessao', async (req) => {
  const q = new URL(req.url).searchParams;
  const reuniao = q.get('reuniao');
  return json(await painel(armazenamento(), {
    reuniao: reuniao ? idReuniao(reuniao) : null,
    versao: Number(q.get('versao') ?? -1),
    lista: q.get('lista') === '1',
  }));
});
