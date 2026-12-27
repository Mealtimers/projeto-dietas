import { useEffect, useMemo, useState } from 'react';
import { gruposApi, alimentosApi, mealcontrolApi } from '../../services/api';
import { LinkModal } from '../../components/MealcontrolLink';
import { Aviso, Busca, Confirmar, Esqueleto, Icone, semAcento } from '../../components/ui';
import '../../styles/novo.css';

const GRUPO_CARBOIDRATO = 'Carboidrato';
const ORDEM = ['Proteína', 'Carboidrato', 'Leguminosa', 'Legumes', 'Molho'];
const lugar = (g) => (ORDEM.indexOf(g.nome) + 1) || 99;
const norm = (s) => semAcento(s).replace(/[^a-z0-9]+/g, ' ').trim();
const numero = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const FILTROS = [['todos', 'Ativos'], ['semficha', 'Sem ficha'], ['off', 'Desativados']];

export default function BaseAlimentarPage() {
  const [grupos, setGrupos] = useState([]);
  const [alimentos, setAlimentos] = useState(null);
  const [erro, setErro] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState('todos');
  const [grupo, setGrupo] = useState('');
  const [criando, setCriando] = useState(false);
  const [form, setForm] = useState({ nome: '', grupoId: '', carbo: '' });
  const [editando, setEditando] = useState(null);      // { id, nome, carbo } alimento | { preparo, nome }
  const [novoPreparo, setNovoPreparo] = useState({});
  const [ocupado, setOcupado] = useState(null);
  const [pergunta, setPergunta] = useState(null);
  const [ligando, setLigando] = useState(null);

  const carregar = () => Promise.all([gruposApi.listar(), alimentosApi.listarTodos()]).then(([g, a]) => { setGrupos([...g.data].sort((x, y) => lugar(x) - lugar(y))); setAlimentos(a.data); });
  useEffect(() => { carregar().catch(() => setErro('Não consegui carregar a base. Atualize a página.')); }, []);

  const carbo = (grupoId) => grupos.find((g) => g.id === grupoId)?.nome === GRUPO_CARBOIDRATO;
  const fazer = async (chave, fn, texto) => {
    setOcupado(chave); setErro(null);
    try { await fn(); await carregar(); if (texto) setAviso({ texto }); return true; }
    catch (e) {
      setErro(e.response?.data?.codigo === 'IN_USE' ? 'Já entrou em pedido, então não dá para excluir sem apagar o histórico. Use Desativar.' : e.response?.data?.error || 'Não deu certo. Tente de novo.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return false;
    } finally { setOcupado(null); }
  };

  const criar = async (e) => {
    e.preventDefault();
    const dados = { nome: form.nome.trim(), grupoId: form.grupoId };
    if (carbo(form.grupoId) && form.carbo) dados.carboidratosPor100g = numero(form.carbo);
    if (await fazer('criar', () => alimentosApi.criar(dados), `${dados.nome} criado. Agora adicione o preparo.`)) {
      setForm({ nome: '', grupoId: '', carbo: '' }); setCriando(false); setFiltro('todos'); setGrupo(''); setBusca(dados.nome);
    }
  };
  const salvarAlimento = async (a) => {
    const dados = { nome: editando.nome.trim() };
    if (carbo(a.grupoId)) dados.carboidratosPor100g = numero(editando.carbo);
    if (await fazer(a.id, () => alimentosApi.atualizar(a.id, dados), 'Alimento salvo.')) setEditando(null);
  };
  const salvarPreparo = async (p) => { if (await fazer(p.id, () => alimentosApi.atualizarPreparo(p.id, { nome: editando.nome.trim() }), 'Preparo salvo.')) setEditando(null); };
  const ligar = (item, preparo) => {
    const mudar = (ativo) => (preparo ? alimentosApi.atualizarPreparo(item.id, { ativo }) : alimentosApi.atualizar(item.id, { ativo }));
    fazer(item.id, () => mudar(!item.ativo)).then((ok) => ok && setAviso({
      texto: item.ativo ? `${item.nome} não aparece mais nos cardápios novos.` : `${item.nome} voltou para os cardápios.`,
      desfazer: () => fazer(item.id, () => mudar(item.ativo), 'Desfeito.'),
    }));
  };
  const excluir = (item, preparo) => setPergunta({
    titulo: `Excluir ${item.nome}?`, texto: preparo ? 'Não tem como desfazer.' : 'Os preparos dele também são excluídos. Não tem como desfazer.', botao: 'Excluir', perigo: true,
    aoConfirmar: () => fazer(item.id, () => (preparo ? alimentosApi.deletarPreparo(item.id) : alimentosApi.deletar(item.id)), `${item.nome} excluído.`),
  });
  const adicionarPreparo = async (e, a) => {
    e.preventDefault();
    const nome = (novoPreparo[a.id] || '').trim();
    if (nome && await fazer(a.id, () => alimentosApi.adicionarPreparo(a.id, { nome }), `${nome} adicionado.`)) setNovoPreparo((x) => ({ ...x, [a.id]: '' }));
  };

  // Liga à ficha do MealControl todo preparo cujo nome é igual ao de uma receita. Nome repetido lá fica para escolher à mão.
  const ligarIguais = async () => {
    setOcupado('fichas'); setErro(null);
    try {
      const receitas = (await mealcontrolApi.atualizar()).data.recipes || [];
      const porNome = new Map();
      for (const r of receitas) { const k = norm(r.name); if (k) porNome.set(k, porNome.has(k) ? null : r); }
      let feitos = 0, falhas = 0;
      const sem = alimentos.flatMap((a) => a.preparos.filter((p) => !p.mealcontrolRecipeId));
      for (const p of sem) {
        const r = porNome.get(norm(p.nome));
        if (!r) continue;
        try { await alimentosApi.vincularMealcontrol(p.id, { recipeId: r.id, recipeName: r.name, isRepresentative: false }); feitos++; } catch { falhas++; }
      }
      await carregar();
      setAviso({ texto: `${feitos} ${feitos === 1 ? 'preparo ligado' : 'preparos ligados'} à ficha. ${sem.length - feitos} seguem sem ficha${falhas ? `, ${falhas} por erro` : ''}.` });
    } catch (e) { setErro(e.response?.data?.error || 'O MealControl não respondeu. Tente de novo em alguns minutos.'); }
    finally { setOcupado(null); }
  };

  const semFicha = (p) => p.ativo && !p.mealcontrolRecipeId;
  const totais = useMemo(() => {
    const ps = (alimentos || []).flatMap((a) => a.preparos.map((p) => ({ ...p, pai: a.ativo })));
    return { semficha: ps.filter((p) => p.pai && semFicha(p)).length, off: (alimentos || []).filter((a) => !a.ativo).length + ps.filter((p) => !p.ativo).length };
  }, [alimentos]);

  const q = semAcento(busca).trim();
  const filtrando = Boolean(q) || filtro !== 'todos';
  const lista = useMemo(() => grupos.filter((g) => !grupo || g.id === grupo).map((g) => ({
    ...g,
    alimentos: (alimentos || []).filter((a) => a.grupoId === g.id).map((a) => {
      const nomeBate = !q || semAcento(a.nome).includes(q);
      const preparos = a.preparos.filter((p) => (nomeBate || semAcento(p.nome).includes(q))
        && (filtro === 'todos' ? q || (a.ativo && p.ativo) : filtro === 'semficha' ? a.ativo && semFicha(p) : !p.ativo || !a.ativo));
      const entra = preparos.length > 0 || (nomeBate && (filtro === 'todos' ? q || a.ativo : filtro === 'off' && !a.ativo));
      return entra ? { ...a, visiveis: preparos } : null;
    }).filter(Boolean),
  })).filter((g) => g.alimentos.length), [grupos, alimentos, q, filtro, grupo]);

  return (
    <div className="nv">
      <div className="page-content">
        <div className="nv-h">
          <h1>Base Alimentar</h1>
          <div className="nv-acoes">
            {totais.semficha > 0 && <button className="nv-btn" onClick={ligarIguais} disabled={ocupado === 'fichas'}>{ocupado === 'fichas' ? 'Procurando fichas…' : 'Ligar fichas de nome igual'}</button>}
            <button className={`nv-btn ${criando ? '' : 'pri'}`} aria-expanded={criando} onClick={() => setCriando((x) => !x)}>{criando ? 'Fechar' : 'Novo alimento'}</button>
          </div>
        </div>
        {erro && <div className="nv-msg err" role="alert">{erro}</div>}

        {criando && (
          <form className="nv-card nv-entra" onSubmit={criar} style={{ display: 'grid', gap: 14 }}>
            <div className="nv-novo">
              <div className="nv-field"><label htmlFor="ba-nome">Nome</label><input id="ba-nome" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="Ex.: Arroz branco" autoFocus required /></div>
              <div className="nv-field"><label htmlFor="ba-grupo">Grupo</label>
                <select id="ba-grupo" value={form.grupoId} onChange={(e) => setForm({ ...form, grupoId: e.target.value })} required><option value="">Escolha</option>{grupos.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}</select></div>
              {carbo(form.grupoId) && <div className="nv-field"><label htmlFor="ba-carbo">Carboidrato em 100 g</label><input id="ba-carbo" inputMode="decimal" value={form.carbo} onChange={(e) => setForm({ ...form, carbo: e.target.value })} placeholder="Ex.: 28" /></div>}
            </div>
            <div className="nv-acoes"><button className="nv-btn pri" disabled={ocupado === 'criar'}>Criar alimento</button></div>
          </form>
        )}

        <div className="nv-acoes" style={{ justifyContent: 'flex-start' }}>
          <Busca valor={busca} aoMudar={setBusca} dica="Alimento ou preparo" rotulo="Procurar na base" />
          <select aria-label="Grupo" style={{ width: 'auto' }} value={grupo} onChange={(e) => setGrupo(e.target.value)}><option value="">Todos os grupos</option>{grupos.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}</select>
          <div className="nv-seg">{FILTROS.map(([v, n]) => <button key={v} aria-pressed={filtro === v} onClick={() => setFiltro(v)}>{n}{totais[v] ? ` ${totais[v]}` : ''}</button>)}</div>
        </div>

        {!alimentos && !erro && <div className="nv-card"><Esqueleto linhas={6} /></div>}
        {alimentos && !lista.length && <div className="nv-card nv-vazio"><b>Nada encontrado</b><button className="nv-btn" onClick={() => { setBusca(''); setFiltro('todos'); setGrupo(''); }}>Ver tudo</button></div>}

        {lista.map((g) => (
          <section className="nv-card ba-grupo" key={g.id}>
            <h2 style={{ padding: '15px 18px' }}>{g.nome} <span className="nv-hint">{g.alimentos.length}</span></h2>
            {g.alimentos.map((a) => (
              <details className={`ba-al${a.ativo ? '' : ' off'}`} key={`${a.id}${filtrando}`} open={filtrando && lista.reduce((s, x) => s + x.alimentos.length, 0) <= 12}>
                <summary>
                  <Icone nome="seta" tam={17} /><b>{a.nome}</b>{!a.ativo && <span className="nv-pill mute">Desativado</span>}
                  <small>{a.visiveis.length} {a.visiveis.length === 1 ? 'preparo' : 'preparos'}{carbo(a.grupoId) && (a.carboidratosPor100g != null ? `, ${String(a.carboidratosPor100g).replace('.', ',')} g de carbo` : ', falta o carbo')}</small>
                </summary>
                <div className="ba-corpo">
                  {a.visiveis.map((p) => (
                    <div className={`ba-prep${p.ativo ? '' : ' off'}`} key={p.id}>
                      {editando?.preparo === p.id ? (
                        <form className="ba-novo" style={{ margin: 0 }} onSubmit={(e) => { e.preventDefault(); salvarPreparo(p); }}>
                          <input aria-label="Nome do preparo" value={editando.nome} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} autoFocus required />
                          <button className="nv-btn sm pri">Salvar</button><button type="button" className="nv-btn sm" onClick={() => setEditando(null)}>Voltar</button>
                        </form>
                      ) : <>
                        <div>
                          {p.nome} {!p.ativo && <span className="nv-pill mute">Desativado</span>} {semFicha(p) && <span className="nv-pill warn">Sem ficha</span>}
                          {p.mealcontrolRecipeId && norm(p.mealcontrolRecipeName) !== norm(p.nome) && <small>Ficha {p.mealcontrolIsRepresentative ? 'parecida' : 'ligada'}: {p.mealcontrolRecipeName}</small>}
                        </div>
                        <div className="nv-acoes">
                          <button className={`nv-btn sm${semFicha(p) ? ' pri' : ''}`} onClick={() => setLigando(p)}>{p.mealcontrolRecipeId ? 'Ficha' : 'Ligar ficha'}</button>
                          <button className="nv-btn sm" onClick={() => setEditando({ preparo: p.id, nome: p.nome })}>Editar</button>
                          <button className="nv-btn sm" disabled={ocupado === p.id} onClick={() => ligar(p, true)}>{p.ativo ? 'Desativar' : 'Ativar'}</button>
                          {!p.ativo && <button className="nv-btn sm perigo" onClick={() => excluir(p, true)}>Excluir</button>}
                        </div>
                      </>}
                    </div>
                  ))}
                  <form className="ba-novo" onSubmit={(e) => adicionarPreparo(e, a)}>
                    <input aria-label={`Novo preparo de ${a.nome}`} placeholder="Novo preparo" value={novoPreparo[a.id] || ''} onChange={(e) => setNovoPreparo((x) => ({ ...x, [a.id]: e.target.value }))} />
                    <button className="nv-btn" disabled={!(novoPreparo[a.id] || '').trim() || ocupado === a.id}>Adicionar</button>
                  </form>
                  {editando?.id === a.id ? (
                    <form className="nv-acoes nv-entra" style={{ justifyContent: 'flex-start', alignItems: 'flex-end', marginTop: 14 }} onSubmit={(e) => { e.preventDefault(); salvarAlimento(a); }}>
                      <div className="nv-field"><label htmlFor="ea-nome">Nome do alimento</label><input id="ea-nome" value={editando.nome} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} autoFocus required /></div>
                      {carbo(a.grupoId) && <div className="nv-field"><label htmlFor="ea-carbo">Carboidrato em 100 g</label><input id="ea-carbo" inputMode="decimal" value={editando.carbo} onChange={(e) => setEditando({ ...editando, carbo: e.target.value })} /></div>}
                      <button className="nv-btn pri">Salvar</button><button type="button" className="nv-btn" onClick={() => setEditando(null)}>Voltar</button>
                    </form>
                  ) : (
                    <div className="pd-mais" style={{ marginTop: 12 }}>
                      <button className="nv-link" onClick={() => setEditando({ id: a.id, nome: a.nome, carbo: a.carboidratosPor100g ?? '' })}>Editar {a.nome}</button>
                      <button className="nv-link" onClick={() => ligar(a, false)}>{a.ativo ? 'Desativar' : 'Ativar'} alimento</button>
                      {!a.ativo && <button className="nv-link" onClick={() => excluir(a, false)}>Excluir alimento</button>}
                    </div>
                  )}
                </div>
              </details>
            ))}
          </section>
        ))}
      </div>
      {ligando && <LinkModal preparo={ligando} onClose={() => setLigando(null)} onSaved={() => { carregar().catch(() => {}); setAviso({ texto: 'Ficha salva.' }); }} />}
      {pergunta && <Confirmar {...pergunta} aoFechar={() => setPergunta(null)} />}
      <Aviso aviso={aviso} aoFechar={() => setAviso(null)} />
    </div>
  );
}
