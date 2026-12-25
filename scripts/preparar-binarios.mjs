// Junta o Node e o ffmpeg do sistema atual em ./bin, para irem dentro do app
import { chmod, copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import ffmpeg from 'ffmpeg-static';

const exe = process.platform === 'win32' ? '.exe' : '';
await mkdir('bin', { recursive: true });

for (const [nome, origem] of [['node', process.execPath], ['ffmpeg', ffmpeg]]) {
  const destino = path.join('bin', nome + exe);
  await copyFile(origem, destino);
  await chmod(destino, 0o755);
  console.log(`${origem} -> ${destino}`);
}