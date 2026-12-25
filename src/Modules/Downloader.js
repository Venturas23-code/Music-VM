import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { argsCookies, binario } from './ytMusic';

const rodar = promisify(execFile);

export const nomeSeguro = (texto) =>
  texto.replace(/[\\/:*?"<>|\x00-\x1f]/g, '').trim().slice(0, 150) || 'clipe';

function baixarMidia(url, saida, formato, aoProgredir) {
  return new Promise((resolve, reject) => {
    const proc = spawn(binario(), [
      url,
      ...(formato === 'mp3'
        ? ['-f', 'ba/b']
        : ['-f', 'bv*[ext=mp4]+ba[ext=m4a]/bv*+ba/b', '--merge-output-format', 'mp4', '--remux-video', 'mp4']),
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

// A thumbnail do YT Music é 16:9 com a capa no centro: recorta o quadrado
async function prepararCapa(url, pasta) {
  const resposta = await fetch(url);
  if (!resposta.ok) throw new Error(`Erro ao baixar a capa: ${resposta.status}`);

  const original = path.join(pasta, 'original');
  const capa = path.join(pasta, 'capa.jpg');
  await fs.writeFile(original, Buffer.from(await resposta.arrayBuffer()));
  await rodar('ffmpeg', ['-y', '-i', original,
    '-vf', "crop='min(iw,ih)':'min(iw,ih)'", '-frames:v', '1', '-q:v', '2', capa],
    { windowsHide: true });
  return capa;
}

export async function baixarArquivo({ url, formato, musica, destino, aoProgredir }) {
  const pasta = await fs.mkdtemp(path.join(os.tmpdir(), 'clipe-'));
  try {
    const mp3 = formato === 'mp3';
    const final = path.join(pasta, `final.${formato}`);

    await baixarMidia(url, path.join(pasta, 'origem.%(ext)s'), formato, aoProgredir);
    const origem = (await fs.readdir(pasta)).find((nome) => nome.startsWith('origem.'));
    aoProgredir(mp3 ? 'Convertendo para MP3…' : 'Colocando a capa…');
    const capa = await prepararCapa(musica.thumbnail, pasta);

    const saida = mp3
      ? ['-map', '0:a:0', '-map', '1:v:0', '-c:a', 'libmp3lame', '-q:a', '0', '-c:v', 'copy',
        '-id3v2_version', '3', '-disposition:v:0', 'attached_pic',
        '-metadata:s:v', 'comment=Cover (front)']
      : ['-map', '0:v:0', '-map', '0:a:0', '-map', '1:v:0', '-c', 'copy',
        '-disposition:v:1', 'attached_pic', '-movflags', '+faststart'];

    await rodar('ffmpeg', [
      '-y', '-i', path.join(pasta, origem), '-i', capa,
      ...saida,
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