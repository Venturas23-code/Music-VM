import { useEffect, useState } from "react"

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export default function Manutencao() {
  const [info, setInfo] = useState(null);
  const [status, setStatus] = useState('');
  const [ocupado, setOcupado] = useState(true);

  const executar = async (acao, mensagem = '') => {
    setOcupado(true);
    try {
      setInfo(await acao());
      setStatus(mensagem);
    } catch (err) {
      console.error(err);
      setStatus('Não deu certo. Confira a conexão e tente de novo.');
    } finally {
      setOcupado(false);
    }
  };

  useEffect(() => {
    const parar = window.YTapi.aoStatusYtDlp(setStatus);
    executar(window.YTapi.infoYtDlp);
    return parar;
  }, []);

  return (
    <div className="Manutencao">
      <span role="status">
        {status || (info ? `yt-dlp ${info.versao} (${info.origem}) • cache ${mb(info.cache)}` : 'Preparando o yt-dlp…')}
      </span>
      <button className="Modo" disabled={ocupado} onClick={() => executar(window.YTapi.atualizarYtDlp, 'yt-dlp em dia.')}>
        Verificar atualização
      </button>
      <button className="Modo" disabled={ocupado} onClick={() => executar(window.YTapi.limparCache, 'Cache limpo.')}>
        Limpar cache
      </button>
    </div>
  );
}