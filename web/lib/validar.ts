import { ErroHttp } from './erros.ts';
import { ehModelo, type Cores } from './gc.ts';
import type { Config, MensagemRecebida, Sinal } from './tipos.ts';

export const MAX_NOME = 100;
export const MAX_TEXTO = 2000;
export const MAX_LOTE = 50;

type Obj = Record<string, unknown>;
const texto = (v: unknown, max: number, min = 0): v is string =>
  typeof v === 'string' && v.length <= max && v.trim().length >= min;
const numeroZoom = (v: unknown): v is string | null => v === null || (typeof v === 'string' && /^\d{9,12}$/.test(v));

export function objeto(v: unknown): Obj {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ErroHttp(400, 'Corpo inválido.');
  return v as Obj;
}

/** Itens inválidos são recusados um a um, para um item ruim não travar a fila da extensão. */
export function lote(corpo: unknown): { validas: MensagemRecebida[]; recusadas: number } {
  const lista = objeto(corpo).mensagens;
  if (!Array.isArray(lista) || !lista.length || lista.length > MAX_LOTE) {
    throw new ErroHttp(400, `Envie de 1 a ${MAX_LOTE} mensagens.`);
  }
  const validas: MensagemRecebida[] = [];
  for (const m of lista as Obj[]) {
    if (
      m && typeof m === 'object' && texto(m.chave, 200, 1) && numeroZoom(m.numero) &&
      texto(m.nome, MAX_NOME) && texto(m.texto, MAX_TEXTO, 1) &&
      (m.origem === 'chat' || m.origem === 'pergunta') && typeof m.destinoIncerto === 'boolean'
    ) {
      validas.push({
        chave: m.chave, numero: m.numero, nome: m.nome.trim(), texto: m.texto.trim(),
        origem: m.origem, destinoIncerto: m.destinoIncerto,
      });
    }
  }
  return { validas, recusadas: lista.length - validas.length };
}

export function sinal(corpo: unknown): Omit<Sinal, 'em'> {
  const { estado, numero, pendentes, outras = [] } = objeto(corpo);
  if (
    (estado !== 'capturando' && estado !== 'chat-privado' && estado !== 'chat-fechado' && estado !== 'sem-reuniao') ||
    !numeroZoom(numero) || !Number.isInteger(pendentes) || (pendentes as number) < 0 ||
    !Array.isArray(outras) || outras.length > 10 || !outras.every((n) => n !== null && numeroZoom(n))
  ) throw new ErroHttp(400, 'Sinal inválido.');
  return { estado, numero, pendentes: pendentes as number, ...(outras.length && { outras }) };
}

export function idReuniao(v: unknown): string {
  if (typeof v !== 'string' || !/^(\d{9,12}|sem-numero)-\d{8}-\d{4}$/.test(v)) throw new ErroHttp(400, 'Reunião inválida.');
  return v;
}
export function idMensagem(v: unknown): string {
  if (!texto(v, 200, 1)) throw new ErroHttp(400, 'Mensagem inválida.');
  return v;
}
/** O que estava na tela de quem clicou em exibir. */
export function visto(o: Obj): { nome: string; texto: string } {
  if (typeof o.nome !== 'string' || typeof o.texto !== 'string') throw new ErroHttp(400, 'Página desatualizada. Recarregue e tente de novo.');
  return { nome: o.nome, texto: o.texto };
}
/** Só os campos alterados: corrigir o texto não desfaz o nome que outra pessoa acabou de corrigir. */
export function edicao(o: Obj): { nome?: string; texto?: string } {
  if (o.nome === undefined && o.texto === undefined) throw new ErroHttp(400, 'Nada para alterar.');
  if (o.nome !== undefined && !texto(o.nome, MAX_NOME)) throw new ErroHttp(400, `O nome pode ter até ${MAX_NOME} caracteres.`);
  if (o.texto !== undefined && !texto(o.texto, MAX_TEXTO, 1)) throw new ErroHttp(400, `A mensagem precisa ter de 1 a ${MAX_TEXTO} caracteres.`);
  return { nome: o.nome?.trim(), texto: o.texto?.trim() };
}
export function titulo(v: unknown): string {
  if (!texto(v, 100)) throw new ErroHttp(400, 'O título pode ter até 100 caracteres.');
  return v.trim();
}
export function acesso(o: Obj): { numero: string; nome: string; horas: number } {
  const numero = typeof o.numero === 'string' ? o.numero.replace(/[\s-]/g, '') : '';
  if (!/^\d{9,12}$/.test(numero)) throw new ErroHttp(400, 'O número da reunião precisa ter de 9 a 12 dígitos.');
  if (!texto(o.nome, 60)) throw new ErroHttp(400, 'O nome pode ter até 60 caracteres.');
  if (o.horas !== 24 && o.horas !== 168) throw new ErroHttp(400, 'Validade inválida.');
  return { numero, nome: o.nome.trim(), horas: o.horas };
}
/** Aparência (modelo e cores) e tempo são salvos separados: vale o que veio, e pelo menos um precisa vir. */
export function config(o: Obj): Partial<Omit<Config, 'tpLargura'>> {
  const nova: Partial<Omit<Config, 'tpLargura'>> = {};
  if (o.modelo !== undefined || o.cores !== undefined || o.segundos === undefined) {
    if (!ehModelo(o.modelo)) throw new ErroHttp(400, 'Modelo inválido.');
    const c = objeto(o.cores);
    const cor = (k: keyof Cores) => {
      const v = c[k];
      if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) throw new ErroHttp(400, 'Cor inválida.');
      return v;
    };
    nova.modelo = o.modelo;
    nova.cores = { nomeFundo: cor('nomeFundo'), nomeTexto: cor('nomeTexto'), textoFundo: cor('textoFundo'), textoTexto: cor('textoTexto') };
  }
  if (o.segundos !== undefined) {
    if (!Number.isInteger(o.segundos) || (o.segundos as number) < 0 || (o.segundos as number) > 3600) {
      throw new ErroHttp(400, 'O tempo precisa ficar entre 0 e 3600 segundos.');
    }
    nova.segundos = o.segundos as number;
  }
  return nova;
}

export function larguraTp(v: unknown): number {
  if (!Number.isInteger(v) || (v as number) < 20 || (v as number) > 100) {
    throw new ErroHttp(400, 'A largura precisa ficar entre 20 e 100%.');
  }
  return v as number;
}
