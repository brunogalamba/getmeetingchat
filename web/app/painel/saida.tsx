import { useState } from 'react';

export default function Saida(p: { segundos: number; ocupado: boolean; salvar: (segundos: number) => void }) {
  const [valor, setValor] = useState(String(p.segundos));

  return (
    <form className="dimensao" onSubmit={(e) => { e.preventDefault(); p.salvar(Number(valor)); }}>
      <label className="campo">Sai sozinho após (segundos, 0 = manual)
        <input type="number" min={0} max={3600} step={1} required value={valor} onChange={(e) => setValor(e.target.value)} />
      </label>
      <button className="principal" disabled={p.ocupado}>Salvar tempo</button>
      {Number(valor) !== p.segundos ? <p className="alerta-texto">Alterações ainda não salvas.</p>
        : <p className="fraco">Vale para o GC e o teleprompter, inclusive para o que já está no ar.</p>}
    </form>
  );
}
