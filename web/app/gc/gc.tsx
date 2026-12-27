'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { EstadoPublico } from '../../lib/tipos.ts';

const DESLIZE = 450;
const ALTURA_MAX = 0.225; // 40% de um quadro 16:9, em fração da largura
const LETRA_MAX = 2.5; // vw
const LETRA_MIN = 0.7;

type Tela = { exibicao: string; nome: string; texto: string };

function corDoNome(cor: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(cor.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#000' : '#fff';
}

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export default function Gc({ chave }: { chave: string }) {
  const [tela, setTela] = useState<Tela | null>(null);
  const [dentro, setDentro] = useState(false);
  const [cor, setCor] = useState('#0b57d0');
  const raiz = useRef<HTMLDivElement>(null);
  const caixa = useRef<HTMLDivElement>(null);

  // Reduz a letra até nome + mensagem caberem em 40% da altura.
  useLayoutEffect(() => {
    if (!tela || !raiz.current || !caixa.current) return;
    caixa.current.style.maxHeight = '';
    let letra = LETRA_MAX;
    do {
      caixa.current.style.fontSize = `${letra}vw`;
      letra -= 0.1;
    } while (letra >= LETRA_MIN && raiz.current.offsetHeight > innerWidth * ALTURA_MAX);
    // Texto absurdo (centenas de linhas): corta em vez de invadir a imagem.
    caixa.current.style.maxHeight = '19vw';
  }, [tela]);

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

    function aplicar(e: EstadoPublico) {
      setCor(e.cor);
      clearTimeout(saida);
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
      try {
        const r = await fetch('/api/gc', {
          headers: { Authorization: `Bearer ${chave}` }, cache: 'no-store', signal: AbortSignal.timeout(4000),
        });
        if (r.ok) {
          aplicar(await r.json());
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
  return (
    <div ref={raiz} className={dentro ? 'gc dentro' : 'gc'}>
      {tela.nome && <div className="gc-nome" style={{ background: cor, color: corDoNome(cor) }}>{tela.nome}</div>}
      <div ref={caixa} className="gc-texto">{tela.texto}</div>
    </div>
  );
}
