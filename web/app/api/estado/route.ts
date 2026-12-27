import { armazenamento } from '../../../lib/armazenamento.ts';
import { ErroHttp } from '../../../lib/erros.ts';
import { configurar, exibir, tirar } from '../../../lib/fila.ts';
import { corpo, json, rota } from '../../../lib/rota.ts';
import { config, idMensagem, idReuniao, objeto, visto } from '../../../lib/validar.ts';

export const POST = rota('sessao', async (req) => {
  const o = objeto(await corpo(req));
  const db = armazenamento();
  if (o.acao === 'exibir') {
    return json({ ok: true, exibicao: await exibir(db, idReuniao(o.reuniao), idMensagem(o.id), o.confirmado === true, Date.now(), visto(o)) });
  }
  if (o.acao === 'tirar') await tirar(db);
  else if (o.acao === 'configurar') await configurar(db, config(o));
  else throw new ErroHttp(400, 'Ação inválida.');
  return json({ ok: true });
});
