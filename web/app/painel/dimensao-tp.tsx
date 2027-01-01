import { useRef, useState } from 'react';

export default function DimensaoTp(p: { tamanho: number; salvar: (tamanho: number) => Promise<void> }) {
  const [cheia, setCheia] = useState(p.tamanho === 100);
  const [valor, setValor] = useState(p.tamanho === 100 ? 70 : p.tamanho);
  const [visto, setVisto] = useState(p.tamanho);
  const fila = useRef(Promise.resolve());
  const escolhido = cheia ? 100 : valor;

  // Mudou no servidor (outra aba ou aparelho): o controle acompanha.
  if (p.tamanho !== visto) {
    setVisto(p.tamanho);
    if (p.tamanho !== 100) {
      setValor(p.tamanho);
      setCheia(false);
    } else if (valor !== 100) setCheia(true);
  }

  // Um envio por vez, na ordem em que foram feitos: o último ajuste é o que vale.
  const salvar = (tamanho: number) => { fila.current = fila.current.then(() => p.salvar(tamanho)); };

  return (
    <div className="dimensao">
      <label className="opcao">
        <input type="radio" name="dimensao" checked={cheia} onChange={() => { setCheia(true); salvar(100); }} />
        Preencher toda a tela
      </label>
      <label className="opcao">
        <input type="radio" name="dimensao" checked={!cheia} onChange={() => { setCheia(false); salvar(valor); }} />
        Área de exibição personalizada
      </label>
      {!cheia && (
        <label className="campo">Tamanho da área: {valor}%
          <input type="range" min={20} max={100} step={1} value={valor} onChange={(e) => setValor(Number(e.target.value))}
            // O onChange do React dispara durante o arraste; o evento "change" do navegador, só ao soltar.
            ref={(el) => {
              if (!el) return;
              const soltou = () => salvar(Number(el.value));
              el.addEventListener('change', soltou);
              return () => el.removeEventListener('change', soltou);
            }} />
        </label>
      )}
      {escolhido !== p.tamanho ? <p className="alerta-texto">Aplicando…</p>
        : <p className="fraco">Vale ao soltar o controle, em todas as telas de TP abertas.</p>}
    </div>
  );
}
