import { useEffect, useState } from 'react';
import { authApi } from '../services/api';
import { Aviso, Intro, useIntro } from '../components/ui';
import '../styles/novo.css';

// Acessos ao Dietas (15/12/2026). Só quem administra os acessos vê esta tela.
// Quem cria o acesso digita a senha e passa para a pessoa; o sistema guarda só a versão cifrada.
const PERFIS = [
  { valor: 'admin', nome: 'Administrador', ajuda: 'Vê tudo: pedidos com custos, trocar sabores, confirmar e enviar à fábrica. Não mexe em acessos.' },
  { valor: 'operador', nome: 'Operador', ajuda: 'Só as telas antigas.' },
];
const VAZIO = { nome: '', login: '', senha: '', role: 'admin' };

export default function AcessosPage() {
  const [usuarios, setUsuarios] = useState([]);
  const [form, setForm] = useState(VAZIO);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [senhaDe, setSenhaDe] = useState(null);       // id de quem está trocando a senha
  const [novaSenha, setNovaSenha] = useState('');
  const intro = useIntro('acessos');

  const carregar = () => authApi.usuarios()
    .then((r) => setUsuarios(r.data.users || []))
    .catch((e) => setErro(e.response?.data?.error || 'Não consegui carregar os acessos.'));
  useEffect(() => { carregar(); }, []);

  const mostrar = (msg) => { setErro(''); setAviso(msg); };
  const falhou = (e) => { setAviso(''); setErro(e.response?.data?.error || 'Não deu certo. Tente de novo.'); };

  const criar = async (e) => {
    e.preventDefault();
    setSalvando(true);
    try {
      await authApi.criarUsuario({ ...form, nome: form.nome.trim(), login: form.login.trim() });
      mostrar(`Acesso criado. Passe o login "${form.login.trim()}" e a senha para ${form.nome.trim().split(' ')[0]}.`);
      setForm(VAZIO);
      carregar();
    } catch (err) { falhou(err); } finally { setSalvando(false); }
  };

  const editar = async (u, dados, msg) => {
    try { await authApi.editarUsuario(u.id, dados); mostrar(msg); carregar(); } catch (err) { falhou(err); }
  };

  const salvarSenha = async (u) => {
    await editar(u, { senha: novaSenha }, `Senha de ${u.nome.split(' ')[0]} trocada.`);
    setSenhaDe(null); setNovaSenha('');
  };

  const nomePerfil = (r) => PERFIS.find((p) => p.valor === r)?.nome || r;

  return (
    <div className="nv">
      <div className="page-content">
        <div className="nv-h"><h1>Acessos</h1>{!intro.aberta && <div className="nv-acoes"><button className="nv-btn" onClick={intro.abrir}>Como funciona</button></div>}</div>
        <Intro intro={intro} titulo="Quem entra no Dietas" passos={[
          ['Criar', 'Escolha o login e a senha e passe para a pessoa. O sistema guarda a senha cifrada.'],
          ['Tirar o acesso', 'Use Desativar. O histórico da pessoa continua.'],
        ]} />
        {erro && <div className="nv-msg err" role="alert">{erro}</div>}

        <form className="nv-card" onSubmit={criar} style={{ display: 'grid', gap: 14 }}>
          <h2>Novo acesso</h2>
          <div className="nv-novo">
            <div className="nv-field"><label htmlFor="ac-nome">Nome</label><input id="ac-nome" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} required /></div>
            <div className="nv-field"><label htmlFor="ac-login">Login</label><input id="ac-login" value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value.replace(/\s/g, '').toLowerCase() })} autoComplete="off" autoCapitalize="none" required /></div>
            <div className="nv-field"><label htmlFor="ac-senha">Senha</label><input id="ac-senha" type="password" value={form.senha} onChange={(e) => setForm({ ...form, senha: e.target.value })} placeholder="mínimo 6 caracteres" autoComplete="new-password" minLength={6} required /></div>
          </div>
          <div className="nv-acoes" style={{ justifyContent: 'space-between' }}>
            <div className="nv-seg">{PERFIS.map((p) => <button type="button" key={p.valor} aria-pressed={form.role === p.valor} onClick={() => setForm({ ...form, role: p.valor })}>{p.nome}</button>)}</div>
            <button className="nv-btn pri" disabled={salvando}>{salvando ? 'Criando…' : 'Criar acesso'}</button>
          </div>
          <span className="nv-hint">{PERFIS.find((p) => p.valor === form.role)?.ajuda}</span>
        </form>

        <div className="nv-card" style={{ paddingTop: 4, paddingBottom: 4 }}>
          {usuarios.map((u) => (
            <div key={u.id} className="nv-linha" style={{ opacity: u.ativo === false ? 0.6 : 1 }}>
              <div><b>{u.nome}</b> {u.ativo === false && <span className="nv-pill mute">Desativado</span>}<small>{u.login}, {nomePerfil(u.role).toLowerCase()}</small></div>
              {u.id === 'admin-1' ? <span className="nv-hint">Acesso principal</span> : senhaDe === u.id ? (
                <form className="nv-acoes" onSubmit={(e) => { e.preventDefault(); salvarSenha(u); }}>
                  <input type="password" style={{ width: 190 }} value={novaSenha} onChange={(e) => setNovaSenha(e.target.value)} placeholder="nova senha" aria-label={`Nova senha de ${u.nome}`} autoComplete="new-password" autoFocus />
                  <button className="nv-btn sm pri" disabled={novaSenha.length < 6}>Salvar senha</button>
                  <button type="button" className="nv-btn sm" onClick={() => { setSenhaDe(null); setNovaSenha(''); }}>Voltar</button>
                </form>
              ) : (
                <div className="nv-acoes">
                  <button className="nv-btn sm" onClick={() => { setSenhaDe(u.id); setNovaSenha(''); }}>Trocar senha</button>
                  {u.ativo === false
                    ? <button className="nv-btn sm" onClick={() => editar(u, { ativo: true }, `${u.nome.split(' ')[0]} pode entrar de novo.`)}>Reativar</button>
                    : <button className="nv-btn sm perigo" onClick={() => editar(u, { ativo: false }, `${u.nome.split(' ')[0]} não entra mais.`)}>Desativar</button>}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <Aviso aviso={aviso ? { texto: aviso } : null} aoFechar={() => setAviso('')} />
    </div>
  );
}
