import { armazenamento } from '../../../lib/armazenamento.ts';
import { exportar } from '../../../lib/fila.ts';
import { rota } from '../../../lib/rota.ts';
import { idReuniao } from '../../../lib/validar.ts';

export const GET = rota('sessao', async (req) => {
  const id = idReuniao(new URL(req.url).searchParams.get('reuniao'));
  const dados = await exportar(armazenamento(), id);
  return new Response(JSON.stringify(dados, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="reuniao-${id}.json"`,
      'Cache-Control': 'no-store',
    },
  });
});
