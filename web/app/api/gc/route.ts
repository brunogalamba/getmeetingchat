import { armazenamento } from '../../../lib/armazenamento.ts';
import { estadoGc } from '../../../lib/fila.ts';
import { json, rota } from '../../../lib/rota.ts';

export const GET = rota('gc', async () => json(await estadoGc(armazenamento())));
