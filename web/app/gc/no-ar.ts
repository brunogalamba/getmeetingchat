import type { EstadoPublico } from '../../lib/tipos.ts';

export type Tela = { exibicao: string; nome: string; texto: string };

/**
 * Acompanha o que está no ar, para o GC e o TP: consulta o servidor, conta o tempo
 * de saída e, sem internet, mantém o que está na tela. Devolve a função que encerra.
 */
export function acompanhar(chave: string, aoMudar: (alvo: Tela | null) => void, aoReceber?: (e: EstadoPublico) => void) {
  let vivo = true;
  let relogio: ReturnType<typeof setTimeout>;
  let saida: ReturnType<typeof setTimeout>;
  let encerrada = ''; // exibição que já cumpriu o tempo aqui, mesmo sem conexão
  let intervalo = 1000;

  function aplicar(e: EstadoPublico, demora: number) {
    aoReceber?.(e);
    clearTimeout(saida);
    // Saiu aqui pelo tempo antigo, durante uma queda, mas o operador aumentou o tempo: volta.
    if (e.exibicao === encerrada && (e.restanteMs === null || e.restanteMs - demora > 2000)) encerrada = '';
    if (!e.visivel || !e.exibicao || e.exibicao === encerrada) return aoMudar(null);
    const exibicao = e.exibicao;
    if (e.restanteMs !== null) {
      saida = setTimeout(() => {
        encerrada = exibicao;
        aoMudar(null);
      }, e.restanteMs);
    }
    aoMudar({ exibicao, nome: e.nome, texto: e.texto });
  }

  async function consultar() {
    const inicio = Date.now();
    try {
      const r = await fetch('/api/gc', {
        headers: { Authorization: `Bearer ${chave}` }, cache: 'no-store', signal: AbortSignal.timeout(4000),
      });
      if (r.ok) {
        const e = await r.json();
        if (!vivo) return;
        aplicar(e, Date.now() - inicio);
        intervalo = 1000;
      } else {
        console.error(`GC: ${(await r.json().catch(() => null))?.erro ?? `erro ${r.status}`}`);
        if (r.status === 401) {
          clearTimeout(saida);
          aoMudar(null);
        }
        intervalo = Math.min(intervalo * 1.5, 5000);
      }
    } catch {
      // Sem internet: mantém o que está na tela. O tempo de saída continua correndo.
      intervalo = Math.min(intervalo * 1.5, 5000);
    }
    if (vivo) relogio = setTimeout(consultar, intervalo);
  }
  consultar();

  return () => {
    vivo = false;
    clearTimeout(relogio);
    clearTimeout(saida);
  };
}
