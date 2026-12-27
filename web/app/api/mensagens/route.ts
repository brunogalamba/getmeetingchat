import { armazenamento } from '../../../lib/armazenamento.ts';
import { alterar, receber } from '../../../lib/fila.ts';
import { corpo, json, rota } from '../../../lib/rota.ts';
import { ErroHttp } from '../../../lib/erros.ts';
import { edicao, idMensagem, idReuniao, lote, objeto } from '../../../lib/validar.ts';

export const POST = rota('captura', async (req) => {
  const { validas, recusadas } = lote(await corpo(req));
  const novas = validas.length ? await receber(armazenamento(), validas) : 0;
  return json({ ok: true, novas, recusadas });
});

export const PATCH = rota('sessao', async (req) => {
  const o = objeto(await corpo(req));
  const reuniao = idReuniao(o.reuniao);
  const id = idMensagem(o.id);
  if (o.acao === 'editar') await alterar(armazenamento(), reuniao, id, { acao: 'editar', ...edicao(o) });
  else if (o.acao === 'guardar' || o.acao === 'descartar' || o.acao === 'recuperar') {
    await alterar(armazenamento(), reuniao, id, { acao: o.acao });
  } else throw new ErroHttp(400, 'Ação inválida.');
  return json({ ok: true });
});
