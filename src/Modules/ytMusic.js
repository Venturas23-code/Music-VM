const { execFile } = require('child_process');
const lib = require('ytmusic-api');
const YTMusic = lib.default || lib;

let cliente;
const iniciar = () => cliente ??= (async () => {
  const api = new YTMusic();
  await api.initialize();
  return api;
})().catch((err) => { cliente = null; throw err; });

async function buscarRapido(termo) {
  const api = await iniciar();
  const musicas = await api.searchSongs(termo);
  return musicas.map((s) => {
    const capa = `https://img.youtube.com/vi/${s.videoId}/mqdefault.jpg`;
    return {
      canalTema: true,
      videoId: s.videoId,
      title: s.name,
      artist: s.artist.name,
      album: s.album?.name || null,
      duration: s.duration,
      thumbnail: `https://img.youtube.com/vi/${s.videoId}/mqdefault.jpg`,
      thumbnail_mini: capa,
      url: `https://music.youtube.com/watch?v=${s.videoId}`,
    };
  });
}
// Cookies para o YouTube não pedir login/"não sou um robô"
// jsRuntime: 'node' ou 'deno' (o YouTube exige um para liberar os formatos)
// componentesRemotos: baixa o solucionador de desafios, se o yt-dlp não o trouxer
let cookies = { navegador: null, arquivo: null, jsRuntime: null, componentesRemotos: true, binario: 'yt-dlp', pastaCache: null };
function configurarCookies(config) {
  cookies = { ...cookies, ...config };
}
const binario = () => cookies.binario;
function argsCookies() {
  const args = [];
  if (cookies.pastaCache) args.push('--cache-dir', cookies.pastaCache);
  if (cookies.arquivo) args.push('--cookies', cookies.arquivo);
  else if (cookies.navegador) args.push('--cookies-from-browser', cookies.navegador);
  if (cookies.jsRuntime) args.push('--js-runtimes', cookies.jsRuntime);
  if (cookies.componentesRemotos) args.push('--remote-components', 'ejs:github');
  return args;
}

// Só os campos usados, um JSON por linha (evita estourar o maxBuffer)
const CAMPOS = '%(.{id,title,artists,uploader,channel,album,duration,thumbnail})j';

// Canais automáticos ("Artista - Topic" / "- Tema") só têm o áudio com a capa
const CANAL_TEMA = /(?:\s*[-–—]\s*|\s+)(?:topic|tema)(?=\s*(?:,|$))/gi;
const SO_AUDIO = /official audio|[áa]udio oficial|visuali[sz]er|\(audio\)|\[audio\]/i;

function formatarMusica(item) {
  const artista = item.artists?.join(', ') || item.uploader || item.channel || 'Desconhecido';

  return {
    canalTema: [item.channel, item.uploader].some(c => c && c.search(CANAL_TEMA) !== -1),
    videoId: item.id,
    title: item.title,
    artist: artista.replace(CANAL_TEMA, ''),
    album: item.album || null,
    duration: item.duration ?? null,
    thumbnail: item.thumbnail || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
    thumbnail_mini: `https://img.youtube.com/vi/${item.id}/mqdefault.jpg`,
    url: `https://music.youtube.com/watch?v=${item.id}`
  };
}

function lerLinhas(stdout) {
  return stdout.split('\n').flatMap(linha => {
    try {
      const item = JSON.parse(linha);
      return item?.id?.length === 11 ? [formatarMusica(item)] : [];
    } catch {
      return []; // ignora linhas vazias ou incompletas
    }
  });
}

function executarBusca(alvo, extras, { ytDlpPath = binario(), timeout = 60000 }) {
  const args = [
    alvo,
    ...extras,
    '--print', CAMPOS,
    '--ignore-errors',
    // na busca só importam os metadados, não os formatos de download
    '--ignore-no-formats-error',
    '--no-warnings',
    ...argsCookies()
  ];
  const opcoes = { maxBuffer: 10 * 1024 * 1024, timeout, windowsHide: true };

  if (process.env.YTDLP_DEBUG) console.log('yt-dlp', args.join(' '));

  return new Promise((resolve, reject) => {
    execFile(ytDlpPath, args, opcoes, (error, stdout, stderr) => {
      const musicas = lerLinhas(stdout);

      // Se um item falhar, o yt-dlp sai com erro, mas os outros continuam válidos
      if (error && musicas.length === 0) {
        const motivo = error.code === 'ENOENT' ? 'yt-dlp não encontrado'
          : error.killed ? 'tempo limite excedido'
            : stderr || error.message;
        return reject(new Error(`Erro no yt-dlp: ${motivo}`));
      }
      resolve(musicas);
    });
  });
}

// Aceita o ID puro ou um link do YouTube / YT Music.
// O ID puro precisa ter número, "-", "_" ou maiúscula no meio,
// para não confundir com palavras de 11 letras (ex.: "Radioactive")
function extrairId(texto) {
  const link = /(?:youtube\.com\/(?:watch\?(?:\S*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})(?![\w-])/.exec(texto);
  if (link) return link[1];
  return /^[\w-]{11}$/.test(texto) && /[\d_-]|.[A-Z]/.test(texto) ? texto : null;
}

async function buscarMusicas(termo, { limite = 30, ...opcoes } = {}) {
  if (!termo?.trim()) return [];

  const id = extrairId(termo.trim());
  if (id) {
    try {
      const achadas = await executarBusca(`https://music.youtube.com/watch?v=${id}`, ['--no-playlist'], opcoes);
      if (achadas.length) return [{ ...achadas[0], porId: true }];
    } catch (err) {
      console.warn('[id]', err.message); // não era um ID: segue como busca normal
    }
  }

  // #songs restringe a busca à aba "Músicas"
  const url = `https://music.youtube.com/search?q=${encodeURIComponent(termo.trim())}#songs`;
  return buscarRapido(termo.trim());
}




function normalizarTexto(texto) {
  return (texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extrairPrimeiroArtista(artistas) {
  return artistas
    .split(/,|;| feat\. | ft\. | featuring | & | x /i)[0]
    .trim();
}

// Remove informações que não fazem parte do nome da música
function limparTituloVideo(titulo) {
  return normalizarTexto(titulo)
    .replace(/\b(official|video|music|lyrics?|audio|visualizer|visualiser|4k|hd|hq|mv|remastered|remaster|lyric|version|visualizer|officially)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function similaridadePalavras(original, encontrado) {
  const a = normalizarTexto(original).split(' ').filter(Boolean);
  const b = limparTituloVideo(encontrado).split(' ').filter(Boolean);

  if (!a.length || !b.length) return 0;

  let encontrados = 0;

  for (const palavra of a) {
    if (b.some(p =>
      p === palavra ||
      (palavra.length >= 4 && p.startsWith(palavra)) ||
      (p.length >= 4 && palavra.startsWith(p))
    )) {
      encontrados++;
    }
  }

  return encontrados / a.length;
}

function compararTitulos(original, encontrado) {
  const a = normalizarTexto(original);
  const b = limparTituloVideo(encontrado);

  if (!a || !b) return 0;
  if (a === b) return 1;

  // Verifica se o título está contido no título do vídeo
  if (b.includes(a)) return 1;

  // Compara as palavras mesmo quando existem informações extras
  return similaridadePalavras(original, encontrado);
}

function artistaNoTexto(artista, texto) {
  const a = normalizarTexto(artista);
  const b = normalizarTexto(texto);

  return a.length > 0 && b.includes(a);
}

// O canal só conta se o nome for exatamente o do artista, sem nada a mais
function canalDoArtista(artista, canal) {
  return !!artista && artista.toLowerCase() === canal?.toLowerCase();
}

function pontuarVideo(tituloOriginal, artista, tituloVideo, canal) {
  const tituloScore = compararTitulos(tituloOriginal, tituloVideo);

  const artistaTitulo = artistaNoTexto(artista, tituloVideo);
  const artistaCanal = canalDoArtista(artista, canal);

  // O título é o critério mais importante
  let score = tituloScore * 0.55;

  // Artista encontrado no título
  if (artistaTitulo) score += 0.10;

  // Artista encontrado no canal
  if (artistaCanal) score += 0.35;

  return {
    score: Math.min(score, 1),
    tituloScore,
    artistaTitulo,
    artistaCanal
  };
}

async function buscarVideoclipes(titulo, artistas) {
  if (!titulo?.trim() || !artistas?.trim()) return [];

  const tituloOriginal = titulo.trim();
  const artista = extrairPrimeiroArtista(artistas);

  const url = 'https://solr.sscdn.co/youtube/v3/search?fields=nextPageToken%2Citems%28id%28videoId%29%2Csnippet%28title%2Cthumbnails%28default%2Chigh%29%29%29&maxResults=10&order=relevance&part=snippet'
    + `&q=${encodeURIComponent(`${tituloOriginal} ${artista}`)}`
    + '&safeSearch=moderate&type=video&v=2&videoEmbeddable=true';

  const resposta = await fetch(url);

  if (!resposta.ok) {
    throw new Error(`Erro na busca: ${resposta.status}`);
  }

  const { items = [] } = await resposta.json();

  const resultados = await Promise.all(
    items.map(async ({ id, snippet }) => {
      if (!id?.videoId) return null;

      try {
        const videoId = id.videoId;

        const oembedUrl =
          `https://www.youtube.com/oembed?url=${encodeURIComponent(
            `https://www.youtube.com/watch?v=${videoId}`
          )}&format=json`;

        const response = await fetch(oembedUrl);

        if (!response.ok) return null;

        const dados = await response.json();

        const tituloVideo = dados.title || snippet?.title || '';

        const pontuacao = pontuarVideo(
          tituloOriginal,
          artista,
          tituloVideo,
          dados.author_name
        );

        // Não basta ter um título parecido.
        // Exigimos uma correspondência razoável.
        if (pontuacao.tituloScore < 0.65) return null;

        return {
          videoId,
          title: tituloVideo,
          author: dados.author_name,
          url: `https://www.youtube.com/watch?v=${videoId}`,
          similarity: {
            title: Number(pontuacao.tituloScore.toFixed(3)),
            artistInTitle: pontuacao.artistaTitulo,
            artistInChannel: pontuacao.artistaCanal,
            final: Number(pontuacao.score.toFixed(3))
          }
        };

      } catch (error) {
        console.error(`Erro no vídeo ${id.videoId}:`, error);
        return null;
      }
    })
  );

  return resultados
    .filter(Boolean)
    .sort((a, b) =>
      b.similarity.final - a.similarity.final
    );
}

// Altura máxima do clipe por qualidade ("max" não limita).
// "sem" usa a menor, porque só o áudio é tocado
const ALTURAS = { media: 720, baixa: 360, sem: 360 };

function extrairStreamVideo(urlVideo, qualidade = 'max') {
  const limite = ALTURAS[qualidade] ? `[height<=${ALTURAS[qualidade]}]` : '';
  return new Promise((resolve, reject) => {
    const args = [
      urlVideo,
      // Pede o melhor vídeo mp4 + melhor áudio m4a (ou fallback geral)
      '-f', `bv*[ext=mp4]${limite}+ba[ext=m4a]/bv*${limite}+ba/b`,
      '-J',
      '--force-ipv4',
      '--js-runtime', 'node',
      ...argsCookies()
    ];

    if (process.env.YTDLP_DEBUG) console.log('yt-dlp', args.join(' '));
    execFile(binario(), args, { maxBuffer: 1024 * 1024 * 10, timeout: 60000, windowsHide: true }, async (error, stdout, stderr) => {
      if (error) return reject(new Error(`Erro no yt-dlp: ${stderr || error.message}`));
      if (stderr) console.warn(stderr);
      const info = JSON.parse(stdout);
      const formatos = info.requested_formats || [info];
      const liberaEm = Math.max(0, ...formatos.map(f => f.available_at || 0));
      const espera = (liberaEm + 1) * 1000 - Date.now(); // +1s de folga

      if (espera > 0) {
        console.log(`Aguardando ${Math.ceil(espera / 1000)}s para o link ser liberado`);
        await new Promise(r => setTimeout(r, espera));
      }
      // Caso o vídeo tenha faixas separadas (padrão atual do YouTube)
      if (info.requested_formats) {
        const videoStream = info.requested_formats.find(f => f.vcodec !== 'none');
        const audioStream = info.requested_formats.find(f => f.acodec !== 'none');

        return resolve({
          titulo: info.title,
          tipo: 'separado',
          url_video: videoStream ? videoStream.url : null,
          url_audio: audioStream ? audioStream.url : null,
          headers_video: videoStream?.http_headers || info.http_headers,
          headers_audio: audioStream?.http_headers || info.http_headers,
          resolucao: videoStream ? `${videoStream.width}x${videoStream.height}` : null,
          thumbnail: info.thumbnail
        });
      }

      // Fallback caso algum vídeo mais antigo ainda tenha link único
      resolve({
        titulo: info.title,
        tipo: 'unico',
        url_direta: info.url,
        headers_video: info.http_headers,
        headers_audio: info.http_headers,
        resolucao: `${info.width}x${info.height}`,
        thumbnail: info.thumbnail
      });
    });
  });
}

module.exports = { buscarMusicas, buscarVideoclipes, extrairStreamVideo, configurarCookies, argsCookies, binario };