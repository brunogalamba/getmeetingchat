import { readFileSync } from 'node:fs';
import { chromium, expect, test, type BrowserContext, type Frame, type Page, type Worker } from '@playwright/test';
import { abrirChrome, abrirPainel, abrirZoom, apontar, BASE, cartao, CHAVES, falar, linkGc, quadroDe } from '../apoio.ts';

let ctx: BrowserContext;
let sw: Worker;
let fechar: () => Promise<void>;
let painel: Page;

test.beforeAll(async () => {
  ({ ctx, sw, fechar } = await abrirChrome());
  painel = await abrirPainel(ctx);
});
test.afterAll(() => fechar());
test.afterEach(async () => {
  for (const p of ctx.pages()) if (p !== painel) await p.close();
});

const escolher = async (numero: string) => {
  const opcao = painel.locator('.reuniao select').locator('option').filter({ hasText: numero });
  await expect(opcao).toHaveCount(1, { timeout: 15_000 });
  await painel.locator('.reuniao select').selectOption(await opcao.getAttribute('value') as string);
};
const aba = (nome: string) => painel.getByRole('tab', { name: nome }).click();

test('sem senha ou chave, tudo responde 401; a chave do GC só lê o GC', async ({ request }) => {
  const rotas: [string, string][] = [
    ['POST', 'mensagens'], ['PATCH', 'mensagens'], ['POST', 'sinal'], ['GET', 'painel'], ['POST', 'estado'],
    ['GET', 'exportar?reuniao=x'], ['PATCH', 'reunioes'], ['DELETE', 'reunioes?reuniao=x'], ['GET', 'gc'],
    ['GET', 'moderador'], ['POST', 'moderador'], ['GET', 'acessos'], ['POST', 'acessos'], ['DELETE', 'acessos?id=x'],
  ];
  for (const [method, r] of rotas) {
    const url = `${BASE}/api/${r}`;
    expect((await request.fetch(url, { method })).status(), `${method} ${r}`).toBe(401);
    const comGc = await request.fetch(url, { method, headers: { Authorization: `Bearer ${CHAVES.CHAVE_GC}` } });
    expect(comGc.status(), `${method} ${r} com chave do GC`).toBe(r === 'gc' ? 200 : 401);
  }
  const r = await request.get(`${BASE}/painel`, { maxRedirects: 0 });
  expect(r.status()).toBe(307);
  expect((await request.post(`${BASE}/api/entrar`, { data: { senha: 'errada' } })).status()).toBe(401);
});

test('do Zoom ao GC, com privadas barradas e sem duplicar ao recarregar', async () => {
  const enviados: string[] = [];
  ctx.on('request', (r) => { if (r.url().endsWith('/api/mensagens') && r.method() === 'POST') enviados.push(r.postData() ?? ''); });
  const gc = await ctx.newPage();
  await gc.setViewportSize({ width: 1920, height: 1080 });
  await gc.goto(linkGc());
  const { pagina, quadro } = await abrirZoom(ctx, '111111111');

  const falas = [
    { id: 'a1', nome: 'João Conceição', destino: 'to Everyone', html: 'Olá, ação! <img alt="🎉" src="">' },
    { id: 'a2', html: 'Segunda da mesma pessoa' },
    { id: 'a3', html: '&lt;b&gt;teste&lt;/b&gt;' },
    { id: 'p1', nome: 'Maria', destino: 'para Você (Mensagem direta)', html: 'SEGREDO um' },
    { id: 'p2', html: 'SEGREDO dois' },
    { id: 'p3', nome: 'Maria', destino: 'Hosts and panelists', html: 'SEGREDO três' },
    { id: 'b1', nome: 'Pedro', destino: 'Todos', html: 'Pública depois' },
  ];
  for (const f of falas.slice(0, 1)) await falar(quadro, f);
  const t0 = Date.now();
  await escolher('111111111');
  for (const f of falas.slice(1)) await falar(quadro, f);
  await expect(cartao(painel, 'Pública depois')).toBeVisible({ timeout: 3000 });
  console.log(`      primeira mensagem + reunião nova na lista: ${Date.now() - t0} ms`);

  await expect(cartao(painel, 'Olá, ação! 🎉').locator('.nome')).toHaveText('João Conceição');
  await expect(cartao(painel, 'Segunda da mesma').locator('.texto')).toHaveText('Segunda da mesma pessoa'); // sem os botões de reação
  await expect(cartao(painel, 'Segunda da mesma').locator('.nome')).toHaveText('João Conceição');
  await expect(cartao(painel, '<b>teste</b>').locator('.nome')).toHaveText('João Conceição');
  await expect(painel.locator('li[data-mensagem]')).toHaveCount(4);
  await expect(painel.getByText('SEGREDO')).toHaveCount(0);
  expect(enviados.join('')).toContain('Pública depois'); // prova que a escuta funciona
  expect(enviados.join('')).not.toContain('SEGREDO');

  // Nada no ar sem clique.
  await expect(gc.locator('.gc')).toHaveCount(0);
  await cartao(painel, 'Olá, ação!').getByRole('button', { name: 'Colocar no ar' }).click();
  await expect(gc.locator('.gc.dentro .gc-texto')).toHaveText('Olá, ação! 🎉', { timeout: 2000 });
  await expect(gc.locator('.gc-nome')).toHaveText('João Conceição');
  await gc.waitForTimeout(600);
  await gc.screenshot({ path: '.tmp/gc-verde.png' });
  await painel.screenshot({ path: '.tmp/painel.png' });

  // Recarregar o Zoom e redesenhar o mesmo chat.
  await pagina.reload();
  const q2 = await quadroDe(pagina);
  for (const f of falas) await falar(q2, f);
  await painel.waitForTimeout(3000);
  await expect(painel.getByRole('tab', { name: 'Novas' })).toHaveText('Novas 3');
  await expect(painel.locator('.reuniao select').locator('option').filter({ hasText: '111111111' })).toHaveCount(1);

  await painel.getByRole('button', { name: 'Tirar do ar' }).click();
  await expect(gc.locator('.gc')).toHaveCount(0, { timeout: 2500 });
});

test('clique duplo não coloca a mensagem seguinte no ar', async () => {
  const { quadro } = await abrirZoom(ctx, '222222222');
  await falar(quadro, { nome: 'Ana', destino: 'Everyone', html: 'primeira' });
  await falar(quadro, { html: 'segunda' });
  await escolher('222222222');
  await expect(cartao(painel, 'segunda')).toBeVisible();
  await cartao(painel, 'primeira').getByRole('button', { name: 'Colocar no ar' }).dblclick();
  await painel.waitForTimeout(2000);
  await expect(painel.getByLabel('Monitor do GC')).toContainText('primeira');
  await expect(cartao(painel, 'segunda')).toBeVisible();
});

test('reuniões separadas, aviso sem troca automática e JSON', async () => {
  const a = await abrirZoom(ctx, '333333333');
  await falar(a.quadro, { nome: 'Ana', destino: 'Everyone', html: 'da reunião três: çãé 🎉' });
  await escolher('333333333');
  await expect(cartao(painel, 'da reunião três')).toBeVisible();
  const b = await abrirZoom(ctx, '444444444');
  await falar(b.quadro, { nome: 'Bia', destino: 'Everyone', html: 'da reunião quatro' });
  await expect(painel.getByText('Chegou mensagem em outra reunião: Reunião 444444444')).toBeVisible({ timeout: 15_000 });
  await expect(cartao(painel, 'da reunião três')).toBeVisible();
  await expect(cartao(painel, 'da reunião quatro')).toHaveCount(0);

  await painel.locator('summary', { hasText: 'Reunião' }).click();
  const [baixado] = await Promise.all([painel.waitForEvent('download'), painel.getByRole('button', { name: 'Baixar JSON' }).click()]);
  expect(baixado.suggestedFilename()).toMatch(/^reuniao-333333333-\d{8}-\d{4}\.json$/);
  const j = JSON.parse(readFileSync(await baixado.path(), 'utf8'));
  expect(j.numero).toBe('333333333');
  expect(j.mensagens).toHaveLength(1);
  expect(j.mensagens[0]).toMatchObject({ nome: 'Ana', texto: 'da reunião três: çãé 🎉', situacao: 'nova', foiAoArEm: null });
  await painel.locator('summary', { hasText: 'Reunião' }).click();

  await painel.getByRole('button', { name: 'Ver essa reunião' }).click();
  await expect(cartao(painel, 'da reunião quatro')).toBeVisible();
});

test('edição em andamento sobrevive à chegada de mensagens; destino incerto pede confirmação', async () => {
  const { quadro } = await abrirZoom(ctx, '555555555');
  await falar(quadro, { id: 'x1', nome: 'Ana', html: 'sem destino visível' });
  await escolher('555555555');
  const c = painel.locator('li[data-mensagem^="x1"]');
  await expect(c).toContainText('Destino não identificado');
  await c.getByRole('button', { name: 'Editar' }).click();
  await c.getByLabel('Mensagem').fill('texto corrigido');
  await falar(quadro, { id: 'x2', html: 'chegou durante a edição' });
  await expect(cartao(painel, 'chegou durante')).toBeVisible();
  await expect(c.getByLabel('Mensagem')).toHaveValue('texto corrigido');
  await c.getByRole('button', { name: 'Salvar' }).click();
  await expect(c.locator('.texto')).toHaveText('texto corrigido');

  await painel.waitForTimeout(600);
  await c.getByRole('button', { name: 'Colocar no ar' }).click();
  await painel.waitForTimeout(1700);
  await expect(painel.getByRole('heading', { name: 'Prévia, ainda fora do ar' })).toBeVisible();
  await expect(painel.getByRole('tab', { name: 'Exibidas' })).toHaveText('Exibidas 0');
  await c.getByRole('button', { name: 'Confirmar' }).click();
  await expect(painel.getByRole('heading', { name: 'No ar agora' })).toBeVisible();
  await expect(painel.getByLabel('Monitor do GC')).toContainText('texto corrigido');
});

test('moderador: link por reunião, aprova sem sessão e perde o acesso ao cancelar', async () => {
  const { quadro } = await abrirZoom(ctx, '151515151');
  await falar(quadro, { nome: 'Ana', destino: 'Todos', html: 'mod um' });
  await falar(quadro, { html: 'mod dois' });
  await falar(quadro, { html: 'mod três' });
  await escolher('151515151');
  await painel.getByText('Moderadores', { exact: true }).click();
  await painel.getByLabel('Número da reunião').fill('151 5151 51');
  await painel.getByLabel('Para quem').fill('Bia');
  await painel.evaluate(() => { navigator.clipboard.writeText = async (t) => { (window as any).copiado = t; }; });
  await painel.getByRole('button', { name: 'Criar link do moderador' }).click();
  await expect(painel.getByText('Link copiado. Mande em conversa privada')).toBeVisible();
  const link = await painel.evaluate(() => (window as any).copiado as string);
  expect(link).toContain('/moderador#151515151.');

  // Outro navegador, sem o cookie do painel.
  const nav = await chromium.launch({ channel: 'chromium' });
  try {
    const mod = await nav.newPage({ viewport: { width: 375, height: 800 } });
    const enderecos: string[] = [];
    mod.on('request', (r) => enderecos.push(r.url()));
    await mod.goto(link);
    // Uma mensagem por vez; as outras só no resumo.
    const decisao = mod.locator('article[data-mensagem]');
    await expect(decisao).toContainText('mod um');
    await expect(decisao).toHaveCount(1);
    expect(enderecos.join()).not.toContain(link.split('#')[1]);
    for (const t of ['Baixar JSON', 'Cor da faixa', 'Copiar link', 'Título', 'Criar link']) await expect(mod.getByText(t)).toHaveCount(0);
    expect(await mod.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await mod.screenshot({ path: '.tmp/moderador-375.png' });

    await falar(quadro, { html: `mod quatro ${'palavra '.repeat(230)}` });
    await expect(mod.getByRole('tab', { name: 'Novas' })).toHaveText('Novas 4');
    await expect(decisao).toContainText('mod um'); // chegada não troca a que está em decisão
    await expect(mod.getByText('1 de 4, 1 nova no fim')).toBeVisible();
    await mod.getByRole('button', { name: 'Colocar no ar' }).dblclick();
    await expect(painel.getByLabel('Monitor do GC')).toContainText('mod um', { timeout: 5000 });
    await expect(cartao(painel, 'mod um')).toHaveCount(0);
    // A lista do operador subiu por ação do moderador: os botões travam um instante e voltam.
    await expect(cartao(painel, 'mod dois').getByRole('button', { name: 'Colocar no ar' })).toBeEnabled();
    await painel.screenshot({ path: '.tmp/painel-moderadores.png', fullPage: true });

    await expect(decisao).toContainText('mod dois'); // o clique duplo não pegou a seguinte
    await expect(mod.getByLabel('Monitor do GC')).toContainText('mod um');
    await mod.screenshot({ path: '.tmp/moderador-noar-375.png' });
    await mod.getByRole('button', { name: 'Editar' }).click();
    await mod.getByLabel('Mensagem', { exact: true }).fill('mod dois corrigida');
    await mod.getByRole('button', { name: 'Salvar' }).click();
    await expect(cartao(painel, 'mod dois corrigida')).toBeVisible();
    await expect(decisao.locator('.texto')).toHaveText('mod dois corrigida');
    await mod.getByRole('button', { name: 'ver fila' }).or(mod.getByRole('button', { name: 'no fim' })).click();
    await mod.screenshot({ path: '.tmp/moderador-fila-375.png' });
    await mod.locator('.resumo li button').filter({ hasText: 'mod quatro' }).click();
    await mod.setViewportSize({ width: 375, height: 600 }); // texto longo em tela baixa: os botões continuam à mão
    await expect(mod.getByRole('button', { name: 'Descartar' })).toBeInViewport({ ratio: 1 });
    expect(await mod.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await mod.screenshot({ path: '.tmp/moderador-longa-375.png' });
    await mod.getByRole('button', { name: 'Mensagem anterior' }).click();
    await expect(decisao).toContainText('mod três');
    await mod.getByRole('button', { name: 'Descartar' }).click();
    await expect(painel.getByRole('tab', { name: 'Descartadas' })).toHaveText('Descartadas 1');
    await mod.getByRole('button', { name: 'Desfazer' }).click();
    await expect(painel.getByRole('tab', { name: 'Descartadas' })).toHaveText('Descartadas 0');
    await expect(cartao(painel, 'mod três')).toBeVisible();

    // O operador trata a que está em decisão: entra a seguinte, com os botões travados um instante.
    const emDecisao = (await decisao.locator('.texto').innerText()).trim();
    await cartao(painel, emDecisao).getByRole('button', { name: 'Guardar' }).click();
    await expect(decisao).not.toContainText(emDecisao);
    expect(await mod.getByRole('button', { name: 'Colocar no ar' }).isDisabled()).toBe(true);
    await expect(mod.getByRole('button', { name: 'Colocar no ar' })).toBeEnabled();
    await mod.setViewportSize({ width: 1280, height: 800 });
    await mod.screenshot({ path: '.tmp/moderador-1280.png' });
    await mod.getByRole('button', { name: 'Tirar do ar' }).click();
    await expect(painel.getByRole('heading', { name: 'Nada no ar' })).toBeVisible();

    // A chave do moderador não abre o resto.
    const headers = { Authorization: `Bearer ${link.split('#')[1]}` };
    for (const r of ['painel', 'gc', 'acessos', 'exportar?reuniao=x']) {
      expect((await mod.request.get(`${BASE}/api/${r}`, { headers })).status(), r).toBe(401);
    }

    await painel.locator('[data-acesso]').filter({ hasText: 'Bia' }).getByRole('button', { name: 'Cancelar acesso' }).click();
    await painel.getByRole('button', { name: 'Cancelar de vez' }).click();
    await expect(mod.getByText('Este link foi cancelado ou venceu')).toBeVisible();
    await expect(decisao).toHaveCount(0);
    const r = await mod.request.post(`${BASE}/api/moderador`, { headers, data: { acao: 'tirar' } });
    expect(r.status()).toBe(401);
    await mod.goto(`${BASE}/moderador`);
    await expect(mod.getByText('Link incompleto')).toBeVisible();
  } finally {
    await nav.close();
  }
  await painel.getByText('Moderadores', { exact: true }).click();
});

test('teclado: dois toques para o ar, desfazer e nada enquanto digita', async () => {
  const { quadro } = await abrirZoom(ctx, '161616161');
  for (const t of ['tecla um', 'tecla dois', 'tecla três']) await falar(quadro, { id: t.replace(' ', ''), nome: 'Ana', destino: 'Todos', html: t });
  await escolher('161616161');
  await expect(cartao(painel, 'tecla três')).toBeVisible();
  await painel.locator('.topo h1').click();
  await painel.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await painel.waitForTimeout(800);
  const monitor = painel.getByLabel('Monitor do GC');
  await painel.keyboard.press('ArrowDown');
  await expect(cartao(painel, 'tecla dois')).toHaveAttribute('aria-current', 'true');

  await painel.keyboard.press('Enter');
  await expect(monitor).toContainText('Prévia, ainda fora do ar');
  await expect(monitor).toContainText('tecla dois');
  await painel.screenshot({ path: '.tmp/painel-previa.png' });
  await painel.keyboard.press('Escape');
  await expect(monitor).not.toContainText('tecla dois');
  await painel.keyboard.press('Enter');
  await painel.keyboard.press('Enter'); // rápido demais: é o mesmo gesto
  await painel.waitForTimeout(1800);
  await expect(cartao(painel, 'tecla dois')).toBeVisible();
  await painel.keyboard.press('Enter');
  await expect(cartao(painel, 'tecla dois')).toHaveCount(0);
  await expect(painel.getByRole('heading', { name: 'No ar agora' })).toBeVisible();
  await expect(monitor).toContainText('tecla dois');

  await expect(cartao(painel, 'tecla três')).toHaveAttribute('aria-current', 'true'); // entra a que ocupou o lugar
  await painel.waitForTimeout(1300);
  await painel.keyboard.press('d');
  await expect(painel.getByRole('tab', { name: 'Descartadas' })).toHaveText('Descartadas 1');
  await painel.getByRole('button', { name: 'Desfazer' }).click();
  await expect(cartao(painel, 'tecla três')).toBeVisible();

  // Com o botão em foco, Enter também só mostra a prévia.
  await painel.waitForTimeout(1300);
  await cartao(painel, 'tecla três').getByRole('button', { name: 'Colocar no ar' }).focus();
  await painel.keyboard.press('Enter');
  await expect(painel.getByRole('heading', { name: 'Prévia, ainda fora do ar' })).toBeVisible();
  await expect(cartao(painel, 'tecla três')).toBeVisible();
  await painel.keyboard.press('Escape');

  // Outro aparelho guarda a mensagem que está sendo corrigida: a digitação não vira atalho.
  await cartao(painel, 'tecla três').getByRole('button', { name: 'Editar' }).click();
  await expect(painel.getByLabel('Mensagem', { exact: true })).toBeFocused();
  await painel.keyboard.type('d');
  const reuniao = await painel.locator('.reuniao select').inputValue();
  const id = await painel.locator('li[data-mensagem]').filter({ has: painel.locator('form') }).getAttribute('data-mensagem');
  expect((await painel.request.patch(`${BASE}/api/mensagens`, { data: { acao: 'guardar', reuniao, id }, headers: { Origin: BASE } })).ok()).toBe(true);
  for (let i = 0; i < 14; i++) {
    await painel.keyboard.press('d');
    await painel.waitForTimeout(200);
  }
  await expect(painel.getByRole('tab', { name: 'Guardadas' })).toHaveText('Guardadas 1');
  await expect(painel.getByRole('tab', { name: 'Novas' })).toHaveText('Novas 1');
  await expect(painel.getByRole('tab', { name: 'Descartadas' })).toHaveText('Descartadas 0');

  // Texto cortado na lista: o primeiro clique mostra inteiro, sem pôr no ar.
  await falar(quadro, { id: 'longa', nome: 'Ana', destino: 'Todos', html: `longa ${'palavra '.repeat(80)}` });
  await expect(cartao(painel, 'longa')).toBeVisible();
  await painel.waitForTimeout(800);
  await cartao(painel, 'longa').getByRole('button', { name: 'Colocar no ar' }).click();
  await expect(painel.getByRole('heading', { name: 'Prévia, ainda fora do ar' })).toBeVisible();
  await cartao(painel, 'longa').getByRole('button', { name: 'Confirmar' }).click();
  await expect(monitor.getByRole('heading', { name: 'No ar agora' })).toBeVisible();
  await expect(monitor).toContainText('longa');

  await painel.getByLabel('Título').click();
  await painel.keyboard.type('gd');
  await painel.waitForTimeout(800);
  await expect(painel.getByRole('tab', { name: 'Novas' })).toHaveText('Novas 1');
  await painel.getByRole('button', { name: 'Tirar do ar' }).click();
  await expect(painel.getByRole('heading', { name: 'Nada no ar' })).toBeVisible();
});

test('servidor fora do ar: a extensão guarda e reenvia', async () => {
  const { quadro } = await abrirZoom(ctx, '666666666');
  await apontar(sw, 'http://localhost:3999');
  await falar(quadro, { nome: 'Ana', destino: 'Everyone', html: 'escrita sem conexão' });
  const fila = () => sw.evaluate(async () => ((await (globalThis as any).chrome.storage.local.get('fila')).fila ?? []).length);
  await expect.poll(fila).toBe(1);
  await painel.waitForTimeout(5000);
  expect(await fila()).toBe(1);
  await apontar(sw, BASE);
  await expect.poll(fila, { timeout: 10_000 }).toBe(0);
  await escolher('666666666');
  await expect(cartao(painel, 'escrita sem conexão')).toBeVisible();
});

test('privada não escapa com cabeçalho atrasado nem quando o cabeçalho sai da tela', async () => {
  const { quadro } = await abrirZoom(ctx, '121212121');
  await falar(quadro, { id: 'c1', nome: 'Ana', destino: 'Everyone', html: 'pública inicial' });
  await falar(quadro, { id: 'c2', html: 'SIGILO atrasado', semRotulo: true });
  await quadro.waitForTimeout(1000);
  await quadro.evaluate(() => (window as any).cabecalho(1, 'Maria', 'para Você'));
  // Sem id no Zoom: a chave depende do nome, que some junto com o cabeçalho.
  await falar(quadro, { id: '', nome: 'Maria', destino: 'para Você', html: 'SIGILO um', semRotulo: true });
  await falar(quadro, { id: '', html: 'SIGILO dois', semRotulo: true });
  await quadro.waitForTimeout(2200);
  await quadro.evaluate(() => (window as any).sumir(3));
  await quadro.waitForTimeout(2200);
  await falar(quadro, { id: 'c9', nome: 'Rui', destino: 'Everyone', html: 'pública final' });
  await escolher('121212121');
  await expect(cartao(painel, 'pública final')).toBeVisible();
  await expect(painel.locator('li[data-mensagem]')).toHaveCount(2);
  await expect(painel.getByText('SIGILO')).toHaveCount(0);
});

test('sem cabeçalho na tela, o rótulo diz autor e destino; aba privada gera aviso', async () => {
  const { quadro } = await abrirZoom(ctx, '131313131');
  await falar(quadro, { nome: 'Maria', destino: 'Você (Mensagem direta)', html: 'SIGILO órfão', orfa: true });
  await falar(quadro, { nome: 'Curso Para Pais', destino: 'Todos', html: 'pública com nome difícil' });
  await falar(quadro, { nome: 'Rui', destino: 'Todos', html: 'pública órfã', orfa: true });
  await escolher('131313131');
  await expect(cartao(painel, 'pública órfã').locator('.nome')).toHaveText('Rui');
  await expect(cartao(painel, 'nome difícil').locator('.nome')).toHaveText('Curso Para Pais');
  await expect(painel.locator('li[data-mensagem]')).toHaveCount(2);
  await expect(painel.getByText('Destino não identificado')).toHaveCount(0);
  await quadro.evaluate(() => (window as any).abaPrivada(true));
  await expect(painel.getByText('Zoom: conversa privada aberta')).toBeVisible();
});

test('shadow DOM aberto e fechado', async () => {
  for (const [numero, modo] of [['777777771', 'open'], ['777777772', 'closed']]) {
    const { pagina, quadro } = await abrirZoom(ctx, numero, `?sombra=${modo}`);
    await falar(quadro, { nome: 'Ana', destino: 'Everyone', html: `na sombra ${modo}` });
    await escolher(numero);
    await expect(cartao(painel, `na sombra ${modo}`)).toBeVisible({ timeout: 8000 });
    await pagina.close();
  }
});

test('pergunta do webinar e chat fechado', async () => {
  const { pagina, quadro } = await abrirZoom(ctx, '777777773');
  await falar(quadro, { nome: 'Rui', html: 'Qual o prazo?', pergunta: true });
  await escolher('777777773');
  await expect(cartao(painel, 'Qual o prazo?')).toContainText('Pergunta');
  await pagina.close();
  await abrirZoom(ctx, '777777774', '?fechado');
  await expect(painel.getByText('Zoom: chat fechado')).toBeVisible({ timeout: 40_000 });
});

test('GC: fundo, texto longo, saída automática sem internet e chave inválida', async () => {
  const { quadro } = await abrirZoom(ctx, '888888888');
  await falar(quadro, { id: 'l1', nome: 'Ana', destino: 'Everyone', html: 'palavra '.repeat(249) });
  await falar(quadro, { id: 'l2', html: 'curta com tempo' });
  await escolher('888888888');
  const gc = await ctx.newPage();
  await gc.setViewportSize({ width: 1920, height: 1080 });
  await gc.goto(linkGc('&fundo=transparente'));
  expect(await gc.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  expect(await gc.title()).toBe('GC');
  expect(await gc.content()).not.toContain('GetMeetingChat');

  await cartao(painel, 'palavra').getByRole('button', { name: 'Colocar no ar' }).click();
  await expect(gc.locator('.gc.dentro')).toBeVisible({ timeout: 3000 });
  await gc.waitForTimeout(600);
  const m = await gc.evaluate(() => {
    const t = document.querySelector('.gc-texto')!;
    return { altura: document.querySelector('.gc')!.getBoundingClientRect().height, cortado: t.scrollHeight > t.clientHeight + 1 };
  });
  expect(m.altura).toBeLessThanOrEqual(432);
  expect(m.cortado).toBe(false);
  await gc.goto(linkGc());
  await expect(gc.locator('.gc.dentro')).toBeVisible();
  await gc.waitForTimeout(600);
  await gc.screenshot({ path: '.tmp/gc-longo.png' });

  await painel.locator('summary', { hasText: 'Saída automática' }).click();
  await painel.getByLabel('Sai sozinho após').fill('4');
  await painel.getByRole('button', { name: 'Salvar tempo' }).click();
  await painel.waitForTimeout(800);
  await cartao(painel, 'curta com tempo').getByRole('button', { name: 'Colocar no ar' }).click();
  await expect(gc.locator('.gc.dentro .gc-texto')).toHaveText('curta com tempo', { timeout: 3000 });
  await gc.route('**/api/gc', (r) => r.abort());
  await expect(gc.locator('.gc')).toHaveCount(0, { timeout: 6000 });
  await gc.unroute('**/api/gc');
  await painel.getByLabel('Sai sozinho após').fill('0');
  await painel.getByRole('button', { name: 'Salvar tempo' }).click();
  await painel.waitForTimeout(800);

  await aba('Exibidas');
  await cartao(painel, 'curta com tempo').getByRole('button', { name: 'Colocar no ar' }).click();
  await expect(gc.locator('.gc.dentro')).toBeVisible({ timeout: 7000 });
  await gc.route('**/api/gc', (r) => r.abort());
  await gc.waitForTimeout(8000);
  await expect(gc.locator('.gc.dentro .gc-texto')).toHaveText('curta com tempo');

  // Trocar o tempo com a mensagem já no ar.
  await gc.unroute('**/api/gc');
  await painel.getByLabel('Sai sozinho após').fill('3');
  await painel.getByRole('button', { name: 'Salvar tempo' }).click();
  await expect(gc.locator('.gc')).toHaveCount(0, { timeout: 10_000 });
  await expect(painel.getByRole('heading', { name: 'Nada no ar' })).toBeVisible();
  await painel.waitForTimeout(600);
  await painel.getByLabel('Sai sozinho após').fill('0');
  await painel.getByRole('button', { name: 'Salvar tempo' }).click();
  await gc.waitForTimeout(2500);
  await expect(gc.locator('.gc')).toHaveCount(0);

  const erros: string[] = [];
  const ruim = await ctx.newPage();
  ruim.on('console', (c) => erros.push(c.text()));
  await ruim.goto(`${BASE}/gc?chave=errada`);
  await ruim.waitForTimeout(1500);
  expect((await ruim.locator('body').innerText()).trim()).toBe('');
  expect(erros.join()).toContain('Chave inválida');
  await aba('Novas');
});

test('GC: seis modelos no ar, com cores próprias, texto longo e sem nome', async () => {
  const { quadro } = await abrirZoom(ctx, '171717171');
  const longo = 'palavra '.repeat(150).trim();
  await falar(quadro, { id: 'm1', nome: 'Ana Beatriz Figueiredo', destino: 'Todos', html: 'Vai ter gravação da aula?' });
  await falar(quadro, { id: 'm2', html: longo });
  await escolher('171717171');
  await expect(cartao(painel, 'palavra')).toBeVisible();
  const gc = await ctx.newPage();
  await gc.setViewportSize({ width: 1920, height: 1080 });
  await gc.goto(linkGc());
  await painel.waitForTimeout(800);
  await cartao(painel, 'Vai ter').getByRole('button', { name: 'Colocar no ar' }).click();
  await expect(gc.locator('.gc.dentro')).toBeVisible();

  if (!(await painel.getByRole('radio', { name: 'Clássico' }).isVisible())) await painel.locator('summary', { hasText: 'GC (vMix/OBS)' }).click();
  const salvar = painel.getByRole('button', { name: 'Salvar aparência' });
  const nomes = ['Barra lateral', 'Faixa inteira', 'Citação', 'Etiqueta', 'Central', 'Clássico'];
  for (const n of nomes) {
    await painel.getByRole('radio', { name: n }).check();
    await salvar.click();
    await expect(painel.getByText('Vale na hora, inclusive')).toBeVisible();
    await expect(gc.locator(`.gc.${n === 'Clássico' ? 'classico' : n === 'Barra lateral' ? 'lateral' : n === 'Faixa inteira' ? 'faixa' : n === 'Citação' ? 'citacao' : n.toLowerCase()}`)).toBeVisible({ timeout: 3000 });
    await gc.waitForTimeout(500);
    await gc.screenshot({ path: `.tmp/modelo-${n.split(' ')[0]}.png` });
    // O mesmo desenho com texto longo e sem nome, medido no próprio GC.
    const medida = await gc.evaluate((texto) => {
      const g = document.querySelector<HTMLElement>('.gc')!, t = document.querySelector<HTMLElement>('.gc-texto')!, q = document.querySelector<HTMLElement>('.palco')!;
      const caixa = g.getBoundingClientRect();
      const curta = { esquerda: caixa.left, direita: caixa.right, base: caixa.bottom };
      const antes = t.textContent;
      t.textContent = texto;
      t.style.maxHeight = 'none';
      let l = 2.5;
      while (l > 0.7 && g.offsetHeight > 432) q.style.setProperty('--letra', String(l -= 0.1));
      const semNome = g.cloneNode(true) as HTMLElement;
      semNome.querySelector('.gc-nome')!.remove();
      semNome.querySelector('.gc-texto')!.textContent = 'Oi';
      q.append(semNome);
      const s = semNome.getBoundingClientRect(), st = semNome.querySelector('.gc-texto')!.getBoundingClientRect();
      const orfa = s.width > 300 && st.left + parseFloat(getComputedStyle(semNome.querySelector('.gc-texto')!).paddingLeft) >= 95 && st.top >= s.top - 1 && st.bottom <= s.bottom + 1 && s.bottom <= 1026;
      semNome.remove();
      const r = { ...curta, orfa, altura: g.offsetHeight, letra: l, vaza: t.scrollWidth > t.clientWidth + 1 };
      t.textContent = antes;
      t.style.maxHeight = '';
      q.style.setProperty('--letra', '2.5');
      return r;
    }, longo);
    expect(medida.altura, n).toBeLessThanOrEqual(432);
    expect(medida.letra, n).toBeGreaterThan(0.9);
    expect(medida.vaza, n).toBe(false);
    expect(medida.orfa, `${n} sem nome`).toBe(true);
    expect(medida.esquerda, n).toBeGreaterThanOrEqual(0);
    expect(medida.direita, n).toBeLessThanOrEqual(1920);
    expect(medida.base, n).toBeLessThanOrEqual(1026); // margem segura de 5%
    await painel.waitForTimeout(600);
  }

  // As cores que a pessoa escolheu acompanham a troca de modelo e chegam ao ar.
  await painel.getByLabel('Fundo da mensagem').fill('#331144');
  await painel.getByLabel('Fonte da mensagem').fill('#ffee88');
  await painel.getByLabel('Fundo do nome').fill('#00ff00');
  await expect(painel.getByText('Há um verde parecido')).toBeVisible();
  await painel.getByLabel('Fundo do nome').fill('#ffffff');
  await painel.getByLabel('Fonte do nome').fill('#331144');
  await expect(painel.getByText('Há um verde parecido')).toHaveCount(0);
  await painel.getByRole('radio', { name: 'Etiqueta' }).check();
  await expect(painel.getByLabel('Fundo da mensagem')).toHaveValue('#331144');
  await painel.screenshot({ path: '.tmp/aparencia.png', fullPage: true });
  await painel.locator('.lado').evaluate((e) => { e.scrollTop = 420; });
  await painel.screenshot({ path: '.tmp/aparencia-2.png' });
  await salvar.click();
  const cor = (alvo: string, c: 'color' | 'backgroundColor') => () => gc.locator(alvo).evaluate((e, k) => getComputedStyle(e)[k], c);
  await expect.poll(cor('.etiqueta .gc-texto', 'backgroundColor'), { timeout: 4000 }).toBe('rgb(51, 17, 68)');
  expect(await cor('.gc-texto', 'color')()).toBe('rgb(255, 238, 136)');
  expect(await cor('.gc-nome', 'backgroundColor')()).toBe('rgb(255, 255, 255)');
  expect(await cor('.gc-nome', 'color')()).toBe('rgb(51, 17, 68)');

  // Longo de verdade, pelo caminho normal.
  await painel.waitForTimeout(800);
  await cartao(painel, 'palavra').getByRole('button', { name: 'Colocar no ar' }).click();
  await expect(gc.locator('.gc.dentro .gc-texto')).toContainText('palavra', { timeout: 4000 });
  await gc.waitForTimeout(600);
  expect(await gc.locator('.gc').evaluate((e) => (e as HTMLElement).offsetHeight)).toBeLessThanOrEqual(432);
  await gc.screenshot({ path: '.tmp/modelo-longo.png' });
  await painel.setViewportSize({ width: 375, height: 800 });
  expect(await painel.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await painel.setViewportSize({ width: 1280, height: 800 });

  await painel.getByRole('radio', { name: 'Clássico' }).check();
  await painel.getByRole('button', { name: 'Usar as cores sugeridas' }).click();
  await salvar.click();
  await painel.waitForTimeout(800);
  await painel.locator('summary', { hasText: 'GC (vMix/OBS)' }).click();
  await painel.getByRole('button', { name: 'Tirar do ar' }).click();
});

test('pausa: sem captura e sem uso por 15 minutos, quase para de consultar e volta sozinha', async () => {
  test.setTimeout(150_000);
  const { pagina, quadro } = await abrirZoom(ctx, '181818181');
  await falar(quadro, { id: 'p0', nome: 'Ana', destino: 'Todos', html: 'esquecida no ar' });
  await falar(quadro, { id: 'p1', nome: 'Ana', destino: 'Todos', html: 'antes da pausa' });
  await escolher('181818181');
  await expect(cartao(painel, 'antes da pausa')).toBeVisible();
  await cartao(painel, 'esquecida no ar').getByRole('button', { name: 'Colocar no ar' }).click();
  await expect(painel.getByLabel('Monitor do GC')).toContainText('esquecida no ar');
  const novo = await (await painel.request.post(`${BASE}/api/acessos`, {
    data: { numero: '181818181', nome: 'Bia', horas: 24 }, headers: { Origin: BASE },
  })).json();

  // Um contexto por tela: o relógio falso vale para o contexto inteiro.
  const nav = await chromium.launch({ channel: 'chromium' });
  try {
    const op = await abrirPainel(await nav.newContext());
    const mod = await (await nav.newContext()).newPage();
    const pedidos = { op: 0, mod: 0 };
    op.on('request', (r) => { if (r.url().includes('/api/')) pedidos.op++; });
    mod.on('request', (r) => { if (r.url().includes('/api/')) pedidos.mod++; });
    for (const p of [op, mod]) await p.clock.install();
    await op.goto(`${BASE}/painel`);
    await mod.goto(`${BASE}/moderador#${novo.chave}`);
    const titulo = (p: Page) => p.getByRole('heading', { name: 'Captura encerrada' });
    // De minuto em minuto, com o servidor respondendo. Um salto só seria um computador que dormiu.
    const passar = (minutos: number, ...telas: Page[]) => Promise.all(telas.map(async (p) => {
      for (let i = 0; i < minutos; i++) {
        await Promise.all([p.waitForResponse((r) => r.url().includes('/api/')), p.clock.fastForward('01:00')]);
      }
    }));
    await expect(cartao(op, 'antes da pausa')).toBeVisible();
    await expect(mod.locator('article[data-mensagem]')).toContainText('antes da pausa');

    // Com a captura viva, tela parada não pausa.
    await passar(20, op, mod);
    await op.waitForTimeout(500);
    for (const p of [op, mod]) await expect(titulo(p)).toHaveCount(0);

    await pagina.close();
    for (const p of [op, mod]) await expect(p.locator('.sinais')).toContainText('Sem Zoom', { timeout: 45_000 });

    // Computador que dormiu: não pausa na primeira resposta ao acordar.
    for (const p of [op, mod]) await p.clock.fastForward('20:00');
    await op.waitForTimeout(2500);
    for (const p of [op, mod]) await expect(titulo(p)).toHaveCount(0);

    await passar(14, op, mod);
    await op.waitForTimeout(500);
    for (const p of [op, mod]) await expect(titulo(p)).toHaveCount(0);
    await op.locator('.topo h1').click(); // alguém mexeu: a contagem recomeça só nesta tela
    await passar(2, op, mod);
    await expect(titulo(mod)).toBeVisible();
    await op.waitForTimeout(500);
    await expect(titulo(op)).toHaveCount(0);
    await passar(14, op);
    await expect(titulo(op)).toBeVisible();
    await mod.screenshot({ path: '.tmp/pausa.png' });

    // Em pausa: nada por vários segundos; uma consulta por minuto.
    await op.waitForTimeout(500);
    const antes = { ...pedidos };
    await op.waitForTimeout(4000);
    expect(pedidos).toEqual(antes);
    for (const p of [op, mod]) await p.clock.fastForward('01:00');
    await op.waitForTimeout(1500);
    expect(pedidos).toEqual({ op: antes.op + 1, mod: antes.mod + 1 });

    // A pausa não tira nada do ar, mas deixa tirar.
    await expect(painel.getByLabel('Monitor do GC')).toContainText('esquecida no ar');
    await mod.getByRole('button', { name: 'Tirar do ar' }).click();
    await expect(mod.getByRole('button', { name: 'Tirar do ar' })).toHaveCount(0);
    await expect(painel.getByLabel('Monitor do GC')).toContainText('Nada no ar');
    await expect(titulo(mod)).toBeVisible();
    await mod.getByRole('button', { name: 'Continuar' }).click();
    await expect(mod.locator('article[data-mensagem]')).toContainText('antes da pausa');

    // A captura volta e o painel retoma sem ninguém tocar em nada.
    const z = await abrirZoom(ctx, '181818181');
    await falar(z.quadro, { id: 'p1', nome: 'Ana', destino: 'Todos', html: 'antes da pausa' }); // reenvio: a fila não muda
    await expect(painel.locator('.sinais')).toContainText('Zoom 181818181', { timeout: 15_000 });
    await op.clock.fastForward('01:00');
    await expect(cartao(op, 'antes da pausa')).toBeVisible();

    // Outra reunião aberta depois não faz esta parecer parada.
    const outra = await abrirZoom(ctx, '191919191');
    await falar(outra.quadro, { nome: 'Rui', destino: 'Todos', html: 'da outra' });
    await expect(painel.locator('.sinais')).toContainText('Zoom 191919191', { timeout: 15_000 });
    await mod.waitForTimeout(2500);
    await expect(mod.locator('.sinais')).not.toContainText('Sem Zoom');

    // Mesmo sem sinal, mensagem chegando tira da pausa.
    await z.pagina.close();
    await outra.pagina.close();
    await expect(mod.locator('.sinais')).toContainText('Sem Zoom', { timeout: 45_000 });
    await passar(16, mod);
    await expect(titulo(mod)).toBeVisible();
    await mod.request.post(`${BASE}/api/mensagens`, {
      headers: { Authorization: `Bearer ${CHAVES.CHAVE_CAPTURA}` },
      data: { mensagens: [{ chave: 'p2', numero: '181818181', nome: 'Rui', texto: 'depois da pausa', origem: 'chat', destinoIncerto: false }] },
    });
    await mod.clock.fastForward('01:00');
    await expect(titulo(mod)).toHaveCount(0);
    await expect(mod.getByRole('tab', { name: 'Novas' })).toHaveText('Novas 2');
  } finally {
    await nav.close();
  }
});

test('servidor: moderador preso à reunião dele, texto desatualizado, origem de fora e cabeçalhos', async ({ request }) => {
  const captura = { Authorization: `Bearer ${CHAVES.CHAVE_CAPTURA}` };
  const m = (numero: string) => ({ chave: 'x1', numero, nome: 'Ana', texto: `da ${numero}`, origem: 'chat', destinoIncerto: false });
  expect((await request.post(`${BASE}/api/mensagens`, { headers: captura, data: { mensagens: [m('202020202'), m('212121212')] } })).status()).toBe(200);
  const { reunioes } = await (await painel.request.get(`${BASE}/api/painel?lista=1`)).json();
  const id = (n: string) => reunioes.find((r: { numero: string }) => r.numero === n).id;
  const { chave } = await (await painel.request.post(`${BASE}/api/acessos`, {
    data: { numero: '202020202', nome: '', horas: 24 }, headers: { Origin: BASE },
  })).json();

  const agir = async (data: object) => (await request.post(`${BASE}/api/moderador`, { headers: { Authorization: `Bearer ${chave}` }, data })).status();
  for (const acao of ['exibir', 'editar', 'guardar', 'descartar', 'recuperar']) {
    expect(await agir({ acao, reuniao: id('212121212'), id: 'x1', nome: 'Ana', texto: 'da 212121212' }), acao).toBe(403);
  }
  const alheia = await (await painel.request.get(`${BASE}/api/painel?reuniao=${id('212121212')}`)).json();
  expect(alheia.mensagens[0]).toMatchObject({ situacao: 'nova', texto: 'da 212121212' });
  const minha = { acao: 'exibir', reuniao: id('202020202'), id: 'x1' };
  expect(await agir(minha)).toBe(400);
  expect(await agir({ ...minha, nome: 'Ana', texto: 'versão antiga' })).toBe(409);
  expect(await agir({ ...minha, nome: 'Ana', texto: 'da 202020202' })).toBe(200);

  // Nem a chave de captura nem o cookie do painel abrem as rotas dos outros.
  expect((await request.get(`${BASE}/api/painel`, { headers: captura })).status()).toBe(401);
  expect((await painel.request.post(`${BASE}/api/mensagens`, { data: { mensagens: [m('202020202')] }, headers: { Origin: BASE } })).status()).toBe(401);
  const tirar = (Origin: string) => painel.request.post(`${BASE}/api/estado`, { data: { acao: 'tirar' }, headers: { Origin } });
  expect((await tirar('https://exemplo.com')).status()).toBe(403);
  expect((await tirar(BASE)).status()).toBe(200);
  expect((await request.post(`${BASE}/api/mensagens`, { headers: captura, data: { x: 'a'.repeat(210 * 1024) } })).status()).toBe(413);

  expect((await request.get(`${BASE}/entrar`)).headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  expect((await request.get(`${BASE}/gc`)).headers()['content-security-policy']).toContain("object-src 'none'");
  expect((await painel.context().cookies(BASE)).find((c) => c.name === 'gmc_sessao')).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
});

test('moderador tira do ar com outra exibição a caminho: nenhuma das duas fica', async () => {
  const captura = { Authorization: `Bearer ${CHAVES.CHAVE_CAPTURA}` };
  const m = (chave: string, texto: string) => ({ chave, numero: '232323232', nome: 'Ana', texto, origem: 'chat', destinoIncerto: false });
  await painel.request.post(`${BASE}/api/mensagens`, { headers: captura, data: { mensagens: [m('y1', 'primeira no ar'), m('y2', 'segunda a caminho')] } });
  const { chave } = await (await painel.request.post(`${BASE}/api/acessos`, {
    data: { numero: '232323232', nome: '', horas: 24 }, headers: { Origin: BASE },
  })).json();
  const mod = await ctx.newPage();
  await mod.goto(`${BASE}/moderador#${chave}`);
  const monitor = mod.getByLabel('Monitor do GC');
  await expect(mod.locator('article[data-mensagem]')).toContainText('primeira no ar');
  await mod.getByRole('button', { name: 'Colocar no ar' }).click();
  await expect(monitor).toContainText('primeira no ar');
  await expect(mod.locator('article[data-mensagem]')).toContainText('segunda a caminho');
  await mod.waitForTimeout(1000);
  let exibiu = false;
  await mod.route('**/api/moderador', async (r) => {
    if (r.request().postDataJSON()?.acao === 'exibir') {
      await new Promise((ok) => setTimeout(ok, 1200));
      exibiu = true;
    }
    await r.continue();
  });
  await mod.getByRole('button', { name: 'Colocar no ar' }).click();
  await monitor.getByRole('button', { name: 'Tirar do ar' }).click();
  await expect.poll(() => exibiu).toBe(true);
  await mod.waitForTimeout(2500);
  await expect(monitor).toContainText('Nada no ar');
  await expect(mod.getByRole('alert').filter({ hasText: 'mudar' })).toHaveCount(0);
});

test('extensão: o que não foi entregue em 24 horas sai do disco', async () => {
  const fila = () => sw.evaluate(async () => (await (globalThis as any).chrome.storage.local.get('fila')).fila.map((m: { chave: string }) => m.chave));
  await apontar(sw, 'http://localhost:9');
  try {
    await sw.evaluate(async () => {
      const m = { numero: '242424242', nome: 'Ana', texto: 'x', origem: 'chat', destinoIncerto: false };
      await (globalThis as any).chrome.storage.local.set({ fila: [{ ...m, chave: 'velha', em: Date.now() - 25 * 3600_000 }, { ...m, chave: 'recente', em: Date.now() }] });
    });
    await abrirZoom(ctx, '242424242');
    await expect.poll(fila, { timeout: 20_000 }).toEqual(['recente']);
  } finally {
    await apontar(sw, BASE);
  }
  await expect.poll(fila, { timeout: 20_000 }).toEqual([]);
});

test('trecho do console copia a estrutura sem nomes, mensagens nem número', async () => {
  const { pagina, quadro } = await abrirZoom(ctx, '123123123', '?sombra=open&pwd=senhasecreta');
  await falar(quadro, { id: 'uid-987654', nome: 'Fulano Sigiloso', destino: 'to Everyone', html: 'conteúdo reservado 4321' });
  const saida = await pagina.evaluate((codigo) => {
    let copiado = '';
    (window as any).copy = (t: string) => { copiado = t; };
    (0, eval)(codigo);
    return copiado;
  }, readFileSync('estrutura-zoom.js', 'utf8'));
  expect(saida).toContain('class="chat-item__sender"');
  expect(saida).toMatch(/aria-label="x+ x+ Para Everyone, 99:99/);
  expect(saida).not.toMatch(/Fulano|Sigiloso|reservado|conteúdo|4321|987654|123123123|senhasecreta/);
});

test('painel cabe em 375 px; título, apagar e janela da extensão', async () => {
  const { quadro } = await abrirZoom(ctx, '999999999');
  await falar(quadro, { nome: 'Ana', destino: 'Everyone', html: 'https://exemplo.com/' + 'a'.repeat(200) });
  await falar(quadro, { nome: 'Beatriz', destino: 'Everyone', html: 'Vai ter gravação?' });
  await escolher('999999999');
  await painel.getByLabel('Título').fill('Aula de teste');
  await painel.getByLabel('Título').press('Enter');
  await expect(painel.locator('.reuniao select').locator('option:checked')).toContainText('Aula de teste');
  await painel.setViewportSize({ width: 375, height: 800 });
  await expect(cartao(painel, 'Vai ter')).toBeVisible();
  expect(await painel.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await painel.screenshot({ path: '.tmp/painel-375.png' });
  await painel.setViewportSize({ width: 1280, height: 800 });

  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 352, height: 460 });
  await popup.goto(`chrome-extension://${new URL(sw.url()).host}/popup.html`);
  await expect(popup.locator('#servidor')).toHaveText('Conectado');
  await expect(popup.locator('#zoom')).toHaveText('Capturando (999999999)');
  await popup.getByRole('button', { name: 'Testar conexão' }).click();
  await expect(popup.locator('#servidor')).toHaveText('Conectado');
  await popup.screenshot({ path: '.tmp/popup.png' });

  if (!(await painel.getByRole('button', { name: 'Apagar esta reunião' }).isVisible())) await painel.locator('summary', { hasText: 'Reunião' }).click();
  await painel.getByRole('button', { name: 'Apagar esta reunião' }).click();
  await painel.getByRole('button', { name: 'Apagar de vez' }).click();
  await expect(painel.locator('.reuniao select').locator('option').filter({ hasText: '999999999' })).toHaveCount(0, { timeout: 5000 });
});

test('crédito do autor nas telas, abaixo de Tirar do ar, e nunca no GC', async () => {
  const captura = { Authorization: `Bearer ${CHAVES.CHAVE_CAPTURA}` };
  await painel.request.post(`${BASE}/api/mensagens`, { headers: captura, data: { mensagens: [
    { chave: 'c1', numero: '252525252', nome: 'Ana', texto: 'Mensagem de exemplo', origem: 'chat', destinoIncerto: false },
  ] } });
  const { chave } = await (await painel.request.post(`${BASE}/api/acessos`, {
    data: { numero: '252525252', nome: '', horas: 24 }, headers: { Origin: BASE },
  })).json();
  await escolher('252525252');
  await cartao(painel, 'Mensagem de exemplo').getByRole('button', { name: 'Colocar no ar' }).click();
  const mod = await ctx.newPage();
  await mod.goto(`${BASE}/moderador#${chave}`);
  await expect(mod.getByLabel('Monitor do GC')).toContainText('Mensagem de exemplo');
  const credito = (p: Page) => p.getByRole('link', { name: '@brunogalamba' });
  for (const [nome, p] of [['operador', painel], ['moderador', mod]] as const) {
    for (const [largura, altura] of [[1280, 800], [375, 667]]) {
      await p.setViewportSize({ width: largura, height: altura });
      await expect(credito(p)).toBeVisible();
      await expect(credito(p)).toHaveAttribute('href', 'https://galamba.dev');
      const c = (await credito(p).boundingBox())!;
      const t = (await p.getByRole('button', { name: 'Tirar do ar' }).boundingBox())!;
      expect(c.y, `${nome} ${largura}`).toBeGreaterThanOrEqual(t.y + t.height);
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(largura);
      await p.screenshot({ path: `.tmp/credito-${nome}-${largura}.png` });
    }
    await p.setViewportSize({ width: 1280, height: 800 });
  }
  const entrar = await ctx.newPage();
  await entrar.goto(`${BASE}/entrar`);
  await expect(credito(entrar)).toBeVisible();
  await entrar.screenshot({ path: '.tmp/credito-entrar.png' });
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 352, height: 480 });
  await popup.goto(`chrome-extension://${new URL(sw.url()).host}/popup.html`);
  await expect(credito(popup)).toBeVisible();
  await expect(credito(popup)).toHaveAttribute('href', 'https://galamba.dev');
  await popup.screenshot({ path: '.tmp/credito-popup.png' });

  const gc = await ctx.newPage();
  await gc.goto(linkGc());
  await expect(gc.locator('.gc.dentro')).toBeVisible();
  await expect(gc.getByText('brunogalamba')).toHaveCount(0);
  await painel.getByRole('button', { name: 'Tirar do ar' }).click();
});

test('chat fechado: reunião e webinar capturados pela memória da página, sem privadas nem repetidas', async () => {
  const enviados: string[] = [];
  const ouvir = (r: { url(): string; method(): string; postData(): string | null }) => { if (r.url().endsWith('/api/mensagens') && r.method() === 'POST') enviados.push(r.postData() ?? ''); };
  ctx.on('request', ouvir);
  const lembrar = (q: Frame, m: object) => q.evaluate((x) => (window as any).lembrar(x), m);

  for (const [numero, tipo] of [['262626261', 'reuniao'], ['262626262', 'webinar']]) {
    const { pagina, quadro } = await abrirZoom(ctx, numero, `?fechado&memoria=${tipo}`);
    await quadro.evaluate(() => (window as any).estado.newChat.meetingChat.push({ cat: -4, msgId: 'msgId-placeholder', text: 'AVISO do Zoom' }));
    await lembrar(quadro, { id: 'A1', nome: 'Ana', texto: 'fechado um' });
    await lembrar(quadro, { id: 'A2', nome: 'Ana', texto: 'fechado dois' });
    await lembrar(quadro, { id: 'P1', nome: 'Ana', texto: 'SEGREDO um', receiver: 'Eu', receiverId: 16778240 }); // isShowPrivately veio false numa privada real
    await lembrar(quadro, { id: 'P2', nome: 'Ana', texto: 'SEGREDO dois', receiver: 'Todos', receiverId: 16778241 }); // pessoa com o nome "Todos"
    await lembrar(quadro, { id: 'P3', nome: 'Ana', texto: 'SEGREDO três', privado: true });
    await lembrar(quadro, { id: 'E1', nome: 'Eva', texto: 'outro idioma', receiver: 'Jeder' });
    await quadro.evaluate(() => (window as any).estado.QAMeeting.questionList.push({ id: 'Q1', name: 'Rui', anony: false, text: 'pergunta fechada' }, { id: 'Q2', name: 'NOMEOCULTO', anony: true, text: 'pergunta anônima' }));
    await escolher(numero);
    await expect(cartao(painel, 'fechado um').locator('.nome')).toHaveText('Ana');
    await expect(cartao(painel, 'fechado dois')).toBeVisible();
    await expect(cartao(painel, 'outro idioma')).toContainText('privada'); // destino desconhecido pede confirmação
    await expect(cartao(painel, 'pergunta fechada').locator('.nome')).toHaveText('Rui');
    await expect(cartao(painel, 'pergunta anônima').locator('.nome')).toHaveText('Anônimo');
    await expect(painel.locator('li[data-mensagem]')).toHaveCount(5);
    await expect(painel.getByText('Capturando').or(painel.locator('.sinais span:not(.ruim)').filter({ hasText: 'Zoom' })).first()).toBeVisible();
    // Recarregar a página do Zoom relê tudo e não repete nada.
    await pagina.reload();
    const q2 = await quadroDe(pagina);
    for (const [id, texto] of [['A1', 'fechado um'], ['A2', 'fechado dois'], ['A3', 'depois de recarregar']]) await lembrar(q2, { id, nome: 'Ana', texto });
    await expect(cartao(painel, 'depois de recarregar')).toBeVisible();
    await expect(painel.locator('li[data-mensagem]')).toHaveCount(6);
    await pagina.close();
  }
  expect(enviados.join('')).toContain('fechado um');
  expect(enviados.join('')).not.toMatch(/SEGREDO|NOMEOCULTO|AVISO/);
  ctx.off('request', ouvir);
});

test('chat aberto com memória: não repete, a tela cobre o que faltar e assume se a memória sumir', async () => {
  const { quadro } = await abrirZoom(ctx, '272727272', '?memoria');
  const nos2 = async (id: string, texto: string) => {
    await quadro.evaluate((x) => (window as any).lembrar(x), { id, nome: 'Bia', texto });
    await falar(quadro, { id, nome: 'Bia', destino: 'Todos', html: texto });
  };
  await nos2('B1', 'nos dois lugares');
  await quadro.evaluate((x) => (window as any).lembrar(x), { id: 'P9', nome: 'Bia', texto: 'SEGREDO', receiver: 'Eu', receiverId: 16778240 });
  await falar(quadro, { id: 'P9', nome: 'Bia', destino: 'Todos', html: 'SEGREDO' }); // rótulo enganoso: vale a memória
  await falar(quadro, { id: 'B2', nome: 'Bia', destino: 'Todos', html: 'só na tela' });
  await escolher('272727272');
  await expect(cartao(painel, 'nos dois lugares')).toHaveCount(1);
  await expect(cartao(painel, 'só na tela')).toBeVisible({ timeout: 10_000 });
  await quadro.evaluate(() => { const e = (window as any).estado; delete e.newChat; delete e.chat; }); // o Zoom mudou
  await falar(quadro, { id: 'B3', nome: 'Bia', destino: 'Todos', html: 'sem memória' });
  await expect(cartao(painel, 'sem memória')).toBeVisible();
  await expect(painel.locator('li[data-mensagem]')).toHaveCount(3);
  await expect(painel.getByText('SEGREDO')).toHaveCount(0);
});

test('sair do painel pede confirmação, cabe em 375 px e volta a exigir a senha', async () => {
  // Navegador à parte: sair não pode derrubar a sessão usada pelos outros testes.
  const navegador = await chromium.launch({ channel: 'chromium' });
  const p = await navegador.newPage({ viewport: { width: 375, height: 800 } });
  await p.goto(`${BASE}/entrar`);
  await p.getByLabel('Senha do painel').fill(CHAVES.SENHA_PAINEL);
  await p.getByRole('button', { name: 'Entrar' }).click();
  const sair = p.getByRole('button', { name: 'Sair' });
  await expect(sair).toBeVisible();
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await p.screenshot({ path: '.tmp/sair-375.png' });
  p.once('dialog', (d) => d.dismiss());
  await sair.click();
  await expect(sair).toBeVisible();
  p.once('dialog', (d) => d.accept());
  await sair.click();
  await p.waitForURL('**/entrar');
  await p.goto(`${BASE}/painel`);
  await p.waitForURL('**/entrar');
  await navegador.close();
});

test('TP: mostra o que está no ar, centralizado, em pé e deitado, e espelhado por link', async () => {
  const captura = { Authorization: `Bearer ${CHAVES.CHAVE_CAPTURA}` };
  const longo = 'palavra '.repeat(150).trim();
  await painel.request.post(`${BASE}/api/mensagens`, { headers: captura, data: { mensagens: [
    { chave: 't1', numero: '363636363', nome: 'Ana', texto: 'Vai ter gravação?', origem: 'chat', destinoIncerto: false },
    { chave: 't2', numero: '363636363', nome: 'Bia', texto: longo, origem: 'chat', destinoIncerto: false },
    { chave: 't3', numero: '363636363', nome: 'Caio', texto: 'https://exemplo.com/' + 'a'.repeat(200), origem: 'chat', destinoIncerto: false },
  ] } });
  await escolher('363636363');
  const tp = await ctx.newPage();
  await tp.goto(`${BASE}/tp?chave=${CHAVES.CHAVE_GC}`);
  expect(await tp.title()).toBe('TP');
  expect(await tp.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(0, 0, 0)');
  expect((await tp.locator('body').innerText()).trim()).toBe('');

  for (const [trecho, foto] of [['Vai ter gravação?', 'curta'], ['palavra palavra', 'longa'], ['exemplo.com', 'link']]) {
    await cartao(painel, trecho).getByRole('button', { name: 'Colocar no ar' }).click();
    await expect(tp.locator('.tp-texto')).toContainText(trecho, { timeout: 7000 });
    for (const [largura, altura, formato] of [[1280, 720, 'deitado'], [720, 1280, 'empe']] as const) {
      await tp.setViewportSize({ width: largura, height: altura });
      await tp.waitForTimeout(300);
      const m = (await tp.locator('.tp-bloco').boundingBox())!;
      expect(m.y, `${foto} ${formato}`).toBeGreaterThanOrEqual(0);
      expect(m.y + m.height).toBeLessThanOrEqual(altura);
      expect(Math.abs(m.y + m.height / 2 - altura / 2)).toBeLessThan(3);
      expect(Math.abs(m.x + m.width / 2 - largura / 2)).toBeLessThan(3);
      expect(await tp.locator('.tp-bloco').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await tp.screenshot({ path: `.tmp/tp-${foto}-${formato}.png` });
    }
    await painel.waitForTimeout(600);
  }

  // Área personalizada: metade da largura e da altura, no centro; depois volta a preencher.
  const area = () => tp.locator('.tp-area').evaluate((el) => {
    const r = el.getBoundingClientRect();
    const pai = el.parentElement!;
    const margem = parseFloat(getComputedStyle(pai).paddingLeft) * 2;
    return {
      largura: r.width / (pai.clientWidth - margem), altura: r.height / (pai.clientHeight - margem),
      x: r.x + r.width / 2 - innerWidth / 2, y: r.y + r.height / 2 - innerHeight / 2,
    };
  });
  await painel.locator('summary', { hasText: 'Teleprompter' }).click();
  await painel.getByLabel('Área de exibição personalizada').check();
  await painel.getByLabel('Tamanho da área').fill('50');
  await expect.poll(async () => (await area()).largura, { timeout: 7000 }).toBeLessThan(0.52);
  const metade = await area();
  expect(metade.altura).toBeCloseTo(0.5, 1);
  expect(Math.abs(metade.x)).toBeLessThan(3);
  expect(Math.abs(metade.y)).toBeLessThan(3);
  await expect.poll(() => tp.locator('.tp-bloco').evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.offsetHeight <= el.parentElement!.clientHeight)).toBe(true);
  await tp.screenshot({ path: '.tmp/tp-metade.png' });
  await painel.setViewportSize({ width: 375, height: 800 });
  await painel.getByLabel('Tamanho da área').scrollIntoViewIfNeeded();
  expect(await painel.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await painel.screenshot({ path: '.tmp/dimensao-375.png' });
  await painel.setViewportSize({ width: 1280, height: 800 });
  await painel.getByLabel('Preencher toda a tela').check();
  await expect.poll(async () => (await area()).largura, { timeout: 7000 }).toBeGreaterThan(0.98);
  await painel.locator('summary', { hasText: 'Teleprompter' }).click();

  await tp.goto(`${BASE}/tp?chave=${CHAVES.CHAVE_GC}&espelho=1`);
  await expect(tp.locator('.tp')).toHaveCSS('transform', 'matrix(-1, 0, 0, 1, 0, 0)');
  await painel.getByRole('button', { name: 'Tirar do ar' }).click();
  await expect(tp.locator('.tp-bloco')).toHaveCount(0, { timeout: 7000 });
});
