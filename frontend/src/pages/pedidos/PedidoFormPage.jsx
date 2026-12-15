import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import { pedidosApi, clientesApi, alimentosApi, gruposApi, solicitacoesApi } from '../../services/api';

// Mesma conta do servidor (cardapio.service.js): equivalência de carboidrato com o
// arroz branco pela TACO, arredondada de 5 em 5 g.
const gramagemDoCarboidrato = (ref, carbs) => {
  const r = parseFloat(ref) || 0;
  const bruto = carbs > 0 ? r * 28.1 / carbs : r;
  return Math.max(5, Math.round(bruto / 5) * 5);
};

const STATUS_BLOQUEADO = ['APROVADO', 'CONCLUIDO', 'CANCELADO'];

/* ── Helper: estado vazio de uma refeição ── */
const emptyRefeicao = () => ({
  proteinas: [{ alimentoBaseId: '', gramagem: '', quantidadePratos: '', preparosIds: new Set() }],
  carboidrato: { ativo: false, gramagem: '', preparos: new Set() },
  leguminosa:  { ativo: false, gramagem: '', preparos: new Set() },
  legume:      { ativo: false, gramagem: '', preparos: new Set() },
  obsLegumes:  '',
});

/* ── Deep-clone de refeição (Sets não copiam com spread) ── */
const cloneRefeicao = (ref) => ({
  proteinas: ref.proteinas.map((p) => ({
    ...p,
    preparosIds: new Set(p.preparosIds),
  })),
  carboidrato: { ...ref.carboidrato, preparos: new Set(ref.carboidrato.preparos) },
  leguminosa:  { ...ref.leguminosa,  preparos: new Set(ref.leguminosa.preparos) },
  legume:      { ...ref.legume,      preparos: new Set(ref.legume.preparos) },
  obsLegumes:  ref.obsLegumes,
});

export default function PedidoFormPage() {
  const navigate = useNavigate();
  const { id: editId }          = useParams();
  const [searchParams]          = useSearchParams();
  const repetirDeId             = searchParams.get('repetirDe');
  const clienteIdParam          = searchParams.get('clienteId');
  const solicitacaoId           = searchParams.get('solicitacaoId');

  const isEdit        = Boolean(editId);
  const isRepeat      = Boolean(repetirDeId) && !isEdit;
  const isDeSolicitacao = Boolean(solicitacaoId) && !isEdit;

  /* ── Dados base ── */
  const [clientes, setClientes]   = useState([]);
  const [alimentos, setAlimentos] = useState([]);
  const [grupos, setGrupos]       = useState([]);
  const [loading, setLoading]     = useState(true);
  const [saving, setSaving]       = useState(false);
  const [error, setError]         = useState(null);

  /* ── Configurações compartilhadas ── */
  const [clienteId, setClienteId]                 = useState(clienteIdParam || '');
  const [maxRepeticoes, setMaxRepeticoes]         = useState(3);
  const [minRepeticoesLote, setMinRepeticoesLote] = useState(2);
  const [observacoes, setObservacoes]             = useState('');
  const [nutricionista, setNutricionista]          = useState('');
  const [solicitacaoInfo, setSolicitacaoInfo]      = useState(null);

  /* ── Estado por refeição ── */
  const [almoco, setAlmoco] = useState(emptyRefeicao());
  const [jantar, setJantar] = useState(emptyRefeicao());
  const [incluirJantar, setIncluirJantar] = useState(false);
  const [abaAtiva, setAbaAtiva] = useState('ALMOCO');
  const [editAvisoStale, setEditAvisoStale] = useState(null); // { status, temAprovacao, temOrdem }
  const [tipoRefeicaoOriginal, setTipoRefeicaoOriginal] = useState('ALMOCO');

  // Referência ao estado ativo
  const refAtiva    = abaAtiva === 'ALMOCO' ? almoco : jantar;
  const setRefAtiva = abaAtiva === 'ALMOCO' ? setAlmoco : setJantar;

  /* ── Inicialização a partir de pedido existente ── */
  const buildRefeicaoFromPedido = useCallback((pedido) => {
    const proteinas = (pedido.proteinas || []).map((p) => ({
      alimentoBaseId:   p.alimentoBaseId,
      gramagem:         String(p.gramagem),
      quantidadePratos: String(p.quantidadePratos),
      preparosIds:      new Set(p.preparosIds || []),
    }));

    const grupoFromItems = (grupoNome) => {
      const itens = (pedido.itensPermitidos || []).filter((i) => i.grupoNome === grupoNome);
      if (itens.length === 0) return { ativo: false, gramagem: '', preparos: new Set() };
      return {
        ativo:    true,
        gramagem: String(itens[0].gramagemBase),
        preparos: new Set(itens.map((i) => i.preparoId)),
      };
    };

    return {
      proteinas: proteinas.length > 0 ? proteinas : emptyRefeicao().proteinas,
      carboidrato: grupoFromItems('Carboidrato'),
      leguminosa:  grupoFromItems('Leguminosa'),
      legume:      grupoFromItems('Legumes'),
      obsLegumes:  pedido.obsLegumes || '',
    };
  }, []);

  const initFromPedido = useCallback((pedido) => {
    setClienteId(pedido.clienteId);
    setMaxRepeticoes(pedido.maxRepeticoes);
    setMinRepeticoesLote(pedido.minRepeticoesLote ?? 2);
    setObservacoes(pedido.observacoes || '');
    setNutricionista(pedido.nutricionista || '');
    setTipoRefeicaoOriginal(pedido.tipoRefeicao || 'ALMOCO');

    const ref = buildRefeicaoFromPedido(pedido);
    if (pedido.tipoRefeicao === 'JANTAR') {
      setJantar(ref);
      setIncluirJantar(true);
      setAbaAtiva('JANTAR');
    } else {
      setAlmoco(ref);
    }
  }, [buildRefeicaoFromPedido]);

  const initFromSolicitacao = useCallback(async (sol, alimentosCarregados, gruposCarregados, clientesCarregados) => {
    setSolicitacaoInfo({ nome: sol.nome, email: sol.email, telefone: sol.telefone });
    setObservacoes(sol.observacoes || '');

    let clienteMatch = clientesCarregados.find(
      (c) =>
        (sol.email && c.email?.toLowerCase() === sol.email.toLowerCase()) ||
        c.nome?.toLowerCase() === sol.nome?.toLowerCase()
    );

    if (!clienteMatch) {
      try {
        const payload = { nome: sol.nome, telefone: sol.telefone || '' };
        if (sol.email) payload.email = sol.email;
        const novoRes = await clientesApi.criar(payload);
        clienteMatch = novoRes.data;
        setClientes((prev) => [...prev, clienteMatch]);
        setSolicitacaoInfo((prev) => ({ ...prev, _clienteCriado: true }));
      } catch (err) {
        console.error('Erro ao criar cliente automaticamente:', err);
      }
    }

    if (clienteMatch) setClienteId(clienteMatch.id);

    const novasProteinas = (sol.proteinas || []).map((p) => {
      const alimento = alimentosCarregados.find(
        (a) => a.nome.toLowerCase() === (p.alimentoNome || '').toLowerCase()
      );
      return {
        alimentoBaseId:   alimento?.id || '',
        gramagem:         String(p.gramagem || ''),
        quantidadePratos: String(p.quantidade || ''),
        preparosIds:      new Set(),
      };
    });

    const ativarGrupo = (dadosGrupo, nomeGrupo) => {
      if (!dadosGrupo) return { ativo: false, gramagem: '', preparos: new Set() };
      const names    = dadosGrupo.alimentoNomes || [];
      const grp      = gruposCarregados.find((g) => g.nome === nomeGrupo);
      const alimentosGrupo = grp ? alimentosCarregados.filter((a) => a.grupoId === grp.id) : [];
      const preparos = new Set();
      alimentosGrupo.forEach((a) => {
        const incluir = names.length === 0 || names.some((n) => n.toLowerCase() === a.nome.toLowerCase());
        if (incluir) (a.preparos || []).forEach((p) => preparos.add(p.id));
      });
      return { ativo: true, gramagem: String(dadosGrupo.gramagem || ''), preparos };
    };

    setAlmoco({
      proteinas:   novasProteinas.length > 0 ? novasProteinas : emptyRefeicao().proteinas,
      carboidrato: ativarGrupo(sol.carboidrato, 'Carboidrato'),
      leguminosa:  ativarGrupo(sol.leguminosa,  'Leguminosa'),
      legume:      ativarGrupo(sol.legume,       'Legume'),
      obsLegumes:  sol.legume?.obs || '',
    });
  }, []);

  useEffect(() => {
    const pedidoSource = isEdit ? editId : repetirDeId;
    const promises = [clientesApi.listar(), alimentosApi.listar(), gruposApi.listar()];
    if (pedidoSource)  promises.push(pedidosApi.buscar(pedidoSource));
    if (solicitacaoId) promises.push(solicitacoesApi.buscar(solicitacaoId));

    Promise.all(promises)
      .then(async (results) => {
        const [cRes, aRes, gRes, extra1, extra2] = results;
        // Talison (14/12/2026): no pedido só entra preparo com ficha técnica integrada
        // no MealControl, para o planejamento e o custo saírem exatos. A pasta
        // "Meal Control" (fichas importadas sem família) não é proteína base e sai da
        // lista. O que um pedido antigo já usa continua aparecendo, para não sumir ao editar.
        const usados = new Set(JSON.stringify(results.slice(3).map((r) => r?.data || null)).match(/c[a-z0-9]{20,}/g) || []);
        const integrado = (p) => p.mealcontrolRecipeId != null && p.mcFichaOk !== false;
        const alimentosAtivos = aRes.data
          .filter((a) => a.ativo !== false || usados.has(a.id))
          .map((a) => ({
            ...a,
            preparos: (a.preparos || []).filter((p) => usados.has(p.id) || (a.nome !== 'Meal Control' && integrado(p))),
          }))
          .filter((a) => a.preparos.length > 0 || usados.has(a.id));
        setClientes(cRes.data);
        setAlimentos(alimentosAtivos);
        setGrupos(gRes.data);

        const pRes = pedidoSource ? extra1 : null;
        const sRes = solicitacaoId ? (pedidoSource ? extra2 : extra1) : null;

        if (pRes) {
          const pedido = pRes.data;
          if (isEdit && STATUS_BLOQUEADO.includes(pedido.status)) {
            setError(`Pedido com status "${pedido.status}" não pode ser editado.`);
          } else {
            if (isEdit && (pedido.status === 'EM_PRODUCAO' || pedido.aprovacao || pedido.ordemProducao)) {
              setEditAvisoStale({
                status:        pedido.status,
                temAprovacao:  Boolean(pedido.aprovacao),
                temOrdem:      Boolean(pedido.ordemProducao),
              });
            }
            initFromPedido(pedido);
          }
        } else if (sRes) {
          await initFromSolicitacao(sRes.data, alimentosAtivos, gRes.data, cRes.data);
        } else if (clienteIdParam) {
          setClienteId(clienteIdParam);
        }
      })
      .catch(() => setError('Erro ao carregar dados.'))
      .finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── Helpers de proteínas (operam no estado da aba ativa) ── */
  const porGrupo = (nomeGrupo) => {
    const g = grupos.find((gr) => gr.nome === nomeGrupo);
    return g ? alimentos.filter((a) => a.grupoId === g.id) : [];
  };

  const addProteina = () =>
    setRefAtiva((prev) => ({
      ...prev,
      proteinas: [...prev.proteinas, { alimentoBaseId: '', gramagem: '', quantidadePratos: '', preparosIds: new Set() }],
    }));

  const removeProteina = (idx) =>
    setRefAtiva((prev) => ({
      ...prev,
      proteinas: prev.proteinas.filter((_, i) => i !== idx),
    }));

  const updateProteina = (idx, field, value) =>
    setRefAtiva((prev) => ({
      ...prev,
      proteinas: prev.proteinas.map((item, i) => {
        if (i !== idx) return item;
        if (field === 'alimentoBaseId') return { ...item, [field]: value, preparosIds: new Set() };
        return { ...item, [field]: value };
      }),
    }));

  const toggleProteinaPreparo = (idx, preparoId) =>
    setRefAtiva((prev) => ({
      ...prev,
      proteinas: prev.proteinas.map((item, i) => {
        if (i !== idx) return item;
        const next = new Set(item.preparosIds);
        next.has(preparoId) ? next.delete(preparoId) : next.add(preparoId);
        return { ...item, preparosIds: next };
      }),
    }));

  const toggleTodosProteinaPreparo = (idx, todosIds) =>
    setRefAtiva((prev) => ({
      ...prev,
      proteinas: prev.proteinas.map((item, i) => {
        if (i !== idx) return item;
        const todosMarcados = todosIds.every((id) => item.preparosIds.has(id));
        return { ...item, preparosIds: todosMarcados ? new Set() : new Set(todosIds) };
      }),
    }));

  const togglePreparo = (field, preparoId) =>
    setRefAtiva((prev) => {
      const grupo = prev[field];
      const next = new Set(grupo.preparos);
      next.has(preparoId) ? next.delete(preparoId) : next.add(preparoId);
      return { ...prev, [field]: { ...grupo, preparos: next } };
    });

  const setGrupoField = (field, updates) =>
    setRefAtiva((prev) => ({
      ...prev,
      [field]: { ...prev[field], ...updates },
    }));

  const totalPratos = refAtiva.proteinas.reduce((s, p) => s + (parseInt(p.quantidadePratos) || 0), 0);

  /* ── Copiar almoço para jantar ── */
  const repetirDoAlmoco = () => {
    setJantar(cloneRefeicao(almoco));
  };

  /* ── Submit ── */
  const buildPayload = (refeicaoState, tipo) => {
    const proteinasValidas = refeicaoState.proteinas.filter(
      (p) => p.alimentoBaseId && parseFloat(p.gramagem) > 0 && parseInt(p.quantidadePratos) > 0
    );
    const total = proteinasValidas.reduce((s, p) => s + parseInt(p.quantidadePratos), 0);

    const toGrupo = (g) =>
      g.ativo && g.preparos.size > 0 && parseFloat(g.gramagem) > 0
        ? { gramagem: parseFloat(g.gramagem), preparos: Array.from(g.preparos) }
        : { gramagem: 0, preparos: [] };

    return {
      clienteId,
      tipoRefeicao: tipo,
      totalPratos: total,
      maxRepeticoes:     parseInt(maxRepeticoes),
      minRepeticoesLote: parseInt(minRepeticoesLote),
      observacoes,
      proteinas: proteinasValidas.map((p) => ({
        alimentoBaseId:   p.alimentoBaseId,
        gramagem:         parseFloat(p.gramagem),
        quantidadePratos: parseInt(p.quantidadePratos),
        preparosIds:      Array.from(p.preparosIds),
      })),
      carboidratos: toGrupo(refeicaoState.carboidrato),
      leguminosas:  toGrupo(refeicaoState.leguminosa),
      legumes:      toGrupo(refeicaoState.legume),
      obsLegumes:   refeicaoState.obsLegumes?.trim() || null,
      nutricionista: nutricionista.trim() || null,
    };
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!clienteId) return setError('Selecione um cliente.');

    if (isEdit) {
      // Em modo edição, validar apenas a refeição sendo editada
      const editRef = tipoRefeicaoOriginal === 'JANTAR' ? jantar : almoco;
      const editLabel = tipoRefeicaoOriginal === 'JANTAR' ? 'Jantar' : 'Almoço';
      const protEdit = editRef.proteinas.filter(
        (p) => p.alimentoBaseId && parseFloat(p.gramagem) > 0 && parseInt(p.quantidadePratos) > 0
      );
      if (protEdit.length === 0)
        return setError(`Informe ao menos uma proteína no ${editLabel} com gramagem e quantidade de pratos.`);

      const totalEdit = protEdit.reduce((s, p) => s + parseInt(p.quantidadePratos), 0);
      if (totalEdit < 5)
        return setError(`O ${editLabel} deve ter no mínimo 5 pratos.`);
    } else {
      // Validar almoço
      const protAlmoco = almoco.proteinas.filter(
        (p) => p.alimentoBaseId && parseFloat(p.gramagem) > 0 && parseInt(p.quantidadePratos) > 0
      );
      if (protAlmoco.length === 0)
        return setError('Informe ao menos uma proteína no Almoço com gramagem e quantidade de pratos.');

      const totalAlmoco = protAlmoco.reduce((s, p) => s + parseInt(p.quantidadePratos), 0);
      if (totalAlmoco < 5)
        return setError('O Almoço deve ter no mínimo 5 pratos.');

      // Validar jantar (se habilitado)
      if (incluirJantar) {
        const protJantar = jantar.proteinas.filter(
          (p) => p.alimentoBaseId && parseFloat(p.gramagem) > 0 && parseInt(p.quantidadePratos) > 0
        );
        if (protJantar.length === 0)
          return setError('Informe ao menos uma proteína no Jantar com gramagem e quantidade de pratos.');

        const totalJantar = protJantar.reduce((s, p) => s + parseInt(p.quantidadePratos), 0);
        if (totalJantar < 5)
          return setError('O Jantar deve ter no mínimo 5 pratos.');
      }
    }

    setSaving(true);
    try {
      if (isEdit) {
        // Edição — atualiza o pedido existente usando o tipo de refeição original
        const editRef = tipoRefeicaoOriginal === 'JANTAR' ? jantar : almoco;
        const payload = buildPayload(editRef, tipoRefeicaoOriginal);
        delete payload.clienteId; // não muda cliente
        const res = await pedidosApi.atualizar(editId, payload);
        navigate(`/pedidos/${res.data.id}`);
      } else {
        // Criação — cria almoço e opcionalmente jantar
        const payloadAlmoco = buildPayload(almoco, 'ALMOCO');
        const resAlmoco = await pedidosApi.criar(payloadAlmoco);

        if (incluirJantar) {
          const payloadJantar = buildPayload(jantar, 'JANTAR');
          await pedidosApi.criar(payloadJantar);
        }

        navigate(`/pedidos/${resAlmoco.data.id}`);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Erro ao salvar pedido.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="loading">Carregando...</div>;

  const gramStyle = { display: 'flex', alignItems: 'center', gap: 4 };
  const gSuffix   = <span style={{ fontSize: '0.875rem', color: 'var(--gray-400)' }}>g</span>;

  const pageTitle = isEdit ? 'Editar Pedido' : isRepeat ? 'Repetir Pedido' : isDeSolicitacao ? 'Novo Pedido (Solicitação do Portal)' : 'Novo Pedido';

  /* ── Render de grupo opcional (carboidrato, leguminosa, legume) ── */
  const renderGrupoOpcional = ({ titulo, grupoNome, grupoDbNome, field }) => {
    const estado = refAtiva[field];
    const alimentosGrupo = porGrupo(grupoDbNome || grupoNome);
    const totalPreparos  = alimentosGrupo.reduce((s, a) => s + (a.preparos?.length || 0), 0);
    const isCarb         = grupoNome === 'Carboidrato';

    const toggleTodosAlimento = (alimento) => {
      const ids = alimento.preparos.map((p) => p.id);
      const todosMarcados = ids.every((id) => estado.preparos.has(id));
      setRefAtiva((prev) => {
        const next = new Set(prev[field].preparos);
        if (todosMarcados) ids.forEach((id) => next.delete(id));
        else ids.forEach((id) => next.add(id));
        return { ...prev, [field]: { ...prev[field], preparos: next } };
      });
    };

    const toggleTodosGrupo = () => {
      const todosIds = alimentosGrupo.flatMap((a) => a.preparos.map((p) => p.id));
      const todosMarcados = todosIds.every((id) => estado.preparos.has(id));
      setRefAtiva((prev) => ({
        ...prev,
        [field]: { ...prev[field], preparos: todosMarcados ? new Set() : new Set(todosIds) },
      }));
    };

    return (
      <div className="card" style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: estado.ativo ? 16 : 0 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', userSelect: 'none' }}>
            <input
              type="checkbox" checked={estado.ativo}
              onChange={(e) => setGrupoField(field, { ativo: e.target.checked })}
              style={{ width: 16, height: 16, cursor: 'pointer' }}
            />
            <span className="card-title" style={{ margin: 0, border: 'none', padding: 0 }}>{titulo}</span>
          </label>
          {!estado.ativo && (
            <span style={{ fontSize: '0.8rem', color: 'var(--gray-400)' }}>
              desabilitado — pratos sem {grupoNome.toLowerCase()}
            </span>
          )}
        </div>

        {estado.ativo && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 16 }}>
              <div className="form-group" style={{ width: 200, marginBottom: 0 }}>
                <label className="form-label required">
                  {isCarb ? 'Gramagem (ref. Arroz Branco)' : `Gramagem (${grupoNome.toLowerCase()})`}
                </label>
                <div style={gramStyle}>
                  <input
                    type="number" className="form-control" value={estado.gramagem}
                    onChange={(e) => setGrupoField(field, { gramagem: e.target.value })}
                    placeholder="g" min="1"
                  />
                  {gSuffix}
                </div>
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--gray-400)', marginTop: 20, maxWidth: 260 }}>
                {isCarb
                  ? 'Cada carboidrato leva a mesma quantidade de carboidrato pela TACO; a gramagem de cada um aparece ao lado do nome'
                  : 'Aplicada a todos os preparos selecionados'}
              </div>
            </div>

            {alimentosGrupo.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--gray-400)' }}>
                Nenhum {grupoNome.toLowerCase()} cadastrado.
              </p>
            ) : (
              <>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                  <span style={{ fontSize: '0.8rem', color: 'var(--gray-500)' }}>
                    {estado.preparos.size} de {totalPreparos} preparo(s) selecionado(s)
                  </span>
                  {totalPreparos > 1 && (
                    <button
                      type="button" onClick={toggleTodosGrupo}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--primary)', fontSize: '0.8rem', textDecoration: 'underline', padding: 0 }}
                    >
                      {alimentosGrupo.flatMap((a) => a.preparos.map((p) => p.id)).every((id) => estado.preparos.has(id))
                        ? 'Desmarcar todos' : 'Selecionar todos'}
                    </button>
                  )}
                </div>

                {alimentosGrupo.map((alimento) => {
                  if (!alimento.preparos || alimento.preparos.length === 0) return null;
                  const todosMarcados = alimento.preparos.every((p) => estado.preparos.has(p.id));
                  const algumMarcado  = alimento.preparos.some((p) => estado.preparos.has(p.id));

                  return (
                    <div key={alimento.id} style={{
                      border: `1px solid ${algumMarcado ? 'var(--primary)' : 'var(--gray-200)'}`,
                      borderRadius: 8, padding: '10px 14px', marginBottom: 8,
                      background: algumMarcado ? 'var(--primary-bg)' : '#fff',
                      transition: 'all 0.15s',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <span style={{ fontWeight: 600, fontSize: '0.9rem', color: algumMarcado ? 'var(--primary-dark)' : 'var(--gray-700)' }}>
                          {alimento.nome}
                          {isCarb && parseFloat(estado.gramagem) > 0 && (
                            <span title={alimento.carboidratosPor100g != null ? `${alimento.carboidratosPor100g} g de carboidrato em 100 g (TACO)` : 'Sem valor da TACO: usa a referência'} style={{ marginLeft: 8, fontSize: '0.78rem', fontWeight: 700, color: '#92400e', background: '#fefce8', border: '1px solid #fde68a', borderRadius: 8, padding: '1px 8px' }}>
                              {gramagemDoCarboidrato(estado.gramagem, alimento.carboidratosPor100g)} g por prato
                            </span>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleTodosAlimento(alimento)}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--primary)', fontSize: '0.75rem', textDecoration: 'underline', padding: 0 }}
                        >
                          {todosMarcados ? 'Desmarcar' : 'Selecionar todos'}
                        </button>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {alimento.preparos.map((preparo) => {
                          const sel = estado.preparos.has(preparo.id);
                          return (
                            <label key={preparo.id} style={{
                              display: 'flex', alignItems: 'center', gap: 5,
                              padding: '4px 12px', borderRadius: 16, cursor: 'pointer',
                              border: `1.5px solid ${sel ? 'var(--primary)' : 'var(--gray-300)'}`,
                              background: sel ? 'var(--primary)' : '#fff',
                              color: sel ? '#fff' : 'var(--gray-600)',
                              fontSize: '0.85rem', fontWeight: sel ? 600 : 400,
                              userSelect: 'none', transition: 'all 0.12s',
                            }}>
                              <input type="checkbox" checked={sel} onChange={() => togglePreparo(field, preparo.id)} style={{ display: 'none' }} />
                              {preparo.nome}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </>
        )}
      </div>
    );
  };

  /* ── Render de seção de observações legumes ── */
  const renderObsLegumes = () => {
    if (!refAtiva.legume.ativo) return null;
    const grpLegumes    = grupos.find((g) => g.nome === 'Legume');
    const legVarAlim    = grpLegumes
      ? alimentos.find((a) => a.grupoId === grpLegumes.id && a.nome === 'Mix variado de vegetais')
      : null;
    const legVarPreparos = legVarAlim?.preparos ?? [];
    const temLegVariado  = legVarPreparos.some((p) => refAtiva.legume.preparos.has(p.id));
    if (!temLegVariado) return null;

    return (
      <div className="card" style={{ marginBottom: 20, border: '2px solid #f59e0b', background: '#fffbeb' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <span style={{ fontSize: '1.2rem' }}>⚠️</span>
          <span className="card-title" style={{ margin: 0, border: 'none', padding: 0, color: '#92400e' }}>
            Observações importantes
          </span>
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label" style={{ color: '#92400e' }}>
            Informe o mix de legumes e/ou quais legumes <strong>NÃO podem ir</strong> nos pratos deste cliente
          </label>
          <textarea
            className="form-control"
            value={refAtiva.obsLegumes}
            onChange={(e) => setRefAtiva((prev) => ({ ...prev, obsLegumes: e.target.value }))}
            placeholder="Ex: Mix de legumes (brócolis, cenoura, vagem). Sem chuchu, sem pimentão..."
            rows={3}
            style={{ borderColor: '#f59e0b', background: '#fff' }}
          />
          <small style={{ color: '#92400e', fontSize: '0.78rem' }}>
            Esta informação ficará destacada na ordem de produção para orientar a cozinha.
          </small>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="page-header">
        <h1>
          {pageTitle}
          {isRepeat && <small>cópia de pedido anterior</small>}
        </h1>
        <Link to={isEdit ? `/pedidos/${editId}` : '/pedidos'} className="btn btn-ghost">← Voltar</Link>
      </div>
      <div className="page-content">
        {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}
        {editAvisoStale && (
          <div style={{ background: '#fef3c7', border: '1px solid #f59e0b', borderRadius: 8, padding: '12px 16px', marginBottom: 16, fontSize: '0.88rem', color: '#92400e' }}>
            <b>⚠ Atenção — edição vai descartar dados:</b> ao salvar este pedido
            {editAvisoStale.status === 'EM_PRODUCAO' && <> em <b>EM PRODUÇÃO</b></>}
            , o sistema vai apagar
            {editAvisoStale.temAprovacao && <> a <b>aprovação atual</b>,</>}
            {editAvisoStale.temOrdem      && <> a <b>ordem de produção</b>,</>}
            {' '}e todas as versões de cardápio geradas. O pedido voltará para
            <b> PENDENTE</b> e precisará passar por geração + aprovação + ordem novamente.
          </div>
        )}
        {isRepeat && (
          <div className="alert alert-info" style={{ marginBottom: 16 }}>
            Os dados do pedido anterior foram pré-preenchidos. Ajuste o que precisar antes de salvar.
          </div>
        )}
        {isDeSolicitacao && solicitacaoInfo && (
          <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '12px 16px', marginBottom: 16, fontSize: '0.88rem', color: '#92400e' }}>
            <b>Solicitação do Portal:</b> {solicitacaoInfo.nome}
            {solicitacaoInfo.email && <> · {solicitacaoInfo.email}</>}
            {solicitacaoInfo.telefone && <> · {solicitacaoInfo.telefone}</>}
            <br />
            {clienteId && !solicitacaoInfo?._clienteCriado && (
              <span style={{ fontSize: '0.8rem', color: '#166534' }}>Cliente encontrado e selecionado automaticamente. Ajuste os preparos antes de salvar.</span>
            )}
            {clienteId && solicitacaoInfo?._clienteCriado && (
              <span style={{ fontSize: '0.8rem', color: '#1d4ed8' }}>Cliente <b>{solicitacaoInfo.nome}</b> cadastrado automaticamente. Confira os dados na aba de Clientes se necessário.</span>
            )}
            {!clienteId && (
              <span style={{ fontSize: '0.8rem', color: '#991b1b' }}>Não foi possível criar o cliente automaticamente. Selecione manualmente abaixo.</span>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit}>

          {/* ── Cliente e Configurações ── */}
          <div className="card" style={{ marginBottom: 20 }}>
            <div className="card-title">Cliente e Configurações</div>
            <div className="form-grid">
              <div className="form-group">
                <label className="form-label required">Cliente</label>
                {isEdit ? (
                  <select className="form-control" value={clienteId} disabled>
                    {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                  </select>
                ) : (
                  <select className="form-control" value={clienteId} onChange={(e) => setClienteId(e.target.value)} required>
                    <option value="">Selecione um cliente...</option>
                    {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                  </select>
                )}
              </div>
              <div className="form-group">
                <label className="form-label required">Máx. pratos por preparo</label>
                <input type="number" className="form-control" value={maxRepeticoes} onChange={(e) => setMaxRepeticoes(e.target.value)} min="1" max="50" required />
                <small style={{ color: 'var(--gray-400)', fontSize: '0.8rem' }}>Teto absoluto por sublote</small>
              </div>
              <div className="form-group">
                <label className="form-label required">Mín. pratos por lote</label>
                <input type="number" className="form-control" value={minRepeticoesLote} onChange={(e) => setMinRepeticoesLote(e.target.value)} min="1" max="50" required />
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">Observações</label>
              <textarea className="form-control" value={observacoes} onChange={(e) => setObservacoes(e.target.value)} placeholder="Instruções especiais..." rows={2} />
            </div>
            <div className="form-group">
              <label className="form-label">Nutricionista Responsável</label>
              <input
                type="text"
                className="form-control"
                value={nutricionista}
                onChange={(e) => setNutricionista(e.target.value)}
                placeholder="Nome do nutricionista (opcional)"
              />
            </div>
          </div>

          {/* ── Abas Almoço / Jantar ── */}
          <div style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 0 }}>
              {/* Aba Almoço — sempre visível */}
              <button
                key="ALMOCO"
                type="button"
                onClick={() => setAbaAtiva('ALMOCO')}
                style={{
                  padding: '14px 28px',
                  background: abaAtiva === 'ALMOCO' ? 'var(--primary)' : '#fff',
                  color: abaAtiva === 'ALMOCO' ? '#fff' : 'var(--gray-600)',
                  border: `2px solid ${abaAtiva === 'ALMOCO' ? 'var(--primary)' : 'var(--gray-200)'}`,
                  borderRadius: incluirJantar ? '10px 0 0 10px' : '10px',
                  fontSize: '1rem', fontWeight: 700, cursor: 'pointer',
                  transition: 'all 0.15s',
                  flex: incluirJantar ? 1 : undefined,
                }}
              >
                🍽️ Almoço
                <span style={{ display: 'block', fontSize: '0.75rem', fontWeight: 400, marginTop: 2, opacity: 0.8 }}>
                  {almoco.proteinas.reduce((s, p) => s + (parseInt(p.quantidadePratos) || 0), 0)} pratos
                </span>
              </button>

              {/* Aba Jantar — só aparece quando habilitado */}
              {incluirJantar && (
                <button
                  key="JANTAR"
                  type="button"
                  onClick={() => setAbaAtiva('JANTAR')}
                  style={{
                    flex: 1,
                    padding: '14px 28px',
                    background: abaAtiva === 'JANTAR' ? '#6366f1' : '#fff',
                    color: abaAtiva === 'JANTAR' ? '#fff' : 'var(--gray-600)',
                    border: `2px solid ${abaAtiva === 'JANTAR' ? '#6366f1' : 'var(--gray-200)'}`,
                    borderRadius: '0 10px 10px 0',
                    fontSize: '1rem', fontWeight: 700, cursor: 'pointer',
                    transition: 'all 0.15s',
                  }}
                >
                  🌙 Jantar
                  <span style={{ display: 'block', fontSize: '0.75rem', fontWeight: 400, marginTop: 2, opacity: 0.8 }}>
                    {jantar.proteinas.reduce((s, p) => s + (parseInt(p.quantidadePratos) || 0), 0)} pratos
                  </span>
                </button>
              )}
            </div>

            {/* Checkbox incluir jantar + botão repetir */}
            {!isEdit && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 12 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', userSelect: 'none', fontSize: '0.9rem' }}>
                  <input
                    type="checkbox"
                    checked={incluirJantar}
                    onChange={(e) => {
                      setIncluirJantar(e.target.checked);
                      if (e.target.checked) {
                        setAbaAtiva('JANTAR');
                      } else {
                        setAbaAtiva('ALMOCO');
                        setJantar(emptyRefeicao());
                      }
                    }}
                    style={{ width: 16, height: 16, cursor: 'pointer' }}
                  />
                  <span style={{ fontWeight: 600, color: 'var(--gray-700)' }}>Incluir Jantar neste pedido</span>
                </label>

                {incluirJantar && abaAtiva === 'JANTAR' && (
                  <button
                    type="button"
                    onClick={repetirDoAlmoco}
                    className="btn btn-outline"
                    style={{ fontSize: '0.8rem', padding: '6px 14px' }}
                  >
                    Repetir mesmas quantidades do Almoço
                  </button>
                )}
              </div>
            )}
          </div>

          {/* ── Proteínas (da aba ativa) ── */}
          <div className="card" style={{ marginBottom: 20 }}>
            <div className="card-title">
              Distribuição de Proteínas
              {abaAtiva === 'JANTAR' && <span style={{ marginLeft: 8, fontSize: '0.75rem', fontWeight: 400, color: '#6366f1' }}>(Jantar)</span>}
            </div>
            <p style={{ fontSize: '0.875rem', color: 'var(--gray-500)', marginBottom: 16 }}>
              Defina cada proteína, gramagem e quantidade de pratos. A soma será o total do pedido.
            </p>

            {refAtiva.proteinas.map((item, idx) => {
              const alimentoSel  = alimentos.find((a) => a.id === item.alimentoBaseId);
              const preparosDisp = alimentoSel?.preparos?.filter((p) => p.ativo !== false) ?? [];
              const todosIds     = preparosDisp.map((p) => p.id);
              const qtdSel       = item.preparosIds.size;
              const todosMarcados = todosIds.length > 0 && todosIds.every((id) => item.preparosIds.has(id));

              return (
                <div key={idx} style={{ marginBottom: 10, padding: 12, border: '1px solid var(--gray-200)', borderRadius: 8 }}>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end' }}>
                    <div className="form-group" style={{ flex: 2, marginBottom: 0 }}>
                      <label className="form-label required">Proteína base</label>
                      <select className="form-control" value={item.alimentoBaseId} onChange={(e) => updateProteina(idx, 'alimentoBaseId', e.target.value)}>
                        <option value="">Selecione...</option>
                        {porGrupo('Proteína').map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
                      </select>
                    </div>
                    <div className="form-group" style={{ width: 110, marginBottom: 0 }}>
                      <label className="form-label required">Gramagem</label>
                      <div style={gramStyle}>
                        <input type="number" className="form-control" value={item.gramagem} onChange={(e) => updateProteina(idx, 'gramagem', e.target.value)} placeholder="g" min="1" />
                        {gSuffix}
                      </div>
                    </div>
                    <div className="form-group" style={{ width: 110, marginBottom: 0 }}>
                      <label className="form-label required">Qtd pratos</label>
                      <input type="number" className="form-control" value={item.quantidadePratos} onChange={(e) => updateProteina(idx, 'quantidadePratos', e.target.value)} placeholder="pratos" min="1" />
                    </div>
                    {refAtiva.proteinas.length > 1 && (
                      <button type="button" className="btn btn-secondary" style={{ marginBottom: 0, padding: '8px 12px' }} onClick={() => removeProteina(idx)}>✕</button>
                    )}
                  </div>

                  {preparosDisp.length > 0 && (
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--gray-100)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                        <span style={{ fontSize: '0.8rem', color: 'var(--gray-500)' }}>
                          Preparos: {qtdSel === 0 ? <em style={{ color: 'var(--gray-400)' }}>todos ativos serão usados</em> : `${qtdSel} selecionado(s)`}
                        </span>
                        {preparosDisp.length > 1 && (
                          <button
                            type="button"
                            onClick={() => toggleTodosProteinaPreparo(idx, todosIds)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--primary)', fontSize: '0.75rem', textDecoration: 'underline', padding: 0 }}
                          >
                            {todosMarcados ? 'Desmarcar todos' : 'Selecionar todos'}
                          </button>
                        )}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {preparosDisp.map((preparo) => {
                          const sel = item.preparosIds.has(preparo.id);
                          return (
                            <label key={preparo.id} style={{
                              display: 'flex', alignItems: 'center', gap: 5,
                              padding: '4px 12px', borderRadius: 16, cursor: 'pointer',
                              border: `1.5px solid ${sel ? '#c2410c' : 'var(--gray-300)'}`,
                              background: sel ? '#fff7ed' : '#fff',
                              color: sel ? '#c2410c' : 'var(--gray-600)',
                              fontSize: '0.85rem', fontWeight: sel ? 600 : 400,
                              userSelect: 'none', transition: 'all 0.12s',
                            }}>
                              <input type="checkbox" checked={sel} onChange={() => toggleProteinaPreparo(idx, preparo.id)} style={{ display: 'none' }} />
                              {preparo.nome}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 8 }}>
              <button type="button" className="btn btn-outline" onClick={addProteina}>+ Adicionar proteína</button>
              <span style={{ fontWeight: 600, color: totalPratos > 0 ? 'var(--primary-dark)' : 'var(--gray-400)', fontSize: '0.9rem' }}>
                Total: {totalPratos} pratos
              </span>
            </div>
          </div>

          {/* ── Grupos opcionais (da aba ativa) ── */}
          {renderGrupoOpcional({ titulo: 'Carboidrato', grupoNome: 'Carboidrato', field: 'carboidrato' })}
          {renderGrupoOpcional({ titulo: 'Leguminosa',  grupoNome: 'Leguminosa',  field: 'leguminosa' })}
          {renderGrupoOpcional({ titulo: 'Legumes', grupoNome: 'Legumes', grupoDbNome: 'Legume', field: 'legume' })}

          {/* ── Obs Legumes ── */}
          {renderObsLegumes()}

          <div className="form-actions">
            <button type="submit" className="btn btn-primary btn-lg" disabled={saving}>
              {saving
                ? 'Salvando...'
                : isEdit
                  ? 'Salvar Alterações'
                  : incluirJantar
                    ? 'Criar Pedidos (Almoço + Jantar)'
                    : 'Criar Pedido'}
            </button>
            <Link to={isEdit ? `/pedidos/${editId}` : '/pedidos'} className="btn btn-secondary">Cancelar</Link>
          </div>
        </form>
      </div>
    </>
  );
}
