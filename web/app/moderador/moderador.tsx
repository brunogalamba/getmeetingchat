'use client';
import { useEffect, useRef, useState } from 'react';
import type { Mensagem, RespostaModerador } from '../../lib/tipos.ts';
import { Alertas, Atalhos, Aviso, ErroApi, INTERVALO_PAUSA, Monitor, Pausa, pedir, Sinais, useAcoes, usePausa, type Previa, type Sinal } from '../painel/partes.tsx';
import Credito from '../credito.tsx';
import Decisao from './decisao.tsx';

function situacaoZoom(d: RespostaModerador): Sinal {
  const s = d.sinal;
  if (!s || d.agora - s.em > 30_000 || s.estado === 'sem-reuniao') {
    return { ok: false, curto: 'Sem Zoom', texto: 'Zoom: esta reunião não está sendo capturada agora. Se ela já começou, avise o operador.' };
  }
  if (s.estado !== 'capturando') return { ok: false, curto: 'Chat fechado', texto: 'Zoom: o chat não está aberto na captura. Avise o operador.' };
  return { ok: true, curto: 'Zoom', texto: '' };
}

export default function Moderador() {
  const [dados, setDados] = useState<RespostaModerador | null>(null);
  const [fila, setFila] = useState<Mensagem[]>([]);
  const [offline, setOffline] = useState(false);
  const [fim, setFim] = useState('');
  const [previa, setPrevia] = useState<Previa>(null);
  const chave = useRef('');
  const acordar = useRef<() => void>(() => {});
  const encerrar = () => setFim('Este link foi cancelado ou venceu. Peça um novo ao operador.');
  const { agir, tirar, ocupado, tirando, erro, limparErro, rascunhos } = useAcoes(acordar, encerrar);

  const { pausado, emPausa, avaliar, continuar } = usePausa(acordar);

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
        if (avaliar(r.sinal, r.agora, !!r.mensagens)) repetir = true;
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
      const espera = repetir ? 0 : emPausa.current ? INTERVALO_PAUSA : document.hidden ? 10_000 : intervalo;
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
      <main className="espera">
        <h1>Painel do Moderador</h1>
        <p role="status">{fim || (offline ? 'Sem conexão com o servidor. Tentando de novo…' : 'Carregando…')}</p>
      </main>
    );
  }

  const enviar = (corpo: object) => pedir('/api/moderador', 'POST', corpo, chave.current);
  const tirarDoAr = () => tirar((nova) => enviar({ acao: 'tirar', exibicao: nova ?? dados.estado.exibicao }));
  if (pausado) {
    return (
      <Pausa noAr={dados.estado.visivel && !dados.estado.deOutra} tirando={tirando} tirar={tirarDoAr} continuar={continuar}>
        {offline && <p className="alerta-texto">Sem conexão com o servidor.</p>}
        <Aviso erro={erro} fechar={limparErro} />
      </Pausa>
    );
  }
  const zoom = situacaoZoom(dados);
  return (
    <main className="painel uma-por-vez">
      <header className="topo">
        <h1>Painel do Moderador</h1>
        <span className="fraco">Reunião {dados.numero}</span>
        <Sinais zoom={zoom} offline={offline} />
      </header>
      <Decisao reuniao={dados.reuniao ?? ''} fila={fila} ocupado={ocupado} rascunhos={rascunhos} aoArmar={setPrevia}
        avisos={`${zoom.texto}|${offline}`} acao={(d) => agir(() => enviar({ reuniao: dados.reuniao, ...d }), d.acao === 'exibir')} />
      <aside className="lado">
        <Monitor estado={dados.estado} previa={previa} oculto={dados.estado.deOutra} tirando={tirando}
          tirar={tirarDoAr} />
        <Credito />
        <Alertas zoom={zoom} offline={offline} />
        <Atalhos />
      </aside>
      <Aviso erro={erro} fechar={limparErro} />
    </main>
  );
}
