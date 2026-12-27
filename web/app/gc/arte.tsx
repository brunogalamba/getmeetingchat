import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { Cores, Modelo } from '../../lib/gc.ts';
import './arte.css';

const ALTURA_MAX = 0.225; // 40% de um quadro 16:9, em fração da largura
const LETRA_MAX = 2.5; // em centésimos da largura do quadro
const LETRA_MIN = 0.7;

/** O desenho do GC. O mesmo na saída do vMix e nas prévias; só muda a unidade `--u`. */
export default function Arte(p: { modelo: Modelo; cores: Cores; nome: string; texto: string; dentro: boolean }) {
  const palco = useRef<HTMLDivElement>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const caixa = useRef<HTMLDivElement>(null);

  // Reduz a letra até nome + mensagem caberem em 40% da altura.
  useLayoutEffect(() => {
    const quadro = palco.current!;
    let largura = 0;
    function ajustar() {
      const g = raiz.current, t = caixa.current;
      largura = quadro.clientWidth;
      if (!g || !t || !largura) return;
      t.style.maxHeight = 'none';
      let letra = LETRA_MAX;
      do {
        quadro.style.setProperty('--letra', String(letra));
        letra -= 0.1;
      } while (letra >= LETRA_MIN && g.offsetHeight > largura * ALTURA_MAX);
      // Texto absurdo (centenas de linhas): corta em vez de invadir a imagem.
      t.style.maxHeight = '';
    }
    ajustar();
    const o = new ResizeObserver(() => { if (quadro.clientWidth !== largura) ajustar(); });
    o.observe(quadro);
    return () => o.disconnect();
  }, [p.nome, p.texto, p.modelo]);

  const { nomeFundo, nomeTexto, textoFundo, textoTexto } = p.cores;
  const cores = { '--nome-fundo': nomeFundo, '--nome-texto': nomeTexto, '--texto-fundo': textoFundo, '--texto-texto': textoTexto };
  return (
    <div ref={palco} className="palco" style={cores as CSSProperties}>
      <div ref={raiz} className={`gc ${p.modelo}${p.dentro ? ' dentro' : ''}`}>
        {p.nome && <div className="gc-nome">{p.nome}</div>}
        <div ref={caixa} className="gc-texto">{p.texto}</div>
      </div>
    </div>
  );
}
