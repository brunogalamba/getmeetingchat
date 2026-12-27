'use strict';
const $ = (id) => document.getElementById(id);
const ZOOM = { capturando: 'Capturando', 'chat-fechado': 'Chat fechado. Abra o chat na reunião.', 'chat-privado': 'Conversa privada aberta. Volte para a aba Todos do chat.', 'sem-reuniao': 'Nenhuma reunião aberta' };

function escrever(id, texto, ruim) {
  $(id).textContent = texto;
  $(id).className = ruim ? 'ruim' : '';
}
function servidor(c) {
  if (c.ok === null) escrever('servidor', 'Ainda não testado', true);
  else escrever('servidor', c.ok ? 'Conectado' : c.erro, !c.ok);
}
async function atualizar() {
  const s = await chrome.runtime.sendMessage({ tipo: 'situacao' }).catch(() => null);
  if (!s) return;
  escrever('zoom', ZOOM[s.estado] + (s.numero && s.estado === 'capturando' ? ` (${s.numero})` : ''), s.estado !== 'capturando');
  servidor(s.conexao);
  escrever('pendentes', s.pendentes, s.pendentes > 0);
  escrever('privadas', s.privadas);
}
/** Aceita https ou localhost, com ou sem barra no fim. */
function origem(texto) {
  const u = URL.parse(texto.trim());
  if (!u || !(u.protocol === 'https:' || (u.protocol === 'http:' && u.hostname === 'localhost'))) return null;
  return u.origin;
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const endereco = origem($('endereco').value);
  if (!endereco) return escrever('servidor', 'Use um endereço https:// ou http://localhost:3000', true);
  escrever('servidor', 'Testando…');
  // Sem await antes do pedido de permissão: ele precisa acontecer no próprio clique.
  chrome.storage.local.set({ endereco, chave: $('chave').value.trim() });
  const u = new URL(endereco);
  const ok = await chrome.permissions.request({ origins: [`${u.protocol}//${u.hostname}/*`] });
  if (!ok) return escrever('servidor', 'Permissão negada. Sem ela, nada é enviado.', true);
  servidor(await chrome.runtime.sendMessage({ tipo: 'testar' }));
  atualizar();
});
$('abrir').addEventListener('click', () => {
  const endereco = origem($('endereco').value);
  if (endereco) chrome.tabs.create({ url: `${endereco}/painel` });
  else escrever('servidor', 'Preencha o endereço do app.', true);
});

chrome.storage.local.get(['endereco', 'chave']).then((c) => {
  $('endereco').value = c.endereco ?? '';
  $('chave').value = c.chave ?? '';
});
atualizar();
setInterval(atualizar, 1500);
