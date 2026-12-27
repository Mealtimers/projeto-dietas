import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ordensApi } from '../services/api';
import { Esqueleto, Icone, REFEICAO } from '../components/ui';
import { usePerfil } from '../perfil';
import '../styles/novo.css';

const GRUPO_ORDER  = ['Proteína', 'Carboidrato', 'Leguminosa', 'Legumes', 'Molho'];

function fmt(g) { return g >= 1000 ? `${(g / 1000).toFixed(2).replace('.', ',')} kg` : `${g.toFixed(0)} g`; }
function fmtDataHora() {
  return new Date().toLocaleString('pt-BR', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' });
}

export default function ProducaoDetalhePage() {
  const { id } = useParams();
  const { admin } = usePerfil();
  const [ordem, setOrdem]       = useState(null);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState(null);
  const [abaDetalhe, setAbaDetalhe]     = useState('insumos');
  const [docImpressao, setDocImpressao] = useState('descritivo');

  useEffect(() => {
    ordensApi.buscar(id)
      .then(res => setOrdem(res.data))
      .catch(() => setError('Não consegui abrir o somatório. Atualize a página.'))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="nv"><div className="page-content"><div className="nv-card"><Esqueleto /></div></div></div>;
  if (error || !ordem) return <div className="nv"><div className="page-content"><div className="nv-msg err">{error || 'Somatório não encontrado.'}</div></div></div>;

  const itens            = ordem.itensConsolidados?.consolidadoCozinha || [];
  const mapaMontagem     = ordem.itensConsolidados?.mapaMontagem || [];
  const totalPratos      = ordem.itensConsolidados?.totalPratos || 0;
  const totalGeralGramas = itens.reduce((s, i) => s + i.totalGramas, 0);

  const porGrupo = GRUPO_ORDER.reduce((acc, g) => {
    const lista = itens.filter(i => i.grupo === g);
    if (lista.length > 0) acc[g] = lista;
    return acc;
  }, {});
  const gruposExtras = [...new Set(itens.map(i => i.grupo))].filter(g => !GRUPO_ORDER.includes(g));
  gruposExtras.forEach(g => { porGrupo[g] = itens.filter(i => i.grupo === g); });

  const pedido  = ordem.pedido || {};
  const cliente = pedido.cliente?.nome || '—';
  const nutri   = pedido.nutricionista || null;
  const obsLeg  = pedido.obsLegumes || null;
  const dataImp = fmtDataHora();
  const naFabrica = pedido.mealcontrolPlanningId || pedido.mealcontrolPlanningAt;
  const abas = [['insumos', 'Insumos'], ['montagem', 'Montagem'], ['impressao', 'Imprimir']];

  return (
    <div className="nv">
      <div className="page-content">
        <div className="nv-h nao-imprime">
          <div>
            <h1>{cliente}</h1>
            <p>{totalPratos} pratos de {REFEICAO[pedido.tipoRefeicao] || 'refeição'}, {fmt(totalGeralGramas)} no total. {ordem.status === 'CANCELADA' ? 'Pedido cancelado.' : naFabrica ? 'Já aparece no MealControl.' : 'Ainda não foi para o MealControl.'}</p>
          </div>
          <div className="nv-acoes"><Link to={admin ? '/' : '/producao'} className="nv-btn"><Icone nome="voltar" tam={17} />{admin ? 'Pedidos' : 'Produção'}</Link></div>
        </div>

        {obsLeg && <div className="nv-card nao-imprime" style={{ background: 'var(--warn-bg)' }}><span className="nv-cap">Observação do pedido</span><b>{obsLeg}</b></div>}

        {itens.length === 0 ? <div className="nv-card nv-vazio"><b>Este pedido não tem somatório.</b></div> : <>
          <div className="nv-seg nao-imprime" style={{ justifySelf: 'start' }}>{abas.map(([v, n]) => <button key={v} aria-pressed={abaDetalhe === v} onClick={() => setAbaDetalhe(v)}>{n}</button>)}</div>

          {abaDetalhe === 'insumos' && Object.entries(porGrupo).map(([grupo, lista]) => (
            <section className="nv-card nv-entra" key={grupo}>
              <div className="pf-cab"><h2>{grupo}</h2><b>{fmt(lista.reduce((s, i) => s + i.totalGramas, 0))}</b></div>
              <table className="pf-tab"><tbody>
                {lista.map((i, k) => <tr key={k}><td>{i.preparo}</td><td className="n">{i.totalPratos} × {i.gramagem} g</td><td>{fmt(i.totalGramas)}</td></tr>)}
              </tbody></table>
            </section>
          ))}

          {abaDetalhe === 'montagem' && (
            <div className="pf-lotes nv-entra">
              {mapaMontagem.map((lote, li) => (
                <section className="nv-card" key={li}>
                  <div className="pf-cab"><h2>{lote.quantidade} {lote.quantidade === 1 ? 'prato' : 'pratos iguais'}</h2><span className="nv-hint">Lote {li + 1}</span></div>
                  <table className="pf-tab"><tbody>
                    {lote.itens.map((item, ii) => <tr key={ii}><td>{item.nomeManual || item.preparo}{item.obs && item.obs !== 'peso livre' && <div className="nv-hint">{item.obs}</div>}</td><td>{item.obs === 'peso livre' ? 'à vontade' : item.gramagem > 0 ? `${item.gramagem} g` : ''}</td></tr>)}
                  </tbody></table>
                </section>
              ))}
            </div>
          )}

          {abaDetalhe === 'impressao' && (
            <div className="nv-card">
              <div className="nv-acoes nao-imprime" style={{ justifyContent: 'space-between', marginBottom: 20 }}>
                <div className="nv-seg">{[['descritivo', 'Pratos'], ['plano', 'Insumos'], ['ambos', 'Os dois']].map(([v, n]) => <button key={v} aria-pressed={docImpressao === v} onClick={() => setDocImpressao(v)}>{n}</button>)}</div>
                <button className="nv-btn pri" onClick={() => window.print()}><Icone nome="imprimir" tam={18} />Imprimir ou salvar PDF</button>
              </div>
              <div style={{ overflowX: 'auto' }}>
                  <div className="print-area">
                    {/* ── DESCRITIVO INDIVIDUAL ── */}
                    {(docImpressao === 'descritivo' || docImpressao === 'ambos') && (
                      <div className="print-section">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '3px solid #7B1A1A', paddingBottom: 12, marginBottom: 20 }}>
                          <div>
                            <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#7B1A1A' }}>Descritivo individual, cardápio por lote</div>
                            <div style={{ fontSize: '1rem', fontWeight: 700, color: '#1e293b', marginTop: 2 }}>Cliente: {cliente}</div>
                            {nutri && <div style={{ fontSize: '0.85rem', color: '#475569', marginTop: 2 }}>Nutricionista: {nutri}</div>}
                          </div>
                          <div style={{ textAlign: 'right', fontSize: '0.8rem', color: '#64748b' }}>
                            <div>{totalPratos} pratos no total</div>
                            <div style={{ marginTop: 4 }}>Gerado em {dataImp}</div>
                          </div>
                        </div>
                        {obsLeg && (
                          <div style={{ background: '#fffbeb', border: '2px solid #f59e0b', borderRadius: 8, padding: '10px 14px', marginBottom: 16 }}>
                            <div style={{ fontWeight: 800, fontSize: '0.75rem', color: '#92400e', textTransform: 'uppercase', marginBottom: 2 }}>Observações importantes</div>
                            <div style={{ fontSize: '0.9rem', color: '#78350f' }}>{obsLeg}</div>
                          </div>
                        )}
                        {mapaMontagem.map((lote, li) => (
                          <div key={li} style={{ marginBottom: 16, border: '1px solid #e2e8f0', borderRadius: 8, overflow: 'hidden' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px', background: '#7B1A1A', color: '#fff' }}>
                              <span style={{ fontWeight: 700, fontSize: '0.95rem' }}>Lote {li + 1}</span>
                              <span style={{ background: 'rgba(255,255,255,0.2)', borderRadius: 20, padding: '2px 10px', fontSize: '0.8rem' }}>{lote.quantidade} {lote.quantidade === 1 ? 'prato' : 'pratos'}</span>
                            </div>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                              <thead>
                                <tr style={{ background: '#f8fafc' }}>
                                  <th style={{ textAlign: 'left', padding: '6px 12px', border: '1px solid #e2e8f0', fontWeight: 700, width: 100 }}>Grupo</th>
                                  <th style={{ textAlign: 'left', padding: '6px 12px', border: '1px solid #e2e8f0', fontWeight: 700 }}>Preparo</th>
                                  <th style={{ textAlign: 'right', padding: '6px 12px', border: '1px solid #e2e8f0', fontWeight: 700, width: 90 }}>Gramagem</th>
                                </tr>
                              </thead>
                              <tbody>
                                {lote.itens.map((item, ii) => (
                                  <tr key={ii} style={{ background: ii % 2 === 0 ? '#fff' : '#f8fafc' }}>
                                    <td style={{ padding: '6px 12px', border: '1px solid #e2e8f0', fontWeight: 700, fontSize: '0.78rem', textTransform: 'uppercase', color: '#475569' }}>{item.grupoNome}</td>
                                    <td style={{ padding: '6px 12px', border: '1px solid #e2e8f0' }}>
                                      <span style={{ fontWeight: 500 }}>{item.nomeManual || item.preparo}</span>
                                      {item.obs && <div style={{ fontSize: '0.75rem', color: '#92400e', marginTop: 2, fontStyle: 'italic' }}>Obs: {item.obs}</div>}
                                    </td>
                                    <td style={{ padding: '6px 12px', border: '1px solid #e2e8f0', textAlign: 'right', fontWeight: 700 }}>{item.gramagem > 0 ? `${item.gramagem} g` : '—'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ))}
                        <div style={{ marginTop: 32, paddingTop: 16, borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: '#94a3b8' }}>
                          <span>Meal Time Ultracongelados</span>
                          {nutri && <span>Nutricionista: {nutri}</span>}
                          <span>{dataImp}</span>
                        </div>
                      </div>
                    )}

                    {/* ── PLANO DE PRODUÇÃO ── */}
                    {(docImpressao === 'plano' || docImpressao === 'ambos') && (
                      <div className="print-section">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '3px solid #7B1A1A', paddingBottom: 12, marginBottom: 20 }}>
                          <div>
                            <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#7B1A1A' }}>Plano de produção, insumos consolidados</div>
                            <div style={{ fontSize: '1rem', fontWeight: 700, color: '#1e293b', marginTop: 2 }}>Cliente: {cliente}</div>
                            {nutri && <div style={{ fontSize: '0.85rem', color: '#475569', marginTop: 2 }}>Nutricionista: {nutri}</div>}
                          </div>
                          <div style={{ textAlign: 'right', fontSize: '0.8rem', color: '#64748b' }}>
                            <div>{totalPratos} pratos no total</div>
                            <div style={{ marginTop: 4 }}>Gerado em {dataImp}</div>
                          </div>
                        </div>
                        {obsLeg && (
                          <div style={{ background: '#fffbeb', border: '2px solid #f59e0b', borderRadius: 8, padding: '10px 14px', marginBottom: 16 }}>
                            <div style={{ fontWeight: 800, fontSize: '0.75rem', color: '#92400e', textTransform: 'uppercase', marginBottom: 2 }}>Observações importantes</div>
                            <div style={{ fontSize: '0.9rem', color: '#78350f' }}>{obsLeg}</div>
                          </div>
                        )}
                        {Object.entries(porGrupo).map(([grupo, lista]) => {
                          const subtotal = lista.reduce((s, i) => s + i.totalGramas, 0);
                          return (
                            <div key={grupo} style={{ marginBottom: 20 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 12px', borderRadius: 6, background: '#f1f5f9', borderLeft: '4px solid #7B1A1A', marginBottom: 6 }}>
                                <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#1e293b' }}>{grupo}</span>
                                <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#7B1A1A' }}>Subtotal: {fmt(subtotal)}</span>
                              </div>
                              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                                <thead>
                                  <tr style={{ background: '#f8fafc' }}>
                                    <th style={{ textAlign: 'left', padding: '6px 10px', border: '1px solid #e2e8f0', fontWeight: 700 }}>Alimento</th>
                                    <th style={{ textAlign: 'left', padding: '6px 10px', border: '1px solid #e2e8f0', fontWeight: 700 }}>Modo de Preparo</th>
                                    <th style={{ textAlign: 'right', padding: '6px 10px', border: '1px solid #e2e8f0', fontWeight: 700 }}>g / prato</th>
                                    <th style={{ textAlign: 'right', padding: '6px 10px', border: '1px solid #e2e8f0', fontWeight: 700 }}>Pratos</th>
                                    <th style={{ textAlign: 'right', padding: '6px 10px', border: '1px solid #e2e8f0', fontWeight: 700, color: '#7B1A1A' }}>Total</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {lista.map((item, idx) => (
                                    <tr key={idx} style={{ background: idx % 2 === 0 ? '#fff' : '#f8fafc' }}>
                                      <td style={{ padding: '6px 10px', border: '1px solid #e2e8f0', fontWeight: 600 }}>{item.alimento}</td>
                                      <td style={{ padding: '6px 10px', border: '1px solid #e2e8f0', color: '#475569' }}>{item.preparo}</td>
                                      <td style={{ padding: '6px 10px', border: '1px solid #e2e8f0', textAlign: 'right', color: '#475569' }}>{item.gramagem} g</td>
                                      <td style={{ padding: '6px 10px', border: '1px solid #e2e8f0', textAlign: 'right', color: '#475569' }}>{item.totalPratos}×</td>
                                      <td style={{ padding: '6px 10px', border: '1px solid #e2e8f0', textAlign: 'right', fontWeight: 700, color: '#7B1A1A' }}>{fmt(item.totalGramas)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          );
                        })}
                        <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '10px 14px', background: '#f1f5f9', borderRadius: 6, border: '1px solid #e2e8f0' }}>
                          <span style={{ fontWeight: 800, fontSize: '1rem', color: '#1e293b' }}>
                            Total Geral:&nbsp;<span style={{ color: '#7B1A1A', fontSize: '1.1rem' }}>{fmt(totalGeralGramas)}</span>
                          </span>
                        </div>
                        <div style={{ marginTop: 32, paddingTop: 16, borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: '#94a3b8' }}>
                          <span>Meal Time Ultracongelados</span>
                          {nutri && <span>Nutricionista: {nutri}</span>}
                          <span>{dataImp}</span>
                        </div>
                      </div>
                    )}
                  </div>
              </div>
            </div>
          )}
        </>}
      </div>
    </div>
  );
}
