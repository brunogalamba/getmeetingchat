import { armazenamento } from '../../../lib/armazenamento.ts';
import { ErroHttp } from '../../../lib/erros.ts';
import { alterar, exibir, exigirModerador, painelModerador, tirarModerador } from '../../../lib/fila.ts';
import { corpo, json, rotaModerador } from '../../../lib/rota.ts';
import { edicao, idMensagem, idReuniao, objeto, visto } from '../../../lib/validar.ts';

export const GET = rotaModerador(async (req, acesso) => {
  const q = new URL(req.url).searchParams;
  const reuniao = q.get('reuniao');
  return json(await painelModerador(armazenamento(), acesso, {
    reuniao: reuniao ? idReuniao(reuniao) : null, versao: Number(q.get('versao') ?? -1),
  }));
});

export const POST = rotaModerador(async (req, acesso) => {
  const o = objeto(await corpo(req));
  const db = armazenamento();
  if (o.acao === 'tirar') {
    await exigirModerador(db, acesso);
    await tirarModerador(db, acesso, String(o.exibicao ?? ''));
    return json({ ok: true });
  }
  const reuniao = idReuniao(o.reuniao);
  const id = idMensagem(o.id);
  await exigirModerador(db, acesso, reuniao);
  if (o.acao === 'exibir') {
    return json({ ok: true, exibicao: await exibir(db, reuniao, id, o.confirmado === true, Date.now(), visto(o)) });
  }
  if (o.acao === 'editar') await alterar(db, reuniao, id, { acao: 'editar', ...edicao(o) });
  else if (o.acao === 'guardar' || o.acao === 'descartar' || o.acao === 'recuperar') await alterar(db, reuniao, id, { acao: o.acao });
  else throw new ErroHttp(400, 'Ação inválida.');
  return json({ ok: true });
});
