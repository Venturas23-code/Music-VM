import { useRef, useState } from "react"
import Visualizer from "./Visualizer"
import Manutencao from "./Manutencao"
import useControleMidia from "./useControleMidia"
import PainelFormato from "./PainelFormato"
import { PADRAO, normalizar, descrever } from "./formatos"

const Icone = ({ d }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>
);
const ICONES = {
  tocar: 'M8 5v14l11-7z',
  pausar: 'M6 5h4v14H6zM14 5h4v14h-4z',
  anterior: 'M6 5h2v14H6zM20 5v14L9 12z',
  proxima: 'M16 5h2v14h-2zM4 5l11 7-11 7z',
};

// ordem em que o botão de repetição alterna
const REPETIR = {
  nao: { proximo: 'lista', rotulo: 'Repetir: não' },
  lista: { proximo: 'uma', rotulo: 'Repetir: lista' },
  uma: { proximo: 'nao', rotulo: 'Repetir: música' },
};

// a mqdefault do YouTube é 16:9 sem faixas pretas; o object-fit corta o quadrado central
const capaDe = (m) => {
  const url = m.thumbnail_mini || m.thumbnail;
  return /ytimg\.com|img\.youtube\.com/.test(url)
    ? `https://i.ytimg.com/vi/${m.videoId}/mqdefault.jpg`
    : url;
};

const duracao = (d) => {
  if (d == null) return '';
  const total = Math.floor(d);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

// só usa crossOrigin se o servidor do stream permitir, senão o áudio nem carrega
const temCors = async (url) => {
  const controle = new AbortController();
  try {
    await fetch(url, { signal: controle.signal });
    return true;
  } catch {
    return false;
  } finally {
    controle.abort();
  }
};

export default function App() {
  const [search, setSearch] = useState('');
  const [musicas, setMusicas] = useState([]);
  const [midia, setMidia] = useState(null); // { video, audio }
  const [tocando, setTocando] = useState(false);
  const [tempo, setTempo] = useState(0);
  const [total, setTotal] = useState(0);
  const [volume, setVolume] = useState(1);
  const [cinema, setCinema] = useState(false);
  const videoRef = useRef(null);
  const audioRef = useRef(null);
  const querTocar = useRef(false); // o que o usuário quer, mesmo durante o buffer
  const pedido = useRef(0);        // ignora respostas de cliques antigos
  const [status, setStatus] = useState('Pesquise uma música ou um artista para começar.');
  const [carregando, setCarregando] = useState(false);
  const [selecionada, setSelecionada] = useState(null);
  const [aviso, setAviso] = useState('');
  const tentativasRef = useRef(0);
  const recuperandoRef = useRef(false);
  const tempoRecuperacaoRef = useRef(0);
  const urlOriginalRef = useRef(null);

  const [download, setDownload] = useState(''); // texto do progresso; vazio = parado

  const [config, setConfig] = useState(() => {
    try {
      return normalizar(JSON.parse(localStorage.getItem('formato')) ?? PADRAO);
    } catch {
      return PADRAO;
    }
  });
  const mudarConfig = (nova) => {
    setConfig(nova);
    localStorage.setItem('formato', JSON.stringify(nova));
  };
  const [repetir, setRepetir] = useState('nao');
  const [qualidade, setQualidade] = useState(() => localStorage.getItem('qualidade') || 'max');

  const mudarQualidade = (nova) => {
    setQualidade(nova);
    localStorage.setItem('qualidade', nova);
    if (!selecionada) return;
    // entre qualidades de vídeo continua do mesmo ponto; "sem vídeo" troca de faixa
    const mesmaFaixa = nova !== 'sem' && qualidade !== 'sem';
    abrirVideo(selecionada, nova, mesmaFaixa ? tempo : 0);
  };

  const MAX_TENTATIVAS = 3;

  const baixar = async () => {
    if (download || !selecionada) return;
    const musica = selecionada;
    const parar = window.YTapi.aoProgredirDownload(setDownload);
    setDownload('Preparando…');
    try {
      const { cancelado } = await window.YTapi.BaixarClipe(musica, config);
      if (!cancelado) setStatus(`“${musica.title}” salvo em ${descrever(config)}.`);
    } catch (err) {
      console.error('Erro ao baixar', err);
      setStatus(`Não deu para baixar “${musica.title}”. Tente de novo.`);
    } finally {
      parar();
      setDownload('');
    }
  };

  const pesquisar = async (e) => {
    e.preventDefault();
    if (!search.trim() || carregando) return;

    setCarregando(true);
    setStatus('Procurando músicas…');
    try {
      const resposta = await window.YTapi.buscarMusicas(search);
      // o YT Music às vezes repete a mesma faixa nos resultados
      const resultado = [...new Map(resposta.map((m) => [m.videoId, m])).values()];
      setMusicas(resultado);
      setStatus(resultado.length ? '' : 'Nenhuma música encontrada. Tente outro nome.');
      if (resultado[0]?.porId) abrirVideo(resultado[0]); // ID ou link: já abre
    } catch (err) {
      console.error('Erro na busca', err);
      setMusicas([]);
      setStatus('A busca falhou. Confira sua conexão e tente de novo.');
    } finally {
      setCarregando(false);
    }
  };

  // Só toca quando os dois têm dados; se um travar, o outro espera
  const sincronizar = () => {
    const v = videoRef.current;
    const a = audioRef.current;
    if (!a) return;

    const videoPronto = !v || v.ended || v.readyState >= 3;
    if (querTocar.current && videoPronto && a.readyState >= 3) {
      a.play().catch(() => { });
      if (v && !v.ended) v.play().catch(() => { });
    } else {
      a.pause();
      v?.pause();
    }
  };

  const definirTocando = (valor) => {
    querTocar.current = valor;
    setTocando(valor);
    sincronizar();
  };

  const irPara = (segundos) => {
    const v = videoRef.current;
    const a = audioRef.current;
    if (!a) return;
    a.currentTime = segundos;
    if (v) v.currentTime = segundos;
    setTempo(segundos);
    sincronizar();
    avisarSalto();
  };

  const atualizarTempo = () => {
    const v = videoRef.current;
    const a = audioRef.current;
    if (!a) return;
    setTempo(a.currentTime);
    // o áudio é o relógio: corrige o vídeo se ele se afastar
    if (v && !v.seeking && !v.ended && Math.abs(v.currentTime - a.currentTime) > 0.3) {
      v.currentTime = a.currentTime;
    }
  };

  const abrirVideo = async (m, q = qualidade, posicao = 0) => {
    const atual = ++pedido.current;
    setSelecionada(m);
    setMidia(null);
    setTempo(0);
    setTotal(0);
    definirTocando(false);
    tentativasRef.current = 0;
    recuperandoRef.current = false;
    tempoRecuperacaoRef.current = posicao;
    const semVideo = q === 'sem';
    setAviso(semVideo ? 'Carregando a música…' : 'Procurando o clipe…');
    try {
      // sem vídeo: toca a própria faixa, sem procurar o clipe
      let clipe = null;
      if (!semVideo) {
        try {
          [clipe] = await window.YTapi.buscarVideoMusica(m.title, m.artist);
        } catch (err) {
          console.warn('Busca do clipe falhou, usando o YouTube Music', err);
        }
      }
      if (atual !== pedido.current) return;

      // Sem clipe (ou se ele não abrir): roda o link do YouTube Music
      let url = clipe?.url || m.url;
      let res;
      try {
        res = await window.YTapi.StreamVideo(url, q);
      } catch (err) {
        if (url === m.url || atual !== pedido.current) throw err;
        console.warn('Clipe não abriu, usando o YouTube Music', err);
        url = m.url;
        res = await window.YTapi.StreamVideo(url, q);
      }
      if (atual !== pedido.current) return;
      urlOriginalRef.current = url;

      const cors = await temCors(res.url_audio);
      if (atual !== pedido.current) return;

      setMidia({
        video: semVideo ? null : res.url_video,
        audio: res.url_audio,
        cors
      });
      querTocar.current = true;
      setTocando(true);
      setAviso(m.artist);
    } catch (err) {
      console.error('Erro ao procurar vídeo', err);
      if (atual === pedido.current) setAviso('Não deu para carregar o clipe');
    }
  };



  const recuperarMidia = async (tipo) => {
    if (!midia || recuperandoRef.current) return;

    if (tentativasRef.current >= MAX_TENTATIVAS) {
      setAviso('Não foi possível recuperar a mídia.');
      definirTocando(false);
      return;
    }

    const urlOriginal = urlOriginalRef.current;

    if (!urlOriginal || !urlOriginal.startsWith('http')) {
      console.error('URL original inválida:', urlOriginal);
      setAviso('URL original do vídeo não encontrada.');
      definirTocando(false);
      return;
    }

    recuperandoRef.current = true;

    const atual = pedido.current;
    const tempoAtual = audioRef.current?.currentTime ?? tempo;
    const continuarTocando = querTocar.current;

    tempoRecuperacaoRef.current = tempoAtual;

    definirTocando(false);
    setMidia(null);

    try {
      while (tentativasRef.current < MAX_TENTATIVAS) {
        if (atual !== pedido.current) return;

        tentativasRef.current++;

        const tentativa = tentativasRef.current;

        setAviso(
          `Recuperando ${tipo}: tentativa ${tentativa}/${MAX_TENTATIVAS}`
        );

        console.warn(`Recuperando ${tipo}: tentativa ${tentativa}`);

        await new Promise(resolve => setTimeout(resolve, 1000));

        if (atual !== pedido.current) return;

        try {
          const res = await window.YTapi.StreamVideo(urlOriginal, qualidade);

          if (atual !== pedido.current) return;

          if ((qualidade !== 'sem' && !res?.url_video) || !res?.url_audio) {
            throw new Error('Servidor retornou URLs inválidas.');
          }

          tentativasRef.current = 0;

          setMidia({
            video: qualidade === 'sem' ? null : res.url_video,
            audio: res.url_audio,
            cors: midia.cors
          });

          querTocar.current = continuarTocando;
          setTocando(continuarTocando);

          setAviso(`${selecionada?.artist || ''} • Mídia recuperada`);

          console.log('Mídia recuperada com sucesso!');
          return;

        } catch (err) {
          console.error(`Tentativa ${tentativa} falhou:`, err);
        }
      }

      if (atual === pedido.current) {
        setAviso('Falha ao recuperar a mídia. Tente outra vez.');
        definirTocando(false);
      }

    } finally {
      if (atual === pedido.current) {
        recuperandoRef.current = false;
      }
    }
  };


  const indice = musicas.findIndex((m) => m.videoId === selecionada?.videoId);
  const pular = (passo) => {
    let destino = indice + passo;
    if (repetir === 'lista' && musicas.length) {
      destino = (destino + musicas.length) % musicas.length; // dá a volta
    }
    const proxima = musicas[destino];
    if (proxima) abrirVideo(proxima);
    else definirTocando(false);
  };

  const temAnterior = repetir === 'lista' ? musicas.length > 0 : indice > 0;
  const temProxima = repetir === 'lista' ? musicas.length > 0 : indice >= 0 && indice < musicas.length - 1;

  const aoTerminar = () => {
    if (repetir === 'uma') irPara(0);
    else pular(1);
  };

  const avisarSalto = useControleMidia({
    musica: selecionada,
    midia,
    tocando,
    total,
    audioRef,
    acoes: {
      tocar: () => midia && definirTocando(true),
      pausar: () => definirTocando(false),
      anterior: () => temAnterior && pular(-1),
      proxima: () => temProxima && pular(1),
      irPara,
    },
  });

  return (
    <main className={`Tela ${cinema && midia?.video ? 'cinema' : ''}`}>
      {midia && (
        <>
          {midia.video && (
          <video
            key={midia.video}
            ref={videoRef}
            className="Video_BackGround"
            src={midia.video}
            muted
            playsInline
            preload="auto"
            onCanPlay={sincronizar}
            onWaiting={sincronizar}
            onError={() => recuperarMidia('vídeo')}
            onLoadedMetadata={(e) => {
              const posicao = tempoRecuperacaoRef.current;

              if (posicao > 0 && Number.isFinite(e.currentTarget.duration)) {
                e.currentTarget.currentTime = Math.min(
                  posicao,
                  Math.max(0, e.currentTarget.duration - 0.1)
                );
              }
            }}
          />
          )}
          <div className="Veu" />
          <audio
            key={midia.audio}
            ref={(el) => { audioRef.current = el; if (el) el.volume = volume; }}
            crossOrigin={midia.cors ? 'anonymous' : undefined}
            src={midia.audio}
            preload="auto"
            onCanPlay={sincronizar}
            onWaiting={sincronizar}
            onTimeUpdate={atualizarTempo}
            onDurationChange={(e) => setTotal(e.target.duration || 0)}
            onEnded={aoTerminar}
            onError={() => {
              recuperarMidia('audio')
            }}
            onLoadedMetadata={(e) => {
              const posicao = tempoRecuperacaoRef.current;

              if (posicao > 0 && Number.isFinite(e.currentTarget.duration)) {
                e.currentTarget.currentTime = Math.min(
                  posicao,
                  Math.max(0, e.currentTarget.duration - 0.1)
                );
              }
            }}
          />
        </>
      )}
      <header className="Topo">
        <h1>O que vamos ouvir?</h1>
        <input type="button" className="Entrar" value="Entrar no YouTube" onClick={() => window.YTapi.EntrarYoutube()} />
        <form className="Busca" onSubmit={pesquisar}>
          <input
            type="search"
            aria-label="Pesquisar música"
            placeholder="Música, artista, ID ou link"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button type="submit" disabled={carregando}>
            {carregando ? 'Buscando…' : 'Buscar'}
          </button>
        </form>
        <Manutencao />
      </header>

      {status && <p className="Status" role="status">{status}</p>}

      {carregando && (
        <div className="Carregando" aria-hidden="true">
          <span /><span /><span /><span /><span />
        </div>
      )}

      <ul className="Estante">
        {musicas.map((m, i) => (
          <li key={m.videoId} style={{ animationDelay: `${i * 50}ms` }}>
            <button
              className={`Disco ${selecionada?.videoId === m.videoId ? `ativo ${tocando ? 'tocando' : ''}` : ''}`}
              onClick={() => abrirVideo(m)}
            >
              <span className="Capa">
                <span className="Vinil" />
                <img src={capaDe(m)} alt="" />
              </span>
              <strong>{m.title}</strong>
              <span className="Meta">
                <span>{m.artist}</span>
                <time>{duracao(m.duration)}</time>
              </span>
            </button>
          </li>
        ))}
      </ul>

      {selecionada && (
        <footer className="Barra">
          <Visualizer audioRef={audioRef} fonte={midia?.audio} tocando={tocando} />
          <div className="Faixa">
            <img src={capaDe(selecionada)} alt="" />
            <div>
              <strong>{selecionada.title}</strong>
              <span role="status">{aviso}</span>
            </div>
          </div>

          <div className="Centro">
            <div className="Botoes">
              <button className="Controle" aria-label="Anterior" disabled={!temAnterior} onClick={() => pular(-1)}>
                <Icone d={ICONES.anterior} />
              </button>
              <button className="Controle principal" aria-label={tocando ? 'Pausar' : 'Tocar'} disabled={!midia} onClick={() => definirTocando(!tocando)}>
                <Icone d={tocando ? ICONES.pausar : ICONES.tocar} />
              </button>
              <button className="Controle" aria-label="Próxima" disabled={!temProxima} onClick={() => pular(1)}>
                <Icone d={ICONES.proxima} />
              </button>
            </div>
            <div className="Progresso">
              <time>{duracao(tempo)}</time>
              <input type="range" aria-label="Posição" min="0" max={total || 0} step="0.1" value={tempo} disabled={!midia} onChange={(e) => irPara(Number(e.target.value))} />
              <time>{duracao(total)}</time>
            </div>
          </div>

          <div className="Extras">
            <input
              type="range" aria-label="Volume" min="0" max="1" step="0.01" value={volume}
              onChange={(e) => {
                const valor = Number(e.target.value);
                setVolume(valor);
                if (audioRef.current) audioRef.current.volume = valor;
              }}
            />
            <button
              className={`Modo ${repetir !== 'nao' ? 'ligado' : ''}`}
              onClick={() => setRepetir(REPETIR[repetir].proximo)}
            >
              {REPETIR[repetir].rotulo}
            </button>
            <select className="Modo" aria-label="Qualidade do vídeo" value={qualidade} onChange={(e) => mudarQualidade(e.target.value)}>
              <option value="max">Vídeo: máxima</option>
              <option value="media">Vídeo: média</option>
              <option value="baixa">Vídeo: baixa</option>
              <option value="sem">Sem vídeo</option>
            </select>
            <PainelFormato config={config} aoMudar={mudarConfig} desativado={!!download} />
            <button className="Modo" disabled={!!download} onClick={baixar}>
              {download || 'Baixar'}
            </button>
            <button className="Modo" disabled={!midia?.video} onClick={() => setCinema(!cinema)}>
              {cinema && midia?.video ? 'Ver lista' : 'Ver clipe'}
            </button>
          </div>
        </footer>
      )}
    </main>
  );
}