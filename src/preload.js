// oxlint-disable eslint-plugin-unicorn/no-empty-file
// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts
const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('YTapi', {
    buscarMusicas: (termo) => ipcRenderer.invoke('buscar-musicas', termo),
    buscarVideoMusica: (titulo, artistas) => ipcRenderer.invoke('buscar-video-musica', titulo, artistas),
    StreamVideo: (termo, qualidade) => ipcRenderer.invoke('stream-video', termo, qualidade),
    EntrarYoutube: () => ipcRenderer.invoke('entrar-youtube'),
    BaixarClipe: (musica, formato) => ipcRenderer.invoke('baixar-clipe', musica, formato),
    atualizarPresenca: (info) => ipcRenderer.send('presenca', info),
    infoYtDlp: () => ipcRenderer.invoke('info-ytdlp'),
    atualizarYtDlp: () => ipcRenderer.invoke('atualizar-ytdlp'),
    limparCache: () => ipcRenderer.invoke('limpar-cache'),
    aoStatusYtDlp: (callback) => {
        const ouvinte = (_, texto) => callback(texto);
        ipcRenderer.on('status-ytdlp', ouvinte);
        return () => ipcRenderer.removeListener('status-ytdlp', ouvinte);
    },
    aoProgredirDownload: (callback) => {
        const ouvinte = (_, texto) => callback(texto);
        ipcRenderer.on('progresso-download', ouvinte);
        return () => ipcRenderer.removeListener('progresso-download', ouvinte);
    },
})