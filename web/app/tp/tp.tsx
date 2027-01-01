'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { acompanhar, type Tela } from '../gc/no-ar.ts';

/** Abaixo disto (fração do menor lado), vale mais quebrar a palavra comprida do que encolher. */
const MINIMO_INTEIRA = 0.06;

/** Maior letra em que o bloco cabe na área, sem rolagem. */
function ajustar(area: HTMLElement, bloco: HTMLElement) {
  const cabe = () => bloco.offsetHeight <= area.clientHeight && bloco.scrollWidth <= bloco.clientWidth;
  const maior = () => {
    let de = 8;
    let ate = Math.round(Math.min(area.clientWidth, area.clientHeight) * 0.22);
    while (de < ate) {
      const meio = Math.ceil((de + ate) / 2);
      bloco.style.fontSize = `${meio}px`;
      if (cabe()) de = meio;
      else ate = meio - 1;
    }
    bloco.style.fontSize = `${de}px`;
    return de;
  };
  bloco.style.overflowWrap = 'normal';
  if (maior() < Math.min(area.clientWidth, area.clientHeight) * MINIMO_INTEIRA || !cabe()) {
    bloco.style.overflowWrap = 'anywhere';
    maior();
  }
}

export default function Tp({ chave, espelho }: { chave: string; espelho: boolean }) {
  const [tela, setTela] = useState<Tela | null>(null);
  const [tamanho, setTamanho] = useState(100);
  const area = useRef<HTMLDivElement>(null);
  const bloco = useRef<HTMLDivElement>(null);

  useEffect(() => acompanhar(
    chave,
    (alvo) => setTela((antes) => (JSON.stringify(antes) === JSON.stringify(alvo) ? antes : alvo)),
    (e) => setTamanho(e.tpTamanho),
  ), [chave]);

  useLayoutEffect(() => {
    const medir = () => { if (area.current && bloco.current) ajustar(area.current, bloco.current); };
    medir();
    // A fonte pode chegar depois do primeiro desenho e mudar as medidas.
    document.fonts.ready.then(medir);
    document.fonts.addEventListener('loadingdone', medir);
    window.addEventListener('resize', medir);
    return () => {
      document.fonts.removeEventListener('loadingdone', medir);
      window.removeEventListener('resize', medir);
    };
  }, [tela, tamanho]);

  return (
    <main className={espelho ? 'tp espelho' : 'tp'}>
      <div className="tp-area" ref={area} style={{ width: `${tamanho}%`, height: `${tamanho}%` }}>
        {tela && (
          <div className="tp-bloco" ref={bloco}>
            {tela.nome && <p className="tp-nome">{tela.nome}</p>}
            <p className="tp-texto">{tela.texto}</p>
          </div>
        )}
      </div>
    </main>
  );
}
