import { useState } from 'react';
import { MODELOS, problemas, type Cores, type Modelo } from '../../lib/gc.ts';
import type { Config } from '../../lib/tipos.ts';
import Arte from '../gc/arte.tsx';

type Escolha = Pick<Config, 'modelo' | 'cores' | 'segundos'>;
const iguais = (a: Cores, b: Cores) => (Object.keys(a) as (keyof Cores)[]).every((k) => a[k] === b[k]);

export default function Aparencia(p: { config: Escolha; ocupado: boolean; salvar: (c: Escolha) => void }) {
  const [modelo, setModelo] = useState(p.config.modelo);
  const [cores, setCores] = useState(p.config.cores);
  const [segundos, setSegundos] = useState(String(p.config.segundos));
  const sugeridas = MODELOS[modelo].cores;
  const mudou = modelo !== p.config.modelo || !iguais(cores, p.config.cores) || Number(segundos) !== p.config.segundos;

  function trocar(novo: Modelo) {
    // Cores que a pessoa escolheu acompanham a troca de modelo; as sugeridas dão lugar às do novo.
    if (iguais(cores, sugeridas)) setCores(MODELOS[novo].cores);
    setModelo(novo);
  }
  const cor = (campo: keyof Cores, rotulo: string) => (
    <label className="campo cor">{rotulo}
      <input type="color" value={cores[campo]} onChange={(e) => setCores({ ...cores, [campo]: e.target.value })} />
    </label>
  );

  return (
    <form className="aparencia" onSubmit={(e) => { e.preventDefault(); p.salvar({ modelo, cores, segundos: Number(segundos) }); }}>
      <fieldset className="modelos">
        <legend>Modelo</legend>
        {(Object.keys(MODELOS) as Modelo[]).map((m) => (
          <label key={m}>
            <input type="radio" name="modelo" value={m} checked={m === modelo} onChange={() => trocar(m)} />
            <span className="quadro" aria-hidden="true">
              <Arte modelo={m} cores={m === modelo ? cores : MODELOS[m].cores} nome="Ana Lima" texto="Boa noite!" dentro />
            </span>
            {MODELOS[m].titulo}
          </label>
        ))}
      </fieldset>

      <div className="config">
        {cor('nomeFundo', MODELOS[modelo].linha ? 'Detalhe do nome' : 'Fundo do nome')}
        {cor('nomeTexto', 'Fonte do nome')}
        {cor('textoFundo', MODELOS[modelo].linha ? 'Fundo da caixa' : 'Fundo da mensagem')}
        {cor('textoTexto', 'Fonte da mensagem')}
      </div>
      {!iguais(cores, sugeridas) && <button type="button" onClick={() => setCores(sugeridas)}>Usar as cores sugeridas</button>}

      <div className="fraco">Como fica no ar</div>
      <div className="quadro" aria-hidden="true">
        <Arte modelo={modelo} cores={cores} nome="Ana Lima" texto="Quero saber se a mesma ideia vale para equipes pequenas, com duas ou três pessoas." dentro />
      </div>
      <div role="status">{problemas(modelo, cores).map((x) => <p key={x} className="alerta-texto">{x}</p>)}</div>

      <label className="campo">Sai sozinho após (segundos, 0 = manual)
        <input type="number" min={0} max={3600} step={1} required value={segundos} onChange={(e) => setSegundos(e.target.value)} />
      </label>
      <button className="principal" disabled={p.ocupado}>Salvar configurações</button>
      {mudou ? <p className="alerta-texto">Alterações ainda não salvas.</p>
        : <p className="fraco">Vale na hora, inclusive para o que já está no ar.</p>}
    </form>
  );
}
