import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import '../base.css';
import './painel.css';
import { ambiente } from '../../lib/ambiente.ts';
import { COOKIE, sessaoValida } from '../../lib/auth.ts';
import Painel from './painel.tsx';

export default async function Pagina() {
  if (!sessaoValida((await cookies()).get(COOKIE)?.value)) redirect('/entrar');
  const ip = process.env.NODE_ENV !== 'production' && process.env.IP_REDE_LOCAL;
  return <Painel chaveGc={ambiente().CHAVE_GC} baseGc={ip ? `http://${ip}:${process.env.PORT ?? 3000}` : null} />;
}
