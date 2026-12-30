import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import { buscarMusicas, buscarVideoclipes, configurarCookies, extrairStreamVideo } from './Modules/ytMusic';
import { entrarNoYoutube, renovarCookies } from './Modules/cookiesYoutube';
import { prepararStream } from './Modules/streamProxy';
import { baixarArquivo, nomeSeguro } from './Modules/Downloader';
import { normalizar, CONTAINERS } from './formatos';
import { atualizarPresenca } from './Modules/discordRpc';
import { garantirYtDlp, infoYtDlp, limparCache, pastaCache } from './Modules/ytDlp';
require('node:dns').setDefaultResultOrder('ipv4first');

// Node e ffmpeg que vão junto com o app entram na frente do PATH
const pastaBinarios = path.join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'bin');
process.env.PATH = `${pastaBinarios}${path.delimiter}${process.env.PATH}`;


// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

const createWindow = () => {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }

  // Open the DevTools.
  //mainWindow.webContents.openDevTools();
};

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  createWindow();
  carregarCookies();
  setInterval(carregarCookies, 6 * 60 * 60 * 1000); // mantém o login em dia
  prepararYtDlp().catch((err) => console.error('[yt-dlp]', err));

  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.

let cookiesProntos = Promise.resolve();
function carregarCookies() {
  cookiesProntos = renovarCookies()
    .then((arquivo) => { if (arquivo) configurarCookies({ arquivo }); })
    .catch((err) => console.warn('[cookies]', err.message));
  return cookiesProntos;
}

const avisarJanelas = (texto) => {
  BrowserWindow.getAllWindows().forEach((j) => j.webContents.send('status-ytdlp', texto));
};

async function prepararYtDlp(forcar = false) {
  const { caminho } = await garantirYtDlp({ forcar, avisar: avisarJanelas });
  configurarCookies({ binario: caminho, pastaCache: pastaCache() });
  avisarJanelas('');
}

// Se o erro parecer do YouTube, limpa o cache e tenta mais uma vez
async function comYtDlp(tarefa) {
  await Promise.all([prepararYtDlp(), cookiesProntos]);
  try {
    return await tarefa();
  } catch (err) {
    if (/sign in|not a bot|cookies/i.test(err.message)) await carregarCookies();
    else if (/403|forbidden|signature|nsig|challenge|requested format/i.test(err.message)) await limparCache();
    else throw err;
    return tarefa();
  }
}

ipcMain.handle('info-ytdlp', async () => { await prepararYtDlp(); return infoYtDlp(); });
ipcMain.handle('atualizar-ytdlp', async () => { await prepararYtDlp(true); return infoYtDlp(); });
ipcMain.handle('limpar-cache', async () => { await limparCache(); return infoYtDlp(); });

ipcMain.handle('buscar-musicas', (_, termo) => comYtDlp(() => buscarMusicas(termo)));
ipcMain.handle('buscar-video-musica', (_, titulo, artistas) => buscarVideoclipes(titulo, artistas));
ipcMain.handle('stream-video', async(_, termo, qualidade) => prepararStream(await comYtDlp(() => extrairStreamVideo(termo, qualidade))));
ipcMain.handle('entrar-youtube', async () => configurarCookies({arquivo: await entrarNoYoutube()}));

ipcMain.on('presenca', (_, info) => atualizarPresenca(info));

ipcMain.handle('baixar-clipe', async (event, musica, escolha) => {
  const config = normalizar(escolha);
  const { container } = config;
  const temVideo = Boolean(config.video);
  const janela = BrowserWindow.fromWebContents(event.sender);
  const { canceled, filePath } = await dialog.showSaveDialog(janela, {
    title: temVideo ? 'Salvar clipe' : 'Salvar música',
    defaultPath: path.join(app.getPath(temVideo ? 'videos' : 'music'), `${nomeSeguro(`${musica.artist} - ${musica.title}`)}.${container}`),
    filters: [{ name: CONTAINERS[container].rotulo, extensions: [container] }],
  });
  if (canceled) return { cancelado: true };

  const aoProgredir = (texto) => {
    if (!event.sender.isDestroyed()) event.sender.send('progresso-download', texto);
  };
  let url = musica.url; // só áudio: a própria faixa do YT Music
  if (temVideo) {
    aoProgredir('Procurando o clipe…');
    // Sem clipe: baixa do próprio link do YouTube Music
    const [clipe] = await buscarVideoclipes(musica.title, musica.artist).catch((err) => {
      console.warn('[clipe]', err.message);
      return [];
    });
    if (clipe) url = clipe.url;
  }

  await comYtDlp(() => baixarArquivo({ url, config, musica, destino: filePath, aoProgredir }));
  return { cancelado: false };
});