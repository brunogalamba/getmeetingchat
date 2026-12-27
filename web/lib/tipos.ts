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
  cor: string;
  segundos: number;
  /** Quando o tempo foi trocado: a contagem do que já está no ar recomeça daí. */
  mudouEm?: number;
}

export interface Sinal {
  estado: 'capturando' | 'chat-privado' | 'chat-fechado' | 'sem-reuniao';
  numero: string | null;
  pendentes: number;
  em: number;
}

/** O que o GC e o painel recebem, com a saída automática já resolvida. */
export interface EstadoPublico {
  visivel: boolean;
  exibicao: string | null;
  nome: string;
  texto: string;
  cor: string;
  restanteMs: number | null;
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
