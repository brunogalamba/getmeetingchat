import type { Cores, Modelo } from './gc.ts';

export type Situacao = 'nova' | 'guardada' | 'exibida' | 'descartada';
export type Origem = 'chat' | 'pergunta';

export interface Mensagem {
  id: string;
  nome: string;
  texto: string;
  origem: Origem;
  destinoIncerto: boolean;
  situacao: Situacao;
  chegouEm: number;
  exibidaEm: number | null;
}

export interface MensagemRecebida {
  chave: string;
  numero: string | null;
  nome: string;
  texto: string;
  origem: Origem;
  destinoIncerto: boolean;
}

export interface Reuniao {
  id: string;
  numero: string;
  titulo: string;
  inicio: number;
  ultimaAtividade: number;
  /** Só chegada de mensagem; a atividade também muda quando alguém trata a fila. */
  ultimaMensagem: number;
}

export interface NoAr {
  exibicao: string;
  reuniao: string;
  mensagem: string;
  nome: string;
  texto: string;
  desde: number;
}

export interface Config {
  /** Tamanho da área do TP (largura e altura), em % da tela. 100 = preencher toda a tela. */
  tpTamanho: number;
  modelo: Modelo;
  cores: Cores;
  segundos: number;
  /** Quando o tempo foi trocado: a contagem do que já está no ar recomeça daí. */
  mudouEm?: number;
}

export interface Sinal {
  estado: 'capturando' | 'chat-privado' | 'chat-fechado' | 'sem-reuniao';
  numero: string | null;
  /** Com mais de uma reunião aberta no Chrome: as demais que também estão sendo capturadas. */
  outras?: string[];
  pendentes: number;
  em: number;
}

/** O que o GC e o painel recebem, com a saída automática já resolvida. */
export interface EstadoPublico {
  /** Tamanho da área do TP (largura e altura), em % da tela. 100 = preencher toda a tela. */
  tpTamanho: number;
  visivel: boolean;
  exibicao: string | null;
  nome: string;
  texto: string;
  modelo: Modelo;
  cores: Cores;
  restanteMs: number | null;
}

/** Link do moderador: vale para um número do Zoom até vencer ou ser cancelado. */
export interface Acesso {
  id: string;
  numero: string;
  nome: string;
  expiraEm: number;
}

export interface RespostaModerador {
  agora: number;
  numero: string;
  reuniao: string | null;
  versao: number;
  estado: EstadoPublico & { deOutra: boolean };
  sinal: Sinal | null;
  mensagens?: Mensagem[];
}

export interface RespostaPainel {
  agora: number;
  versao: number;
  estado: EstadoPublico & { reuniao: string | null };
  config: Config;
  sinal: Sinal | null;
  reunioes?: Reuniao[];
  mensagens?: Mensagem[];
}
