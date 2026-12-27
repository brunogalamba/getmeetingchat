'use client';
import { useState, type FormEvent } from 'react';

export default function Formulario() {
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function entrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const senha = new FormData(e.currentTarget).get('senha');
    setEnviando(true);
    setErro('');
    try {
      const r = await fetch('/api/entrar', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha }),
      });
      if (r.ok) return location.assign('/painel');
      setErro((await r.json()).erro);
    } catch {
      setErro('Sem conexão com o servidor. Tente de novo.');
    }
    setEnviando(false);
  }

  return (
    <form onSubmit={entrar} method="post" style={{ display: 'grid', gap: 12 }}>
      <label htmlFor="senha">Senha do painel</label>
      <input id="senha" name="senha" type="password" autoComplete="current-password" required autoFocus />
      <button className="principal" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
      <p role="alert" style={{ margin: 0, color: 'var(--alerta)' }}>{erro}</p>
    </form>
  );
}
