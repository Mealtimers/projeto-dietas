import { useState, useEffect } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { clientesApi } from '../../services/api';
import { Esqueleto } from '../../components/ui';
import '../../styles/novo.css';

export default function ClienteFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEditing = Boolean(id);

  const [form, setForm] = useState({
    nome: '',
    email: '',
    telefone: '',
    observacoes: '',
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (isEditing) {
      setLoading(true);
      clientesApi.buscar(id)
        .then((res) => {
          const c = res.data;
          setForm({
            nome: c.nome || '',
            email: c.email || '',
            telefone: c.telefone || '',
            observacoes: c.observacoes || '',
          });
        })
        .catch(() => setError('Erro ao carregar dados do cliente.'))
        .finally(() => setLoading(false));
    }
  }, [id, isEditing]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!form.nome.trim() || !form.telefone.trim()) {
      setError('Nome completo e telefone são obrigatórios.');
      return;
    }
    setSaving(true);
    try {
      if (isEditing) {
        await clientesApi.atualizar(id, form);
        navigate(`/clientes/${id}`);
      } else {
        const res = await clientesApi.criar(form);
        navigate(`/clientes/${res.data.id}`);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Erro ao salvar cliente.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="nv"><div className="page-content"><div className="nv-card"><Esqueleto linhas={3} /></div></div></div>;

  const voltar = isEditing ? `/clientes/${id}` : '/clientes';
  return (
    <div className="nv">
      <div className="page-content">
        <div className="nv-h"><h1>{isEditing ? 'Editar cadastro' : 'Novo cliente'}</h1></div>
        {error && <div className="nv-msg err" role="alert">{error}</div>}
        <form className="nv-card" onSubmit={handleSubmit} style={{ display: 'grid', gap: 14, maxWidth: 560 }}>
          <div className="nv-field"><label htmlFor="cf-nome">Nome completo</label><input id="cf-nome" name="nome" value={form.nome} onChange={handleChange} autoFocus={!isEditing} required /></div>
          <div className="nv-field"><label htmlFor="cf-fone">WhatsApp com DDD</label><input id="cf-fone" name="telefone" inputMode="tel" value={form.telefone} onChange={handleChange} placeholder="53 99999-0000" required /></div>
          <div className="nv-field"><label htmlFor="cf-email">E-mail <span className="nv-hint">opcional</span></label><input id="cf-email" name="email" type="email" value={form.email} onChange={handleChange} /></div>
          <div className="nv-field"><label htmlFor="cf-obs">Observações <span className="nv-hint">opcional</span></label><textarea id="cf-obs" name="observacoes" rows={3} value={form.observacoes} onChange={handleChange} placeholder="Alergias, preferências, objetivo" /></div>
          <div className="nv-acoes"><Link className="nv-btn" to={voltar}>Voltar</Link><button className="nv-btn pri" disabled={saving}>{saving ? 'Salvando…' : isEditing ? 'Salvar' : 'Cadastrar cliente'}</button></div>
        </form>
      </div>
    </div>
  );
}
