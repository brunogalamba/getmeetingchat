import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type BrowserContext, type Frame, type Page, type Worker } from '@playwright/test';

/** Cada parte dos testes tem servidor, porta e pasta de build próprios. */
export const PARTE = process.env.PARTE ?? '1';
export const PORTA = 3100 + Number(PARTE);
export const BASE = `http://localhost:${PORTA}`;
export const CHAVES = {
  SENHA_PAINEL: 'teste',
  SEGREDO_SESSAO: 's'.repeat(64),
  CHAVE_CAPTURA: 'c'.repeat(64),
  CHAVE_GC: 'g'.repeat(64),
};
const aqui = import.meta.dirname;

/**
 * Chrome com a extensão real. Só o manifesto muda: a permissão opcional vira fixa,
 * porque o Playwright não consegue clicar na janela de permissão do Chrome.
 * app.zoom.us é interceptado e devolve a página que imita o chat.
 */
export async function abrirChrome() {
  const pasta = mkdtempSync(join(tmpdir(), 'gmc-'));
  const ext = join(pasta, 'extensao');
  cpSync(join(aqui, '../extensao'), ext, { recursive: true });
  const manifesto = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8'));
  manifesto.host_permissions = ['http://localhost/*'];
  writeFileSync(join(ext, 'manifest.json'), JSON.stringify(manifesto));

  const ctx = await chromium.launchPersistentContext(join(pasta, 'perfil'), {
    channel: 'chromium',
    viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  await ctx.route('https://app.zoom.us/**', (r) =>
    r.fulfill({ contentType: 'text/html; charset=utf-8', path: join(aqui, r.request().url().includes('/quadro') ? 'zoom-falso.html' : 'zoom-topo.html') }));
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  await apontar(sw, BASE);
  return { ctx, sw, fechar: async () => { await ctx.close(); rmSync(pasta, { recursive: true, force: true }); } };
}

export const apontar = (sw: Worker, endereco: string) =>
  sw.evaluate(async ([e, c]) => {
    await (globalThis as any).chrome.storage.local.set({ endereco: e, chave: c });
  }, [endereco, CHAVES.CHAVE_CAPTURA]);

export async function abrirZoom(ctx: BrowserContext, numero: string, modo = ''): Promise<{ pagina: Page; quadro: Frame }> {
  const pagina = await ctx.newPage();
  await pagina.goto(`https://app.zoom.us/wc/${numero}/join${modo}`);
  return { pagina, quadro: await quadroDe(pagina) };
}
export async function quadroDe(pagina: Page): Promise<Frame> {
  const el = await pagina.waitForSelector('iframe');
  const q = (await el.contentFrame())!;
  await q.waitForFunction(() => 'falar' in window);
  return q;
}

export type Fala = { id?: string; nome?: string; destino?: string; html: string; pergunta?: boolean; orfa?: boolean; semRotulo?: boolean };
export const falar = (q: Frame, f: Fala) => q.evaluate((x) => (window as any).falar(x), f);

export async function abrirPainel(ctx: BrowserContext): Promise<Page> {
  const p = await ctx.newPage();
  await p.goto(`${BASE}/painel`);
  if (p.url().endsWith('/entrar')) {
    await p.getByLabel('Senha do painel').fill(CHAVES.SENHA_PAINEL);
    await p.getByRole('button', { name: 'Entrar' }).click();
    await p.waitForURL('**/painel');
  }
  return p;
}
export const cartao = (p: Page, texto: string) => p.locator('li[data-mensagem]').filter({ hasText: texto });
export const linkGc = (extra = '') => `${BASE}/gc?chave=${CHAVES.CHAVE_GC}${extra}`;
