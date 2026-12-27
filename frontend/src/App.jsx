import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { isAuthenticated } from './auth';
import { ToastProvider, useToast, setGlobalToast } from './components/Toast';
import Layout from './components/Layout';
import { usePerfil } from './perfil';

// Cada tela é baixada quando é aberta: o cliente que abre o link não baixa o sistema da equipe.
// Se saiu versão nova com a aba aberta, o arquivo antigo não existe mais: recarrega uma vez.
const tela = (baixar) => lazy(() => baixar().then((m) => { sessionStorage.removeItem('dietas_recarregou'); return m; }).catch((e) => {
  if (sessionStorage.getItem('dietas_recarregou')) throw e;
  sessionStorage.setItem('dietas_recarregou', '1');
  window.location.reload();
  return new Promise(() => {});
}));
const LoginPage = tela(() => import('./pages/LoginPage'));
const Dashboard = tela(() => import('./pages/Dashboard'));
const ClientesPage = tela(() => import('./pages/clientes/ClientesPage'));
const ClienteFormPage = tela(() => import('./pages/clientes/ClienteFormPage'));
const ClienteDetalhePage = tela(() => import('./pages/clientes/ClienteDetalhePage'));
const BaseAlimentarPage = tela(() => import('./pages/base/BaseAlimentarPage'));
const AcessosPage = tela(() => import('./pages/AcessosPage'));
const PedidosPage = tela(() => import('./pages/pedidos/PedidosPage'));
const PedidoFormPage = tela(() => import('./pages/pedidos/PedidoFormPage'));
const PedidoDetalhePage = tela(() => import('./pages/pedidos/PedidoDetalhePage'));
const AprovacoesPage = tela(() => import('./pages/AprovacoesPage'));
const ProducaoPage = tela(() => import('./pages/ProducaoPage'));
const ProducaoDetalhePage = tela(() => import('./pages/ProducaoDetalhePage'));
const PortalPage = tela(() => import('./pages/portal/PortalPage'));
const SolicitacoesPage = tela(() => import('./pages/solicitacoes/SolicitacoesPage'));
const SolicitacaoDetalhePage = tela(() => import('./pages/solicitacoes/SolicitacaoDetalhePage'));
const LinksPage = tela(() => import('./pages/link/LinksPage'));
const CardapioProntoPage = tela(() => import('./pages/link/CardapioProntoPage'));
const MonteCardapioPage = tela(() => import('./pages/link/MonteCardapioPage'));

// Tela inicial: administrador cai direto em Pedidos (tela única); os demais seguem no Dashboard antigo.
function Inicio() {
  const { admin, carregado } = usePerfil();
  if (!carregado) return null;
  return admin ? <LinksPage /> : <Dashboard />;
}

// Guarda de rota — redireciona para /login se não autenticado
function PrivateRoute({ children }) {
  return isAuthenticated() ? children : <Navigate to="/login" replace />;
}

// Conecta o toast global e escuta expiração de sessão
function AppShell({ children }) {
  const navigate = useNavigate();
  const toast = useToast();

  useEffect(() => {
    setGlobalToast(toast);
  }, [toast]);

  useEffect(() => {
    const handleExpired = () => {
      toast.warning('Sessão expirada. Faça login novamente.');
      navigate('/login', { replace: true });
    };
    window.addEventListener('auth:expired', handleExpired);
    return () => window.removeEventListener('auth:expired', handleExpired);
  }, [navigate, toast]);

  return children;
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AppShell>
          <Suspense fallback={null}>
          <Routes>
            {/* Rotas públicas */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/portal" element={<PortalPage />} />
            <Route path="/monte/:token" element={<MonteCardapioPage />} />
            {/* Troca de sabores: a mesma tela de montar, aberta pela equipe com o cardápio atual do pedido */}
            <Route path="/trocar/:pedidoId" element={<PrivateRoute><MonteCardapioPage /></PrivateRoute>} />

            {/* Rotas protegidas */}
            <Route
              path="/"
              element={
                <PrivateRoute>
                  <Layout />
                </PrivateRoute>
              }
            >
              <Route index element={<Inicio />} />
              <Route path="painel-antigo" element={<Dashboard />} />
              <Route path="clientes" element={<ClientesPage />} />
              <Route path="clientes/novo" element={<ClienteFormPage />} />
              <Route path="clientes/:id" element={<ClienteDetalhePage />} />
              <Route path="clientes/:id/editar" element={<ClienteFormPage />} />
              <Route path="base-alimentar" element={<BaseAlimentarPage />} />
              <Route path="acessos" element={<AcessosPage />} />
              <Route path="pedidos" element={<PedidosPage />} />
              <Route path="pedidos/novo" element={<PedidoFormPage />} />
              <Route path="pedidos/:id/editar" element={<PedidoFormPage />} />
              <Route path="pedidos/:id" element={<PedidoDetalhePage />} />
              <Route path="aprovacoes" element={<AprovacoesPage />} />
              <Route path="producao" element={<ProducaoPage />} />
              <Route path="producao/:id" element={<ProducaoDetalhePage />} />
              <Route path="links" element={<LinksPage />} />
              <Route path="cardapio-pronto" element={<CardapioProntoPage />} />
              <Route path="solicitacoes" element={<SolicitacoesPage />} />
              <Route path="solicitacoes/:id" element={<SolicitacaoDetalhePage />} />
              <Route path="*" element={<Navigate to="/" />} />
            </Route>
          </Routes>
          </Suspense>
        </AppShell>
      </ToastProvider>
    </BrowserRouter>
  );
}
