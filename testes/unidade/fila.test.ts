import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Memoria } from '../../web/lib/armazenamento.ts';
import * as f from '../../web/lib/fila.ts';
import { lote } from '../../web/lib/validar.ts';
import type { MensagemRecebida } from '../../web/lib/tipos.ts';

const H = 3600_000;
const T0 = Date.parse('2026-12-26T23:30:00-03:00');
const msg = (chave: string, extra: Partial<MensagemRecebida> = {}): MensagemRecebida => ({
  chave, numero: '123456789', nome: 'Ana', texto: `texto ${chave}`, origem: 'chat', destinoIncerto: false, ...extra,
});
function montar() {
  const r = { agora: T0 };
  return { r, db: new Memoria(() => r.agora) };
}

test('lotes simultâneos criam uma sessão só, com id no fuso de São Paulo', async () => {
  const { db } = montar();
  await Promise.all(['a', 'b', 'c'].map((c) => f.receber(db, [msg(c)], T0)));
  const lista = await f.reunioes(db, T0);
  assert.deepEqual(lista.map((x) => x.id), ['123456789-20261226-2330']);
  assert.equal((await f.mensagens(db, lista[0].id)).length, 3);
});

test('evento que passa da meia-noite continua na mesma sessão; no dia seguinte abre outra', async () => {
  const { db, r } = montar();
  await f.receber(db, [msg('a')], r.agora);
  r.agora += 2 * H;
  await f.receber(db, [msg('b')], r.agora);
  assert.equal((await f.reunioes(db, r.agora)).length, 1);
  r.agora += 7 * H;
  await f.receber(db, [msg('c')], r.agora);
  assert.equal((await f.reunioes(db, r.agora)).length, 2);
});

test('sinal da reunião aberta mantém a sessão mesmo com chat parado', async () => {
  const { db, r } = montar();
  await f.receber(db, [msg('a')], r.agora);
  for (let i = 0; i < 4; i++) {
    r.agora += 3 * H;
    await f.registrarSinal(db, { estado: 'capturando', numero: '123456789', pendentes: 0 }, r.agora);
  }
  await f.receber(db, [msg('b')], r.agora);
  assert.equal((await f.reunioes(db, r.agora)).length, 1);
});

test('reenvio não duplica nem reabre mensagem tratada', async () => {
  const { db } = montar();
  await f.receber(db, [msg('a')], T0);
  const [{ id }] = await f.reunioes(db, T0);
  await f.alterar(db, id, 'a', { acao: 'descartar' }, T0);
  assert.equal(await f.receber(db, [msg('a')], T0), 0);
  const lista = await f.mensagens(db, id);
  assert.equal(lista.length, 1);
  assert.equal(lista[0].situacao, 'descartada');
});

test('limite de 1000 remove primeiro exibidas e descartadas', async () => {
  const { db } = montar();
  for (let i = 0; i < 20; i++) await f.receber(db, Array.from({ length: 50 }, (_, j) => msg(`${i}-${j}`)), T0 + i * 100);
  const [{ id }] = await f.reunioes(db, T0);
  await f.alterar(db, id, '19-0', { acao: 'descartar' }, T0);
  await f.receber(db, [msg('nova')], T0 + 9999);
  const ids = (await f.mensagens(db, id)).map((m) => m.id);
  assert.equal(ids.length, 1000);
  assert.ok(!ids.includes('19-0') && ids.includes('0-0') && ids.includes('nova'));
});

test('sessões vencidas somem da lista e do hash', async () => {
  const { db, r } = montar();
  await f.receber(db, [msg('a')], r.agora);
  r.agora += 20 * H;
  await f.receber(db, [msg('b', { numero: '987654321' })], r.agora);
  r.agora += 5 * H;
  assert.deepEqual((await f.reunioes(db, r.agora)).map((x) => x.numero), ['987654321']);
  assert.equal(Object.keys(await db.hgetall('gc:reunioes')).length, 2);
});

test('saída automática é resolvida pelo servidor', async () => {
  const { db } = montar();
  await f.receber(db, [msg('a')], T0);
  const [{ id }] = await f.reunioes(db, T0);
  assert.equal((await f.estadoGc(db, T0)).visivel, false);
  await f.configurar(db, { cor: '#112233', segundos: 5 }, T0);
  await f.exibir(db, id, 'a', false, T0);
  const e = await f.estadoGc(db, T0 + 2000);
  assert.equal(e.visivel, true);
  assert.equal(e.restanteMs, 3000);
  assert.equal((await f.estadoGc(db, T0 + 5000)).visivel, false);
});

test('trocar o tempo vale para o que está no ar e nunca traz de volta o que já saiu', async () => {
  const { db } = montar();
  await f.receber(db, [msg('a')], T0);
  const [{ id }] = await f.reunioes(db, T0);
  await f.exibir(db, id, 'a', false, T0);
  const cfg = (cor: string, segundos: number, t: number) => f.configurar(db, { cor, segundos }, t);
  await cfg('#112233', 5, T0 + 60_000);
  assert.equal((await f.estadoGc(db, T0 + 60_000)).restanteMs, 5000);
  await cfg('#445566', 5, T0 + 62_000); // só a cor: a contagem não recomeça
  assert.equal((await f.estadoGc(db, T0 + 62_000)).restanteMs, 3000);
  assert.equal((await f.estadoGc(db, T0 + 65_000)).visivel, false);
  await cfg('#445566', 0, T0 + 70_000);
  assert.equal((await f.estadoGc(db, T0 + 70_000)).visivel, false);
});

test('destino incerto exige confirmação', async () => {
  const { db } = montar();
  await f.receber(db, [msg('a', { destinoIncerto: true })], T0);
  const [{ id }] = await f.reunioes(db, T0);
  await assert.rejects(f.exibir(db, id, 'a', false, T0), { status: 409 });
  assert.equal((await f.estadoGc(db, T0)).visivel, false);
  await f.exibir(db, id, 'a', true, T0);
  assert.equal((await f.estadoGc(db, T0)).visivel, true);
});

test('painel só manda a fila quando a versão muda; sem número vira sem-numero', async () => {
  const { db } = montar();
  await f.receber(db, [msg('a', { numero: null })], T0);
  const [{ id }] = await f.reunioes(db, T0);
  assert.match(id, /^sem-numero-/);
  const p = await f.painel(db, { reuniao: id, versao: -1, lista: true }, T0);
  assert.equal(p.mensagens?.length, 1);
  const q = await f.painel(db, { reuniao: id, versao: p.versao, lista: false }, T0);
  assert.equal(q.mensagens, undefined);
  assert.equal(q.reunioes, undefined);
});

test('apagar remove tudo; mensagem nova abre sessão limpa', async () => {
  const { db } = montar();
  await f.receber(db, [msg('a')], T0);
  const [{ id }] = await f.reunioes(db, T0);
  await f.apagar(db, id);
  assert.equal((await f.reunioes(db, T0)).length, 0);
  await f.receber(db, [msg('b')], T0);
  const [n] = await f.reunioes(db, T0);
  assert.deepEqual((await f.mensagens(db, n.id)).map((m) => m.id), ['b']);
});

test('lote recusa item inválido sem derrubar os outros', () => {
  const r = lote({ mensagens: [msg('a'), msg('b', { nome: 'x'.repeat(101) }), { lixo: 1 }, null] });
  assert.equal(r.validas.length, 1);
  assert.equal(r.recusadas, 3);
  assert.throws(() => lote({ mensagens: Array(51).fill(msg('a')) }), { status: 400 });
});

test('reenvio de lote gravado que não avisou o painel volta a avisar', async () => {
  const { db } = montar();
  const incr = db.incr.bind(db);
  db.incr = async () => { throw new Error('queda'); };
  await assert.rejects(f.receber(db, [msg('a')], T0));
  db.incr = incr;
  assert.equal(await f.receber(db, [msg('a')], T0), 0);
  const [{ id }] = await f.reunioes(db, T0);
  const p = await f.painel(db, { reuniao: id, versao: 0, lista: false }, T0);
  assert.equal(p.mensagens?.length, 1);
});

test('lotes seguidos mantêm a ordem', async () => {
  const { db } = montar();
  await f.receber(db, Array.from({ length: 50 }, (_, i) => msg(`a${i}`)), T0);
  await f.receber(db, [msg('b')], T0 + 10);
  const [{ id }] = await f.reunioes(db, T0);
  assert.equal((await f.mensagens(db, id)).at(-1)?.id, 'b');
});
