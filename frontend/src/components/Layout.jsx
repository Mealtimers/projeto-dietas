import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { Suspense, useState, useEffect } from 'react';
import { clearSession, getToken } from '../auth';
import { solicitacoesApi } from '../services/api';
import { usePerfil, esquecerPerfil } from '../perfil';
import { Icone, esquecerIntros } from './ui';
import '../styles/novo.css';

const ANTIGAS = [
  ['/painel-antigo', 'Dashboard'], ['/pedidos', 'Pedidos'], ['/aprovacoes', 'Aprovações'], ['/producao', 'Produção'], ['/solicitacoes', 'Solicitações'],
];

export default function Layout() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [solicitacoes, setSolicitacoes] = useState(0);
  const [folha, setFolha] = useState(false);
  // As telas novas aparecem só para administrador; os demais seguem com as telas de sempre.
  const { admin, gerenciaAcessos } = usePerfil();

  useEffect(() => {
    // só pergunta com a aba à vista: aba esquecida aberta não fica chamando o servidor
    const contar = () => { if (document.visibilityState === 'visible') solicitacoesApi.contagem().then((r) => setSolicitacoes(r.data.count || 0)).catch(() => {}); };
    contar();
    const t = setInterval(contar, 60000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { setFolha(false); window.scrollTo(0, 0); }, [pathname]);

  const sair = () => { clearSession(); esquecerPerfil(); esquecerIntros(); navigate('/login', { replace: true }); };

  // A janela é a mesma em todos os sistemas (public/minha-conta.js)
  const minhaConta = () => {
    setFolha(false);
    window.MinhaConta?.abrir({
      sistema: 'do Gerador de Pedidos', tema: 'claro', sair,
      pedir: (url, metodo, corpo) => fetch(url, { method: metodo, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` }, body: corpo ? JSON.stringify(corpo) : undefined }).then((r) => r.json()),
      equipe: gerenciaAcessos ? () => navigate('/acessos') : null,
    });
  };

  const itens = admin
    ? [['/', 'Pedidos', 'pedidos'], ['/cardapio-pronto', 'Cardápio pronto', 'dieta'], ['/clientes', 'Clientes', 'clientes'], ['/base-alimentar', 'Base Alimentar', 'base']]
    : [['/', 'Início', 'painel'], ['/clientes', 'Clientes', 'clientes'], ['/pedidos', 'Pedidos', 'pedidos'], ['/producao', 'Produção', 'fabrica']];
  const resto = admin
    ? (gerenciaAcessos ? [['/acessos', 'Acessos', 'acessos']] : [])
    : [['/base-alimentar', 'Base Alimentar', 'base'], ['/aprovacoes', 'Aprovações', 'certo'], ['/solicitacoes', 'Solicitações', 'caixa']];
  const conta = (para) => (para === '/solicitacoes' && solicitacoes > 0 ? <span className="conta">{solicitacoes}</span> : null);

  return (
    <div className="casca">
      <aside className="menu">
        <div className="menu-marca">Meal Time <i>Dietas</i></div>
        <nav aria-label="Principal">
          {[...itens, ...resto].map(([para, nome, icone]) => <NavLink key={para} to={para} end={para === '/'}><Icone nome={icone} />{nome}{conta(para)}</NavLink>)}
          {admin && (
            <details>
              <summary><Icone nome="seta" />Telas antigas</summary>
              {ANTIGAS.map(([para, nome]) => <NavLink key={para} to={para}>{nome}{conta(para)}</NavLink>)}
            </details>
          )}
        </nav>
        <div className="menu-pe">
          <button className="menu-sair" onClick={minhaConta}><Icone nome="conta" />Minha conta</button>
        </div>
      </aside>

      <main className="main-content"><Suspense fallback={null}><Outlet /></Suspense></main>

      <nav className="barra" aria-label="Principal">
        {itens.map(([para, nome, icone]) => <NavLink key={para} to={para} end={para === '/'}><Icone nome={icone} tam={22} />{{ 'Cardápio pronto': 'Cardápio', 'Base Alimentar': 'Base' }[nome] || nome}</NavLink>)}
        <button aria-expanded={folha} onClick={() => setFolha(true)}><Icone nome="mais" tam={22} />Mais</button>
      </nav>
      {folha && (
        <div className="nv">
          <div className="nv-veu" onClick={() => setFolha(false)} />
          <div className="folha" role="dialog" aria-label="Mais opções">
            {resto.map(([para, nome, icone]) => <NavLink key={para} to={para}><Icone nome={icone} />{nome}{conta(para)}</NavLink>)}
            {admin && ANTIGAS.map(([para, nome]) => <NavLink key={para} to={para} style={{ color: '#6f6f69' }}><Icone nome="seta" />{nome} (tela antiga)</NavLink>)}
            <button onClick={minhaConta}><Icone nome="conta" />Minha conta</button>
          </div>
        </div>
      )}
    </div>
  );
}
