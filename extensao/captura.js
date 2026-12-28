(() => {
  'use strict';

  // ===== AJUSTE AQUI SE O ZOOM MUDAR =====
  // Conferidos no Zoom real: chat de reunião em 26/12/2026, chat e perguntas de webinar em 27/12/2026.
  const SEL = {
    lista: '#chat-list-content, [data-testid="virtuoso-item-list"], .chat-container__chat-list, .chat-container',
    msg: '.new-chat-message__container, .chat-message__container, .chat-item-container',
    grupo: '.chat-item-container',
    texto: '.chat-rich-text, .chat-rtf-box__display, .new-chat-message__text-box, .new-chat-message__text-content, .chat-message__text-content, .new-chat-message__content',
    nome: '.chat-item__sender',
    destino: '.chat-item__receiver', // não aparece nas públicas; reserva para quando faltar o rótulo
    ignorar: '.new-chat-message__options', // responder, reações e menu ficam dentro da mensagem
    abaPrivada: '.zoomkit-conversation-controls__item--recipient[aria-pressed="true"]',
    pergunta: '.q-a-question',
    perguntaTexto: '.q-a-question__question-content',
    perguntaNome: '.q-a-question__q-owner-name',
  };
  // Destinos públicos, já sem acento e em minúsculas. Qualquer outro é tratado como privado.
  const PUBLICOS = new Set([
    'everyone', 'everyone in meeting', 'everyone in the meeting', 'everyone in webinar', 'everyone in the webinar',
    'todos', 'todos na reuniao', 'todos no webinar', 'todos os participantes',
  ]);
  // aria-label de cada mensagem, inclusive das continuações: "Nome Para Todos, 12:34, texto".
  const ROTULO_RESTO = /^\s+(?:para|to)\s+(.+?),\s*\d{1,2}[:.]\d{2}/i;
  const ROTULO_INTEIRO = /^(.+?)\s+(?:para|to)\s+(.+?),\s*\d{1,2}[:.]\d{2}/i;
  const MARCA_PRIVADA = /direct message|mensagem direta|private|privad[ao]/;
  // =======================================

  const CICLO = 300;
  const ESTAVEL = 500;
  const ESPERA_MEMORIA = 3000; // com a memória respondendo, a tela só cobre o que ela não trouxe depois disso
  const ESTAVEL_SEM_CABECALHO = 1500; // nome ou destino podem ser desenhados depois do texto
  const MAX_NOME = 100;
  const MAX_TEXTO = 2000;

  let numero = null;
  let raiz = null; // document ou o shadow root onde o chat foi achado
  let ultimaBuscaProfunda = 0;
  let ultimoPing = 0;
  let ultimoEstado = '';
  let vistos = new WeakMap(); // elemento -> { assinatura, desde }
  let cabecalhos = new Map(); // chave da mensagem -> { nome, destino } já resolvidos
  let enviadas = new Set();
  let privadas = new Set();
  let textosVistos = new Set(); // hash do texto de tudo que já foi tratado com cabeçalho conhecido
  let enviando = false;
  let memoria = { viva: false }; // última resposta de memoria.js
  let pedirTudo = true;
  let conhecidas = new Set(); // ids que a memória já trouxe, públicas e privadas
  let perguntasConhecidas = new Set(); // hash do texto das perguntas que a memória já trouxe
  let daMemoria = new Map(); // chave -> mensagem ainda não entregue ao fundo

  function ciclo() {
    // Extensão recarregada: este script ficou órfão.
    if (!globalThis.chrome?.runtime?.id) return clearInterval(relogio);
    atualizarNumero();
    lerMemoria();
    if (daMemoria.size) enviar([...daMemoria.values()]);
    const listas = acharListas();
    const perguntas = raiz ? [...raiz.querySelectorAll(SEL.pergunta)] : [];
    if (listas.length || perguntas.length) {
      const prontas = [...lerChat(listas), ...lerPerguntas(perguntas)];
      if (prontas.length) enviar(prontas);
      if (!memoria.viva) for (const l of listas) rolarAteOFim(l);
    }
    if (memoria.viva && memoria.dentro) avisar('capturando');
    else if (listas.length && raiz.querySelector(SEL.abaPrivada)) avisar('chat-privado');
    else avisar(listas.length ? 'capturando' : perguntas.length || (numero && naReuniao()) ? 'chat-fechado' : 'sem-reuniao');
  }

  // ---------- Número da reunião ----------

  function enderecos() {
    const lista = [location.href];
    try {
      lista.push(window.top.location.href);
    } catch { /* página principal em outro domínio: o fundo completa pelo número da aba */ }
    return lista;
  }
  function numeroDoEndereco() {
    for (const url of enderecos()) {
      const m = url.match(/\/(?:wc(?:\/join)?|j|w|s)\/(\d{9,12})(?!\d)/);
      if (m) return m[1];
    }
    return null;
  }
  const naReuniao = () => enderecos().some((u) => /\/wc\//.test(u));

  function atualizarNumero() {
    const novo = numeroDoEndereco();
    if (!novo || novo === numero) return;
    if (numero) {
      vistos = new WeakMap();
      cabecalhos = new Map();
      enviadas = new Set();
      privadas = new Set();
      textosVistos = new Set();
      daMemoria = new Map();
    }
    numero = novo;
  }

  // ---------- Memória da página ----------

  /** Pergunta a memoria.js o que chegou. A resposta vem na hora, antes de dispatchEvent voltar. */
  function lerMemoria() {
    memoria = { viva: false };
    if (!naReuniao()) return;
    document.dispatchEvent(new CustomEvent('getmeetingchat:ler', { detail: pedirTudo ? 'tudo' : '' }));
    if (!memoria.viva) return;
    pedirTudo = false;
    for (const id of memoria.privadas) {
      conhecidas.add(id);
      privadas.add(id);
    }
    for (const m of memoria.itens) {
      if (m.origem === 'pergunta') perguntasConhecidas.add(hash(m.texto));
      else conhecidas.add(m.id);
      const chave = `${m.origem === 'pergunta' ? 'q:' : ''}${m.id}:${hash(m.texto)}`;
      if (enviadas.has(chave)) continue;
      // Id de público com nome de destino desconhecido (outro idioma): vai marcada para o operador confirmar.
      const incerto = m.origem === 'chat' && classificar(m.destino) !== 'publico';
      daMemoria.set(chave, montar(chave, m.nome.replace(/\s+/g, ' ').trim(), m.texto, m.origem, incerto));
    }
  }
  document.addEventListener('getmeetingchat:dados', (e) => {
    try {
      memoria = JSON.parse(e.detail);
    } catch { /* resposta inválida: segue pela tela */ }
  });
  const jaNaMemoria = (el, corpo) => [el.closest('[data-id]')?.dataset.id, el.querySelector('[data-id]')?.dataset.id, corpo?.id].some((id) => conhecidas.has(id));

  // ---------- Localizar o chat ----------

  function listasEm(r) {
    return internos([...r.querySelectorAll(SEL.lista)].filter(
      // A lista de participantes usa o mesmo componente virtual: só vale se tiver mensagem.
      (l) => !l.matches('[data-testid="virtuoso-item-list"]') || l.querySelector(SEL.msg) || l.closest('.chat-container'),
    ));
  }
  function acharListas() {
    for (const r of new Set([raiz, document])) {
      if (!r || (r !== document && !r.host?.isConnected)) continue;
      const l = listasEm(r);
      if (l.length || r.querySelector(SEL.pergunta)) {
        raiz = r;
        return l;
      }
    }
    if (Date.now() - ultimaBuscaProfunda < 3000) return [];
    ultimaBuscaProfunda = Date.now();
    raiz = buscarEmSombras(document);
    return raiz ? listasEm(raiz) : [];
  }
  function buscarEmSombras(r) {
    for (const el of r.querySelectorAll('*')) {
      const sombra = chrome.dom?.openOrClosedShadowRoot && el instanceof HTMLElement
        ? chrome.dom.openOrClosedShadowRoot(el) : el.shadowRoot;
      if (!sombra) continue;
      if (listasEm(sombra).length || sombra.querySelector(SEL.pergunta)) return sombra;
      const dentro = buscarEmSombras(sombra);
      if (dentro) return dentro;
    }
    return null;
  }

  /** Dos elementos que casam com o seletor, só os que não contêm outro. */
  function internos(els) {
    return els.filter((el) => !els.some((outro) => outro !== el && el.contains(outro)));
  }

  // ---------- Ler ----------

  const BLOCOS = new Set(['P', 'DIV', 'LI', 'UL', 'OL', 'BLOCKQUOTE', 'PRE']);

  function extrair(el) {
    let s = '';
    const quebra = () => { if (s && !s.endsWith('\n')) s += '\n'; };
    (function andar(no) {
      for (const f of no.childNodes) {
        if (f.nodeType === Node.TEXT_NODE) s += f.data;
        else if (f.nodeType !== Node.ELEMENT_NODE) continue;
        else if (f.matches(SEL.ignorar)) continue;
        else if (f.tagName === 'BR') s += '\n';
        else if (f.tagName === 'IMG') s += f.getAttribute('alt') || '';
        else if (f.tagName === 'STYLE' || f.tagName === 'SCRIPT') continue;
        else if (BLOCOS.has(f.tagName)) { quebra(); andar(f); quebra(); }
        else andar(f);
      }
    })(el);
    return s.replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  /** Tenta os seletores na ordem escrita e devolve o primeiro texto não vazio. */
  function textoDe(el, seletores) {
    for (const s of seletores.split(',')) {
      for (const alvo of internos([...el.querySelectorAll(s)])) {
        const t = extrair(alvo);
        if (t) return { t, alvo };
      }
    }
    return { t: '', alvo: null };
  }
  function cortar(t, max) {
    if (t.length <= max) return t;
    const c = t.slice(0, max);
    return /[\ud800-\udbff]$/.test(c) ? c.slice(0, -1) : c; // não parte um emoji ao meio
  }
  function hash(t) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }
  function idNoZoom(el, corpo) {
    // O id do próprio elemento é só a posição na lista e muda ao recarregar: fica por último.
    return el.closest('[data-id]')?.getAttribute('data-id') || el.querySelector('[data-id]')?.getAttribute('data-id') || corpo?.id || el.id || '';
  }

  /** 'publico', 'privado' ou 'incerto'. */
  function classificar(destino) {
    const limpar = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (MARCA_PRIVADA.test(limpar(destino))) return 'privado';
    const d = limpar(destino).replace(/^(to|para)\b:?\s*/, '').replace(/[\s:.,()]+$/, '');
    if (!d) return 'incerto';
    return PUBLICOS.has(d) ? 'publico' : 'privado';
  }

  /** Autor e destino pelo rótulo. Os nomes já conhecidos evitam cortar no lugar errado quem tem "para" no nome. */
  function lerRotulo(el, nomes) {
    const rotulo = (el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
    for (const nome of nomes) {
      const m = nome && rotulo.startsWith(nome) && ROTULO_RESTO.exec(rotulo.slice(nome.length));
      if (m) return { nome, destino: m[1] };
    }
    const m = ROTULO_INTEIRO.exec(rotulo);
    return m && { nome: m[1], destino: m[2] };
  }

  /** Espera a mensagem parar de mudar, para não juntar o texto com a pessoa errada. */
  function estavel(el, assinatura, minimo) {
    const v = vistos.get(el);
    if (!v || v.assinatura !== assinatura) {
      vistos.set(el, { assinatura, desde: Date.now() });
      return false;
    }
    return Date.now() - v.desde >= minimo;
  }

  function lerChat(listas) {
    const prontas = [];
    for (const lista of listas) {
      let anterior = null; // cabeçalho da mensagem de cima
      for (const el of internos([...lista.querySelectorAll(SEL.msg)])) {
        const { t: texto, alvo } = textoDe(el, SEL.texto);
        const grupo = el.closest(SEL.grupo) || el;
        const proprio = {
          nome: (textoDe(el, SEL.nome).t || textoDe(grupo, SEL.nome).t).replace(/\s+/g, ' '),
          destino: textoDe(el, SEL.destino).t || textoDe(grupo, SEL.destino).t,
        };
        const id = idNoZoom(el, alvo);
        const chaveId = id && `${id}:${hash(texto)}`;

        // Sem cabeçalho próprio: herda autor e destino da anterior, ou o que já se sabia desta.
        // O destino precisa ser herdado junto, senão a continuação de uma privada pareceria pública.
        const lembrado = cabecalhos.get(chaveId);
        const rotulo = lerRotulo(el, [proprio.nome, anterior?.nome, lembrado?.nome]);
        const destinoProprio = classificar(proprio.destino);
        let cab;
        if (rotulo) {
          cab = { nome: proprio.nome || rotulo.nome, destino: destinoProprio === 'privado' ? 'privado' : classificar(rotulo.destino) };
        } else if (proprio.nome) cab = { nome: proprio.nome, destino: destinoProprio };
        else {
          cab = (anterior?.nome && anterior) || lembrado || anterior || { nome: '', destino: 'incerto' };
          if (destinoProprio !== 'incerto') cab = { ...cab, destino: destinoProprio };
        }
        anterior = cab;
        if (!texto) continue; // figura ou arquivo sem texto
        if (jaNaMemoria(el, alvo)) continue;
        const chave = chaveId || `h:${hash(`${cab.nome}\n${texto}`)}`;
        if (chaveId && cab.nome) cabecalhos.set(chaveId, cab);
        const completo = (rotulo || proprio.nome) && cab.destino !== 'incerto';
        if (enviadas.has(chave)) continue;
        // Sem id, uma pública com o mesmo texto de uma privada anterior tem a mesma chave: só passa com cabeçalho próprio.
        if (privadas.has(chave) && !(completo && cab.destino === 'publico')) continue;
        // O cabeçalho saiu da tela, mas a mensagem já foi tratada (pode ter sido barrada como privada).
        if (!cab.nome && textosVistos.has(hash(texto))) continue;
        if (!estavel(el, JSON.stringify([id, cab, texto]), memoria.viva ? ESPERA_MEMORIA : completo ? ESTAVEL : ESTAVEL_SEM_CABECALHO)) continue;
        if (cab.nome) textosVistos.add(hash(texto));
        if (cab.destino === 'privado') {
          privadas.add(chave); // não sai do computador
          continue;
        }
        prontas.push(montar(chave, cab.nome, texto, 'chat', cab.destino === 'incerto'));
      }
    }
    return prontas;
  }

  function lerPerguntas(els) {
    const prontas = [];
    for (const el of internos(els)) {
      const { t: texto, alvo } = textoDe(el, SEL.perguntaTexto);
      if (!texto || perguntasConhecidas.has(hash(texto))) continue;
      const nome = textoDe(el, SEL.perguntaNome).t.replace(/\s+/g, ' ');
      const id = idNoZoom(el, alvo);
      const chave = `q:${id ? `${id}:${hash(texto)}` : hash(`${nome}\n${texto}`)}`;
      if (enviadas.has(chave) || !estavel(el, JSON.stringify([id, nome, texto]), memoria.viva ? ESPERA_MEMORIA : nome ? ESTAVEL : ESTAVEL_SEM_CABECALHO)) continue;
      prontas.push(montar(chave, nome, texto, 'pergunta', false));
    }
    return prontas;
  }

  function montar(chave, nome, texto, origem, destinoIncerto) {
    return { chave: cortar(chave, 200), numero, nome: cortar(nome, MAX_NOME), texto: cortar(texto, MAX_TEXTO), origem, destinoIncerto };
  }

  // O Zoom só desenha o que está visível: a lista fica sempre no fim.
  function rolarAteOFim(lista) {
    for (let el = lista; el && el !== document.body; el = el.parentElement) {
      if (el.scrollHeight <= el.clientHeight + 2) continue;
      const o = getComputedStyle(el).overflowY;
      if (o !== 'auto' && o !== 'scroll') continue;
      if (el.scrollHeight - el.clientHeight - el.scrollTop > 2) el.scrollTop = el.scrollHeight;
      return;
    }
  }

  // ---------- Falar com o fundo ----------

  async function enviar(mensagens) {
    if (enviando) return; // as que faltarem voltam no próximo ciclo
    enviando = true;
    const destino = enviadas; // se a reunião mudar no meio, não marca na nova
    try {
      const r = await chrome.runtime.sendMessage({ tipo: 'mensagens', mensagens });
      if (r?.ok) for (const m of mensagens) {
        destino.add(m.chave);
        daMemoria.delete(m.chave);
      }
    } catch { /* fundo indisponível: tenta de novo no próximo ciclo */ }
    enviando = false;
  }

  function avisar(estado) {
    const agora = `${estado}|${numero}|${privadas.size}`;
    if (agora === ultimoEstado && Date.now() - ultimoPing < 10_000) return;
    // Quadros internos sem chat não têm o que informar.
    if (window !== window.top && estado !== 'capturando' && !ultimoEstado) return;
    // Página recém-aberta: o fundo esquece o que veio antes dela, mas não os quadros desta mesma página.
    const inicio = window === window.top && !ultimoEstado ? performance.timeOrigin : 0;
    ultimoEstado = agora;
    ultimoPing = Date.now();
    chrome.runtime.sendMessage({ tipo: 'ping', inicio, estado, numero, privadas: privadas.size }).catch(() => {});
  }

  // No fim do arquivo: o ciclo usa constantes declaradas acima.
  const relogio = setInterval(ciclo, CICLO);
  ciclo();
})();
