'use client';
import { useEffect, useState } from 'react';
import { MODELOS, type Cores, type Modelo } from '../../lib/gc.ts';
import Arte from './arte.tsx';
import { acompanhar, type Tela } from './no-ar.ts';

const DESLIZE = 450;

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export default function Gc({ chave }: { chave: string }) {
  const [tela, setTela] = useState<Tela | null>(null);
  const [dentro, setDentro] = useState(false);
  const [estilo, setEstilo] = useState<{ modelo: Modelo; cores: Cores }>({ modelo: 'classico', cores: MODELOS.classico.cores });

  useEffect(() => {
    let vivo = true;
    let alvo: Tela | null = null;
    let atual: Tela | null = null;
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

    const parar = acompanhar(
      chave,
      (proximo) => {
        alvo = proximo;
        animar();
      },
      (e) => setEstilo((antes) => (JSON.stringify(antes) === JSON.stringify({ modelo: e.modelo, cores: e.cores }) ? antes : { modelo: e.modelo, cores: e.cores })),
    );
    return () => {
      vivo = false;
      parar();
    };
  }, [chave]);

  if (!tela) return null;
  return <Arte {...estilo} nome={tela.nome} texto={tela.texto} dentro={dentro} />;
}
