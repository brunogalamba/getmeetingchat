import '../base.css';
import Credito from '../credito.tsx';
import Formulario from './formulario.tsx';

export default function Entrar() {
  return (
    <main style={{ maxWidth: 360, margin: '0 auto', padding: '18vh 20px 0' }}>
      <h1 style={{ margin: '0 0 24px', fontSize: 28 }}>GetMeetingChat</h1>
      <Formulario />
      <Credito />
    </main>
  );
}
