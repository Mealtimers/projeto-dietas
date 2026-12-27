import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { clientesApi } from '../../services/api';
import { Busca, Esqueleto, Icone, semAcento } from '../../components/ui';
import '../../styles/novo.css';

const POR_VEZ = 20;
export const iniciais = (nome) => String(nome || '').trim().split(/\s+/).filter((_, i, l) => i === 0 || i === l.length - 1).map((n) => n[0]).join('').toUpperCase();
export function telefoneBonito(t) {
  const n = String(t || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  return n.length === 11 ? `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}` : n.length === 10 ? `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}` : t || '';
}

export default function ClientesPage() {
  const [clientes, setClientes] = useState(null);
  const [erro, setErro] = useState(null);
  const [busca, setBusca] = useState('');
  const [mostrar, setMostrar] = useState(POR_VEZ);

  useEffect(() => { clientesApi.listar().then((r) => setClientes(r.data)).catch(() => setErro('Não consegui carregar os clientes. Atualize a página.')); }, []);

  const achados = useMemo(() => {
    const q = semAcento(busca).trim(), num = busca.replace(/\D/g, '');
    return (clientes || []).filter((c) => !q || semAcento(c.nome).includes(q) || semAcento(c.email).includes(q) || (num.length >= 3 && String(c.telefone || '').replace(/\D/g, '').includes(num)));
  }, [clientes, busca]);

  return (
    <div className="nv">
      <div className="page-content">
        <div className="nv-h"><h1>Clientes</h1><div className="nv-acoes"><Link to="/clientes/novo" className="nv-btn pri">Novo cliente</Link></div></div>
        {erro && <div className="nv-msg err" role="alert">{erro}</div>}
        <Busca valor={busca} aoMudar={(v) => { setBusca(v); setMostrar(POR_VEZ); }} dica="Nome, telefone ou e-mail" rotulo="Procurar cliente" />
        <div className="nv-card" style={{ paddingTop: 4, paddingBottom: 4 }}>
          {!clientes && !erro && <Esqueleto linhas={6} />}
          {clientes && !achados.length && <div className="nv-vazio"><b>{busca ? `Nenhum cliente com "${busca}"` : 'Nenhum cliente ainda'}</b></div>}
          {achados.slice(0, mostrar).map((c) => {
            const n = c._count?.pedidos ?? 0;
            return (
              <Link key={c.id} to={`/clientes/${c.id}`} className="cl-linha">
                <span className="cl-av">{iniciais(c.nome)}</span>
                <span style={{ minWidth: 0 }}><b>{c.nome}</b><small>{telefoneBonito(c.telefone) || 'Sem telefone'}</small></span>
                <small className="cl-qt">{n === 0 ? 'Sem pedido' : `${n} ${n === 1 ? 'pedido' : 'pedidos'}`}</small>
                <Icone nome="seta" tam={18} />
              </Link>
            );
          })}
        </div>
        {achados.length > mostrar && <div><button className="nv-btn" onClick={() => setMostrar((m) => m + 40)}>Ver mais {Math.min(40, achados.length - mostrar)}</button></div>}
      </div>
    </div>
  );
}
