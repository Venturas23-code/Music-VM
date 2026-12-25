import { useEffect, useRef } from "react"

const BARRAS = 72;

export default function Visualizer({ audioRef, fonte, tocando }) {
  const canvasRef = useRef(null);
  const analiseRef = useRef(null);
  const tocandoRef = useRef(tocando);
  useEffect(() => { tocandoRef.current = tocando; }, [tocando]);

  // liga o analisador na faixa atual, sem desviar o som do <audio>
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    let ctx;
    const ligar = () => {
      if (ctx) return;
      try {
        const stream = el.captureStream();
        ctx = new AudioContext();
        const analiser = ctx.createAnalyser();
        analiser.fftSize = 1024;
        analiser.smoothingTimeConstant = 0.8;
        ctx.createMediaStreamSource(stream).connect(analiser);
        analiseRef.current = { analiser, dados: new Uint8Array(analiser.frequencyBinCount) };
      } catch (err) {
        console.warn('Visualizer sem acesso ao áudio:', err);
      }
    };
    el.addEventListener('playing', ligar);
    return () => {
      el.removeEventListener('playing', ligar);
      analiseRef.current = null;
      ctx?.close();
    };
  }, [audioRef, fonte]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const g = canvas.getContext('2d');
    const parado = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const alturas = new Array(BARRAS).fill(0);
    let quadro;
    const desenhar = (t) => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      g.clearRect(0, 0, w, h);
      const a = analiseRef.current;
      a?.analiser.getByteFrequencyData(a.dados);
      const passo = w / BARRAS;
      for (let i = 0; i < BARRAS; i++) {
        // graves no centro, agudos nas pontas
        const d = Math.abs(i - (BARRAS - 1) / 2) / (BARRAS / 2);
        let alvo = 0;
        if (tocandoRef.current && !parado) {
          alvo = a
            ? (a.dados[Math.floor(2 + d ** 1.6 * 220)] / 255) ** 1.7
            : 0.12 + 0.08 * Math.sin(t / 260 + i * 0.45); // onda de reserva
        }
        alturas[i] += (alvo - alturas[i]) * 0.3;
        const alt = Math.max(3, alturas[i] * h);
        g.fillStyle = i % 2 ? '#ff5a36' : '#ffd23f';
        g.fillRect(i * passo + 1, h - alt, Math.max(2, passo - 3), alt);
      }
      quadro = requestAnimationFrame(desenhar);
    };
    quadro = requestAnimationFrame(desenhar);
    return () => cancelAnimationFrame(quadro);
  }, []);

  return <canvas ref={canvasRef} className="Visualizer" aria-hidden="true" />;
}