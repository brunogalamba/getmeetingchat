import { MODELOS, problemas } from '../../web/lib/gc.ts';
import { config } from '../../web/lib/validar.ts';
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

const CORES = MODELOS.classico.cores;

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
  assert.equal(Object.keys(await db.hgetall('gc:reunioes')).length, 3);
});

test('saída automática é resolvida pelo servidor', async () => {
  const { db } = montar();
  await f.receber(db, [msg('a')], T0);
  const [{ id }] = await f.reunioes(db, T0);
  assert.equal((await f.estadoGc(db, T0)).visivel, false);
  await f.configurar(db, { modelo: 'classico', cores: CORES, segundos: 5 }, T0);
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
  const cfg = (cor: string, segundos: number, t: number) => f.configurar(db, { modelo: 'lateral', cores: { ...CORES, nomeFundo: cor }, segundos }, t);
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

test('moderador: só a reunião do link, até vencer ou ser cancelado', async () => {
  const { db, r } = montar();
  await f.receber(db, [msg('a'), msg('z', { numero: '987654321' })], T0);
  const minha = (await f.reunioes(db, T0)).find((x) => x.numero === '123456789')!.id;
  const outra = (await f.reunioes(db, T0)).find((x) => x.numero === '987654321')!.id;
  const link = await f.criarAcesso(db, { numero: '123456789', nome: 'Bia', horas: 24 }, T0);
  const cred = { numero: link.numero, id: link.id };
  const ver = (reuniao: string | null, versao = -1) => f.painelModerador(db, cred, { reuniao, versao }, r.agora);

  const p = await ver(null);
  assert.equal(p.reuniao, minha);
  assert.deepEqual(p.mensagens?.map((m) => m.id), ['a']);
  assert.equal((await ver(minha, p.versao)).mensagens, undefined);
  assert.equal((await ver(outra)).reuniao, minha); // pedir outra reunião não adianta
  await assert.rejects(f.exigirModerador(db, cred, outra), { status: 403 });

  // O que está no ar por outra reunião aparece sem conteúdo e não pode ser tirado por ele.
  await f.exibir(db, outra, 'z', false, T0);
  const q = await ver(minha);
  assert.deepEqual([q.estado.visivel, q.estado.deOutra, q.estado.texto, q.estado.nome], [true, true, '', '']);
  await assert.rejects(f.tirarModerador(db, cred, q.estado.exibicao!), { status: 403 });
  await f.exibir(db, minha, 'a', false, T0);
  await assert.rejects(f.tirarModerador(db, cred, 'antiga'), { status: 409 });
  await f.tirarModerador(db, cred, (await ver(minha)).estado.exibicao!);
  assert.equal((await f.estadoGc(db, T0)).visivel, false);

  // Número não serve com o id de outro link.
  await assert.rejects(f.exigirModerador(db, { numero: '987654321', id: link.id }), { status: 401 });

  const outro = await f.criarAcesso(db, { numero: '123456789', nome: '', horas: 168 }, T0);
  await f.cancelarAcesso(db, outro.id);
  await assert.rejects(f.exigirModerador(db, { numero: outro.numero, id: outro.id }), { status: 401 });
  r.agora += 24 * H;
  await assert.rejects(ver(null), { status: 401 });
  assert.equal((await f.acessos(db, r.agora)).length, 0);
});

test('chave do moderador: assinatura, adulteração e formato', async () => {
  Object.assign(process.env, { SENHA_PAINEL: 'p', SEGREDO_SESSAO: 's'.repeat(32), CHAVE_CAPTURA: 'c'.repeat(32), CHAVE_GC: 'g'.repeat(32) });
  const { chaveModerador, lerChaveModerador } = await import('../../web/lib/auth.ts');
  const c = chaveModerador('123456789', 'abc');
  assert.deepEqual(lerChaveModerador(c), { numero: '123456789', id: 'abc' });
  for (const ruim of ['', 'a.b.c', c.replace('123456789', '987654321'), c.replace('.abc.', '.abd.'), `${c}.x`, c.slice(0, -1)]) {
    assert.equal(lerChaveModerador(ruim), null, ruim);
  }
});

test('duas pessoas: descartada não vai ao ar e correções em campos diferentes convivem', async () => {
  const { db } = montar();
  await f.receber(db, [msg('a'), msg('b')], T0);
  await f.receber(db, [msg('z', { numero: '987654321' })], T0 + 1000);
  const id = (await f.reunioes(db, T0)).find((x) => x.numero === '123456789')!.id;
  await f.alterar(db, id, 'a', { acao: 'descartar' }, T0);
  await assert.rejects(f.exibir(db, id, 'a', true, T0), { status: 409 });
  assert.equal((await f.estadoGc(db, T0)).visivel, false);
  await Promise.all([
    f.alterar(db, id, 'b', { acao: 'editar', nome: 'Nome novo' }, T0 + 5000),
    f.alterar(db, id, 'b', { acao: 'editar', texto: 'texto novo' }, T0 + 5000),
  ]);
  const b = (await f.mensagens(db, id)).find((m) => m.id === 'b')!;
  assert.deepEqual([b.nome, b.texto], ['Nome novo', 'texto novo']);
  // Tratar a fila não conta como mensagem nova.
  assert.equal((await f.reunioes(db, T0 + 5000))[0].numero, '987654321');
});

test('GC: modelos legíveis e aparência validada e guardada', async () => {
  for (const [m, { cores }] of Object.entries(MODELOS)) assert.deepEqual(problemas(m as keyof typeof MODELOS, cores), [], m);
  assert.equal(problemas('classico', { ...CORES, textoTexto: '#222222' }).length, 1);
  assert.equal(problemas('classico', { ...CORES, nomeFundo: '#00ff00', nomeTexto: '#000000' }).length, 1);
  assert.equal(problemas('lateral', { ...MODELOS.lateral.cores, nomeTexto: '#ffffff' }).length, 1); // o nome fica sobre a caixa

  const boa = { modelo: 'etiqueta', cores: CORES, segundos: 0 };
  assert.deepEqual(config({ ...boa, extra: 1 }), boa);
  for (const ruim of [{ modelo: 'toString' }, { cores: { ...CORES, textoFundo: 'red' } }, { cores: null }, { cores: { nomeFundo: '#000000' } }, { segundos: -1 }]) {
    assert.throws(() => config({ ...boa, ...ruim }), { status: 400 });
  }

  const { db, r } = montar();
  assert.equal((await f.estadoGc(db, T0)).modelo, 'classico');
  await f.configurar(db, config(boa), T0);
  r.agora += 30 * 24 * H; // um mês depois, a identidade do evento continua lá
  const e = await f.estadoGc(db, r.agora);
  assert.deepEqual([e.modelo, e.cores, e.visivel], ['etiqueta', CORES, false]);
});

test('tamanho do TP: padrão 100, sobrevive ao salvar o GC e não mexe nele', async () => {
  const { db } = montar();
  await f.configurar(db, { modelo: 'lateral', cores: CORES, segundos: 7 }, T0);
  await f.dimensionarTp(db, 60);
  let e = await f.estadoGc(db, T0);
  assert.deepEqual([e.tpTamanho, e.modelo], [60, 'lateral']);
  await f.configurar(db, { modelo: 'faixa', cores: CORES, segundos: 7 }, T0);
  e = await f.estadoGc(db, T0);
  assert.deepEqual([e.tpTamanho, e.modelo], [60, 'faixa']);
});

test('salvar só o tempo ou só a aparência não desfaz o outro', async () => {
  const { db } = montar();
  await f.configurar(db, config({ segundos: 9 }), T0);
  await f.configurar(db, config({ modelo: 'faixa', cores: CORES }), T0);
  const e = await f.estadoGc(db, T0);
  assert.equal(e.modelo, 'faixa');
  await f.configurar(db, config({ segundos: 0 }), T0);
  assert.equal((await f.estadoGc(db, T0)).modelo, 'faixa');
  assert.throws(() => config({}));
});
