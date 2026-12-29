import '../base.css';
import '../painel/painel.css';
import Credito from '../credito.tsx';
import Formulario from './formulario.tsx';

export default function Entrar() {
  return (
    <main className="entrada">
      <h1>GetMeetingChat</h1>
      <p className="lema">Do chat do Zoom para a tela, só o que você aprovar.</p>
      <Formulario />
      <Credito />
    </main>
  );
}
