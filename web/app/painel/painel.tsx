'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Mensagem, RespostaPainel, Reuniao } from '../../lib/tipos.ts';
import Lista from './lista.tsx';
import Moderadores from './moderadores.tsx';
import { Alertas, Atalhos, Aviso, dataHora, ErroApi, Monitor, pedir, Sinais, useAcoes, type Previa, type Sinal } from './partes.tsx';

const nomeReuniao = (r: Reuniao) =>
  r.titulo || (r.numero === 'sem-numero' ? 'Reunião sem número' : `Reunião ${r.numero}`);

function situacaoZoom(d: RespostaPainel): Sinal {
  const s = d.sinal;
  const ruim = (curto: string, texto: string) => ({ ok: false, curto, texto: `Zoom: ${texto}` });
  if (!s || d.agora - s.em > 30_000) return ruim('Sem Zoom', 'sem sinal da extensão. Abra a reunião no Chrome e confira o GetMeetingChat.');
  if (s.estado === 'sem-reuniao') return ruim('Sem Zoom', 'nenhuma reunião aberta no Chrome.');
  if (s.estado === 'chat-fechado') return ruim('Chat fechado', 'chat fechado. Abra o chat na janela da reunião.');
  if (s.estado === 'chat-privado') return ruim('Chat privado', 'conversa privada aberta. Volte para a aba Todos do chat, senão as públicas não chegam.');
  if (!s.numero) return ruim('Zoom', 'capturando, mas sem identificar o número da reunião.');
  return { ok: true, curto: s.pendentes ? `Zoom, ${s.pendentes} na espera` : `Zoom ${s.numero}`, texto: '' };
}

export default function Painel({ chaveGc, baseGc }: { chaveGc: string; baseGc: string | null }) {
  const [dados, setDados] = useState<RespostaPainel | null>(null);
  const [lista, setLista] = useState<Reuniao[]>([]);
  const [fila, setFila] = useState<Mensagem[]>([]);
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [expirou, setExpirou] = useState(false);
  const [outra, setOutra] = useState<Reuniao | null>(null);
  const [previa, setPrevia] = useState<Previa>(null);

  // Valores lidos dentro do ciclo de consultas, fora do ritmo do React.
  const atual = useRef<string | null>(null);
  const versao = useRef(-1);
  const vistas = useRef<Record<string, number>>({});
  const agoraServidor = useRef(0);
  const proximaLista = useRef(0);
  const acordar = useRef<() => void>(() => {});
  const tituloAntes = useRef('');
  const { agir, tirar, falhou, ocupado, tirando, erro, limparErro, rascunhos } = useAcoes(acordar, () => setExpirou(true));

  const escolher = useCallback((id: string | null) => {
    // O que chegou até agora na reunião que estou deixando já foi visto.
    if (atual.current) vistas.current[atual.current] = Math.max(vistas.current[atual.current] ?? 0, agoraServidor.current);
    atual.current = id;
    versao.current = -1;
    proximaLista.current = 0;
    setEscolhida(id);
    setFila([]);
    setOutra(null);
    acordar.current();
  }, []);

  useEffect(() => {
    let vivo = true;
    let relogio: ReturnType<typeof setTimeout>;
    let emCurso = false;
    let repetir = false;
    let intervalo = 1500;

    const receberLista = (reunioes: Reuniao[]) => {
      setLista(reunioes);
      if (atual.current && !reunioes.some((r) => r.id === atual.current)) escolher(null);
      let nova: Reuniao | null = null;
      for (const r of reunioes) {
        const antes = vistas.current[r.id];
        if (r.id === atual.current || (antes === undefined && !atual.current)) vistas.current[r.id] = r.ultimaMensagem;
        else if (r.ultimaMensagem > (antes ?? 0) && !nova) nova = r;
      }
      if (!atual.current && reunioes.length) escolher(reunioes[0].id);
      else setOutra(nova);
    };

    async function consultar() {
      clearTimeout(relogio);
      if (emCurso) {
        repetir = true;
        return;
      }
      emCurso = true;
      const id = atual.current;
      // Sem reunião escolhida, procura a cada consulta para a primeira mensagem aparecer logo.
      const pedirLista = !id || Date.now() >= proximaLista.current;
      try {
        const q = new URLSearchParams({ versao: String(versao.current) });
        if (id) q.set('reuniao', id);
        if (pedirLista) q.set('lista', '1');
        const r: RespostaPainel = await pedir(`/api/painel?${q}`);
        if (!vivo) return;
        agoraServidor.current = r.agora;
        setDados(r);
        if (id === atual.current && r.mensagens) {
          setFila(r.mensagens);
          versao.current = r.versao;
        }
        if (pedirLista) {
          proximaLista.current = Date.now() + 10_000;
          receberLista(r.reunioes ?? []);
        }
        setOffline(false);
        setExpirou(false);
        intervalo = 1500;
      } catch (e) {
        if (!vivo) return;
        if (e instanceof ErroApi && e.message === 'sessao') setExpirou(true);
        else setOffline(true);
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
    document.addEventListener('visibilitychange', aoVoltar);
    consultar();
    return () => {
      vivo = false;
      clearTimeout(relogio);
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, [escolher]);

  /** Também fora da trava: o campo perde o foco no mesmo clique que aciona outro botão. */
  async function salvarTitulo(id: string, titulo: string) {
    await pedir('/api/reunioes', 'PATCH', { reuniao: id, titulo }).catch(falhou);
    proximaLista.current = 0;
    acordar.current();
  }

  const acao = ({ acao, ...resto }: Record<string, unknown> & { id: string; acao: string }) =>
    agir(() => {
      const corpo = { acao, reuniao: escolhida, ...resto };
      return acao === 'exibir' ? pedir('/api/estado', 'POST', corpo) : pedir('/api/mensagens', 'PATCH', corpo);
    });

  if (!dados) {
    return (
      <main className="espera">
        <h1>GetMeetingChat</h1>
        <p>{expirou ? <a href="/entrar">Sessão encerrada. Entrar de novo</a> : offline ? 'Sem conexão com o servidor. Tentando de novo…' : 'Carregando…'}</p>
      </main>
    );
  }

  const zoom = situacaoZoom(dados);
  const reuniao = lista.find((r) => r.id === escolhida) ?? null;
  const origemNoAr = lista.find((r) => r.id === dados.estado.reuniao);
  const avisos = [zoom.texto, offline, expirou, outra?.id].join('|');
  return (
    <main className="painel operador">
      <header className="topo">
        <h1>GetMeetingChat</h1>
        {reuniao && (
          <div className="reuniao">
            <select aria-label="Reunião" value={reuniao.id} onChange={(e) => escolher(e.target.value)}>
              {lista.map((r) => <option key={r.id} value={r.id}>{nomeReuniao(r)}{r.titulo && ` · ${r.numero}`} · {dataHora(r.inicio)}</option>)}
            </select>
            <input key={`${reuniao.id}|${reuniao.titulo}`} aria-label="Título" defaultValue={reuniao.titulo} maxLength={100} placeholder="Dê um título"
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              onFocus={(e) => { tituloAntes.current = e.target.value; }}
              onBlur={(e) => { if (e.target.value !== tituloAntes.current) salvarTitulo(reuniao.id, e.target.value.trim()); }} />
          </div>
        )}
        <Sinais zoom={zoom} offline={offline} />
      </header>

      <section className="fila" aria-label="Mensagens">
        {reuniao
          ? <Lista reuniao={reuniao.id} fila={fila} ocupado={ocupado} rascunhos={rascunhos} acao={acao} aoArmar={setPrevia} avisos={avisos} />
          : <p className="vazio">Nenhuma reunião ainda. Ela aparece aqui quando a extensão enviar a primeira mensagem.</p>}
      </section>

      <aside className="lado">
        <Monitor estado={dados.estado} previa={previa} tirando={tirando}
          de={dados.estado.reuniao !== escolhida && origemNoAr ? nomeReuniao(origemNoAr) : undefined}
          tirar={() => tirar(() => pedir('/api/estado', 'POST', { acao: 'tirar' }))} />
        <Alertas zoom={zoom} offline={offline}>
          {expirou && <p>Sua sessão encerrou. <a href="/entrar">Entrar de novo</a></p>}
          {outra && (
            <p>
              Chegou mensagem em outra reunião: {nomeReuniao(outra)}, início {dataHora(outra.inicio)}.
              <button onClick={() => escolher(outra.id)}>Ver essa reunião</button>
            </p>
          )}
          {reuniao?.numero === 'sem-numero' && <p>O número desta reunião não foi identificado. Mensagens de reuniões diferentes podem estar misturadas aqui.</p>}
        </Alertas>
        <details>
          <summary>Aparência e tempo do GC</summary>
          <Configuracoes key={`${dados.config.cor}|${dados.config.segundos}`} cor={dados.config.cor} segundos={dados.config.segundos}
            ocupado={ocupado} salvar={(c) => agir(() => pedir('/api/estado', 'POST', { acao: 'configurar', ...c }))} />
        </details>
        <details>
          <summary>Moderadores</summary>
          <Moderadores base={baseGc} sugerido={dados.sinal?.numero ?? reuniao?.numero ?? ''} aoFalhar={falhou} />
        </details>
        <details>
          <summary>Links do GC e histórico</summary>
          <Links chaveGc={chaveGc} baseGc={baseGc} />
          {reuniao && (
            <div className="acoes">
              <button onClick={() => { location.href = `/api/exportar?reuniao=${reuniao.id}`; }}>Baixar JSON</button>
              <Apagar key={reuniao.id} nome={nomeReuniao(reuniao)} ocupado={ocupado} apagar={async () => {
                if (await agir(() => pedir(`/api/reunioes?reuniao=${reuniao.id}`, 'DELETE'))) escolher(null);
              }} />
            </div>
          )}
        </details>
        <Atalhos />
      </aside>

      <Aviso erro={erro} fechar={limparErro} />
    </main>
  );
}

function Configuracoes(p: { cor: string; segundos: number; ocupado: boolean; salvar: (c: { cor: string; segundos: number }) => void }) {
  const [cor, setCor] = useState(p.cor);
  const [segundos, setSegundos] = useState(String(p.segundos));
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(cor.slice(i, i + 2), 16));
  return (
    <form onSubmit={(e) => { e.preventDefault(); p.salvar({ cor, segundos: Number(segundos) }); }}>
      <div className="config">
        <label className="campo">Cor da faixa<input type="color" value={cor} onChange={(e) => setCor(e.target.value)} /></label>
        <label className="campo">Sai sozinho após (s, 0 = manual)
          <input type="number" min={0} max={3600} step={1} required value={segundos} onChange={(e) => setSegundos(e.target.value)} />
        </label>
      </div>
      {g > 120 && g > r * 1.5 && g > b * 1.5 && <p className="alerta-texto">Verde na faixa pode sumir no recorte do vMix.</p>}
      <button disabled={p.ocupado}>Salvar configurações</button>
      {cor !== p.cor || Number(segundos) !== p.segundos
        ? <p className="alerta-texto">Alterações ainda não salvas.</p>
        : <p className="fraco">Vale na hora, inclusive para o que já está no ar.</p>}
    </form>
  );
}

function Links({ chaveGc, baseGc }: { chaveGc: string; baseGc: string | null }) {
  const [copiado, setCopiado] = useState('');
  async function copiar(sufixo: string) {
    const link = `${baseGc ?? location.origin}/gc?chave=${encodeURIComponent(chaveGc)}${sufixo}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiado('Link copiado. Não divulgue: quem tiver o link vê o GC.');
    } catch {
      setCopiado(link);
    }
  }
  return (
    <>
      <div className="acoes">
        <button onClick={() => copiar('')}>Copiar link com fundo verde</button>
        <button onClick={() => copiar('&fundo=transparente')}>Copiar link transparente</button>
      </div>
      <p className="fraco texto" role="status">{copiado}</p>
    </>
  );
}

function Apagar(p: { nome: string; ocupado: boolean; apagar: () => void }) {
  const [aberto, setAberto] = useState(false);
  if (!aberto) return <button onClick={() => setAberto(true)}>Apagar esta reunião</button>;
  return (
    <div className="aviso">
      <span>Apagar {p.nome} e todas as mensagens? Não dá para desfazer. Baixe o JSON antes se quiser guardar o histórico.</span>
      <div className="acoes">
        <button className="perigo" disabled={p.ocupado} onClick={p.apagar}>Apagar de vez</button>
        <button onClick={() => setAberto(false)}>Cancelar</button>
      </div>
    </div>
  );
}
