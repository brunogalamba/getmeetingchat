'use client';
import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { EstadoPublico, Mensagem, Situacao } from '../../lib/tipos.ts';

const ABAS: [Situacao, string][] = [
  ['nova', 'Novas'], ['guardada', 'Guardadas'], ['exibida', 'Exibidas'], ['descartada', 'Descartadas'],
];
const VAZIO: Record<Situacao, string> = {
  nova: 'Nenhuma mensagem nova. As próximas do chat aparecem aqui.',
  guardada: 'Nenhuma mensagem guardada.',
  exibida: 'Nenhuma mensagem foi ao ar ainda.',
  descartada: 'Nenhuma mensagem descartada.',
};
const hora = (n: number) => new Date(n).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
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

/** Trava, erros e pausa contra clique duplo, iguais para o operador e o moderador. */
export function useAcoes(acordar: RefObject<() => void>, aoExpirar: () => void) {
  const [ocupado, setOcupado] = useState(false);
  const [tirando, setTirando] = useState(false);
  const [erro, setErro] = useState('');
  const travado = useRef(false);
  // Aqui, e não na Fila, para sobreviver à troca e à exclusão de reuniões.
  const rascunhos: Rascunhos = useState({});

  function falhou(e: unknown) {
    if (e instanceof ErroApi && e.message === 'sessao') aoExpirar();
    else setErro(e instanceof ErroApi ? e.message : 'Sem conexão: a ação pode não ter sido feita. Confira e tente de novo.');
  }

  /** Uma ação por vez. A pausa no fim evita que um clique duplo atinja a mensagem seguinte. */
  async function agir(fn: () => Promise<unknown>): Promise<boolean> {
    if (travado.current) return false;
    travado.current = true;
    setOcupado(true);
    setErro('');
    let certo = true;
    try {
      await fn();
    } catch (e) {
      certo = false;
      falhou(e);
    }
    acordar.current();
    setTimeout(() => {
      travado.current = false;
      setOcupado(false);
    }, 500);
    return certo;
  }

  /** Fora da trava comum: tirar do ar não pode esperar outra ação terminar. */
  async function tirar(fn: () => Promise<unknown>) {
    setTirando(true);
    setErro('');
    await fn().catch(falhou);
    acordar.current();
    setTirando(false);
  }

  return { agir, tirar, falhou, ocupado, tirando, erro, limparErro: () => setErro(''), rascunhos };
}

export function Topo({ titulo, zoom, offline }: { titulo: string; zoom: { ok: boolean; texto: string }; offline: boolean }) {
  return (
    <header className="topo">
      <h1>{titulo}</h1>
      <div>
        <div className={zoom.ok ? 'situacao' : 'situacao ruim'}>{zoom.texto}</div>
        <div className={offline ? 'situacao ruim' : 'situacao'} role="status">
          {offline ? 'Servidor: sem conexão. Tentando de novo; o GC mantém o que está na tela.' : 'Servidor: conectado'}
        </div>
      </div>
    </header>
  );
}

export function NoArAgora(p: { estado: EstadoPublico; de?: string; oculto?: boolean; tirando: boolean; tirar: () => void }) {
  return (
    <section className={p.estado.visivel ? 'bloco noar ativo' : 'bloco noar'} aria-label="No ar agora">
      <div className="linha">
        <div className="conteudo">
          <h2>No ar agora</h2>
          {!p.estado.visivel ? <div className="fraco">Nada no ar.</div>
            : p.oculto ? <div className="fraco">Uma mensagem de outra reunião.</div> : (
              <>
                <div className="nome">{p.estado.nome || 'Sem nome'}</div>
                <p className="texto">{p.estado.texto}</p>
                {p.de && <div className="fraco">De: {p.de}</div>}
                <div className="fraco">{p.estado.restanteMs === null ? 'Fica no ar até você tirar.' : `Sai sozinho em ${Math.ceil(p.estado.restanteMs / 1000)} s`}</div>
              </>
            )}
        </div>
        <button className="perigo" disabled={!p.estado.visivel || p.oculto || p.tirando} onClick={p.tirar}>Tirar do ar</button>
      </div>
    </section>
  );
}

export function Fila(p: {
  reuniao: string;
  fila: Mensagem[];
  ocupado: boolean;
  rascunhos: Rascunhos;
  /** Envia a ação e diz se deu certo. */
  acao: (dados: Record<string, unknown> & { id: string; acao: string }) => Promise<boolean>;
}) {
  const { fila } = p;
  const [aba, setAba] = useState<Situacao>('nova');
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [rascunhos, setRascunhos] = p.rascunhos;
  const [mexeu, setMexeu] = useState(false);
  const armadoEm = useRef(0);

  const daAba = fila.filter((m) => m.situacao === aba);
  if (aba === 'exibida') daAba.sort((a, b) => (b.exibidaEm ?? 0) - (a.exibidaEm ?? 0));
  if (aba === 'descartada') daAba.reverse();

  // A lista se moveu (outra pessoa tratou uma mensagem ou começou outra sessão): segura os botões
  // um instante, para o clique que já estava a caminho não cair na mensagem errada.
  const ids = daAba.map((m) => m.id);
  const antes = useRef({ aba, ids });
  const assinatura = `${p.reuniao}|${ids.join('\n')}`;
  useLayoutEffect(() => {
    const moveu = antes.current.aba === aba && antes.current.ids.some((id, i) => ids[i] !== id);
    antes.current = { aba, ids };
    if (moveu) setMexeu(true);
  }, [aba, assinatura]);
  useEffect(() => {
    if (!mexeu) return;
    const t = setTimeout(() => setMexeu(false), 700);
    return () => clearTimeout(t);
  }, [mexeu, assinatura]);
  useEffect(() => setConfirmar(null), [p.reuniao]);
  const ocupado = p.ocupado || mexeu;

  function exibir(m: Mensagem) {
    const chave = `${p.reuniao}|${m.id}`;
    if (m.destinoIncerto && confirmar !== chave) {
      armadoEm.current = Date.now();
      return setConfirmar(chave);
    }
    // A confirmação precisa ser um segundo gesto, não a repetição do primeiro.
    if (m.destinoIncerto && Date.now() - armadoEm.current < 800) return;
    setConfirmar(null);
    p.acao({ acao: 'exibir', id: m.id, confirmado: m.destinoIncerto });
  }

  const rascunhar = (id: string, r: Rascunho | null) =>
    setRascunhos((todos) => {
      const { [id]: _, ...resto } = todos;
      return r ? { ...resto, [id]: r } : resto;
    });

  return (
    <>
      <div className="abas" role="tablist">
        {ABAS.map(([s, rotulo]) => (
          <button key={s} role="tab" aria-selected={aba === s} onClick={() => { setAba(s); setConfirmar(null); }}>
            {rotulo} ({fila.filter((m) => m.situacao === s).length})
          </button>
        ))}
      </div>

      {!daAba.length && <p className="fraco">{VAZIO[aba]}</p>}
      <ul className="lista">
        {daAba.map((m) => {
          const chave = `${p.reuniao}|${m.id}`;
          const r = rascunhos[chave];
          return (
            <li key={m.id} className="bloco" data-mensagem={m.id}>
              <div className="cabeca">
                <span className="nome">{m.nome || 'Sem nome'}</span>
                <span className="fraco">
                  {hora(m.chegouEm)}{m.origem === 'pergunta' && ' · Pergunta'}{m.exibidaEm && ` · no ar às ${hora(m.exibidaEm)}`}
                </span>
              </div>
              {!m.nome && <p className="alerta-texto">Autor não identificado. Edite para incluir o nome.</p>}
              {m.destinoIncerto && <p className="alerta-texto">Destino não identificado: pode ser uma mensagem privada.</p>}
              {r ? (
                <form style={{ display: 'grid', gap: 8 }} onSubmit={async (e) => {
                  e.preventDefault();
                  const mudou = {
                    ...(r.nome !== r.original.nome && { nome: r.nome }),
                    ...(r.texto !== r.original.texto && { texto: r.texto }),
                  };
                  if (!Object.keys(mudou).length || await p.acao({ acao: 'editar', id: m.id, ...mudou })) rascunhar(chave, null);
                }}>
                  <input aria-label="Nome" disabled={p.ocupado} value={r.nome} maxLength={100} onChange={(e) => rascunhar(chave, { ...r, nome: e.target.value })} />
                  <textarea aria-label="Mensagem" disabled={p.ocupado} rows={4} value={r.texto} maxLength={2000} required onChange={(e) => rascunhar(chave, { ...r, texto: e.target.value })} />
                  <div className="acoes">
                    <button className="principal" disabled={ocupado}>Salvar</button>
                    <button type="button" onClick={() => rascunhar(chave, null)}>Cancelar</button>
                  </div>
                </form>
              ) : (
                <>
                  <p className="texto">{m.texto}</p>
                  <div className="acoes">
                    {aba === 'descartada' ? (
                      <button disabled={ocupado} onClick={() => p.acao({ acao: 'recuperar', id: m.id })}>Recuperar</button>
                    ) : (
                      <>
                        <button className={confirmar === chave ? 'alerta' : 'principal'} disabled={ocupado}
                          onKeyDown={(e) => { if (e.repeat) e.preventDefault(); }}
                          onClick={(e) => { if (e.detail < 2) exibir(m); }}>
                          {confirmar === chave ? 'Confirmar: colocar no ar' : 'Colocar no ar'}
                        </button>
                        {aba !== 'guardada' && <button disabled={ocupado} onClick={() => p.acao({ acao: 'guardar', id: m.id })}>Guardar</button>}
                        <button onClick={() => rascunhar(chave, { nome: m.nome, texto: m.texto, original: { nome: m.nome, texto: m.texto } })}>Editar</button>
                        <button disabled={ocupado} onClick={() => p.acao({ acao: 'descartar', id: m.id })}>Descartar</button>
                      </>
                    )}
                  </div>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function Aviso({ erro, fechar }: { erro: string; fechar: () => void }) {
  return erro ? <div className="erro" role="alert" onClick={fechar}>{erro}</div> : null;
}
