import type { Metadata } from 'next';
import '../base.css';
import '../painel/painel.css';
import Moderador from './moderador.tsx';

export const metadata: Metadata = { title: 'Painel do Moderador' };

export default function Pagina() {
  return <Moderador />;
}
