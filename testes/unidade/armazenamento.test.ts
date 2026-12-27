import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Memoria, RedisUpstash, type Armazenamento } from '../../web/lib/armazenamento.ts';
import * as f from '../../web/lib/fila.ts';

const arquivo = new URL('../../web/.env.redis-teste', import.meta.url);
const env = existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : '';
const valor = (n: string) => env.match(new RegExp(`^${n}=["']?([^"'\\s]+)`, 'm'))?.[1];
const url = valor('UPSTASH_REDIS_REST_URL');
const token = valor('UPSTASH_REDIS_REST_TOKEN');

const bancos: [string, (() => Armazenamento) | null][] = [
  ['memória', () => new Memoria()],
  ['Redis', url && token ? () => new RedisUpstash(url, token, `unidade-${Date.now()}-${Math.random()}:`) : null],
];

for (const [nome, criar] of bancos) {
  const pular = criar ? false : 'sem web/.env.redis-teste';

  test(`${nome}: as duas implementações respondem igual`, { skip: pular }, async () => {
    const db = criar!();
    assert.deepEqual(await db.mget('a', 'b'), [null, null]);
    await db.set('a', '123', 60);
    assert.deepEqual(await db.mget('a', 'b'), ['123', null]);
    assert.equal(await db.setNx('n', 'x', 60), true);
    assert.equal(await db.setNx('n', 'y', 60), false);
    assert.equal(await db.incr('v'), 1);
    assert.equal(await db.incr('v'), 2);
    assert.deepEqual(await db.hgetall('h'), {});
    assert.equal(await db.hget('h', 'c'), null);
    const especial = '{"t":"çãé 🎉 \\"aspas\\"\\n<b>"}';
    assert.equal(await db.hsetNx('h', [['c', especial], ['d', '42']]), 2);
    assert.equal(await db.hsetNx('h', [['c', 'outro'], ['e', '1']]), 1);
    assert.deepEqual(await db.hgetall('h'), { c: especial, d: '42', e: '1' });
    assert.equal(await db.hTrocar('h', 'c', 'errado', 'z'), false);
    assert.equal(await db.hTrocar('h', 'c', especial, 'z'), true);
    assert.equal(await db.hget('h', 'c'), 'z');
    await db.set('s', especial, 60);
    assert.equal(await db.delSe('s', 'outro'), false);
    assert.equal(await db.delSe('s', especial), true);
    assert.equal(await db.delSe('s', especial), false);
    await db.hdel('h', 'd', 'e');
    assert.equal(await db.hlen('h'), 1);
    await db.set('curta', '1', 1);
    await db.expirar(['h', 'v'], 1);
    await new Promise((ok) => setTimeout(ok, 1600));
    assert.deepEqual(await db.mget('curta', 'v'), [null, null]);
    assert.equal(await db.hlen('h'), 0);
    await db.del('a', 'n');
    assert.deepEqual(await db.mget('a', 'n'), [null, null]);
  });

  test(`${nome}: lotes e mudanças simultâneas não se perdem`, { skip: pular }, async () => {
    const db = criar!();
    const m = (chave: string) => ({ chave, numero: '123456789', nome: 'Ana', texto: chave, origem: 'chat' as const, destinoIncerto: false });
    await Promise.all(['a', 'b', 'c', 'd'].map((c) => f.receber(db, [m(c)])));
    const lista = await f.reunioes(db);
    assert.equal(lista.length, 1);
    const { id } = lista[0];
    assert.equal((await f.mensagens(db, id)).length, 4);
    await Promise.all([
      f.exibir(db, id, 'a', false),
      f.alterar(db, id, 'a', { acao: 'editar', nome: 'Bia', texto: 'editada' }),
    ]);
    const a = (await f.mensagens(db, id)).find((x) => x.id === 'a')!;
    assert.equal(a.nome, 'Bia');
    assert.equal(a.situacao, 'exibida');
    assert.ok(a.exibidaEm);
    await f.tirar(db);
    await f.apagar(db, id);
    assert.equal((await f.reunioes(db)).length, 0);
  });
}
