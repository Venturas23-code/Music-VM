// Verifica, instala e atualiza o yt-dlp, e cuida do cache do YouTube
const { app, session } = require('electron');
const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const RELEASES = 'https://github.com/yt-dlp/yt-dlp/releases/download';
const API = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest';
const DIA = 24 * 60 * 60 * 1000;
const CACHE_MAX = 50 * 1024 * 1024;

const pastaBin = () => path.join(app.getPath('userData'), 'bin');
const pastaCache = () => path.join(app.getPath('userData'), 'yt-dlp-cache');
const arquivoEstado = () => path.join(app.getPath('userData'), 'yt-dlp-estado.json');
const gerenciado = () => path.join(pastaBin(), process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');

function nomeDoArquivo() {
  const arm = process.arch === 'arm64';
  if (process.platform === 'win32') return arm ? 'yt-dlp_arm64.exe' : 'yt-dlp.exe';
  if (process.platform === 'darwin') return 'yt-dlp_macos';
  return arm ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
}

const versaoDe = (bin) => new Promise((resolve) => {
  execFile(bin, ['--version'], { timeout: 30000, windowsHide: true },
    (erro, saida) => resolve(erro ? null : saida.trim()));
});

const maisNova = (a, b) => a.localeCompare(b, undefined, { numeric: true }) > 0;

async function lerEstado() {
  try { return JSON.parse(await fs.readFile(arquivoEstado(), 'utf8')); } catch { return {}; }
}
async function salvarEstado(dados) {
  await fs.writeFile(arquivoEstado(), JSON.stringify({ ...await lerEstado(), ...dados }));
}

async function baixar(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(180000) });
  if (!r.ok) throw new Error(`Erro ${r.status} ao baixar ${url}`);
  return Buffer.from(await r.arrayBuffer());
}

async function ultimaVersao() {
  const r = await fetch(API, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`GitHub respondeu ${r.status}`);
  return (await r.json()).tag_name;
}

async function instalar(versao) {
  const nome = nomeDoArquivo();
  const [binario, somas] = await Promise.all([
    baixar(`${RELEASES}/${versao}/${nome}`),
    baixar(`${RELEASES}/${versao}/SHA2-256SUMS`),
  ]);
  // confere se o download é o arquivo publicado
  const esperado = somas.toString().split('\n')
    .map((l) => l.trim().split(/\s+/))
    .find(([, arquivo]) => arquivo === nome)?.[0];
  if (createHash('sha256').update(binario).digest('hex') !== esperado) {
    throw new Error('Download do yt-dlp corrompido');
  }
  await fs.mkdir(pastaBin(), { recursive: true });
  const temporario = `${gerenciado()}.tmp`;
  await fs.writeFile(temporario, binario, { mode: 0o755 });
  await fs.rename(temporario, gerenciado());
}

async function tamanhoDe(pasta) {
  let total = 0;
  const itens = await fs.readdir(pasta, { withFileTypes: true }).catch(() => []);
  for (const item of itens) {
    const caminho = path.join(pasta, item.name);
    if (item.isDirectory()) total += await tamanhoDe(caminho);
    else total += (await fs.stat(caminho).catch(() => ({ size: 0 }))).size;
  }
  return total;
}

// Apaga o cache do yt-dlp e o do navegador do login (os cookies ficam)
async function limparCache() {
  await fs.rm(pastaCache(), { recursive: true, force: true });
  const ses = session.fromPartition('persist:youtube');
  await ses.clearCache();
  await ses.clearStorageData({ storages: ['cachestorage', 'serviceworkers', 'shadercache'] });
  await salvarEstado({ cacheLimpoEm: Date.now() });
}

async function cuidarDoCache() {
  const { cacheLimpoEm } = await lerEstado();
  if (!cacheLimpoEm) return salvarEstado({ cacheLimpoEm: Date.now() });
  if (Date.now() - cacheLimpoEm > 7 * DIA || await tamanhoDe(pastaCache()) > CACHE_MAX) {
    await limparCache();
  }
}

async function verificar(forcar, avisar) {
  // usa a cópia do app; se não existir, a do sistema
  let caminho = gerenciado();
  let versao = await versaoDe(caminho);
  if (!versao) {
    caminho = 'yt-dlp';
    versao = await versaoDe(caminho);
  }

  const { verificadoEm = 0 } = await lerEstado();
  if (versao && !forcar && Date.now() - verificadoEm < DIA) return { caminho, versao };

  try {
    avisar('Verificando o yt-dlp…');
    const ultima = await ultimaVersao();
    if (!versao || maisNova(ultima, versao)) {
      avisar(`${versao ? 'Atualizando' : 'Instalando'} o yt-dlp ${ultima}…`);
      await instalar(ultima);
      caminho = gerenciado();
      versao = await versaoDe(caminho);
      if (!versao) throw new Error('O yt-dlp baixado não abriu');
      await limparCache();
    }
    await salvarEstado({ verificadoEm: Date.now() });
  } catch (err) {
    // sem internet ou GitHub fora: segue com a versão que já existe
    if (!versao) throw err;
    console.warn('[yt-dlp] não deu para atualizar:', err.message);
    if (forcar) throw err;
  }
  return { caminho, versao };
}

let atual = null; // evita duas instalações ao mesmo tempo

function garantirYtDlp({ forcar = false, avisar = () => { } } = {}) {
  if (atual && !forcar) return atual;
  const anterior = atual?.catch(() => { }) ?? Promise.resolve();
  const nova = anterior.then(async () => {
    await cuidarDoCache().catch((err) => console.warn('[cache]', err.message));
    return verificar(forcar, avisar);
  });
  atual = nova;
  nova.catch(() => { if (atual === nova) atual = null; }); // permite tentar de novo
  return nova;
}

async function infoYtDlp() {
  const { versao, caminho } = await garantirYtDlp();
  return { versao, origem: caminho === 'yt-dlp' ? 'sistema' : 'app', cache: await tamanhoDe(pastaCache()) };
}

module.exports = { garantirYtDlp, infoYtDlp, limparCache, pastaCache };