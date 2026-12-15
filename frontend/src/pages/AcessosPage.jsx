import { useEffect, useState } from 'react';
import { authApi } from '../services/api';

// Acessos ao Dietas (15/12/2026). Só quem administra os acessos vê esta tela.
// Quem cria o acesso digita a senha e passa para a pessoa; o sistema guarda só a versão cifrada.
const PERFIS = [
  { valor: 'admin', nome: 'Administrador', ajuda: 'Vê tudo: pedidos com custos, trocar sabores, confirmar e enviar à fábrica. Não mexe em acessos.' },
  { valor: 'operador', nome: 'Operador', ajuda: 'Só as telas antigas.' },
];
const VAZIO = { nome: '', login: '', senha: '', role: 'admin' };
const CHAVE_INTRO = 'dietas_intro_acessos_v1';

export default function AcessosPage() {
  const [usuarios, setUsuarios] = useState([]);
  const [form, setForm] = useState(VAZIO);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [senhaDe, setSenhaDe] = useState(null);       // id de quem está trocando a senha
  const [novaSenha, setNovaSenha] = useState('');
  const [intro, setIntro] = useState(() => { try { return !localStorage.getItem(CHAVE_INTRO); } catch { return false; } });

  const carregar = () => authApi.usuarios()
    .then((r) => setUsuarios(r.data.users || []))
    .catch((e) => setErro(e.response?.data?.error || 'Não consegui carregar os acessos.'));
  useEffect(() => { carregar(); }, []);

  const pularIntro = () => { try { localStorage.setItem(CHAVE_INTRO, '1'); } catch { /* sem armazenamento */ } setIntro(false); };
  const mostrar = (msg) => { setErro(''); setAviso(msg); setTimeout(() => setAviso(''), 4000); };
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
    <>
      <div className="page-header">
        <h1>Acessos <small> {usuarios.filter((u) => u.ativo !== false).length} ativo(s)</small></h1>
      </div>

      <div className="page-content">
        {intro && (
          <div className="card" style={{ marginBottom: 16, background: 'var(--primary-bg)' }}>
            <strong>Novo: acessos ao Dietas</strong>
            <p style={{ margin: '6px 0 10px' }}>
              Crie o login de quem trabalha no Dietas. Você escolhe a senha e passa para a pessoa.
              Para tirar o acesso, use Desativar: o histórico continua.
            </p>
            <button type="button" className="btn btn-secondary" onClick={pularIntro}>Pular</button>
          </div>
        )}
        {erro  && <div className="alert alert-error"   style={{ marginBottom: 16 }}>{erro}</div>}
        {aviso && <div className="alert alert-success" style={{ marginBottom: 16 }}>{aviso}</div>}

        <div className="card" style={{ marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>Novo acesso</h3>
          <form onSubmit={criar} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, alignItems: 'end' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label required">Nome</label>
              <input className="form-control" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="Thaís" required />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label required">Login</label>
              <input className="form-control" value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value.replace(/\s/g, '').toLowerCase() })} placeholder="thais" autoComplete="off" required />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label required">Senha</label>
              <input className="form-control" type="password" value={form.senha} onChange={(e) => setForm({ ...form, senha: e.target.value })} placeholder="mínimo 6 caracteres" autoComplete="new-password" minLength={6} required />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Perfil</label>
              <select className="form-control" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                {PERFIS.map((p) => <option key={p.valor} value={p.valor}>{p.nome}</option>)}
              </select>
            </div>
            <button type="submit" className="btn btn-primary" disabled={salvando}>{salvando ? 'Criando...' : 'Criar acesso'}</button>
          </form>
          <p style={{ margin: '10px 0 0', fontSize: '0.82rem', color: 'var(--gray-500)' }}>
            {PERFIS.find((p) => p.valor === form.role)?.ajuda}
          </p>
        </div>

        <div className="card">
          {usuarios.length === 0 && <p style={{ margin: 0 }}>Nenhum acesso ainda.</p>}
          {usuarios.map((u) => (
            <div key={u.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid var(--gray-100)', opacity: u.ativo === false ? 0.55 : 1 }}>
              <div style={{ flex: '1 1 200px' }}>
                <strong>{u.nome}</strong>
                <div style={{ fontSize: '0.82rem', color: 'var(--gray-500)' }}>
                  login {u.login} · {nomePerfil(u.role)}{u.ativo === false ? ' · desativado' : ''}
                </div>
              </div>
              {u.id !== 'admin-1' && (senhaDe === u.id ? (
                <>
                  <input className="form-control" type="password" style={{ width: 180 }} value={novaSenha} onChange={(e) => setNovaSenha(e.target.value)} placeholder="nova senha" autoComplete="new-password" />
                  <button type="button" className="btn btn-primary" disabled={novaSenha.length < 6} onClick={() => salvarSenha(u)}>Salvar senha</button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setSenhaDe(null); setNovaSenha(''); }}>Cancelar</button>
                </>
              ) : (
                <>
                  <button type="button" className="btn btn-secondary" onClick={() => { setSenhaDe(u.id); setNovaSenha(''); }}>Trocar senha</button>
                  {u.ativo === false
                    ? <button type="button" className="btn btn-secondary" onClick={() => editar(u, { ativo: true }, `${u.nome.split(' ')[0]} pode entrar de novo.`)}>Reativar</button>
                    : <button type="button" className="btn btn-secondary" onClick={() => editar(u, { ativo: false }, `${u.nome.split(' ')[0]} não entra mais.`)}>Desativar</button>}
                </>
              ))}
              {u.id === 'admin-1' && <span style={{ fontSize: '0.82rem', color: 'var(--gray-500)' }}>acesso principal (vem das configurações do servidor)</span>}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
