/* Cole no console do Chrome, na janela da reunião. Copia só a ESTRUTURA do chat.
   Toda palavra fora da lista VOCAB vira "xxx"; números viram 9. Nada é enviado: só vai para a área de transferência. */
(() => {
  const VOCAB = new Set(('to from para de a o os as in the and e everyone todos all na no meeting reuniao reunião webinar host hosts ' +
    'panelists panelist anfitriao anfitrião anfitriões painelistas direct message mensagem direta private privado privada ' +
    'you voce você me eu everybody participants participantes am pm').split(' '));
  const mascara = (t) => t.replace(/[\p{L}\p{M}]+/gu, (p) => (VOCAB.has(p.toLowerCase()) ? p : 'x'.repeat(Math.min(p.length, 8)))).replace(/\d/g, '9');
  // Resumo curto, só para ids longos: mostra se eles se mantêm depois de recarregar, sem dar para adivinhar o valor.
  const PALAVRAS_ID = new Set('chat list content item container message panel box input wrapper body header footer root app qa question answer virtuoso scroller window text rtf sender receiver'.split(' '));
  const resumo = (t) => { let h = 5381; for (const c of t) h = (h * 33 + c.charCodeAt(0)) >>> 0; return h.toString(16).slice(-5); };
  const forma = (v, comResumo) => v.replace(/[\p{L}\p{M}]/gu, 'a').replace(/\d/g, '9').slice(0, 60) + (comResumo && v.length >= 16 ? `#${resumo(v)}` : '');
  const atributo = ({ name, value }) => {
    if (name === 'class' || name === 'role') return `${name}="${value.replace(/\d{5,}/g, '9')}"`;
    if (name === 'data-testid') return `${name}="${/^[a-z0-9_-]+$/i.test(value) ? value.replace(/\d/g, '9') : forma(value)}"`;
    if (name === 'id' && value.toLowerCase().split(/[-_]/).every((p) => PALAVRAS_ID.has(p))) return `id="${value}"`;
    if (name === 'aria-label' || name === 'alt' || name === 'title') return `${name}="${mascara(value).slice(0, 80)}"`;
    if (name === 'id' || name.startsWith('data-')) return `${name}="${forma(value, name === 'id' || name === 'data-id')}"`;
    return name === 'style' ? '' : name;
  };
  const linhas = [];
  const escrever = (no, nivel) => {
    if (linhas.length > 900) return;
    const recuo = '  '.repeat(nivel);
    if (no.nodeType === 3) {
      if (no.data.trim()) linhas.push(`${recuo}"${mascara(no.data.trim()).slice(0, 80)}"`);
      return;
    }
    if (no.nodeType !== 1 || ['SCRIPT', 'STYLE'].includes(no.tagName)) return;
    const tag = no.tagName.toLowerCase();
    linhas.push(`${recuo}<${[tag, ...[...no.attributes].map(atributo).filter(Boolean)].join(' ')}>`);
    if (tag === 'svg') return;
    if (no.shadowRoot) { linhas.push(`${recuo}  #shadow-root`); no.shadowRoot.childNodes.forEach((f) => escrever(f, nivel + 2)); }
    no.childNodes.forEach((f) => escrever(f, nivel + 1));
  };
  const ALVO = '[class*="chat" i], [id*="chat" i], [class*="q-a" i], [class*="qa-" i], [class*="question" i]';
  const visitar = (raiz, onde) => {
    const achados = [...raiz.querySelectorAll(ALVO)].filter((e) => !['BUTTON', 'svg', 'HTML', 'BODY'].includes(e.tagName));
    const externos = achados.filter((e) => !achados.some((o) => o !== e && o.contains(e)));
    linhas.push(`\n===== ${onde}: ${externos.length} bloco(s)`);
    externos.forEach((e) => escrever(e, 0));
    raiz.querySelectorAll('*').forEach((e) => {
      if (e.shadowRoot && !externos.some((x) => x.contains(e))) visitar(e.shadowRoot, `${onde} > shadow de ${e.tagName.toLowerCase()}`);
      if (e.tagName === 'IFRAME') {
        let d = null;
        try { d = e.contentDocument; } catch { /* outro domínio */ }
        if (d) visitar(d, `${onde} > iframe ${endereco(e.contentWindow.location)}`);
        else linhas.push(`\n===== ${onde} > iframe de outro domínio, não lido`);
      }
    });
  };
  // Só o formato do caminho. Subdomínio da empresa, nomes e parâmetros (que podem ter senha) ficam de fora.
  function endereco(l) {
    if (l.protocol === 'about:') return 'about:blank';
    const sub = /^(app|www|us\d+web)\./.test(l.hostname) ? l.hostname.split('.')[0].replace(/\d/g, '9') : '(sub)';
    const caminho = l.pathname.split('/').map((p) => (!p || /^(wc|j|w|s|join|start|my)$/.test(p) ? p : /^\d+$/.test(p) ? '9'.repeat(p.length) : '(x)'));
    return `${sub}.zoom${caminho.join('/')}`;
  }
  visitar(document, `página ${endereco(location)}`);
  const saida = linhas.join('\n');
  copy(saida);
  console.log(`Copiado: ${linhas.length} linhas. Cole no Claude Code.`);
})();
