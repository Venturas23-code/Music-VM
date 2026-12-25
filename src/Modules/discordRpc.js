// Rich Presence pelo socket local do Discord, sem dependências
const net = require('node:net');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// Crie um app em https://discord.com/developers/applications e cole o "Application ID".
// O nome do app no portal é o que aparece como "Ouvindo ..."
const CLIENT_ID = '1457877451492294789';

const INTERVALO = 4000; // o Discord limita a frequência das atualizações
let socket = null;
let pronto = false;
let atividade = null;
let ultimoEnvio = 0;
let agendado = null;
let reconexao = null;

function caminhos() {
  const numeros = [...Array(10).keys()];
  if (process.platform === 'win32') return numeros.map((i) => `\\\\?\\pipe\\discord-ipc-${i}`);
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || '/tmp';
  // Discord normal, Flatpak, Vesktop (Flatpak) e Snap
  const pastas = ['', 'app/com.discordapp.Discord', '.flatpak/dev.vencord.Vesktop/xdg-run', 'snap.discord'];
  return pastas.flatMap((p) => numeros.map((i) => path.join(base, p, `discord-ipc-${i}`)));
}

function escrever(op, dados) {
  const corpo = Buffer.from(JSON.stringify(dados));
  const cabecalho = Buffer.alloc(8);
  cabecalho.writeInt32LE(op, 0);
  cabecalho.writeInt32LE(corpo.length, 4);
  socket.write(Buffer.concat([cabecalho, corpo]));
}

function tentar([caminho, ...resto]) {
  if (!caminho) { // Discord fechado: tenta de novo depois
    socket = null;
    agendarReconexao();
    return;
  }
  const s = net.createConnection(caminho);
  socket = s;
  let conectou = false;
  let buffer = Buffer.alloc(0);

  s.on('connect', () => {
    conectou = true;
    escrever(0, { v: 1, client_id: CLIENT_ID });
  });
  s.on('data', (parte) => {
    buffer = Buffer.concat([buffer, parte]);
    while (buffer.length >= 8) {
      const op = buffer.readInt32LE(0);
      const tamanho = buffer.readInt32LE(4);
      if (buffer.length < 8 + tamanho) break;
      const dados = JSON.parse(buffer.subarray(8, 8 + tamanho).toString());
      buffer = buffer.subarray(8 + tamanho);

      if (op === 3) escrever(4, dados); // ping
      else if (op === 2) { console.warn('[discord]', dados.message); s.end(); }
      else if (dados.evt === 'READY') { pronto = true; enviar(); }
      else if (dados.evt === 'ERROR') console.warn('[discord]', dados.data?.message);
    }
  });
  s.on('error', () => { }); // o 'close' cuida do resto
  s.on('close', () => {
    if (socket !== s) return;
    pronto = false;
    socket = null;
    if (conectou) agendarReconexao();
    else tentar(resto);
  });
}

function conectar() {
  if (socket || CLIENT_ID.startsWith('COLE_')) return;
  tentar(caminhos());
}

function agendarReconexao() {
  if (reconexao) return;
  reconexao = setTimeout(() => {
    reconexao = null;
    if (atividade) conectar();
  }, 15000);
}

function enviar() {
  if (!pronto || agendado) return;
  // sempre envia o estado mais recente, respeitando o intervalo
  agendado = setTimeout(() => {
    agendado = null;
    if (!pronto) return;
    ultimoEnvio = Date.now();
    escrever(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: atividade }, nonce: randomUUID() });
  }, Math.max(0, ultimoEnvio + INTERVALO - Date.now()));
}

const cortar = (texto) => String(texto || '').slice(0, 128).padEnd(2, ' ');

function atualizarPresenca(info) {
  if (info) {
    const inicio = Math.round(Date.now() - info.posicao * 1000);
    atividade = {
      type: 2, // "Ouvindo"
      details: cortar(info.titulo),
      state: cortar(info.artista),
      timestamps: { start: inicio, end: inicio + Math.round(info.duracao * 1000) },
      assets: { large_image: info.capa, large_text: cortar(info.titulo) },
      buttons: [{ label: 'Ouvir no YouTube Music', url: info.url }],
    };
  } else {
    atividade = null;
  }
  conectar();
  enviar();
}

module.exports = { atualizarPresenca };