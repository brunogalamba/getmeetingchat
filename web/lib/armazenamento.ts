import { Redis } from '@upstash/redis';
import { ErroConfig } from './erros.ts';

/** Operações mínimas usadas pela fila. Valores são sempre texto; validade em segundos. */
export interface Armazenamento {
  mget(...chaves: string[]): Promise<(string | null)[]>;
  set(chave: string, valor: string, validade: number): Promise<void>;
  /** Grava só se não existir. Devolve true se gravou. */
  setNx(chave: string, valor: string, validade: number): Promise<boolean>;
  incr(chave: string): Promise<number>;
  expirar(chaves: string[], validade: number): Promise<void>;
  del(...chaves: string[]): Promise<void>;
  hget(chave: string, campo: string): Promise<string | null>;
  hgetall(chave: string): Promise<Record<string, string>>;
  hset(chave: string, campo: string, valor: string): Promise<void>;
  /** Grava só se o valor ainda for `antes`. Devolve false se alguém mudou no meio. */
  hTrocar(chave: string, campo: string, antes: string, depois: string): Promise<boolean>;
  /** Apaga só se o valor ainda for `esperado`. */
  delSe(chave: string, esperado: string): Promise<boolean>;
  /** HSETNX de vários campos. Devolve quantos eram novos. */
  hsetNx(chave: string, campos: [string, string][]): Promise<number>;
  hdel(chave: string, ...campos: string[]): Promise<void>;
  hlen(chave: string): Promise<number>;
}

type Item = { valor: string | Map<string, string>; expira: number };

export class Memoria implements Armazenamento {
  private dados = new Map<string, Item>();
  private agora: () => number;

  constructor(agora: () => number = Date.now) {
    this.agora = agora;
  }

  private ler(chave: string): Item | undefined {
    const item = this.dados.get(chave);
    if (item && item.expira <= this.agora()) {
      this.dados.delete(chave);
      return undefined;
    }
    return item;
  }
  private hash(chave: string, criar = false): Map<string, string> {
    let item = this.ler(chave);
    if (!item) {
      item = { valor: new Map(), expira: Infinity };
      if (criar) this.dados.set(chave, item);
    }
    return item.valor as Map<string, string>;
  }

  async mget(...chaves: string[]) {
    return chaves.map((c) => (this.ler(c)?.valor as string | undefined) ?? null);
  }
  async set(chave: string, valor: string, validade: number) {
    this.dados.set(chave, { valor, expira: this.agora() + validade * 1000 });
  }
  async setNx(chave: string, valor: string, validade: number) {
    if (this.ler(chave)) return false;
    this.dados.set(chave, { valor, expira: this.agora() + validade * 1000 });
    return true;
  }
  async incr(chave: string) {
    const item = this.ler(chave);
    const n = Number(item?.valor ?? 0) + 1;
    this.dados.set(chave, { valor: String(n), expira: item?.expira ?? Infinity });
    return n;
  }
  async expirar(chaves: string[], validade: number) {
    for (const c of chaves) {
      const item = this.ler(c);
      if (item) item.expira = this.agora() + validade * 1000;
    }
  }
  async del(...chaves: string[]) {
    for (const c of chaves) this.dados.delete(c);
  }
  async hget(chave: string, campo: string) {
    return this.hash(chave).get(campo) ?? null;
  }
  async hgetall(chave: string) {
    return Object.fromEntries(this.hash(chave));
  }
  async hset(chave: string, campo: string, valor: string) {
    this.hash(chave, true).set(campo, valor);
  }
  async hTrocar(chave: string, campo: string, antes: string, depois: string) {
    const h = this.hash(chave);
    if (h.get(campo) !== antes) return false;
    h.set(campo, depois);
    return true;
  }
  async delSe(chave: string, esperado: string) {
    if (this.ler(chave)?.valor !== esperado) return false;
    return this.dados.delete(chave);
  }
  async hsetNx(chave: string, campos: [string, string][]) {
    const h = this.hash(chave, true);
    let novos = 0;
    for (const [campo, valor] of campos) {
      if (h.has(campo)) continue;
      h.set(campo, valor);
      novos++;
    }
    return novos;
  }
  async hdel(chave: string, ...campos: string[]) {
    const h = this.hash(chave);
    for (const c of campos) h.delete(c);
  }
  async hlen(chave: string) {
    return this.hash(chave).size;
  }
}

export class RedisUpstash implements Armazenamento {
  private r: Redis;
  private prefixo: string;
  /** O prefixo separa execuções de teste que dividem o mesmo banco. */
  constructor(url: string, token: string, prefixo = '') {
    this.prefixo = prefixo;
    // Sem conversão automática: um texto "123" precisa voltar como "123".
    this.r = new Redis({ url, token, automaticDeserialization: false });
  }
  async mget(...chaves: string[]) {
    return (await this.r.mget(...chaves.map((c) => this.prefixo + c))) as (string | null)[];
  }
  async set(chave: string, valor: string, validade: number) {
    await this.r.set(this.prefixo + chave, valor, { ex: validade });
  }
  async setNx(chave: string, valor: string, validade: number) {
    return (await this.r.set(this.prefixo + chave, valor, { nx: true, ex: validade })) !== null;
  }
  async incr(chave: string) {
    return Number(await this.r.incr(this.prefixo + chave));
  }
  async expirar(chaves: string[], validade: number) {
    const p = this.r.pipeline();
    for (const c of chaves) p.expire(this.prefixo + c, validade);
    await p.exec();
  }
  async del(...chaves: string[]) {
    if (chaves.length) await this.r.del(...chaves.map((c) => this.prefixo + c));
  }
  async hget(chave: string, campo: string) {
    return (await this.r.hget(this.prefixo + chave, campo)) as string | null;
  }
  async hgetall(chave: string) {
    const bruto = (await this.r.hgetall(this.prefixo + chave)) as Record<string, string> | string[] | null;
    if (!bruto) return {};
    if (!Array.isArray(bruto)) return bruto;
    const saida: Record<string, string> = {};
    for (let i = 0; i < bruto.length; i += 2) saida[bruto[i]] = bruto[i + 1];
    return saida;
  }
  async hset(chave: string, campo: string, valor: string) {
    await this.r.hset(this.prefixo + chave, { [campo]: valor });
  }
  async hTrocar(chave: string, campo: string, antes: string, depois: string) {
    const n = await this.r.eval(
      "if redis.call('HGET', KEYS[1], ARGV[1]) ~= ARGV[2] then return 0 end redis.call('HSET', KEYS[1], ARGV[1], ARGV[3]) return 1",
      [this.prefixo + chave], [campo, antes, depois],
    );
    return Number(n) === 1;
  }
  async delSe(chave: string, esperado: string) {
    const n = await this.r.eval(
      "if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end return redis.call('DEL', KEYS[1])",
      [this.prefixo + chave], [esperado],
    );
    return Number(n) === 1;
  }
  async hsetNx(chave: string, campos: [string, string][]) {
    if (!campos.length) return 0;
    const p = this.r.pipeline();
    for (const [campo, valor] of campos) p.hsetnx(this.prefixo + chave, campo, valor);
    const respostas = (await p.exec()) as unknown[];
    return respostas.filter((x) => Number(x) === 1).length;
  }
  async hdel(chave: string, ...campos: string[]) {
    if (campos.length) await this.r.hdel(this.prefixo + chave, ...campos);
  }
  async hlen(chave: string) {
    return Number(await this.r.hlen(this.prefixo + chave));
  }
}

const global = globalThis as unknown as { __gmcDb?: Armazenamento };

export function armazenamento(): Armazenamento {
  if (global.__gmcDb) return global.__gmcDb;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) return (global.__gmcDb = new RedisUpstash(url, token, process.env.REDIS_PREFIXO));
  if (url || token) throw new ErroConfig('Redis configurado pela metade: informe a URL e o token.');
  if (process.env.NODE_ENV === 'production') {
    throw new ErroConfig('Redis não configurado. Ele é obrigatório em produção.');
  }
  return (global.__gmcDb = new Memoria());
}
