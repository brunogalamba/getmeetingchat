'use client';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Acesso } from '../../lib/tipos.ts';
import { dataHora, pedir } from './partes.tsx';

type AcessoComChave = Acesso & { chave: string };

export default function Moderadores(p: { base: string | null; sugerido: string; aoFalhar: (e: unknown) => void }) {
  const [lista, setLista] = useState<AcessoComChave[]>([]);
  const [numero, setNumero] = useState<string | null>(null); // null = ainda usando o sugerido
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [cancelar, setCancelar] = useState<string | null>(null);
  const { base, aoFalhar } = p;
  const sugerido = /^\d+$/.test(p.sugerido) ? p.sugerido : '';

  const carregar = useCallback(async () => {
    setLista((await pedir('/api/acessos')).acessos);
  }, []);
  useEffect(() => {
    carregar().catch(() => {}); // sem conexão o topo do painel já avisa
  }, [carregar]);

  async function fazer(fn: () => Promise<void>) {
    setOcupado(true);
    setAviso('');
    try {
      await fn();
      await carregar();
    } catch (e) {
      aoFalhar(e);
    }
    setOcupado(false);
  }

  async function copiar(a: AcessoComChave) {
    // Depois do #, o navegador não manda a chave no endereço dos pedidos.
    const link = `${base ?? location.origin}/moderador#${a.chave}`;
    try {
      await navigator.clipboard.writeText(link);
      setAviso('Link copiado. Mande em conversa privada: quem tiver o link pode colocar mensagens no ar.');
    } catch {
      setAviso(link);
    }
  }

  function criar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const form = e.currentTarget;
    fazer(async () => {
      const novo = await pedir('/api/acessos', 'POST', { numero: f.get('numero'), nome: f.get('nome'), horas: Number(f.get('horas')) });
      form.reset();
      setNumero(null);
      await copiar(novo);
    });
  }

  return (
    <>
      <p className="fraco">O moderador escolhe o que vai ao ar, só na reunião do link. Não vê configurações nem outras reuniões.</p>
      <form onSubmit={criar}>
        <div className="config">
          <label className="campo">Número da reunião
            <input name="numero" inputMode="numeric" required maxLength={20} value={numero ?? sugerido} onChange={(e) => setNumero(e.target.value)} />
          </label>
          <label className="campo">Para quem (opcional)<input name="nome" maxLength={60} /></label>
          <label className="campo">Validade
            <select name="horas" defaultValue="24"><option value="24">24 horas</option><option value="168">7 dias</option></select>
          </label>
        </div>
        <button disabled={ocupado}>Criar link do moderador</button>
      </form>
      <p className="fraco texto" role="status">{aviso}</p>
      <ul className="acessos">
        {lista.map((a) => (
          <li key={a.id} data-acesso={a.id}>
            <span><strong>{a.nome || 'Moderador'}</strong> · {a.numero} · até {dataHora(a.expiraEm)}</span>
            <div className="acoes">
              <button onClick={() => copiar(a)}>Copiar link</button>
              {cancelar !== a.id ? <button onClick={() => setCancelar(a.id)}>Cancelar acesso</button> : (
                <>
                  <button className="perigo" disabled={ocupado} onClick={(e) => {
                    if (e.detail > 1) return;
                    fazer(async () => {
                      await pedir(`/api/acessos?id=${a.id}`, 'DELETE');
                      setCancelar(null);
                      setAviso('Acesso cancelado.');
                    });
                  }}>Cancelar de vez</button>
                  <button onClick={() => setCancelar(null)}>Manter</button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
