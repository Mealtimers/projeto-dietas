import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { saveSession } from '../auth';
import api from '../services/api';
import '../styles/novo.css';

export default function LoginPage() {
  const navigate = useNavigate();
  const [usuario, setUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState(null);
  const [entrando, setEntrando] = useState(false);

  const entrar = async (e) => {
    e.preventDefault();
    setErro(null); setEntrando(true);
    try {
      const res = await api.post('/auth/login', { usuario: usuario.trim(), senha });
      saveSession(res.data.token, res.data.usuario);
      navigate('/', { replace: true });
    } catch (err) {
      setErro(err.response?.data?.error || 'Não consegui entrar. Confira a internet e tente de novo.');
    } finally { setEntrando(false); }
  };

  return (
    <div className="nv en">
      <form onSubmit={entrar}>
        <h1>Meal Time<br /><i>Dietas</i></h1>
        {erro && <div className="nv-msg err" role="alert">{erro}</div>}
        <div className="nv-field"><label htmlFor="usuario">Usuário</label>
          <input id="usuario" value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="username" autoCapitalize="none" autoFocus required /></div>
        <div className="nv-field"><label htmlFor="senha">Senha</label>
          <input id="senha" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" required /></div>
        <button type="submit" className="nv-btn pri" disabled={entrando}>{entrando ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </div>
  );
}
