import { useState } from "react"
import { CONTAINERS, CODECS, descrever, normalizar } from "./formatos"
import "./PainelFormato.css"

const VIDEOS = Object.keys(CONTAINERS).filter((c) => CONTAINERS[c].video.length);
const AUDIOS = Object.keys(CONTAINERS).filter((c) => !CONTAINERS[c].video.length);

function Grupo({ titulo, itens, atual, aceitos = itens, rotulo, aoEscolher }) {
  return (
    <fieldset>
      <legend>{titulo}</legend>
      {itens.map((item) => (
        <button
          type="button" key={item} aria-pressed={item === atual}
          disabled={!aceitos.includes(item)} onClick={() => aoEscolher(item)}
        >
          {rotulo(item)}
        </button>
      ))}
    </fieldset>
  );
}

export default function PainelFormato({ config, aoMudar, desativado }) {
  const [aberto, setAberto] = useState(false);
  const atual = CONTAINERS[config.container];
  const mudar = (parte) => aoMudar(normalizar({ ...config, ...parte }));
  const container = (c) => CONTAINERS[c].rotulo;

  return (
    <div className="PainelFormato">
      <button className="Modo" type="button" aria-expanded={aberto} disabled={desativado} onClick={() => setAberto(!aberto)}>
        {descrever(config)}
      </button>

      {aberto && !desativado && (
        <div className="Janela" role="dialog" aria-label="Formato do download">
          <Grupo titulo="Vídeo" itens={VIDEOS} atual={config.container} rotulo={container} aoEscolher={(c) => mudar({ container: c })} />
          <Grupo titulo="Só áudio" itens={AUDIOS} atual={config.container} rotulo={container} aoEscolher={(c) => mudar({ container: c })} />
          {config.video && (
            <>
              <Grupo titulo="Codec de vídeo" itens={Object.keys(CODECS).slice(0, 5)} aceitos={atual.video}
                atual={config.video} rotulo={(c) => CODECS[c]} aoEscolher={(video) => mudar({ video })} />
              <Grupo titulo="Codec de áudio" itens={Object.keys(CODECS).slice(5)} aceitos={atual.audio}
                atual={config.audio} rotulo={(c) => CODECS[c]} aoEscolher={(audio) => mudar({ audio })} />
            </>
          )}
          <p>
            {atual.capa ? 'Com a capa do YT Music.' : 'Este formato é salvo sem capa.'}
            {config.video && ' Se precisar converter o vídeo, pode demorar.'}
          </p>
        </div>
      )}
    </div>
  );
}