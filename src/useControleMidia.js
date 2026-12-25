import { useEffect, useRef, useState } from "react"

// Liga o player ao sistema (MPRIS no Linux, controle de mídia no Windows) e ao Discord
export default function useControleMidia({ musica, midia, tocando, total, audioRef, acoes }) {
  const acoesRef = useRef(acoes);
  const [salto, setSalto] = useState(0); // muda quando a posição pula

  useEffect(() => { acoesRef.current = acoes; });

  // botões do sistema, teclas de mídia e fones
  useEffect(() => {
    const ms = navigator.mediaSession;
    const posicao = () => audioRef.current?.currentTime ?? 0;
    const controles = {
      play: () => acoesRef.current.tocar(),
      pause: () => acoesRef.current.pausar(),
      stop: () => acoesRef.current.pausar(),
      previoustrack: () => acoesRef.current.anterior(),
      nexttrack: () => acoesRef.current.proxima(),
      seekto: (e) => acoesRef.current.irPara(e.seekTime),
      seekbackward: (e) => acoesRef.current.irPara(Math.max(0, posicao() - (e.seekOffset || 10))),
      seekforward: (e) => acoesRef.current.irPara(posicao() + (e.seekOffset || 10)),
    };
    const definir = (nome, fn) => {
      try { ms.setActionHandler(nome, fn); } catch { /* ação não suportada */ }
    };
    Object.entries(controles).forEach(([nome, fn]) => definir(nome, fn));
    return () => Object.keys(controles).forEach((nome) => definir(nome, null));
  }, [audioRef]);

  // título, artista e capa
  useEffect(() => {
    if (!musica) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: musica.title,
      artist: musica.artist,
      album: musica.album || '',
      artwork: [{ src: musica.thumbnail_mini || musica.thumbnail }],
    });
  }, [musica, midia]);

  useEffect(() => {
    navigator.mediaSession.playbackState = !musica ? 'none' : tocando ? 'playing' : 'paused';
  }, [musica, midia, tocando]);

  // barra de progresso do sistema
  useEffect(() => {
    const a = audioRef.current;
    if (!a || !total || !Number.isFinite(total)) return;
    navigator.mediaSession.setPositionState({
      duration: total,
      position: Math.min(a.currentTime, total),
      playbackRate: 1,
    });
  }, [audioRef, midia, tocando, total, salto]);

  // Discord: só mostra enquanto está tocando
  useEffect(() => {
    const a = audioRef.current;
    if (!musica || !midia || !tocando || !total || !a) {
      window.YTapi.atualizarPresenca(null);
      return;
    }
    window.YTapi.atualizarPresenca({
      titulo: musica.title,
      artista: musica.artist,
      capa: musica.thumbnail_mini,
      url: musica.url,
      posicao: a.currentTime,
      duracao: total,
    });
  }, [audioRef, musica, midia, tocando, total, salto]);

  return () => setSalto((n) => n + 1);
}