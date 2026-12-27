import { cookies } from 'next/headers';
import { ambiente } from './ambiente.ts';
import { bearer, COOKIE, iguais, lerChaveModerador, sessaoValida } from './auth.ts';
import { ErroConfig, ErroHttp } from './erros.ts';

const MAX_CORPO = 200 * 1024;

export function json(dados: unknown, status = 200, cabecalhos: Record<string, string> = {}) {
  return Response.json(dados, { status, headers: { 'Cache-Control': 'no-store', ...cabecalhos } });
}

type Acesso = 'captura' | 'gc' | 'sessao' | 'livre';

async function autorizar(req: Request, acesso: Acesso) {
  const env = ambiente();
  if (acesso === 'captura' || acesso === 'gc') {
    const esperada = acesso === 'captura' ? env.CHAVE_CAPTURA : env.CHAVE_GC;
    if (!iguais(bearer(req.headers.get('authorization')), esperada)) throw new ErroHttp(401, 'Chave inválida.');
    return;
  }
  if (acesso === 'sessao' && !sessaoValida((await cookies()).get(COOKIE)?.value)) {
    throw new ErroHttp(401, 'Sessão encerrada. Entre de novo.');
  }
  // Além do SameSite=Strict: gravações só a partir da própria página.
  const origem = req.headers.get('origin');
  if (req.method !== 'GET' && origem && URL.parse(origem)?.host !== req.headers.get('host')) {
    throw new ErroHttp(403, 'Origem não permitida.');
  }
}

/** Rota do moderador: `fn` recebe o acesso já com a assinatura conferida. */
export function rotaModerador(fn: (req: Request, acesso: { numero: string; id: string }) => Promise<Response>) {
  return rota('livre', async (req) => {
    const acesso = lerChaveModerador(bearer(req.headers.get('authorization')));
    if (!acesso) throw new ErroHttp(401, 'Link inválido.');
    return fn(req, acesso);
  });
}

export function rota(acesso: Acesso, fn: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    try {
      await autorizar(req, acesso);
      return await fn(req);
    } catch (e) {
      if (e instanceof ErroHttp) return json({ erro: e.message }, e.status);
      if (e instanceof ErroConfig) {
        console.error('[config]', e.message);
        return json({ erro: e.message }, 500);
      }
      // Só o tipo do erro: a mensagem poderia trazer conteúdo do chat.
      console.error('[api]', new URL(req.url).pathname, (e as Error)?.name);
      return json({ erro: 'Erro no servidor.' }, 500);
    }
  };
}

export async function corpo(req: Request): Promise<unknown> {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_CORPO) throw new ErroHttp(413, 'Corpo grande demais.');
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength > MAX_CORPO) throw new ErroHttp(413, 'Corpo grande demais.');
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new ErroHttp(400, 'JSON inválido.');
  }
}
