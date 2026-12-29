import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { Abas, Avatar, Botoes, detalhes, Edicao, hora, Notas, Retorno, useFila, useNovas, VAZIO, type PropsFila } from '../painel/partes.tsx';

const tamanho = (n: number) => (n <= 70 ? 'g' : n <= 180 ? 'm' : n <= 480 ? 'p' : 'pp');

/** Fila do moderador: uma mensagem grande por vez, com a lista resumida ao lado. */
export default function Decisao(p: PropsFila) {
  const f = useFila(p, true);
  const [verFila, setVerFila] = useState(false);
  const fechar = useRef<HTMLButtonElement>(null);
  const abrir = useRef<HTMLButtonElement>(null);
  const jaAbriu = useRef(false);
  useEffect(() => {
    if (verFila) fechar.current?.focus();
    else if (jaAbriu.current) abrir.current?.focus();
    jaAbriu.current = verFila;
  }, [verFila]);
  /** Depois do clique o Enter volta a ser da mensagem em decisão, e não do botão clicado. */
  const ir = (e: MouseEvent<HTMLButtonElement>, id?: string) => {
    if (e.detail > 0) e.currentTarget.blur();
    f.escolher(id);
  };
  const total = f.daAba.length;
  const novas = useNovas(f, f.pos >= total - 1);
  const m = f.atual;
  const r = m && f.rascunho(m);
  const aviso = novas === 1 ? '1 nova no fim' : `${novas} novas no fim`;

  return (
    <>
      <section className={verFila ? 'resumo aberto' : 'resumo'} aria-label="Fila de mensagens">
        <button ref={fechar} className="fechar" onClick={() => setVerFila(false)}>Voltar para a mensagem</button>
        <Abas f={f} />
        <ul>
          {f.daAba.map((x) => (
            <li key={x.id}>
              <button aria-current={x.id === m?.id} onClick={(e) => { ir(e, x.id); setVerFila(false); }}>
                <b>{x.nome || 'Sem nome'}</b><time>{hora(x.chegouEm)}</time>
                <span>{x.destinoIncerto ? 'Pode ser privada: ' : x.origem === 'pergunta' ? 'Pergunta: ' : ''}{x.texto}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="chegou" aria-hidden="true">{novas ? aviso : ''}</p>
      </section>

      <section className="centro" aria-label="Mensagem em decisão" inert={verFila}>
        <p className="so-leitor" role="status">{novas ? aviso : ''}</p>
        {!m ? <p className="vazio">{VAZIO[f.aba]}</p> : (
          <>
            <div className="passo">
              <button aria-label="Mensagem anterior" disabled={f.pos === 0} onClick={(e) => ir(e, f.daAba[f.pos - 1]?.id)}>←</button>
              <button ref={abrir} onClick={() => setVerFila(true)}>{f.pos + 1} de {total}{novas ? `, ${aviso}` : <span className="so-cel">, ver fila</span>}</button>
              <button aria-label="Próxima mensagem" disabled={f.pos === total - 1} onClick={(e) => ir(e, f.daAba[f.pos + 1]?.id)}>→</button>
            </div>
            {/* A chave recria os botões a cada mensagem: o foco não passa de uma para a outra. */}
            <article key={m.id} data-mensagem={m.id}>
              <header><Avatar nome={m.nome} /><span className="nome">{m.nome || 'Sem nome'}</span> <span className="fraco">{[hora(m.chegouEm), detalhes(m)].filter(Boolean).join(' · ')}</span></header>
              <Notas m={m} />
              {r ? <Edicao f={f} m={m} r={r} p={p} /> : (
                <>
                  <p className={`texto fala ${tamanho(m.texto.length)}`} tabIndex={0}>{m.texto}</p>
                  <Botoes f={f} m={m} />
                </>
              )}
            </article>
          </>
        )}
        <Retorno f={f} />
      </section>
    </>
  );
}
