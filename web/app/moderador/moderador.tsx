'use client';
import { useEffect, useRef, useState } from 'react';
import type { Mensagem, RespostaModerador } from '../../lib/tipos.ts';
import { Aviso, ErroApi, Fila, NoArAgora, pedir, Topo, useAcoes } from '../painel/partes.tsx';

function situacaoZoom(d: RespostaModerador): { ok: boolean; texto: string } {
  const s = d.sinal;
  if (!s || d.agora - s.em > 30_000 || s.estado === 'sem-reuniao') {
    return { ok: false, texto: 'Zoom: esta reunião não está sendo capturada agora. Se ela já começou, avise o operador.' };
  }
  if (s.estado !== 'capturando') return { ok: false, texto: 'Zoom: o chat não está aberto na captura. Avise o operador.' };
  return { ok: true, texto: 'Zoom: capturando esta reunião' };
}

export default function Moderador() {
  const [dados, setDados] = useState<RespostaModerador | null>(null);
  const [fila, setFila] = useState<Mensagem[]>([]);
  const [offline, setOffline] = useState(false);
  const [fim, setFim] = useState('');
  const chave = useRef('');
  const acordar = useRef<() => void>(() => {});
  const encerrar = () => setFim('Este link foi cancelado ou venceu. Peça um novo ao operador.');
  const { agir, tirar, ocupado, tirando, erro, limparErro, rascunhos } = useAcoes(acordar, encerrar);

  useEffect(() => {
    chave.current = location.hash.slice(1);
    if (!chave.current) return setFim('Link incompleto. Copie de novo o link inteiro ou peça outro ao operador.');
    let vivo = true;
    let relogio: ReturnType<typeof setTimeout>;
    let emCurso = false;
    let repetir = false;
    let intervalo = 1500;
    let reuniao: string | null = null;
    let versao = -1;

    async function consultar() {
      clearTimeout(relogio);
      if (!vivo) return;
      if (emCurso) {
        repetir = true;
        return;
      }
      emCurso = true;
      try {
        const q = new URLSearchParams({ versao: String(versao) });
        if (reuniao) q.set('reuniao', reuniao);
        const r: RespostaModerador = await pedir(`/api/moderador?${q}`, 'GET', undefined, chave.current);
        if (!vivo) return;
        setDados(r);
        if (r.mensagens) setFila(r.mensagens);
        reuniao = r.reuniao;
        versao = r.versao;
        setOffline(false);
        intervalo = 1500;
      } catch (e) {
        if (!vivo) return;
        if (e instanceof ErroApi && e.message === 'sessao') {
          vivo = false; // link sem validade: para de consultar
          return encerrar();
        }
        setOffline(true);
        intervalo = Math.min(intervalo * 1.5, 5000);
      } finally {
        emCurso = false;
      }
      const espera = repetir ? 0 : document.hidden ? 10_000 : intervalo;
      repetir = false;
      relogio = setTimeout(consultar, espera);
    }
    acordar.current = consultar;
    const aoVoltar = () => { if (!document.hidden) consultar(); };
    const aoTrocarLink = () => location.reload();
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('hashchange', aoTrocarLink);
    consultar();
    return () => {
      vivo = false;
      clearTimeout(relogio);
      document.removeEventListener('visibilitychange', aoVoltar);
      window.removeEventListener('hashchange', aoTrocarLink);
    };
  }, []);

  if (fim || !dados) {
    return (
      <main className="painel">
        <h1>Painel do Moderador</h1>
        <p role="status">{fim || (offline ? 'Sem conexão com o servidor. Tentando de novo…' : 'Carregando…')}</p>
      </main>
    );
  }

  const enviar = (corpo: object) => pedir('/api/moderador', 'POST', corpo, chave.current);
  return (
    <main className="painel">
      <Topo titulo="Painel do Moderador" zoom={situacaoZoom(dados)} offline={offline} />
      <NoArAgora estado={dados.estado} oculto={dados.estado.deOutra} tirando={tirando} tirar={() => tirar(() => enviar({ acao: 'tirar', exibicao: dados.estado.exibicao }))} />
      <div className="fraco">Reunião {dados.numero}</div>
      {dados.reuniao
        ? <Fila reuniao={dados.reuniao} fila={fila} ocupado={ocupado} rascunhos={rascunhos} acao={(d) => agir(() => enviar({ reuniao: dados.reuniao, ...d }))} />
        : <p className="fraco">Nenhuma mensagem ainda. Elas aparecem aqui assim que o chat da reunião começar.</p>}
      <Aviso erro={erro} fechar={limparErro} />
    </main>
  );
}
