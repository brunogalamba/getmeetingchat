'use strict';

// O script que roda na página do Zoom não precisa ler a chave nem a fila.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

const MAX_LOTE = 50;
const MAX_BYTES = 150 * 1024; // o servidor aceita até 200 KB
const PESO = { 'sem-reuniao': 0, 'chat-fechado': 1, 'chat-privado': 2, capturando: 3 };

// ---------- Fila em disco, uma gravação por vez ----------

let vez = Promise.resolve();
function emSerie(fn) {
  const r = vez.then(fn);
  vez = r.catch(() => {});
  return r;
}
const VALIDADE = 24 * 60 * 60 * 1000; // a mesma do servidor: nomes e mensagens não ficam no disco para sempre
const lerFila = async () => (await chrome.storage.local.get('fila')).fila ?? [];
/** Lê a fila apagando do disco o que venceu. O que veio de uma versão sem data ganha a de agora. */
const podarFila = async () => {
  const fila = await lerFila();
  const vale = fila.filter((m) => !(m.em < Date.now() - VALIDADE)).map((m) => (m.em ? m : { ...m, em: Date.now() }));
  if (vale.length < fila.length || fila.some((m) => !m.em)) await chrome.storage.local.set({ fila: vale });
  return vale;
};
const idItem = (m) => `${m.numero}|${m.chave}`;

const guardar = (novas) => emSerie(async () => {
  const fila = await lerFila();
  const ja = new Set(fila.map(idItem));
  await chrome.storage.local.set({ fila: [...fila, ...novas.filter((m) => !ja.has(idItem(m))).map((m) => ({ ...m, em: Date.now() }))] });
});
const remover = (enviadas) => emSerie(async () => {
  const fora = new Set(enviadas.map(idItem));
  await chrome.storage.local.set({ fila: (await lerFila()).filter((m) => !fora.has(idItem(m))) });
});

// ---------- Servidor ----------

async function pedir(rota, corpo) {
  const { endereco, chave } = await chrome.storage.local.get(['endereco', 'chave']);
  if (!endereco || !chave) return { ok: false, erro: 'Preencha o endereço e a chave de captura.' };
  const permitido = await chrome.permissions.contains({ origins: [padrao(endereco)] });
  if (!permitido) return { ok: false, erro: 'Acesso ao endereço não autorizado. Clique em Testar conexão.' };
  try {
    const r = await fetch(endereco + rota, {
      method: 'POST', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(10_000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${chave}` },
      body: JSON.stringify(corpo),
    });
    const j = await r.json().catch(() => null);
    if (r.ok && j?.ok) return { ok: true };
    if (r.status === 401) return { ok: false, erro: 'Chave de captura recusada pelo servidor.' };
    return { ok: false, erro: j?.erro ?? `O servidor respondeu com erro ${r.status}.` };
  } catch {
    return { ok: false, erro: 'Sem conexão com o servidor.' };
  }
}
function padrao(endereco) {
  const u = new URL(endereco);
  return `${u.protocol}//${u.hostname}/*`;
}
let conexao = { ok: null, erro: '' };

let descarregando = false;
let espera = 1000;
let nova = null;
async function descarregar() {
  if (descarregando) return;
  descarregando = true;
  clearTimeout(nova);
  try {
    for (;;) {
      const fila = await emSerie(podarFila);
      if (!fila.length) break;
      const lote = [];
      let bytes = 0;
      for (const m of fila.slice(0, MAX_LOTE)) {
        bytes += new TextEncoder().encode(JSON.stringify(m)).length + 1;
        if (lote.length && bytes > MAX_BYTES) break;
        lote.push(m);
      }
      conexao = await pedir('/api/mensagens', { mensagens: lote });
      if (!conexao.ok) {
        espera = Math.min(espera * 1.5, 5000);
        nova = setTimeout(descarregar, espera);
        break;
      }
      espera = 1000;
      await remover(lote); // só depois da confirmação
    }
  } finally {
    descarregando = false;
  }
}

// ---------- Situação do Zoom ----------

const quadros = new Map(); // "aba:quadro" -> { estado, numero, privadas, em }
let ultimoSinal = 0;
let ultimoResumo = '';

function resumo() {
  let melhor = { estado: 'sem-reuniao', numero: null };
  let privadas = 0;
  const capturando = new Set();
  for (const [id, q] of quadros) {
    if (Date.now() - q.em > 25_000) {
      quadros.delete(id);
      continue;
    }
    privadas += q.privadas;
    if (q.estado === 'capturando' && q.numero) capturando.add(q.numero);
    // Com duas reuniões capturando, vale a aberta por último.
    if (PESO[q.estado] >= PESO[melhor.estado]) melhor = q;
  }
  capturando.delete(melhor.numero);
  return { estado: melhor.estado, numero: melhor.numero, privadas, outras: [...capturando].sort().slice(0, 10) };
}
async function sinalizar(forcar = false) {
  const { estado, numero, outras } = resumo();
  const chave = `${estado}|${numero}|${outras}`;
  if (!forcar && chave === ultimoResumo && Date.now() - ultimoSinal < 9500) return;
  ultimoResumo = chave;
  ultimoSinal = Date.now();
  conexao = await pedir('/api/sinal', { estado, numero, outras, pendentes: (await lerFila()).length });
}

/** Um iframe de outro domínio não enxerga o número: usa o que a página principal da aba informou. */
async function numeroDaAba(aba, informado) {
  const k = `numero:${aba}`;
  if (informado) {
    await chrome.storage.session.set({ [k]: informado });
    return informado;
  }
  return (await chrome.storage.session.get(k))[k] ?? null;
}

async function tratar(msg, de) {
  if (msg.tipo === 'mensagens' && de.tab) {
    const numero = await numeroDaAba(de.tab.id, msg.mensagens[0]?.numero);
    await guardar(msg.mensagens.map((m) => ({ ...m, numero: m.numero ?? numero })));
    descarregar();
    return { ok: true };
  }
  if (msg.tipo === 'ping' && de.tab) {
    if (msg.inicio) {
      esquecerAba(de.tab.id, msg.inicio);
      await chrome.storage.session.remove(`numero:${de.tab.id}`);
    }
    const numero = await numeroDaAba(de.tab.id, msg.numero);
    quadros.set(`${de.tab.id}:${de.frameId}`, { estado: msg.estado, numero, privadas: msg.privadas, em: Date.now() });
    await sinalizar();
    descarregar();
    return { ok: true };
  }
  if (msg.tipo === 'situacao') {
    return { ...resumo(), conexao, pendentes: (await lerFila()).length };
  }
  if (msg.tipo === 'testar') {
    await sinalizar(true);
    if (conexao.ok) descarregar();
    return conexao;
  }
  return { ok: false };
}

/** Aba fechada ou recarregada: esquece na hora, sem esperar o sinal vencer. */
function esquecerAba(aba, antesDe = Infinity) {
  for (const [id, q] of quadros) if (id.startsWith(`${aba}:`) && q.em < antesDe) quadros.delete(id);
}
chrome.tabs.onRemoved.addListener((aba) => {
  esquecerAba(aba);
  chrome.storage.session.remove(`numero:${aba}`);
  sinalizar();
});

chrome.runtime.onMessage.addListener((msg, de, responder) => {
  tratar(msg, de).then(responder, () => responder({ ok: false }));
  return true;
});
// A janela da extensão pode fechar quando o Chrome pergunta sobre a permissão.
chrome.permissions.onAdded.addListener(() => sinalizar(true).then(descarregar));
chrome.runtime.onStartup.addListener(descarregar); // fila que sobrou de quando o Chrome fechou
descarregar();
