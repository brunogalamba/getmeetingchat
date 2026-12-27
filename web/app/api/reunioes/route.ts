import { armazenamento } from '../../../lib/armazenamento.ts';
import { apagar, renomear } from '../../../lib/fila.ts';
import { corpo, json, rota } from '../../../lib/rota.ts';
import { idReuniao, objeto, titulo } from '../../../lib/validar.ts';

export const PATCH = rota('sessao', async (req) => {
  const o = objeto(await corpo(req));
  await renomear(armazenamento(), idReuniao(o.reuniao), titulo(o.titulo));
  return json({ ok: true });
});

export const DELETE = rota('sessao', async (req) => {
  await apagar(armazenamento(), idReuniao(new URL(req.url).searchParams.get('reuniao')));
  return json({ ok: true });
});
