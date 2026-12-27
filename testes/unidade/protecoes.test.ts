import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { ambiente } from '../../web/lib/ambiente.ts';
import { armazenamento, Memoria } from '../../web/lib/armazenamento.ts';
import { criarSessao, DURACAO, sessaoValida } from '../../web/lib/auth.ts';
import * as f from '../../web/lib/fila.ts';
import { sinal, visto } from '../../web/lib/validar.ts';

const T0 = Date.parse('2026-12-26T20:00:00-03:00');
const CHAVES = {
  SENHA_PAINEL: 'p'.repeat(20), SEGREDO_SESSAO: 's'.repeat(32), CHAVE_CAPTURA: 'c'.repeat(32), CHAVE_GC: 'g'.repeat(32),
};
const original = { ...process.env };
const env = (extra: Record<string, string | undefined> = {}) => {
  process.env = { ...original, ...CHAVES };
  for (const [k, v] of Object.entries(extra)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
};
afterEach(() => { process.env = { ...original }; });

const msg = (chave: string, numero = '123456789') =>
  ({ chave, numero, nome: 'Ana', texto: `texto ${chave}`, origem: 'chat' as const, destinoIncerto: false });
async function comMensagem() {
  const db = new Memoria(() => T0);
  await f.receber(db, [msg('a')], T0);
  return { db, id: (await f.reunioes(db, T0))[0].id };
}

test('configuração incompleta, repetida ou fraca bloqueia tudo', () => {
  env();
  assert.equal(ambiente().CHAVE_GC, CHAVES.CHAVE_GC);
  for (const nome of Object.keys(CHAVES)) {
    env({ [nome]: undefined });
    assert.throws(() => ambiente(), /Falta/, nome);
  }
  env({ CHAVE_GC: CHAVES.CHAVE_CAPTURA });
  assert.throws(() => ambiente(), /diferentes/);
  env({ CHAVE_GC: 'curta' });
  assert.throws(() => ambiente(), /32/);
  env({ SENHA_PAINEL: 'curta' });
  assert.equal(ambiente().SENHA_PAINEL, 'curta');
  env({ SENHA_PAINEL: 'curta', NODE_ENV: 'production' });
  assert.throws(() => ambiente(), /16/);
});

test('produção não aceita fila em memória nem Redis pela metade', () => {
  const semRedis = Object.fromEntries(
    ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN'].map((n) => [n, undefined]),
  );
  env({ ...semRedis, NODE_ENV: 'production' });
  assert.throws(() => armazenamento(), /obrigatório/);
  env({ ...semRedis, UPSTASH_REDIS_REST_URL: 'https://exemplo.com' });
  assert.throws(() => armazenamento(), /metade/);
});

test('sessão: vence, não aceita prazo adulterado e cai ao trocar a senha', () => {
  env();
  const s = criarSessao(T0);
  assert.equal(sessaoValida(s, T0), true);
  assert.equal(sessaoValida(s, T0 + DURACAO * 1000), false);
  assert.equal(sessaoValida(s.replace(/^\d+/, String(T0 + 9e9)), T0), false);
  env({ SENHA_PAINEL: 'q'.repeat(20) });
  assert.equal(sessaoValida(s, T0), false);
});

test('senha: dez tentativas por endereço, e o bloqueio sempre termina', async () => {
  const r = { agora: T0 };
  const db = new Memoria(() => r.agora);
  for (let i = 0; i < 10; i++) assert.equal(await f.contarTentativa(db, 'x'), true);
  assert.equal(await f.contarTentativa(db, 'x'), false);
  assert.equal(await f.contarTentativa(db, 'y'), true);
  r.agora += 16 * 60_000;
  // A chave vence entre a criação e a contagem.
  const incr = db.incr.bind(db);
  db.incr = async (c) => { await db.del(c); return incr(c); };
  assert.equal(await f.contarTentativa(db, 'x'), true);
  db.incr = incr;
  for (let i = 0; i < 12; i++) await f.contarTentativa(db, 'x');
  r.agora += 16 * 60_000;
  assert.equal(await f.contarTentativa(db, 'x'), true);
});

test('só vai ao ar o texto que a pessoa leu', async () => {
  const { db, id } = await comMensagem();
  const lido = { nome: 'Ana', texto: 'texto a' };
  await f.alterar(db, id, 'a', { acao: 'editar', texto: 'corrigido por outra pessoa' }, T0);
  await assert.rejects(f.exibir(db, id, 'a', false, T0, lido), { status: 409 });
  assert.equal((await f.estadoGc(db, T0)).visivel, false);
  assert.equal((await f.mensagens(db, id))[0].situacao, 'nova');
  await f.exibir(db, id, 'a', false, T0, { ...lido, texto: 'corrigido por outra pessoa' });
  assert.equal((await f.estadoGc(db, T0)).texto, 'corrigido por outra pessoa');
  assert.throws(() => visto({ id: 'a' }), { status: 400 });
});

test('descarte no meio de uma exibição ganha', async () => {
  const { db, id } = await comMensagem();
  const trocar = db.hTrocar.bind(db);
  db.hTrocar = async (...a) => {
    db.hTrocar = trocar;
    await f.alterar(db, id, 'a', { acao: 'descartar' }, T0);
    return trocar(...a);
  };
  await assert.rejects(f.exibir(db, id, 'a', false, T0), { status: 409 });
  assert.equal((await f.estadoGc(db, T0)).visivel, false);
  assert.equal((await f.mensagens(db, id))[0].situacao, 'descartada');
});

test('descarte ou exclusão logo antes de gravar o que está no ar também ganha', async () => {
  for (const mudar of [
    (db: Memoria, id: string) => f.alterar(db, id, 'a', { acao: 'descartar' }, T0),
    (db: Memoria, id: string) => f.apagar(db, id),
  ]) {
    const { db, id } = await comMensagem();
    const set = db.set.bind(db);
    db.set = async (...a) => {
      db.set = set;
      await mudar(db, id);
      return set(...a);
    };
    await assert.rejects(f.exibir(db, id, 'a', false, T0), { status: 409 });
    assert.equal((await f.estadoGc(db, T0)).visivel, false);
  }
});

test('se a gravação do que está no ar falhar, a mensagem não fica como exibida', async () => {
  const { db, id } = await comMensagem();
  const set = db.set.bind(db);
  db.set = async () => { throw new Error('queda'); };
  await assert.rejects(f.exibir(db, id, 'a', false, T0), /queda/);
  db.set = set;
  const [m] = await f.mensagens(db, id);
  assert.deepEqual([m.situacao, m.exibidaEm], ['nova', null]);
});

test('apagar a reunião tira do ar a mensagem dela, e só a dela', async () => {
  const { db, id } = await comMensagem();
  await f.receber(db, [msg('z', '987654321')], T0);
  const outra = (await f.reunioes(db, T0)).find((r) => r.numero === '987654321')!.id;
  await f.exibir(db, id, 'a', false, T0);
  await f.apagar(db, outra);
  assert.equal((await f.estadoGc(db, T0)).visivel, true);
  await f.apagar(db, id);
  assert.deepEqual(await db.mget('gc:estado'), [null]);
});

test('duas reuniões capturadas: cada moderador vê o sinal da sua, e só da sua', async () => {
  const { db } = await comMensagem();
  await f.registrarSinal(db, sinal({ estado: 'capturando', numero: '987654321', outras: ['123456789'], pendentes: 0 }), T0);
  const ver = async (numero: string) => {
    const a = await f.criarAcesso(db, { numero, nome: '', horas: 24 }, T0);
    return (await f.painelModerador(db, { numero, id: a.id }, { reuniao: null, versao: -1 }, T0)).sinal;
  };
  assert.equal((await ver('123456789'))?.estado, 'capturando');
  assert.equal((await ver('123456789'))?.numero, '123456789');
  assert.equal(await ver('555555555'), null);
  assert.equal((await ver('987654321'))?.outras, undefined); // número alheio não vai para o moderador
  for (const outras of ['123456789', [null], ['1'], Array(11).fill('123456789')]) {
    assert.throws(() => sinal({ estado: 'capturando', numero: null, pendentes: 0, outras }), { status: 400 });
  }
});

test('trava de commit: barra segredos e dados de reunião, deixa passar o resto', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'gmc-trava-'));
  const git = (...a: string[]) => execFileSync('git', a, { cwd: pasta, stdio: 'pipe' });
  try {
    git('init', '-q');
    const gancho = join(pasta, 'trava.sh');
    cpSync(new URL('../../.githooks/pre-commit', import.meta.url), gancho);
    const barra = (nome: string, conteudo: string) => {
      writeFileSync(join(pasta, nome), conteudo);
      git('add', '-f', nome);
      const r = spawnSync('sh', [gancho], { cwd: pasta });
      git('rm', '-q', '-f', '--cached', nome);
      return r.status !== 0;
    };
    // Montados em pedaços, senão a própria trava barraria este arquivo.
    const hex = 'ab12'.repeat(16);
    const ruins: [string, string][] = [
      ['.env.local', 'x'], ['.envrc', 'x'], ['reunião.har', 'x'], ['a.p12', 'x'], ['reuniao-1.csv', 'x'], ['estrutura-zoom-1.txt', 'x'],
      ['a.txt', hex], ['a.txt', `https://banco-1.${'upstash'}.io`], ['a.txt', `Bearer ${'Ab1'.repeat(10)}`], ['a.txt', `ghp_${'a1'.repeat(18)}`],
      ['a.txt', `/moderador#123456789.${'0a1b2c3d-'.repeat(4)}.x`], ['a.txt', `/${'Users'}/fulano/x`], ['a.txt', `CHAVE_GC=${'k9'.repeat(8)}`],
    ];
    for (const [nome, conteudo] of ruins) assert.equal(barra(nome, conteudo), true, `${nome}: ${conteudo}`);
    for (const [nome, conteudo] of [['.env.example', 'CHAVE_GC='], ['a.txt', 'Olá'], ['b.ts', 'const chave = "x";']]) {
      assert.equal(barra(nome, conteudo), false, `${nome}: ${conteudo}`);
    }
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});
