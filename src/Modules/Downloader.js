import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { argsCookies, binario } from './ytMusic';
import { CONTAINERS, CODECS } from '../formatos';

const rodar = promisify(execFile);

export const nomeSeguro = (texto) =>
  texto.replace(/[\\/:*?"<>|\x00-\x1f]/g, '').trim().slice(0, 150) || 'clipe';

// Faixa que o YouTube já entrega no codec pedido (evita reconverter)
const FONTE = { h264: '^(avc1|h264)', vp9: '^vp0?9', av1: '^av01' };

function baixarMidia(url, saida, { video }, aoProgredir) {
  return new Promise((resolve, reject) => {
    const proc = spawn(binario(), [
      url,
      ...(!video
        ? ['-f', 'ba/b']
        : ['-f', FONTE[video] ? `bv*[vcodec~='${FONTE[video]}']+ba/bv*+ba/b` : 'bv*+ba/b',
          '--merge-output-format', 'mkv']),
      '--no-playlist',
      '--force-ipv4',
      '--js-runtimes', 'node',
      '--newline',
      '--progress-template', 'download:PROG|%(info.vcodec)s|%(progress._percent_str)s',
      '-o', saida,
      ...argsCookies(),
    ], { windowsHide: true });

    let erro = '';
    let resto = '';
    proc.stdout.on('data', (dados) => {
      const linhas = (resto + dados).split('\n');
      resto = linhas.pop();
      for (const linha of linhas) {
        const [marca, vcodec, percentual] = linha.trim().split('|');
        if (marca !== 'PROG') continue;
        aoProgredir(`${vcodec === 'none' ? 'Áudio' : 'Vídeo'} ${percentual.trim()}`);
      }
    });
    proc.stderr.on('data', (dados) => { erro = (erro + dados).slice(-4000); });
    proc.on('error', reject);
    proc.on('close', (codigo) =>
      codigo === 0 ? resolve() : reject(new Error(`Erro no yt-dlp: ${erro}`)));
  });
}

// A thumbnail do YT Music é 16:9 com a capa no centro: recorta o quadrado.
// Se a maior não existir, tenta a hqdefault; sem capa, o download continua
async function prepararCapa(musica, pasta) {
  const urls = [musica.thumbnail, `https://i.ytimg.com/vi/${musica.videoId}/hqdefault.jpg`];
  const original = path.join(pasta, 'original');
  const capa = path.join(pasta, 'capa.jpg');

  for (const url of urls) {
    try {
      const resposta = await fetch(url);
      if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
      await fs.writeFile(original, Buffer.from(await resposta.arrayBuffer()));
      await rodar('ffmpeg', ['-y', '-i', original,
        '-vf', "crop='min(iw,ih)':'min(iw,ih)'", '-frames:v', '1', '-q:v', '2', capa],
        { windowsHide: true });
      return capa;
    } catch (err) {
      console.warn('[capa]', url, err.message);
    }
  }
  return null;
}

// "ffmpeg -i" sem saída termina com erro, mas lista os codecs no stderr
async function lerCodecs(arquivo) {
  const { stderr } = await rodar('ffmpeg', ['-hide_banner', '-i', arquivo], { windowsHide: true })
    .catch((err) => err);
  return {
    video: /Video: (\w+)/.exec(stderr || '')?.[1],
    audio: /Audio: (\w+)/.exec(stderr || '')?.[1],
  };
}

const ENCODER_VIDEO = {
  h264: ['libx264', '-preset', 'medium', '-crf', '20'],
  h265: ['libx265', '-preset', 'medium', '-crf', '23'],
  vp8: ['libvpx', '-crf', '10', '-b:v', '6M', '-deadline', 'good', '-cpu-used', '2'],
  vp9: ['libvpx-vp9', '-crf', '31', '-b:v', '0', '-deadline', 'good', '-cpu-used', '2', '-row-mt', '1'],
  av1: ['libsvtav1', '-preset', '8', '-crf', '32'],
};
const ENCODER_AUDIO = {
  aac: ['aac', '-b:a', '192k'],
  mp3: ['libmp3lame', '-q:a', '0'],
  opus: ['libopus', '-b:a', '160k'],
  flac: ['flac'],
  vorbis: ['libvorbis', '-q:a', '6'],
};

// Copia a faixa quando ela já está no codec pedido; senão converte
function argsCodecs(atual, { container, video, audio }) {
  const args = [];
  if (video) {
    const nome = video === 'h265' ? 'hevc' : video;
    args.push('-c:v:0', ...(atual.video === nome ? ['copy'] : [...ENCODER_VIDEO[video], '-pix_fmt:v:0', 'yuv420p']));
    if (video === 'h265' && container === 'mp4') args.push('-tag:v:0', 'hvc1');
  }
  args.push('-c:a', ...(atual.audio === audio ? ['copy'] : ENCODER_AUDIO[audio]));
  return args;
}

export async function baixarArquivo({ url, config, musica, destino, aoProgredir }) {
  const pasta = await fs.mkdtemp(path.join(os.tmpdir(), 'clipe-'));
  try {
    const { container, video, audio } = config;
    const final = path.join(pasta, `final.${container}`);

    await baixarMidia(url, path.join(pasta, 'origem.%(ext)s'), config, aoProgredir);
    const nome = (await fs.readdir(pasta)).find((n) => n.startsWith('origem.') && !n.endsWith('.part'));
    if (!nome) throw new Error('O yt-dlp não gerou o arquivo');
    const origem = path.join(pasta, nome);

    let capa = null;
    if (CONTAINERS[container].capa) {
      aoProgredir('Preparando a capa…');
      capa = await prepararCapa(musica, pasta);
    }
    const anexo = capa && container === 'mkv'; // no MKV a capa vai como anexo
    const imagem = capa && !anexo;

    aoProgredir(`Convertendo para ${CODECS[video || audio]}… (pode demorar)`);
    await rodar('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', origem, ...(imagem ? ['-i', capa] : []),
      ...(video ? ['-map', '0:v:0'] : []), '-map', '0:a:0',
      ...(imagem ? ['-map', '1:v:0'] : []),
      ...argsCodecs(await lerCodecs(origem), config),
      ...(imagem ? [video ? '-c:v:1' : '-c:v:0', 'copy', video ? '-disposition:v:1' : '-disposition:v:0', 'attached_pic'] : []),
      ...(anexo ? ['-attach', capa, '-metadata:s:t', 'mimetype=image/jpeg', '-metadata:s:t', 'filename=cover.jpg'] : []),
      ...(container === 'mp4' || container === 'm4a' ? ['-movflags', '+faststart'] : []),
      ...(container === 'mp3' ? ['-id3v2_version', '3'] : []),
      '-metadata', `title=${musica.title}`,
      '-metadata', `artist=${musica.artist}`,
      '-metadata', `album=${musica.album || ''}`,
      final,
    ], { windowsHide: true, maxBuffer: 10 * 1024 * 1024 });

    await fs.copyFile(final, destino);
  } finally {
    await fs.rm(pasta, { recursive: true, force: true });
  }
}