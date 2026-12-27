import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { clientesApi } from '../../services/api';
import { Confirmar, Esqueleto, Icone, REFEICAO, brl, dataCheia, linkWhats } from '../../components/ui';
import { usePerfil } from '../../perfil';
import { iniciais, telefoneBonito } from './ClientesPage';
import '../../styles/novo.css';

const PASSO = {
  PENDENTE: ['mute', 'Sem cardápio'], GERADO: ['brand', 'Para confirmar'], AGUARDANDO_APROVACAO: ['brand', 'Para confirmar'], APROVADO: ['brand', 'Para confirmar'],
  EM_PRODUCAO: ['ok', 'Em produção'], CONCLUIDO: ['mute', 'Entregue'], CANCELADO: ['mute', 'Cancelado'], REPROVADO: ['mute', 'Reprovado'],
};
const POR_VEZ = 5;

export default function ClienteDetalhePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { admin } = usePerfil();
  const [cliente, setCliente] = useState(null);
  const [erro, setErro] = useState(null);
  const [mostrar, setMostrar] = useState(POR_VEZ);
  const [excluindo, setExcluindo] = useState(false);

  useEffect(() => {
    setCliente(null); setErro(null);
    clientesApi.buscar(id).then((r) => setCliente(r.data))
      .catch((e) => setErro(e.response?.status === 404 ? 'Este cliente não existe mais.' : 'Não consegui abrir a ficha. Atualize a página.'));
  }, [id]);

  if (!cliente) return <div className="nv"><div className="page-content">{erro ? <div className="nv-msg err">{erro} <Link to="/clientes">Ver clientes</Link></div> : <div className="nv-card"><Esqueleto linhas={3} /></div>}</div></div>;

  const pedidos = cliente.pedidos || [];
  const validos = pedidos.filter((p) => !['CANCELADO', 'REPROVADO'].includes(p.status));
  const comprado = validos.reduce((s, p) => s + (p.valorTotal || 0), 0);
  const whats = linkWhats(cliente.telefone);
  // administrador vai para o fluxo novo; os demais seguem nas telas de sempre
  const novo = admin ? `/?novo=${id}` : `/pedidos/novo?clienteId=${id}`;

  return (
    <div className="nv">
      <div className="page-content">
        <div className="nv-h">
          <div className="cl-topo">
            <span className="cl-av">{iniciais(cliente.nome)}</span>
            <div><h1>{cliente.nome}</h1><p>{[telefoneBonito(cliente.telefone), cliente.email].filter(Boolean).join(', ') || 'Sem contato no cadastro'}</p></div>
          </div>
          <div className="nv-acoes">
            {whats && <a className="nv-btn" href={whats} target="_blank" rel="noreferrer">WhatsApp</a>}
            {admin && validos.length > 0 && <Link className="nv-btn" to={`/cardapio-pronto?cliente=${id}&repetir=1`}>Repetir último pedido</Link>}
            <Link className="nv-btn pri" to={novo}>Novo pedido</Link>
          </div>
        </div>

        {cliente.observacoes && <div className="nv-card"><span className="nv-cap">Observações</span><div>{cliente.observacoes}</div></div>}

        {validos.length > 0 && (
          <div className="nv-card cl-num">
            <div><span className="nv-cap">Pedidos</span><b>{validos.length}</b></div>
            <div><span className="nv-cap">Pratos</span><b>{validos.reduce((s, p) => s + p.totalPratos, 0)}</b></div>
            {comprado > 0 && <div><span className="nv-cap">Comprado</span><b>{brl(comprado)}</b></div>}
            <div><span className="nv-cap">Último pedido</span><b>{dataCheia(validos[0].createdAt)}</b></div>
          </div>
        )}

        <div className="nv-card" style={{ paddingTop: 4, paddingBottom: 4 }}>
          {!pedidos.length && <div className="nv-vazio"><b>Nenhum pedido ainda</b></div>}
          {pedidos.slice(0, mostrar).map((p) => {
            const [cor, nome] = PASSO[p.status] || ['mute', p.status];
            return (
              <Link key={p.id} to={`/pedidos/${p.id}`} className="cl-linha" style={{ gridTemplateColumns: 'minmax(0, 1fr) auto auto' }}>
                <span><b>{p.totalPratos} pratos, {REFEICAO[p.tipoRefeicao]}</b><small>{dataCheia(p.createdAt)}{p.valorTotal ? `, ${brl(p.valorTotal)}` : ''}</small></span>
                <span className={`nv-pill ${cor}`}>{nome}</span>
                <Icone nome="seta" tam={18} />
              </Link>
            );
          })}
        </div>
        <div className="pd-mais">
          {pedidos.length > mostrar && <button className="nv-link" onClick={() => setMostrar(pedidos.length)}>Ver os {pedidos.length} pedidos</button>}
          <Link className="nv-link" to={`/clientes/${id}/editar`}>Editar cadastro</Link>
          {cliente.crmLeadUrl && <a className="nv-link" href={cliente.crmLeadUrl} target="_blank" rel="noreferrer">Ficha no CRM</a>}
          {!pedidos.length && <button className="nv-link" onClick={() => setExcluindo(true)}>Excluir cliente</button>}
        </div>
      </div>
      {excluindo && <Confirmar titulo={`Excluir ${cliente.nome}?`} texto="O cadastro é apagado e não tem como desfazer." botao="Excluir cliente" perigo aoFechar={() => setExcluindo(false)}
        aoConfirmar={() => clientesApi.deletar(id).then(() => navigate('/clientes', { replace: true })).catch((e) => setErro(e.response?.data?.error || 'Não consegui excluir.'))} />}
    </div>
  );
}
