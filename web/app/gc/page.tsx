import type { Metadata } from 'next';
import Gc from './gc.tsx';
import './gc.css';

export const metadata: Metadata = { title: { absolute: 'GC' } };

export default async function Pagina({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { chave, fundo } = await searchParams;
  return (
    <>
      <style>{`html, body { background: ${fundo === 'transparente' ? 'transparent' : '#00ff00'}; }`}</style>
      <Gc chave={typeof chave === 'string' ? chave : ''} />
    </>
  );
}
