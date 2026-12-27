'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Mensagem, RespostaPainel, Reuniao, Situacao } from '../../lib/tipos.ts';

const ABAS: [Situacao, string][] = [
  ['nova', 'Novas'], ['guardada', 'Guardadas'], ['exibida', 'Exibidas'], ['descartada', 'Descartadas'],
];
const VAZIO: Record<Situacao, string> = {
  nova: 'Nenhuma mensagem nova. As próximas do chat aparecem aqui.',
  guardada: 'Nenhuma mensagem guardada.',
  exibida: 'Nenhuma mensagem foi ao ar ainda.',
  descartada: 'Nenhuma mensagem descartada.',
};
const hora = (n: number) => new Date(n).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dataHora = (n: number) =>
  new Date(n).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const nomeReuniao = (r: Reuniao) =>
  r.titulo || (r.numero === 'sem-numero' ? 'Reunião sem número' : `Reunião ${r.numero}`);

type Rascunho = { nome: string; texto: string };

class ErroApi extends Error {}

async function pedir(url: string, metodo = 'GET', dados?: unknown) {
  const r = await fetch(url, {
    method: metodo, cache: 'no-store', signal: AbortSignal.timeout(8000),
    headers: dados ? { 'Content-Type': 'application/json' } : undefined,
    body: dados ? JSON.stringify(dados) : undefined,
  });
  if (r.status === 401) throw new ErroApi('sessao');
  const j = await r.json();
  if (!r.ok) throw new ErroApi(j.erro);
  return j;
}

function situacaoZoom(d: RespostaPainel): { ok: boolean; texto: string } {
  const s = d.sinal;
  if (!s || d.agora - s.em > 30_000) {
    return { ok: false, texto: 'Zoom: sem sinal da extensão. Abra a reunião no Chrome e confira o GetMeetingChat.' };
  }
  if (s.estado === 'sem-reuniao') return { ok: false, texto: 'Zoom: nenhuma reunião aberta no Chrome.' };
  if (s.estado === 'chat-fechado') return { ok: false, texto: 'Zoom: chat fechado. Abra o chat na janela da reunião.' };
  if (s.estado === 'chat-privado') return { ok: false, texto: 'Zoom: conversa privada aberta. Volte para a aba Todos do chat, senão as públicas não chegam.' };
  if (!s.numero) return { ok: false, texto: 'Zoom: capturando, mas sem identificar o número da reunião.' };
  return { ok: true, texto: `Zoom: capturando a reunião ${s.numero}${s.pendentes ? `, ${s.pendentes} aguardando envio` : ''}` };
}

export default function Painel({ chaveGc, baseGc }: { chaveGc: string; baseGc: string | null }) {
  const [dados, setDados] = useState<RespostaPainel | null>(null);
  const [lista, setLista] = useState<Reuniao[]>([]);
  const [fila, setFila] = useState<Mensagem[]>([]);
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const [aba, setAba] = useState<Situacao>('nova');
  const [offline, setOffline] = useState(false);
  const [expirou, setExpirou] = useState(false);
  const [erro, setErro] = useState('');
  const [outra, setOutra] = useState<Reuniao | null>(null);
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [rascunhos, setRascunhos] = useState<Record<string, Rascunho>>({});
  const [ocupado, setOcupado] = useState(false);

  // Valores lidos dentro do ciclo de consultas, fora do ritmo do React.
  const atual = useRef<string | null>(null);
  const versao = useRef(-1);
  const vistas = useRef<Record<string, number>>({});
  const agoraServidor = useRef(0);
  const proximaLista = useRef(0);
  const acordar = useRef<() => void>(() => {});
  const travado = useRef(false);
  const armadoEm = useRef(0);
  const tituloAntes = useRef('');
  const [tirando, setTirando] = useState(false);

  const escolher = useCallback((id: string | null) => {
    // Atividade causada por mim na reunião que estou deixando não é mensagem nova.
    if (atual.current) vistas.current[atual.current] = Math.max(vistas.current[atual.current] ?? 0, agoraServidor.current);
    atual.current = id;
    versao.current = -1;
    proximaLista.current = 0;
    setEscolhida(id);
    setFila([]);
    setConfirmar(null);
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
        if (r.id === atual.current || (antes === undefined && !atual.current)) vistas.current[r.id] = r.ultimaAtividade;
        else if (r.ultimaAtividade > (antes ?? 0) && !nova) nova = r;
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

  /** Uma ação por vez. A pausa no fim evita que um clique duplo atinja a mensagem seguinte. */
  async function agir(fn: () => Promise<unknown>): Promise<boolean> {
    if (travado.current) return false;
    travado.current = true;
    setOcupado(true);
    setErro('');
    let certo = true;
    try {
      await fn();
    } catch (e) {
      certo = false;
      falhou(e);
    }
    acordar.current();
    setTimeout(() => {
      travado.current = false;
      setOcupado(false);
    }, 500);
    return certo;
  }

  function falhou(e: unknown) {
    if (e instanceof ErroApi && e.message === 'sessao') setExpirou(true);
    else setErro(e instanceof ErroApi ? e.message : 'Sem conexão: a ação pode não ter sido feita. Confira e tente de novo.');
  }

  /** Fora da trava comum: tirar do ar não pode esperar outra ação terminar. */
  async function tirar() {
    setTirando(true);
    setErro('');
    await pedir('/api/estado', 'POST', { acao: 'tirar' }).catch(falhou);
    acordar.current();
    setTirando(false);
  }

  /** Também fora da trava: o campo perde o foco no mesmo clique que aciona outro botão. */
  async function salvarTitulo(id: string, titulo: string) {
    await pedir('/api/reunioes', 'PATCH', { reuniao: id, titulo }).catch(falhou);
    proximaLista.current = 0;
    acordar.current();
  }

  const mudar = (m: Mensagem, acao: string) =>
    agir(() => pedir('/api/mensagens', 'PATCH', { reuniao: escolhida, id: m.id, acao }));

  function exibir(m: Mensagem) {
    if (m.destinoIncerto && confirmar !== m.id) {
      armadoEm.current = Date.now();
      return setConfirmar(m.id);
    }
    // A confirmação precisa ser um segundo gesto, não a repetição do primeiro.
    if (m.destinoIncerto && Date.now() - armadoEm.current < 800) return;
    setConfirmar(null);
    agir(() => pedir('/api/estado', 'POST', { acao: 'exibir', reuniao: escolhida, id: m.id, confirmado: m.destinoIncerto }));
  }

  const rascunhar = (id: string, r: Rascunho | null) =>
    setRascunhos((todos) => {
      const { [id]: _, ...resto } = todos;
      return r ? { ...resto, [id]: r } : resto;
    });

  if (!dados) {
    return (
      <main className="painel">
        <h1>GetMeetingChat</h1>
        <p>{expirou ? <a href="/entrar">Sessão encerrada. Entrar de novo</a> : offline ? 'Sem conexão com o servidor. Tentando de novo…' : 'Carregando…'}</p>
      </main>
    );
  }

  const zoom = situacaoZoom(dados);
  const reuniao = lista.find((r) => r.id === escolhida) ?? null;
  const origemNoAr = lista.find((r) => r.id === dados.estado.reuniao);
  const daAba = fila.filter((m) => m.situacao === aba);
  if (aba === 'exibida') daAba.sort((a, b) => (b.exibidaEm ?? 0) - (a.exibidaEm ?? 0));
  if (aba === 'descartada') daAba.reverse();

  return (
    <main className="painel">
      <header className="topo">
        <h1>GetMeetingChat</h1>
        <div>
          <div className={zoom.ok ? 'situacao' : 'situacao ruim'}>{zoom.texto}</div>
          <div className={offline ? 'situacao ruim' : 'situacao'} role="status">
            {offline ? 'Servidor: sem conexão. Tentando de novo; o GC mantém o que está na tela.' : 'Servidor: conectado'}
          </div>
        </div>
      </header>

      {expirou && <div className="aviso" role="alert"><span>Sua sessão encerrou.</span><a href="/entrar">Entrar de novo</a></div>}

      <section className={dados.estado.visivel ? 'bloco noar ativo' : 'bloco noar'} aria-label="No ar agora">
        <div className="linha">
          <div className="conteudo">
            <h2>No ar agora</h2>
            {dados.estado.visivel ? (
              <>
                <div className="nome">{dados.estado.nome || 'Sem nome'}</div>
                <p className="texto">{dados.estado.texto}</p>
                {dados.estado.reuniao !== escolhida && origemNoAr && <div className="fraco">De: {nomeReuniao(origemNoAr)}</div>}
                <div className="fraco">{dados.estado.restanteMs === null ? 'Fica no ar até você tirar.' : `Sai sozinho em ${Math.ceil(dados.estado.restanteMs / 1000)} s`}</div>
              </>
            ) : <div className="fraco">Nada no ar.</div>}
          </div>
          <button className="perigo" disabled={!dados.estado.visivel || tirando}
            onClick={tirar}>Tirar do ar</button>
        </div>
      </section>

      {outra && (
        <div className="aviso" role="status">
          <span>Chegou mensagem em outra reunião: {nomeReuniao(outra)}, início {dataHora(outra.inicio)}.</span>
          <button onClick={() => escolher(outra.id)}>Ver essa reunião</button>
        </div>
      )}

      {reuniao ? (
        <>
          <section className="reuniao">
            <label className="campo">Reunião
              <select value={reuniao.id} onChange={(e) => escolher(e.target.value)}>
                {lista.map((r) => <option key={r.id} value={r.id}>{nomeReuniao(r)}{r.titulo && ` · ${r.numero}`} · {dataHora(r.inicio)}</option>)}
              </select>
            </label>
            <label className="campo">Título
              <input key={`${reuniao.id}|${reuniao.titulo}`} defaultValue={reuniao.titulo} maxLength={100} placeholder="Dê um título"
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                onFocus={(e) => { tituloAntes.current = e.target.value; }}
                onBlur={(e) => { if (e.target.value !== tituloAntes.current) salvarTitulo(reuniao.id, e.target.value.trim()); }} />
            </label>
          </section>
          {reuniao.numero === 'sem-numero' && (
            <p className="alerta-texto">O número desta reunião não foi identificado. Mensagens de reuniões diferentes podem estar misturadas aqui.</p>
          )}

          <div className="abas" role="tablist">
            {ABAS.map(([s, rotulo]) => (
              <button key={s} role="tab" aria-selected={aba === s} onClick={() => { setAba(s); setConfirmar(null); }}>
                {rotulo} ({fila.filter((m) => m.situacao === s).length})
              </button>
            ))}
          </div>

          {!daAba.length && <p className="fraco">{VAZIO[aba]}</p>}
          <ul className="lista">
            {daAba.map((m) => {
              const chave = `${reuniao.id}|${m.id}`;
              const r = rascunhos[chave];
              return (
                <li key={m.id} className="bloco" data-mensagem={m.id}>
                  <div className="cabeca">
                    <span className="nome">{m.nome || 'Sem nome'}</span>
                    <span className="fraco">
                      {hora(m.chegouEm)}{m.origem === 'pergunta' && ' · Pergunta'}{m.exibidaEm && ` · no ar às ${hora(m.exibidaEm)}`}
                    </span>
                  </div>
                  {!m.nome && <p className="alerta-texto">Autor não identificado. Edite para incluir o nome.</p>}
                  {m.destinoIncerto && <p className="alerta-texto">Destino não identificado: pode ser uma mensagem privada.</p>}
                  {r ? (
                    <form style={{ display: 'grid', gap: 8 }} onSubmit={async (e) => {
                      e.preventDefault();
                      if (await agir(() => pedir('/api/mensagens', 'PATCH', { reuniao: reuniao.id, id: m.id, acao: 'editar', ...r }))) rascunhar(chave, null);
                    }}>
                      <input aria-label="Nome" disabled={ocupado} value={r.nome} maxLength={100} onChange={(e) => rascunhar(chave, { ...r, nome: e.target.value })} />
                      <textarea aria-label="Mensagem" disabled={ocupado} rows={4} value={r.texto} maxLength={2000} required onChange={(e) => rascunhar(chave, { ...r, texto: e.target.value })} />
                      <div className="acoes">
                        <button className="principal" disabled={ocupado}>Salvar</button>
                        <button type="button" onClick={() => rascunhar(chave, null)}>Cancelar</button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <p className="texto">{m.texto}</p>
                      <div className="acoes">
                        {aba === 'descartada' ? (
                          <button disabled={ocupado} onClick={() => mudar(m, 'recuperar')}>Recuperar</button>
                        ) : (
                          <>
                            <button className={confirmar === m.id ? 'alerta' : 'principal'} disabled={ocupado}
                              onKeyDown={(e) => { if (e.repeat) e.preventDefault(); }}
                              onClick={(e) => { if (e.detail < 2) exibir(m); }}>
                              {confirmar === m.id ? 'Confirmar: colocar no ar' : 'Colocar no ar'}
                            </button>
                            {aba !== 'guardada' && <button disabled={ocupado} onClick={() => mudar(m, 'guardar')}>Guardar</button>}
                            <button onClick={() => rascunhar(chave, { nome: m.nome, texto: m.texto })}>Editar</button>
                            <button disabled={ocupado} onClick={() => mudar(m, 'descartar')}>Descartar</button>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : <p className="fraco">Nenhuma reunião ainda. Ela aparece aqui quando a extensão enviar a primeira mensagem.</p>}

      <details className="bloco">
        <summary>GC, histórico e configurações</summary>
        <Configuracoes key={`${dados.config.cor}|${dados.config.segundos}`} cor={dados.config.cor} segundos={dados.config.segundos}
          ocupado={ocupado} salvar={(c) => agir(() => pedir('/api/estado', 'POST', { acao: 'configurar', ...c }))} />
        <Links chaveGc={chaveGc} baseGc={baseGc} />
        {reuniao && (
          <div className="acoes" style={{ marginTop: 12 }}>
            <button onClick={() => { location.href = `/api/exportar?reuniao=${reuniao.id}`; }}>Baixar JSON</button>
            <Apagar key={reuniao.id} nome={nomeReuniao(reuniao)} ocupado={ocupado} apagar={async () => {
              if (await agir(() => pedir(`/api/reunioes?reuniao=${reuniao.id}`, 'DELETE'))) escolher(null);
            }} />
          </div>
        )}
      </details>

      {erro && <div className="erro" role="alert" onClick={() => setErro('')}>{erro}</div>}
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
        <label className="campo">Sai sozinho após (segundos, 0 = manual)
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
        <button onClick={() => copiar('')}>Copiar link do GC (fundo verde)</button>
        <button onClick={() => copiar('&fundo=transparente')}>Copiar link do GC (transparente)</button>
      </div>
      <p className="fraco texto" role="status">{copiado}</p>
    </>
  );
}

function Apagar(p: { nome: string; ocupado: boolean; apagar: () => void }) {
  const [aberto, setAberto] = useState(false);
  if (!aberto) return <button onClick={() => setAberto(true)}>Apagar esta reunião</button>;
  return (
    <div className="aviso" style={{ flexBasis: '100%' }}>
      <span>Apagar {p.nome} e todas as mensagens? Não dá para desfazer. Baixe o JSON antes se quiser guardar o histórico.</span>
      <div className="acoes">
        <button className="perigo" disabled={p.ocupado} onClick={p.apagar}>Apagar de vez</button>
        <button onClick={() => setAberto(false)}>Cancelar</button>
      </div>
    </div>
  );
}
