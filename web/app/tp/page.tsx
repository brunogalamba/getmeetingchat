import type { Metadata } from 'next';
import Tp from './tp.tsx';
import './tp.css';

export const metadata: Metadata = { title: { absolute: 'TP' } };

export default async function Pagina({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { chave, espelho } = await searchParams;
  return <Tp chave={typeof chave === 'string' ? chave : ''} espelho={espelho === '1'} />;
}
