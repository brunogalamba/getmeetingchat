import { useEffect, useRef, useState } from 'react';
import { Abas, Avatar, Botoes, detalhes, Edicao, hora, Notas, Retorno, useFila, useNovas, VAZIO, type PropsFila } from './partes.tsx';

/** Fila do operador: todas à vista, cada uma com seus botões. */
export default function Lista(p: PropsFila) {
  const f = useFila(p, false);
  const fim = useRef<HTMLDivElement>(null);
  const escolhida = useRef<HTMLLIElement>(null);
  const [vendoFim, setVendoFim] = useState(true);
  const novas = useNovas(f, vendoFim);

  useEffect(() => {
    const o = new IntersectionObserver(([e]) => setVendoFim(e.isIntersecting));
    o.observe(fim.current!);
    return () => o.disconnect();
  }, []);

  // Só o teclado rola a lista; clicar nunca a move.
  useEffect(() => {
    const rolar = (e: KeyboardEvent) => {
      if (e.key.startsWith('Arrow')) requestAnimationFrame(() => escolhida.current?.scrollIntoView({ block: 'nearest' }));
    };
    document.addEventListener('keyup', rolar);
    return () => document.removeEventListener('keyup', rolar);
  }, []);

  return (
    <>
      <Abas f={f} />
      <div className="rolagem">
        {!f.daAba.length && <p className="vazio">{VAZIO[f.aba]}</p>}
        <ul className="linhas">
          {f.daAba.map((m) => {
            const r = f.rascunho(m);
            const e = m.id === f.atual?.id;
            return (
              <li key={m.id} ref={e ? escolhida : undefined} data-mensagem={m.id} aria-current={e}
                className={f.estaArmada(m) ? 'armada' : undefined}
                onClick={(ev) => { if (!(ev.target as Element).closest('button, input, textarea')) f.escolher(m.id); }}>
                <time>{hora(m.chegouEm)}</time>
                {r ? <Edicao f={f} m={m} r={r} p={p} /> : (
                  <>
                    <div className="conteudo">
                      <div><Avatar nome={m.nome} /><span className="nome">{m.nome || 'Sem nome'}</span> <span className="fraco">{detalhes(m)}</span></div>
                      <p className="texto">{m.texto}</p>
                      <Notas m={m} />
                    </div>
                    <Botoes f={f} m={m} />
                  </>
                )}
              </li>
            );
          })}
        </ul>
        <div ref={fim} className="fim" />
      </div>
      <div className={f.feito || novas ? 'rodape' : 'rodape quieto'}>
        <Retorno f={f} />
        {novas > 0 && (
          <button className="principal" onClick={() => fim.current?.scrollIntoView({ block: 'end' })}>
            {novas === 1 ? '1 mensagem nova' : `${novas} mensagens novas`}
          </button>
        )}
      </div>
    </>
  );
}
