'use client';
import { useEffect, useState } from 'react';
import { MODELOS, type Cores, type Modelo } from '../../lib/gc.ts';
import type { EstadoPublico } from '../../lib/tipos.ts';
import Arte from './arte.tsx';

const DESLIZE = 450;

type Tela = { exibicao: string; nome: string; texto: string };

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export default function Gc({ chave }: { chave: string }) {
  const [tela, setTela] = useState<Tela | null>(null);
  const [dentro, setDentro] = useState(false);
  const [estilo, setEstilo] = useState<{ modelo: Modelo; cores: Cores }>({ modelo: 'classico', cores: MODELOS.classico.cores });

  useEffect(() => {
    let vivo = true;
    let relogio: ReturnType<typeof setTimeout>;
    let saida: ReturnType<typeof setTimeout>;
    let alvo: Tela | null = null;
    let atual: Tela | null = null;
    let encerrada = ''; // exibição que já cumpriu o tempo aqui, mesmo sem conexão
    let animando = false;
    const fonte = document.fonts.load("700 20px 'Archivo Variable'").catch(() => {});

    // Uma animação por vez: a atual sempre sai antes de a nova entrar.
    async function animar() {
      if (animando) return;
      animando = true;
      while (vivo && alvo?.exibicao !== atual?.exibicao) {
        if (atual) {
          setDentro(false);
          await espera(DESLIZE + 50);
          atual = null;
          setTela(null);
        }
        const proxima = alvo as Tela | null;
        if (proxima && vivo) {
          await Promise.race([fonte, espera(1000)]); // a fonte nunca segura o GC
          atual = proxima;
          setTela(proxima);
          await espera(60); // garante um quadro desenhado fora da tela antes do deslize
          setDentro(true);
          await espera(DESLIZE);
        }
      }
      animando = false;
    }

    function aplicar(e: EstadoPublico, demora: number) {
      setEstilo((antes) => (JSON.stringify(antes) === JSON.stringify({ modelo: e.modelo, cores: e.cores }) ? antes : { modelo: e.modelo, cores: e.cores }));
      clearTimeout(saida);
      // Saiu aqui pelo tempo antigo, durante uma queda, mas o operador aumentou o tempo: volta.
      if (e.exibicao === encerrada && (e.restanteMs === null || e.restanteMs - demora > 2000)) encerrada = '';
      if (e.visivel && e.exibicao && e.exibicao !== encerrada) {
        const exibicao = e.exibicao;
        alvo = { exibicao, nome: e.nome, texto: e.texto };
        if (e.restanteMs !== null) {
          saida = setTimeout(() => {
            encerrada = exibicao;
            alvo = null;
            animar();
          }, e.restanteMs);
        }
      } else alvo = null;
      animar();
    }

    let intervalo = 1000;
    async function consultar() {
      const inicio = Date.now();
      try {
        const r = await fetch('/api/gc', {
          headers: { Authorization: `Bearer ${chave}` }, cache: 'no-store', signal: AbortSignal.timeout(4000),
        });
        if (r.ok) {
          const e = await r.json();
          aplicar(e, Date.now() - inicio);
          intervalo = 1000;
        } else {
          console.error(`GC: ${(await r.json().catch(() => null))?.erro ?? `erro ${r.status}`}`);
          if (r.status === 401) {
            clearTimeout(saida);
            alvo = null;
            animar();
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
  }, [chave]);

  if (!tela) return null;
  return <Arte {...estilo} nome={tela.nome} texto={tela.texto} dentro={dentro} />;
}
