'use client';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type Dispatch, type ReactNode, type RefObject, type SetStateAction } from 'react';
import type { EstadoPublico, Mensagem, Sinal as SinalZoom, Situacao } from '../../lib/tipos.ts';
import Arte from '../gc/arte.tsx';

const ABAS: [Situacao, string][] = [
  ['nova', 'Novas'], ['guardada', 'Guardadas'], ['exibida', 'Exibidas'], ['descartada', 'Descartadas'],
];
export const VAZIO: Record<Situacao, string> = {
  nova: 'Nenhuma mensagem nova. As próximas do chat aparecem aqui.',
  guardada: 'Nenhuma mensagem guardada.',
  exibida: 'Nenhuma mensagem foi ao ar ainda.',
  descartada: 'Nenhuma mensagem descartada.',
};
export const hora = (n: number) => new Date(n).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
export const dataHora = (n: number) =>
  new Date(n).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

type Rascunho = { nome: string; texto: string; original: { nome: string; texto: string } };
type Rascunhos = [Record<string, Rascunho>, Dispatch<SetStateAction<Record<string, Rascunho>>>];

export class ErroApi extends Error {}

/** Com `chave`, fala como moderador; sem ela, usa o cookie da sessão do painel. */
export async function pedir(url: string, metodo = 'GET', dados?: unknown, chave?: string) {
  const r = await fetch(url, {
    method: metodo, cache: 'no-store', signal: AbortSignal.timeout(8000),
    headers: {
      ...(dados ? { 'Content-Type': 'application/json' } : {}),
      ...(chave ? { Authorization: `Bearer ${chave}` } : {}),
    },
    body: dados ? JSON.stringify(dados) : undefined,
  });
  if (r.status === 401) throw new ErroApi('sessao');
  const j = await r.json();
  if (!r.ok) throw new ErroApi(j.erro);
  return j;
}

const PAUSA_APOS = 15 * 60_000;
/** Sem resposta por mais que isto, o computador dormiu ou a rede caiu. Aba oculta consulta a cada minuto. */
const LACUNA = 3 * 60_000;
/** Em pausa, uma consulta por minuto, só para notar que a captura voltou. */
export const INTERVALO_PAUSA = 60_000;

/** Painel esquecido aberto: sem captura e sem ninguém mexer por 15 minutos, quase para de consultar. */
export function usePausa(acordar: RefObject<() => void>) {
  const [pausado, setPausado] = useState(false);
  const emPausa = useRef(false);
  const ultimoUso = useRef(0);
  const ultimaResposta = useRef(0);
  const mudar = (v: boolean) => {
    emPausa.current = v;
    setPausado(v);
  };

  useEffect(() => {
    ultimoUso.current = Date.now();
    const usou = () => { if (!emPausa.current) ultimoUso.current = Date.now(); };
    const eventos = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    for (const e of eventos) document.addEventListener(e, usou, { passive: true, capture: true });
    return () => { for (const e of eventos) document.removeEventListener(e, usou, { capture: true }); };
  }, []);

  /** Chamada a cada resposta; `mudou` diz se a fila veio diferente. Diz se a tela acabou de sair da pausa. */
  function avaliar(sinal: SinalZoom | null, agora: number, mudou: boolean): boolean {
    // Depois de uma lacuna o sinal ainda é o antigo: dá tempo de a captura voltar antes de pausar.
    if (!emPausa.current && Date.now() - ultimaResposta.current > LACUNA) ultimoUso.current = Date.now();
    ultimaResposta.current = Date.now();
    if (mudou || (sinal && agora - sinal.em <= 30_000 && sinal.estado !== 'sem-reuniao')) {
      ultimoUso.current = Date.now();
      const voltou = emPausa.current;
      if (voltou) mudar(false);
      return voltou;
    }
    if (!emPausa.current && Date.now() - ultimoUso.current >= PAUSA_APOS) mudar(true);
    return false;
  }
  function continuar() {
    ultimoUso.current = Date.now();
    mudar(false);
    acordar.current();
  }
  return { pausado, emPausa, avaliar, continuar };
}

export function Pausa(p: { noAr: boolean; tirando: boolean; tirar: () => void; continuar: () => void; children: ReactNode }) {
  return (
    <main className="espera pausa">
      <h1>Captura encerrada</h1>
      <p role="status">O Zoom parou de enviar mensagens e ninguém usou esta tela por 15 minutos. Ela volta sozinha, em até 1 minuto, se a captura recomeçar.</p>
      {p.noAr && (
        <>
          <p className="alerta-texto">Ainda há uma mensagem no ar. A pausa não tira nada do ar.</p>
          <button className="perigo" disabled={p.tirando} onClick={p.tirar}>Tirar do ar</button>
        </>
      )}
      <button className="principal" onClick={p.continuar}>Continuar</button>
      {p.children}
    </main>
  );
}

/** Trava, erros e pausa contra clique duplo, iguais para o operador e o moderador. */
export function useAcoes(acordar: RefObject<() => void>, aoExpirar: () => void) {
  const [ocupado, setOcupado] = useState(false);
  const [tirando, setTirando] = useState(false);
  const [erro, setErro] = useState('');
  const travado = useRef(false);
  const exibindo = useRef<Promise<{ exibicao?: string }> | null>(null);
  // Aqui, e não na fila, para sobreviver à troca e à exclusão de reuniões.
  const rascunhos: Rascunhos = useState({});

  function falhou(e: unknown) {
    if (e instanceof ErroApi && e.message === 'sessao') aoExpirar();
    else setErro(e instanceof ErroApi ? e.message : 'Sem conexão: a ação pode não ter sido feita. Confira e tente de novo.');
  }

  /** Uma ação por vez. A pausa no fim evita que um clique duplo atinja a mensagem seguinte. */
  async function agir(fn: () => Promise<unknown>, exibe = false): Promise<boolean> {
    if (travado.current) return false;
    travado.current = true;
    setOcupado(true);
    setErro('');
    let certo = true;
    try {
      const p = fn();
      if (exibe) exibindo.current = p as Promise<{ exibicao?: string }>;
      await p;
    } catch (e) {
      certo = false;
      falhou(e);
    }
    if (exibe) exibindo.current = null;
    acordar.current();
    setTimeout(() => {
      travado.current = false;
      setOcupado(false);
    }, 500);
    return certo;
  }

  /** Fora da trava comum: tirar do ar não pode esperar outra ação terminar. */
  async function tirar(fn: (exibicao?: string) => Promise<unknown>) {
    setTirando(true);
    setErro('');
    const pendente = exibindo.current;
    try {
      if (!pendente) await fn();
      else {
        // Uma exibição ainda a caminho pode chegar depois e pôr a mensagem no ar: tira agora e de novo.
        const falha = await fn().then(() => null, (e: unknown) => e);
        const nova = await pendente.catch(() => null);
        if (nova) await fn(nova.exibicao);
        else if (falha) throw falha;
      }
    } catch (e) {
      falhou(e);
    }
    acordar.current();
    setTirando(false);
  }

  return { agir, tirar, falhou, ocupado, tirando, erro, limparErro: () => setErro(''), rascunhos };
}

export type Sinal = { ok: boolean; curto: string; texto: string };

export function Sinais({ zoom, offline }: { zoom: Sinal; offline: boolean }) {
  return (
    <div className="sinais">
      <span className={zoom.ok ? '' : 'ruim'}>{zoom.curto}</span>
      <span className={offline ? 'ruim' : ''}>{offline ? 'Sem servidor' : 'Servidor'}</span>
    </div>
  );
}

/** Só os problemas; quando está tudo certo não ocupa espaço. */
export function Alertas({ zoom, offline, children }: { zoom: Sinal; offline: boolean; children?: ReactNode }) {
  return (
    <div className="alertas" role="status">
      {offline && <p>Servidor: sem conexão. Tentando de novo; o GC mantém o que está na tela.</p>}
      {!zoom.ok && <p>{zoom.texto}</p>}
      {children}
    </div>
  );
}

/** Conta os segundos entre uma consulta e outra. */
function Contagem({ exibicao, restanteMs }: { exibicao: string | null; restanteMs: number }) {
  const fim = useRef(0);
  const total = useRef({ exibicao: '', ms: 1 });
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const novo = Date.now() + restanteMs;
    if (Math.abs(novo - fim.current) > 800) fim.current = novo;
    if (total.current.exibicao !== exibicao) total.current = { exibicao: exibicao ?? '', ms: restanteMs };
    total.current.ms = Math.max(total.current.ms, restanteMs, 1);
    setAgora(Date.now());
  }, [exibicao, restanteMs]);
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const falta = Math.max(0, fim.current ? fim.current - agora : restanteMs);
  return (
    <>
      <span className="conta">sai em {Math.ceil(falta / 1000)} s</span>
      <i className="barra" style={{ transform: `scaleX(${Math.min(1, falta / total.current.ms)})` }} />
    </>
  );
}

export type Previa = { nome: string; texto: string } | null;

export function Monitor(p: { estado: EstadoPublico; previa: Previa; de?: string; oculto?: boolean; tirando: boolean; tirar: () => void }) {
  const { estado, previa } = p;
  const mostra = previa ?? (estado.visivel && !p.oculto ? estado : null);
  return (
    <section className={`monitor${estado.visivel ? ' vivo' : ''}${previa ? ' armado' : ''}`} aria-label="Monitor do GC">
      <div role="status"><h2>{previa ? 'Prévia, ainda fora do ar' : estado.visivel ? 'No ar agora' : 'Nada no ar'}</h2></div>
      {estado.visivel && (estado.restanteMs === null
        ? <span className="conta">até você tirar</span>
        : <Contagem exibicao={estado.exibicao} restanteMs={estado.restanteMs} />)}
      <div className="quadro" aria-hidden="true">{mostra && <Arte modelo={estado.modelo} cores={estado.cores} nome={mostra.nome} texto={mostra.texto} dentro />}</div>
      {estado.visivel && (
        <p className="dito">
          {previa && 'No ar: '}
          {p.oculto ? 'Uma mensagem de outra reunião.' : <><b>{estado.nome || 'Sem nome'}</b> {estado.texto}</>}
        </p>
      )}
      {estado.visivel && p.de && <p className="fraco de">De: {p.de}</p>}
      <button className="perigo tirar" disabled={!estado.visivel || p.oculto || p.tirando} onClick={p.tirar}>Tirar do ar</button>
    </section>
  );
}

const INVERSA = { nova: 'recuperar', guardada: 'guardar', descartada: 'descartar' } as const;
const FEITO = { guardar: 'Guardada.', descartar: 'Descartada.', recuperar: 'Voltou para Novas.' } as const;
const DESTINO = { guardar: 'guardada', descartar: 'descartada', recuperar: 'nova' } as const;
type Mover = keyof typeof FEITO;

export type PropsFila = {
  reuniao: string;
  fila: Mensagem[];
  ocupado: boolean;
  rascunhos: Rascunhos;
  aoArmar: (p: Previa) => void;
  /** Muda quando um aviso aparece ou some e empurra a tela. */
  avisos: string;
  /** Envia a ação e diz se deu certo. */
  acao: (dados: Record<string, unknown> & { id: string; acao: string }) => Promise<boolean>;
};

/** Tudo o que os dois painéis têm em comum: aba, mensagem escolhida, confirmação, desfazer, teclado e travas. */
export function useFila(p: PropsFila, umaPorVez: boolean) {
  const { fila, reuniao } = p;
  const [aba, setAba] = useState<Situacao>('nova');
  const [sel, setSel] = useState<Partial<Record<Situacao, string>>>({});
  const [armada, setArmada] = useState<string | null>(null);
  const [rascunhos, setRascunhos] = p.rascunhos;
  const [mexeu, setMexeu] = useState(false);
  const [feito, setFeito] = useState<{ id: string; de: Situacao; acao: Mover } | null>(null);
  const armadoEm = useRef(0);
  const escolhi = useRef(false);
  const lugar = useRef<Partial<Record<Situacao, number>>>({});
  const digitou = useRef(0);
  const focarEm = useRef<string | null>(null);

  const daAba = fila.filter((m) => m.situacao === aba);
  if (aba === 'exibida') daAba.sort((a, b) => (b.exibidaEm ?? 0) - (a.exibidaEm ?? 0));
  if (aba === 'descartada') daAba.reverse();

  // A escolhida fica fixa enquanto existir. Se saiu da aba, entra a que ocupou o lugar dela.
  const achada = daAba.findIndex((m) => m.id === sel[aba]);
  const pos = achada >= 0 ? achada : Math.min(lugar.current[aba] ?? 0, daAba.length - 1);
  const atual: Mensagem | undefined = daAba[pos];
  useLayoutEffect(() => {
    lugar.current[aba] = Math.max(0, pos);
    if (atual && atual.id !== sel[aba]) setSel((s) => ({ ...s, [aba]: atual.id }));
  }, [aba, atual?.id, pos]);

  // O que está sob o cursor mudou sem eu pedir: segura os botões um instante, para o clique
  // que já estava a caminho não cair na mensagem errada.
  // O texto conta: se alguém corrigir a mensagem, o clique a caminho exibiria algo que não foi lido.
  const sobCursor = (umaPorVez ? (atual ? [atual] : []) : daAba).map((m) => JSON.stringify([m.id, m.nome, m.texto]));
  const antes = useRef({ aba, ids: sobCursor, avisos: p.avisos });
  const assinatura = `${reuniao}|${p.avisos}|${sobCursor.join('\n')}`;
  useLayoutEffect(() => {
    const a = antes.current;
    const moveu = a.avisos !== p.avisos || (a.aba === aba && !escolhi.current && a.ids.some((id, i) => sobCursor[i] !== id));
    antes.current = { aba, ids: sobCursor, avisos: p.avisos };
    escolhi.current = false;
    if (moveu) setMexeu(true);
  }, [aba, assinatura]);
  useEffect(() => {
    if (!mexeu) return;
    const t = setTimeout(() => setMexeu(false), 700);
    return () => clearTimeout(t);
  }, [mexeu, assinatura]);
  const ocupado = p.ocupado || mexeu;

  // O texto entra na chave: se alguém corrigir a mensagem, a confirmação recomeça.
  const chaveArma = (m: Mensagem) => JSON.stringify([reuniao, m.id, m.nome, m.texto]);
  const estaArmada = (m: Mensagem) => armada === chaveArma(m);
  const alvo = daAba.find(estaArmada);
  useEffect(() => {
    p.aoArmar(alvo ? { nome: alvo.nome, texto: alvo.texto } : null);
    if (!alvo) return setArmada(null);
    const t = setTimeout(() => setArmada(null), 10_000);
    return () => clearTimeout(t);
  }, [alvo && armada]);
  useEffect(() => () => p.aoArmar(null), []);
  useEffect(() => setFeito(null), [reuniao]);
  useEffect(() => {
    if (!feito) return;
    const t = setTimeout(() => setFeito(null), 10_000);
    return () => clearTimeout(t);
  }, [feito]);

  function escolher(id: string | undefined, teclado = false) {
    if (!id || id === atual?.id) return;
    escolhi.current = umaPorVez;
    if (!umaPorVez && !teclado) setMexeu(true); // a anterior encolhe, esta cresce: as linhas andam
    setArmada(null);
    setSel((s) => ({ ...s, [aba]: id }));
  }
  function trocarAba(s: Situacao) {
    setAba(s);
    setArmada(null);
  }

  /** Com `previa` (teclado, texto cortado) ou destino incerto são dois gestos: o primeiro só mostra a prévia. */
  function exibir(m: Mensagem, previa = false) {
    if (ocupado) return;
    if ((m.destinoIncerto || previa) && !estaArmada(m)) {
      escolher(m.id);
      armadoEm.current = Date.now();
      return setArmada(chaveArma(m));
    }
    // A confirmação precisa ser um segundo gesto, não a repetição do primeiro.
    if (estaArmada(m) && Date.now() - armadoEm.current < (m.destinoIncerto ? 800 : 300)) return;
    setArmada(null);
    setFeito(null);
    p.acao({ acao: 'exibir', id: m.id, nome: m.nome, texto: m.texto, confirmado: m.destinoIncerto });
  }
  async function mover(m: Mensagem, acao: Mover) {
    if (ocupado) return;
    setArmada(null);
    setFeito(null);
    if (await p.acao({ acao, id: m.id })) setFeito({ id: m.id, de: m.situacao, acao });
  }
  // Só enquanto ninguém mexeu nela de novo.
  const volta = feito && feito.de !== 'exibida' && fila.some((m) => m.id === feito.id && m.situacao === DESTINO[feito.acao])
    ? { id: feito.id, acao: INVERSA[feito.de] } : null;
  function desfazer() {
    if (!volta || ocupado) return;
    setFeito(null);
    p.acao(volta);
  }

  const chaveRascunho = (m: Mensagem) => `${reuniao}|${m.id}`;
  const rascunhar = (m: Mensagem, r: Rascunho | null) => {
    if (!r) digitou.current = 0;
    setRascunhos((todos) => {
      const { [chaveRascunho(m)]: _, ...resto } = todos;
      return r ? { ...resto, [chaveRascunho(m)]: r } : resto;
    });
  };
  const editar = (m: Mensagem) => {
    setArmada(null);
    escolher(m.id);
    focarEm.current = m.id;
    rascunhar(m, { nome: m.nome, texto: m.texto, original: { nome: m.nome, texto: m.texto } });
  };

  // Atalhos. Lidos por referência para não religar o ouvinte a cada consulta.
  const tecla = useRef<(e: KeyboardEvent) => void>(() => {});
  tecla.current = (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    const el = e.target instanceof Element ? e.target : null;
    const k = e.key.toLowerCase();
    // Se outra pessoa tratar a mensagem que está sendo corrigida, o campo some no meio da digitação:
    // as teclas seguintes não podem virar atalho até haver uma pausa.
    if (el?.closest('input, textarea, select')) {
      if (k !== 'escape') digitou.current = Date.now();
      return;
    }
    if (Date.now() - digitou.current < 1500) {
      digitou.current = Date.now();
      return;
    }
    if (k === 'escape') return setArmada(null);
    if (k === 'arrowdown' || k === 'arrowup') {
      if (!daAba.length) return;
      e.preventDefault();
      // Senão o Enter seguinte acionaria o último botão clicado, e não a mensagem destacada.
      (document.activeElement as HTMLElement | null)?.blur();
      return escolher(daAba[pos + (k === 'arrowdown' ? 1 : -1)]?.id, true);
    }
    if (!atual || aba === 'descartada' || rascunhos[chaveRascunho(atual)]) return;
    // Com um botão em foco, Enter é dele.
    if (k === 'enter' && !el?.closest('button, a, summary')) exibir(atual, true);
    else if (k === 'g' && aba !== 'guardada') mover(atual, 'guardar');
    else if (k === 'd') mover(atual, 'descartar');
    else if (k === 'e') {
      e.preventDefault(); // senão o "e" cai no campo que vai abrir
      editar(atual);
    }
  };
  useEffect(() => {
    const ouvir = (e: KeyboardEvent) => tecla.current(e);
    document.addEventListener('keydown', ouvir);
    return () => document.removeEventListener('keydown', ouvir);
  }, []);

  return {
    aba, trocarAba, daAba, atual, pos, escolher, ocupado, estaArmada, exibir, mover, editar, rascunhar,
    rascunho: (m: Mensagem) => rascunhos[chaveRascunho(m)] as Rascunho | undefined,
    feito: feito && FEITO[feito.acao], volta: !!volta, desfazer,
    /** Só a edição que acabou de ser aberta pega o foco; rascunho que reaparece, não. */
    querFoco: (m: Mensagem) => focarEm.current === m.id && !(focarEm.current = null),
    contagem: (s: Situacao) => fila.filter((m) => m.situacao === s).length,
  };
}
export type Controle = ReturnType<typeof useFila>;

/** Quantas chegaram depois do que já foi visto no fim da lista. */
export function useNovas(f: Controle, vendoFim: boolean) {
  const [vistas, setVistas] = useState(() => new Set(f.daAba.map((m) => m.id)));
  const assinatura = f.daAba.map((m) => m.id).join();
  useEffect(() => {
    if (f.aba === 'nova' && vendoFim) setVistas(new Set(f.daAba.map((m) => m.id)));
  }, [f.aba, vendoFim, assinatura]);
  return f.aba !== 'nova' || vendoFim ? 0 : f.daAba.filter((m) => !vistas.has(m.id) && m.id !== f.atual?.id).length;
}

export function Abas({ f }: { f: Controle }) {
  return (
    <div className="abas" role="tablist">
      {ABAS.map(([s, rotulo]) => (
        <button key={s} role="tab" aria-selected={f.aba === s} onClick={() => f.trocarAba(s)}>{rotulo} <b>{f.contagem(s)}</b></button>
      ))}
    </div>
  );
}

export function Retorno({ f }: { f: Controle }) {
  return (
    <div className="retorno">
      <span role="status">{f.feito}</span>
      {f.volta && <button disabled={f.ocupado} onClick={f.desfazer}>Desfazer</button>}
    </div>
  );
}

export function Notas({ m }: { m: Mensagem }) {
  return (
    <>
      {!m.nome && <p className="alerta-texto">Autor não identificado. Edite para incluir o nome.</p>}
      {m.destinoIncerto && <p className="alerta-texto">Destino não identificado: pode ser uma mensagem privada.</p>}
    </>
  );
}
export const detalhes = (m: Mensagem) =>
  [m.origem === 'pergunta' && 'Pergunta', m.exibidaEm && `no ar às ${hora(m.exibidaEm)}`].filter(Boolean).join(' · ');

/** Iniciais numa cor fixa por nome, para achar a pessoa de relance. */
export function Avatar({ nome }: { nome: string }) {
  const palavras = nome.trim().split(/\s+/);
  const iniciais = [palavras[0], palavras.length > 1 ? palavras.at(-1)! : ''].map((x) => Array.from(x)[0] ?? '').join('');
  const cor = Array.from(nome).reduce((t, c) => (t * 31 + c.codePointAt(0)!) % 360, 0);
  return <span className="av" aria-hidden="true" style={{ '--h': cor } as CSSProperties}>{iniciais.toUpperCase() || '?'}</span>;
}

export function Edicao({ f, m, r, p }: { f: Controle; m: Mensagem; r: Rascunho; p: PropsFila }) {
  const caixa = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (!f.querFoco(m) || !caixa.current) return;
    caixa.current.focus();
    caixa.current.setSelectionRange(r.texto.length, r.texto.length);
  }, []);
  return (
    <form className="edicao" onKeyDown={(e) => { if (e.key === 'Escape') f.rascunhar(m, null); }} onSubmit={async (e) => {
      e.preventDefault();
      // Só o que mudou, para não desfazer a correção de outra pessoa no outro campo.
      const mudou = {
        ...(r.nome !== r.original.nome && { nome: r.nome }),
        ...(r.texto !== r.original.texto && { texto: r.texto }),
      };
      if (!Object.keys(mudou).length || await p.acao({ acao: 'editar', id: m.id, ...mudou })) f.rascunhar(m, null);
    }}>
      <input aria-label="Nome" disabled={p.ocupado} value={r.nome} maxLength={100} placeholder="Nome de quem escreveu"
        onChange={(e) => f.rascunhar(m, { ...r, nome: e.target.value })} />
      <textarea ref={caixa} aria-label="Mensagem" disabled={p.ocupado} rows={4} value={r.texto} maxLength={2000} required
        onChange={(e) => f.rascunhar(m, { ...r, texto: e.target.value })} />
      <div className="acoes">
        <button className="principal" disabled={f.ocupado}>Salvar</button>
        <button type="button" onClick={() => f.rascunhar(m, null)}>Cancelar</button>
      </div>
    </form>
  );
}

/** Botões de uma mensagem. Clique duplo e tecla presa contam como um gesto só. */
export function Botoes({ f, m }: { f: Controle; m: Mensagem }) {
  const armada = f.estaArmada(m);
  if (f.aba === 'descartada') {
    return <div className="teclas uma"><button disabled={f.ocupado} onClick={() => f.mover(m, 'recuperar')}>Recuperar</button></div>;
  }
  return (
    <div className={f.aba === 'guardada' ? 'teclas tres' : 'teclas'}>
      <button className={armada ? 'alerta' : 'principal'} disabled={f.ocupado}
        onKeyDown={(e) => { if (e.repeat) e.preventDefault(); }}
        onClick={(e) => {
          if (e.detail > 1) return;
          const t = e.currentTarget.closest('li')?.querySelector('.texto');
          f.exibir(m, e.detail === 0 || (!!t && t.scrollHeight > t.clientHeight + 1));
        }}>
        {armada ? 'Confirmar' : 'Colocar no ar'}
      </button>
      {f.aba !== 'guardada' && <button disabled={f.ocupado} onClick={(e) => { if (e.detail < 2) f.mover(m, 'guardar'); }}>Guardar</button>}
      <button onClick={() => f.editar(m)}>Editar</button>
      <button disabled={f.ocupado} onClick={(e) => { if (e.detail < 2) f.mover(m, 'descartar'); }}>Descartar</button>
    </div>
  );
}

export function Atalhos() {
  return (
    <dl className="atalhos">
      <dt>↑ ↓</dt><dd>escolher a mensagem</dd>
      <dt>Enter</dt><dd>ver a prévia; de novo, colocar no ar</dd>
      <dt>Esc</dt><dd>desistir da prévia</dd>
      <dt>G</dt><dd>guardar</dd>
      <dt>D</dt><dd>descartar</dd>
      <dt>E</dt><dd>editar</dd>
    </dl>
  );
}

export function Aviso({ erro, fechar }: { erro: string; fechar: () => void }) {
  return erro ? <div className="erro" role="alert"><span>{erro}</span><button onClick={fechar}>Fechar</button></div> : null;
}
