import type { Armazenamento } from './armazenamento.ts';
import { ErroHttp } from './erros.ts';
import type {
  Config, EstadoPublico, Mensagem, MensagemRecebida, NoAr, RespostaPainel, Reuniao, Sinal,
} from './tipos.ts';

export const DIA = 24 * 60 * 60;
export const SEIS_HORAS = 6 * 60 * 60;
export const LIMITE = 1000;
export const SEM_NUMERO = 'sem-numero';
const CONFIG_PADRAO: Config = { cor: '#0b57d0', segundos: 0 };

const REUNIOES = 'gc:reunioes';
const ESTADO = 'gc:estado';
const CONFIG = 'gc:config';
const ZOOM = 'gc:zoom';
const kMsgs = (s: string) => `gc:msgs:${s}`;
const kVersao = (s: string) => `gc:versao:${s}`;
/** Aponta para a sessão aberta de cada número. Some após 6 h sem atividade. */
const kAtual = (n: string) => `gc:atual:${n}`;
/** Campo à parte no hash de reuniões, para a atividade não sobrescrever um título recém-editado. */
const cAtividade = (s: string) => `${s}:atividade`;

const ler = <T>(texto: string | null): T | null => (texto ? (JSON.parse(texto) as T) : null);

export function idSessao(numero: string, agora: number): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo', hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(agora).map((x) => [x.type, x.value]),
  );
  return `${numero}-${p.year}${p.month}${p.day}-${p.hour}${p.minute}`;
}

/** SET NX decide quem cria: dois lotes simultâneos acabam na mesma sessão. */
async function obterSessao(db: Armazenamento, numero: string, agora: number): Promise<string> {
  const chave = kAtual(numero);
  for (let i = 0; i < 3; i++) {
    const [atual] = await db.mget(chave);
    if (atual) return atual;
    const id = idSessao(numero, agora);
    if (await db.setNx(chave, id, SEIS_HORAS)) return id;
  }
  throw new ErroHttp(503, 'Não foi possível abrir a sessão. Tente de novo.');
}

async function marcarMudanca(db: Armazenamento, sessao: string, agora: number) {
  await db.hset(REUNIOES, cAtividade(sessao), String(agora));
  await db.incr(kVersao(sessao)); // sempre depois da gravação dos dados
  await db.expirar([REUNIOES, kMsgs(sessao), kVersao(sessao)], DIA);
}

export async function receber(db: Armazenamento, msgs: MensagemRecebida[], agora = Date.now()): Promise<number> {
  const grupos = new Map<string, [string, string][]>();
  msgs.forEach((m, i) => {
    const numero = m.numero ?? SEM_NUMERO;
    const nova: Mensagem = {
      id: m.chave, nome: m.nome, texto: m.texto, origem: m.origem, destinoIncerto: m.destinoIncerto,
      situacao: 'nova', chegouEm: agora + i / 1000, exibidaEm: null, // a fração mantém a ordem dentro do lote
    };
    const lista = grupos.get(numero) ?? [];
    lista.push([m.chave, JSON.stringify(nova)]);
    grupos.set(numero, lista);
  });

  let novas = 0;
  for (const [numero, campos] of grupos) {
    const sessao = await obterSessao(db, numero, agora);
    const n = await db.hsetNx(kMsgs(sessao), campos);
    await db.hsetNx(REUNIOES, [[sessao, JSON.stringify({ numero, titulo: '', inicio: agora })]]);
    await db.expirar([kAtual(numero)], SEIS_HORAS);
    // Mesmo sem novas: um reenvio pode vir de um lote gravado que falhou antes de avisar o painel.
    if (n) await aplicarLimite(db, sessao);
    await marcarMudanca(db, sessao, agora);
    novas += n;
  }
  return novas;
}

async function aplicarLimite(db: Armazenamento, sessao: string) {
  const excesso = (await db.hlen(kMsgs(sessao))) - LIMITE;
  if (excesso <= 0) return;
  const peso = { descartada: 0, exibida: 0, nova: 1, guardada: 2 };
  const saem = (await mensagens(db, sessao))
    .sort((a, b) => peso[a.situacao] - peso[b.situacao] || a.chegouEm - b.chegouEm)
    .slice(0, excesso);
  await db.hdel(kMsgs(sessao), ...saem.map((m) => m.id));
}

export async function mensagens(db: Armazenamento, sessao: string): Promise<Mensagem[]> {
  return Object.values(await db.hgetall(kMsgs(sessao)))
    .map((x) => JSON.parse(x) as Mensagem)
    .sort((a, b) => a.chegouEm - b.chegouEm);
}

async function obterMensagem(db: Armazenamento, sessao: string, id: string): Promise<Mensagem> {
  const m = ler<Mensagem>(await db.hget(kMsgs(sessao), id));
  if (!m) throw new ErroHttp(404, 'Mensagem não encontrada.');
  return m;
}

export type AcaoMensagem =
  | { acao: 'editar'; nome: string; texto: string }
  | { acao: 'guardar' | 'descartar' | 'recuperar' };

export async function alterar(db: Armazenamento, sessao: string, id: string, a: AcaoMensagem, agora = Date.now()) {
  const m = await obterMensagem(db, sessao, id);
  if (a.acao === 'editar') Object.assign(m, { nome: a.nome, texto: a.texto });
  else m.situacao = ({ guardar: 'guardada', descartar: 'descartada', recuperar: 'nova' } as const)[a.acao];
  await db.hset(kMsgs(sessao), id, JSON.stringify(m));
  await marcarMudanca(db, sessao, agora);
}

export async function exibir(db: Armazenamento, sessao: string, id: string, confirmado: boolean, agora = Date.now()) {
  const m = await obterMensagem(db, sessao, id);
  if (m.destinoIncerto && !confirmado) {
    throw new ErroHttp(409, 'O destino desta mensagem não foi identificado. Confirme antes de exibir.');
  }
  const noAr: NoAr = {
    exibicao: crypto.randomUUID(), reuniao: sessao, mensagem: id, nome: m.nome, texto: m.texto,
    desde: agora,
  };
  await db.set(ESTADO, JSON.stringify(noAr), DIA);
  await db.expirar([CONFIG], DIA);
  m.situacao = 'exibida';
  m.exibidaEm = agora;
  await db.hset(kMsgs(sessao), id, JSON.stringify(m));
  await marcarMudanca(db, sessao, agora);
}

export async function tirar(db: Armazenamento) {
  await db.del(ESTADO);
}

export async function configurar(db: Armazenamento, nova: Config, agora = Date.now()) {
  const [e, c] = await db.mget(ESTADO, CONFIG);
  const atual = ler<Config>(c) ?? CONFIG_PADRAO;
  // O que já saiu sozinho é apagado antes, senão um tempo maior o traria de volta ao ar sem clique.
  if (e && !resolver(ler<NoAr>(e), atual, agora).visivel) await db.del(ESTADO);
  const mudouEm = nova.segundos === atual.segundos ? atual.mudouEm : agora;
  await db.set(CONFIG, JSON.stringify({ ...nova, mudouEm }), DIA);
}

function resolver(noAr: NoAr | null, config: Config, agora: number): EstadoPublico {
  const saiEm = noAr && config.segundos > 0
    ? Math.max(noAr.desde, config.mudouEm ?? 0) + config.segundos * 1000 : null;
  const visivel = !!noAr && (saiEm === null || agora < saiEm);
  if (!visivel) return { visivel: false, exibicao: null, nome: '', texto: '', cor: config.cor, restanteMs: null };
  return {
    visivel: true, exibicao: noAr.exibicao, nome: noAr.nome, texto: noAr.texto, cor: config.cor,
    restanteMs: saiEm === null ? null : saiEm - agora,
  };
}

/** Um único comando no Redis por consulta. */
export async function estadoGc(db: Armazenamento, agora = Date.now()): Promise<EstadoPublico> {
  const [e, c] = await db.mget(ESTADO, CONFIG);
  return resolver(ler<NoAr>(e), ler<Config>(c) ?? CONFIG_PADRAO, agora);
}

export async function registrarSinal(db: Armazenamento, s: Omit<Sinal, 'em'>, agora = Date.now()) {
  await db.set(ZOOM, JSON.stringify({ ...s, em: agora }), DIA);
  // Reunião aberta com chat parado continua sendo a mesma sessão.
  if (s.numero && s.estado !== 'sem-reuniao') await db.expirar([kAtual(s.numero)], SEIS_HORAS);
}

export async function reunioes(db: Armazenamento, agora = Date.now()): Promise<Reuniao[]> {
  const tudo = await db.hgetall(REUNIOES);
  const vivas: Reuniao[] = [];
  const vencidas: string[] = [];
  for (const [campo, valor] of Object.entries(tudo)) {
    if (campo.endsWith(':atividade')) {
      if (!tudo[campo.slice(0, -':atividade'.length)]) vencidas.push(campo);
      continue;
    }
    const dados = JSON.parse(valor) as Omit<Reuniao, 'id' | 'ultimaAtividade'>;
    const ultimaAtividade = Number(tudo[cAtividade(campo)] ?? dados.inicio);
    if (agora - ultimaAtividade >= DIA * 1000) vencidas.push(campo, cAtividade(campo));
    else vivas.push({ id: campo, ...dados, ultimaAtividade });
  }
  if (vencidas.length) await db.hdel(REUNIOES, ...vencidas);
  return vivas.sort((a, b) => b.ultimaAtividade - a.ultimaAtividade);
}

export async function renomear(db: Armazenamento, sessao: string, titulo: string) {
  const dados = ler<object>(await db.hget(REUNIOES, sessao));
  if (!dados) throw new ErroHttp(404, 'Reunião não encontrada.');
  await db.hset(REUNIOES, sessao, JSON.stringify({ ...dados, titulo }));
}

export async function apagar(db: Armazenamento, sessao: string) {
  const dados = ler<{ numero: string }>(await db.hget(REUNIOES, sessao));
  if (dados) {
    const [atual] = await db.mget(kAtual(dados.numero));
    if (atual === sessao) await db.del(kAtual(dados.numero));
  }
  await db.del(kMsgs(sessao), kVersao(sessao));
  await db.hdel(REUNIOES, sessao, cAtividade(sessao));
}

export async function painel(
  db: Armazenamento,
  p: { reuniao: string | null; versao: number; lista: boolean },
  agora = Date.now(),
): Promise<RespostaPainel> {
  const [e, c, z, v] = await db.mget(ESTADO, CONFIG, ZOOM, kVersao(p.reuniao ?? '-'));
  const noAr = ler<NoAr>(e);
  const config = ler<Config>(c) ?? CONFIG_PADRAO;
  const publico = resolver(noAr, config, agora);
  const versao = Number(v ?? 0);
  const resposta: RespostaPainel = {
    agora, versao, config, sinal: ler<Sinal>(z),
    estado: { ...publico, reuniao: publico.visivel ? noAr!.reuniao : null },
  };
  if (p.lista) resposta.reunioes = await reunioes(db, agora);
  // A versão foi lida antes da fila: se algo mudar no meio, a próxima consulta busca de novo.
  if (p.reuniao && versao !== p.versao) resposta.mensagens = await mensagens(db, p.reuniao);
  return resposta;
}

export async function exportar(db: Armazenamento, sessao: string) {
  const dados = ler<{ numero: string; titulo: string; inicio: number }>(await db.hget(REUNIOES, sessao));
  if (!dados) throw new ErroHttp(404, 'Reunião não encontrada.');
  const iso = (n: number | null) => (n === null ? null : new Date(n).toISOString());
  return {
    reuniao: sessao, numero: dados.numero, titulo: dados.titulo, inicio: iso(dados.inicio),
    mensagens: (await mensagens(db, sessao)).map((m) => ({
      nome: m.nome, texto: m.texto, origem: m.origem, chegouEm: iso(m.chegouEm),
      situacao: m.situacao, foiAoArEm: iso(m.exibidaEm),
    })),
  };
}

/** Até 10 tentativas de senha por IP a cada 15 minutos. */
export async function contarTentativa(db: Armazenamento, ip: string): Promise<boolean> {
  const chave = `gc:tentativas:${ip}`;
  await db.setNx(chave, '0', 15 * 60);
  return (await db.incr(chave)) <= 10;
}
export async function zerarTentativas(db: Armazenamento, ip: string) {
  await db.del(`gc:tentativas:${ip}`);
}
