import axios from 'axios';
import { getToken, clearSession } from '../auth';
import { getGlobalToast } from '../components/Toast';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  timeout: 30000,
});

// Envia token JWT em toda requisição
api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers['Authorization'] = `Bearer ${token}`;
  return config;
});

// Tratamento centralizado de erros
api.interceptors.response.use(
  (res) => res,
  (err) => {
    // as telas novas mostram o próprio erro: sem aviso em dobro
    const toast = /^\/(links|alimentos|clientes|auth)/.test(err.config?.url || '') ? null : getGlobalToast();
    const status = err.response?.status;
    const data   = err.response?.data;

    if (status === 401) {
      clearSession();
      // Dispara evento para o App redirecionar via router (sem hard reload)
      window.dispatchEvent(new CustomEvent('auth:expired'));
      return Promise.reject(err);
    }

    if (status === 429) {
      toast?.warning(data?.error || 'Muitas requisições. Aguarde um momento.');
    } else if (status === 400 && data?.fields) {
      // Erros de validação Zod — mostra o primeiro campo
      const firstField = data.fields[0];
      toast?.error(firstField ? `${firstField.campo}: ${firstField.mensagem}` : data.error);
    } else if (status >= 400 && status < 500) {
      toast?.error(data?.error || 'Erro na requisição.');
    } else if (status >= 500) {
      toast?.error('Erro no servidor. Tente novamente.');
    } else if (!err.response) {
      toast?.error('Sem conexão com o servidor. Verifique sua internet.');
    }

    return Promise.reject(err);
  }
);

export const gruposApi = {
  listar: () => api.get('/grupos'),
  buscar: (id) => api.get(`/grupos/${id}`),
  criar: (data) => api.post('/grupos', data),
  atualizar: (id, data) => api.put(`/grupos/${id}`, data),
  deletar: (id) => api.delete(`/grupos/${id}`),
};

export const alimentosApi = {
  listar: (grupoId) => api.get('/alimentos', { params: grupoId ? { grupoId } : {} }),
  listarTodos: () => api.get('/alimentos', { params: { todos: 1 } }),
  buscar: (id) => api.get(`/alimentos/${id}`),
  criar: (data) => api.post('/alimentos', data),
  atualizar: (id, data) => api.put(`/alimentos/${id}`, data),
  deletar: (id, { force = false } = {}) => api.delete(`/alimentos/${id}`, { params: force ? { force: 'true' } : {} }),
  adicionarPreparo: (id, data) => api.post(`/alimentos/${id}/preparos`, data),
  atualizarPreparo: (preparoId, data) => api.put(`/alimentos/preparos/${preparoId}`, data),
  deletarPreparo: (preparoId, { force = false } = {}) => api.delete(`/alimentos/preparos/${preparoId}`, { params: force ? { force: 'true' } : {} }),
  vincularMealcontrol:   (preparoId, data) => api.put(`/alimentos/preparos/${preparoId}/mealcontrol-link`, data),
  desvincularMealcontrol: (preparoId)      => api.delete(`/alimentos/preparos/${preparoId}/mealcontrol-link`),
};

export const mealcontrolApi = {
  listarReceitas: () => api.get('/mealcontrol/recipes'),
  atualizar:      () => api.post('/mealcontrol/refresh'),
  health:         () => api.get('/mealcontrol/health'),
};

export const preparosApi = {
  listar: () => api.get('/preparos', { params: { ativos: 1 } }),
};

export const clientesApi = {
  listar: () => api.get('/clientes'),
  buscar: (id) => api.get(`/clientes/${id}`),
  criar: (data) => api.post('/clientes', data),
  atualizar: (id, data) => api.put(`/clientes/${id}`, data),
  deletar: (id) => api.delete(`/clientes/${id}`),
  deletarVarios: (ids) => api.delete('/clientes', { data: { ids } }),
};

export const pedidosApi = {
  listar: () => api.get('/pedidos'),
  buscar: (id) => api.get(`/pedidos/${id}`),
  criar: (data) => api.post('/pedidos', data),
  atualizar: (id, data) => api.put(`/pedidos/${id}`, data),
  deletar: (id) => api.delete(`/pedidos/${id}`),
  deletarVarios: (ids) => api.delete('/pedidos', { data: { ids } }),
  gerarCardapio: (id) => api.post(`/pedidos/${id}/gerar`),
  atualizarStatus: (id, data) => api.put(`/pedidos/${id}/status`, data),
  atualizarValor:  (id, data) => api.patch(`/pedidos/${id}/valor`, data),
  enviarMealcontrol: (id) => api.post(`/pedidos/${id}/enviar-mealcontrol`),
};

export const aprovacoesApi = {
  listar: () => api.get('/aprovacoes'),
  buscar: (pedidoId) => api.get(`/aprovacoes/${pedidoId}`),
  aprovarOuReprovar: (pedidoId, data) => api.post(`/aprovacoes/${pedidoId}`, data),
};

export const ordensApi = {
  listar: () => api.get('/ordens-producao'),
  buscar: (id) => api.get(`/ordens-producao/${id}`),
  gerar: (pedidoId) => api.post(`/ordens-producao/${pedidoId}`),
  atualizarStatus: (id, data) => api.put(`/ordens-producao/${id}/status`, data),
};

export const solicitacoesApi = {
  listar:          (status) => api.get('/solicitacoes', { params: status ? { status } : {} }),
  buscar:          (id)     => api.get(`/solicitacoes/${id}`),
  contagem:        ()       => api.get('/solicitacoes/contagem'),
  atualizarStatus: (id, data) => api.put(`/solicitacoes/${id}/status`, data),
  deletar:         (id) => api.delete(`/solicitacoes/${id}`),
  deletarVarias:   (ids) => api.delete('/solicitacoes', { data: { ids } }),
};

// API pública do portal (sem auth)
const portalApi = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api', timeout: 30000 });
export const portalPublicApi = {
  opcoes:    ()     => portalApi.get('/portal/opcoes'),
  solicitar: (data) => portalApi.post('/portal/solicitar', data),
};

export const authApi = {
  eu: () => api.get('/auth/me'),
  intros:    () => api.get('/auth/intros'),
  introVista: (nome) => api.post('/auth/intros', { nome }),
  usuarios:      () => api.get('/auth/usuarios'),
  criarUsuario:  (dados) => api.post('/auth/usuarios', dados),
  editarUsuario: (id, dados) => api.put(`/auth/usuarios/${id}`, dados),
};

// Pedidos pelo link (lado da vendedora)
export const linksApi = {
  listar:    ()         => api.get('/links'),
  criar:     (data)     => api.post('/links', data),
  cancelar:  (id)       => api.delete(`/links/${id}`),
  confirmar: (id, data) => api.post(`/links/${id}/confirmar`, data),
  entregar:  (id)       => api.post(`/links/${id}/entregar`),
  confirmarPedido: (pedidoId, data) => api.post(`/links/pedido/${pedidoId}/confirmar`, data),
  entregarPedido:  (pedidoId)       => api.post(`/links/pedido/${pedidoId}/entregar`),
  cancelarPedido:  (pedidoId)       => api.post(`/links/pedido/${pedidoId}/cancelar`),
  desfazer:        (pedidoId, de)   => api.post(`/links/pedido/${pedidoId}/desfazer`, { de }),
  renovar:   (id)       => api.post(`/links/${id}/renovar`),
  // Montar agora (equipe logada)
  montar:       (token)       => api.get(`/links/montar/${token}`),
  registrar:    (token, data) => api.post(`/links/montar/${token}`, data),
  cardapio:        (pedidoId)       => api.get(`/links/pedido/${pedidoId}/cardapio`),
  trocarCardapio:  (pedidoId, data) => api.put(`/links/pedido/${pedidoId}/cardapio`, data),
  lerCardapioPronto:   (data)      => api.post('/links/cardapio-pronto/ler', data, { timeout: 120000 }),
  ultimoCardapio:      (clienteId) => api.get(`/links/cardapio-pronto/ultimo/${clienteId}`),
  criarCardapioPronto: (data)      => api.post('/links/cardapio-pronto', data),
  pedidoParaDieta:     (token)       => api.get(`/links/cardapio-pronto/pedido/${token}`),
  preencherDieta:      (token, data) => api.post(`/links/cardapio-pronto/pedido/${token}`, data),
};

// Link do cliente (público, sem login)
export const linkPublicoApi = {
  abrir:  (token) => portalApi.get(`/link/${token}`),
  enviar: (token, data) => portalApi.post(`/link/${token}/enviar`, data),
};

export const lotesApi = {
  molhos:        ()                     => api.get('/lotes/molhos'),
  atualizarItem: (loteId, itemId, data) => api.put(`/lotes/${loteId}/itens/${itemId}`, data),
  adicionarMolho:(loteId, data)         => api.post(`/lotes/${loteId}/molho`, data),
  removerItem:   (loteId, itemId)       => api.delete(`/lotes/${loteId}/itens/${itemId}`),
};

export default api;
