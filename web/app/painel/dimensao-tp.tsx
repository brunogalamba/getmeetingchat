import { useState } from 'react';

export default function DimensaoTp(p: { largura: number; ocupado: boolean; salvar: (largura: number) => void }) {
  const [cheia, setCheia] = useState(p.largura === 100);
  const [valor, setValor] = useState(String(p.largura === 100 ? 70 : p.largura));
  const escolhida = cheia ? 100 : Number(valor);

  return (
    <form className="dimensao" onSubmit={(e) => { e.preventDefault(); p.salvar(escolhida); }}>
      <label className="opcao">
        <input type="radio" name="dimensao" checked={cheia} onChange={() => setCheia(true)} />
        Preencher toda a tela
      </label>
      <label className="opcao">
        <input type="radio" name="dimensao" checked={!cheia} onChange={() => setCheia(false)} />
        Área de exibição personalizada
      </label>
      {!cheia && (
        <label className="campo">Largura da área (%, de 20 a 100)
          <input type="number" min={20} max={100} step={1} required value={valor} onChange={(e) => setValor(e.target.value)} />
        </label>
      )}
      <button className="principal" disabled={p.ocupado}>Salvar tamanho do TP</button>
      {escolhida !== p.largura ? <p className="alerta-texto">Alterações ainda não salvas.</p>
        : <p className="fraco">Vale na hora, em todas as telas de TP abertas.</p>}
    </form>
  );
}
