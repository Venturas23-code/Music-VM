// Fonte única das combinações válidas (usada pelo painel e pelo processo principal)
export const CONTAINERS = {
  mp4: { rotulo: 'MP4', video: ['h264', 'h265', 'vp9', 'av1'], audio: ['aac', 'mp3', 'opus'], capa: true },
  mkv: { rotulo: 'MKV', video: ['vp9', 'vp8', 'h264', 'h265', 'av1'], audio: ['opus', 'aac', 'mp3', 'flac', 'vorbis'], capa: true },
  webm: { rotulo: 'WebM', video: ['vp9', 'vp8', 'av1'], audio: ['opus', 'vorbis'], capa: false },
  mp3: { rotulo: 'MP3', video: [], audio: ['mp3'], capa: true },
  m4a: { rotulo: 'M4A', video: [], audio: ['aac'], capa: true },
  flac: { rotulo: 'FLAC', video: [], audio: ['flac'], capa: true },
  opus: { rotulo: 'Opus', video: [], audio: ['opus'], capa: false },
};

export const CODECS = {
  h264: 'H.264', h265: 'H.265', vp8: 'VP8', vp9: 'VP9', av1: 'AV1',
  aac: 'AAC', mp3: 'MP3', opus: 'Opus', flac: 'FLAC', vorbis: 'Vorbis',
};

export const PADRAO = { container: 'mkv', video: 'vp9', audio: 'opus' };

// Troca o que não combina pelo primeiro codec aceito no container
export function normalizar(config = {}) {
  const container = Object.hasOwn(CONTAINERS, config.container) ? config.container : PADRAO.container;
  const aceita = CONTAINERS[container];
  return {
    container,
    video: aceita.video.includes(config.video) ? config.video : aceita.video[0] ?? null,
    audio: aceita.audio.includes(config.audio) ? config.audio : aceita.audio[0],
  };
}

export const descrever = ({ container, video, audio }) =>
  [CONTAINERS[container].rotulo, CODECS[video], video ? CODECS[audio] : null].filter(Boolean).join(' · ');