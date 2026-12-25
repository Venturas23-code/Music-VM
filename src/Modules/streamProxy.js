const http = require('node:http');
const { Readable } = require('node:stream');
const { randomUUID } = require('node:crypto');

// O YouTube só libera os links do googlevideo para pedidos "do jeito do yt-dlp":
// mesmos cabeçalhos e arquivo pedido em pedaços. Este servidor local faz isso por nós.
const PEDACO = 10 * 1024 * 1024;
const IGNORAR = new Set(['host', 'range', 'accept-encoding', 'content-length', 'connection']);

// Usado só se o yt-dlp não devolver cabeçalhos
const PADRAO = {
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'en-us,en;q=0.5',
};
// Se o Google der 403 com os cabeçalhos do yt-dlp, tenta como o site do YouTube
const MODOS = [
  {},
  { Origin: 'https://www.youtube.com' },
];
const DEBUG = () => Boolean(process.env.YTDLP_DEBUG);

const fontes = new Map();
let servidor = null;
let porta = 0;

function iniciar() {
  if (servidor) return Promise.resolve();
  return new Promise((resolve) => {
    servidor = http.createServer(tratar);
    servidor.listen(0, '127.0.0.1', () => {
      porta = servidor.address().port;
      resolve();
    });
  });
}

async function tratar(req, res) {
  const fonte = fontes.get(req.url.slice(1));
  if (!fonte) return res.writeHead(404).end();

  const pedido = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  const inicio = pedido ? Number(pedido[1]) : 0;
  const fimPedido = pedido && pedido[2] !== '' ? Number(pedido[2]) : Infinity;
  const fim = Math.min(fimPedido, inicio + PEDACO - 1);

  const headers = { ...PADRAO };
  for (const [k, v] of Object.entries(fonte.headers)) {
    if (!IGNORAR.has(k.toLowerCase())) headers[k] = v;
  }
  headers.Range = `bytes=${inicio}-${fim}`;

  const aborto = new AbortController();
  res.on('close', () => aborto.abort());

  try {
    // começa pelo modo que já funcionou para esta fonte
    let r;
    for (let i = fonte.modo; i < MODOS.length; i++) {
      r = await fetch(fonte.url, {
        headers: { ...headers, ...MODOS[i] },
        signal: aborto.signal,
      });
      if (r.status !== 403 || i === MODOS.length - 1) {
        if (r.ok) fonte.modo = i;
        break;
      }
      console.log(`[proxy ${fonte.nome}] 403 no modo ${i}, tentando de novo`);
      await r.body?.cancel();
    }
    if (DEBUG() || !r.ok) {
      console.log(`[proxy ${fonte.nome}] ${r.status} modo=${fonte.modo} range=${headers.Range} headers=${Object.keys(headers).join(',')}`);
    }
    const saida = { 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes' };
    for (const nome of ['content-type', 'content-length', 'content-range']) {
      const valor = r.headers.get(nome);
      if (valor) saida[nome] = valor;
    }
    res.writeHead(r.status, saida);
    if (!r.body) return res.end();
    Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res);
  } catch (err) {
    if (err.name !== 'AbortError') console.error(`[proxy ${fonte.nome}] falhou:`, err.cause || err);
    if (!res.headersSent) res.writeHead(502);
    res.end();
  }
}

async function proxiar(nome, url, headers) {
  if (!url) return null;
  if (!headers || !Object.keys(headers).length) {
    console.warn(`[proxy ${nome}] sem cabeçalhos do yt-dlp. O ytMusic.js está atualizado?`);
  }
  await iniciar();
  const id = randomUUID();
  fontes.set(id, { nome, url, headers: headers || {}, modo: 0 });
  return `http://127.0.0.1:${porta}/${id}`;
}

// Troca os links do googlevideo pelos do servidor local
async function prepararStream(info) {
  return {
    ...info,
    url_video: await proxiar('video', info.url_video, info.headers_video),
    url_audio: await proxiar('audio', info.url_audio, info.headers_audio),
  };
}

module.exports = { prepararStream };