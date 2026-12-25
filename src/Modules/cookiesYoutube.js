const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const PARTICAO = 'persist:youtube'; // guarda o login entre aberturas do app
const ARQUIVO = () => path.join(app.getPath('userData'), 'youtube-cookies.txt');

// Converte os cookies do Electron para o formato Netscape que o yt-dlp lê
function paraNetscape(lista) {
  const linhas = lista.map((c) => {
    const dominio = c.httpOnly ? `#HttpOnly_${c.domain}` : c.domain;
    const subdominios = c.domain.startsWith('.') ? 'TRUE' : 'FALSE';
    const expira = c.expirationDate ? Math.floor(c.expirationDate) : 0;
    return [dominio, subdominios, c.path, c.secure ? 'TRUE' : 'FALSE', expira, c.name, c.value].join('\t');
  });
  return ['# Netscape HTTP Cookie File', ...linhas, ''].join('\n');
}

async function salvarCookies() {
  const ses = session.fromPartition(PARTICAO);
  const todos = [
    ...(await ses.cookies.get({ domain: 'youtube.com' })),
    ...(await ses.cookies.get({ domain: 'google.com' })),
  ];
  await ses.cookies.flushStore(); // grava o login no disco na hora
  fs.writeFileSync(ARQUIVO(), paraNetscape(todos), { mode: 0o600 });
  return ARQUIVO();
}

async function estaLogado() {
  const lista = await session.fromPartition(PARTICAO).cookies.get({ domain: 'youtube.com' });
  return lista.some((c) => c.name === 'SAPISID' || c.name === '__Secure-3PSID');
}

// Usa o login guardado: abre o YouTube escondido para o Google renovar os cookies
// e exporta de novo. Devolve o arquivo, ou null se nunca houve login
async function renovarCookies() {
  if (!await estaLogado()) return fs.existsSync(ARQUIVO()) ? ARQUIVO() : null;

  const janela = new BrowserWindow({
    show: false,
    webPreferences: { partition: PARTICAO },
  });
  janela.webContents.setAudioMuted(true);
  let limite;
  try {
    await Promise.race([
      janela.loadURL('https://www.youtube.com/'),
      new Promise((resolve) => { limite = setTimeout(resolve, 15000); }),
    ]);
  } catch (err) {
    console.warn('[cookies] não deu para renovar:', err.message); // sem internet
  } finally {
    clearTimeout(limite);
    if (!janela.isDestroyed()) janela.destroy();
  }
  return salvarCookies();
}

// Abre o YouTube para a pessoa entrar; ao fechar a janela, salva os cookies
function entrarNoYoutube() {
  return new Promise((resolve) => {
    const janela = new BrowserWindow({
      width: 520,
      height: 720,
      title: 'Entrar no YouTube',
      webPreferences: { partition: PARTICAO },
    });
    janela.loadURL('https://accounts.google.com/ServiceLogin?service=youtube&continue=https://www.youtube.com/');
    janela.on('close', async () => resolve(await salvarCookies()));
  });
}

module.exports = { entrarNoYoutube, renovarCookies, salvarCookies, paraNetscape };