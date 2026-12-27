import { armazenamento } from '../../../lib/armazenamento.ts';
import { registrarSinal } from '../../../lib/fila.ts';
import { corpo, json, rota } from '../../../lib/rota.ts';
import { sinal } from '../../../lib/validar.ts';

export const POST = rota('captura', async (req) => {
  await registrarSinal(armazenamento(), sinal(await corpo(req)));
  return json({ ok: true });
});
