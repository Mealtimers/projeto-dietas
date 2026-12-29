import { useEffect, useMemo, useRef, useState } from 'react';
import { authApi } from '../services/api';

// Peças da linguagem visual nova. Ícones de traço fino, sem emoji.
const TRACOS = {
  pedidos: 'M8 4h8a2 2 0 0 1 2 2v14l-3-2-3 2-3-2-3 2V6a2 2 0 0 1 2-2zM9 9h6M9 13h4',
  dieta: 'M7 3h7l4 4v14H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM14 3v4h4M9 12h6M9 16h4',
  clientes: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 4.5a3.3 3.3 0 0 1 0 6.3M17.5 14.8c2.1.7 3.5 2.5 3.5 5.2',
  base: 'M4 11h16a8 8 0 0 1-5 7.4V20H9v-1.6A8 8 0 0 1 4 11zM9 7c0-1.5 1-1.5 1-3M13 7c0-1.5 1-1.5 1-3',
  conta: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c1-4 4-6 8-6s7 2 8 6',
  acessos: 'M14.5 10.5a4 4 0 1 0-3.6-2.2L4 15.2V20h4v-2.5h2.5V15l1.7-1.7c.7.3 1.5.4 2.3.2zM15.5 7.5h.01',
  sair: 'M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 8l-4 4 4 4M6 12h9',
  mais: 'M5 12h.01M12 12h.01M19 12h.01',
  busca: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  fechar: 'M6 6l12 12M18 6L6 18',
  certo: 'M5 12.5l4.5 4.5L19 7.5',
  seta: 'M9 6l6 6-6 6',
  voltar: 'M15 6l-6 6 6 6',
  imprimir: 'M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5a1 1 0 0 1-1 1h-2M7 14h10v6H7z',
  painel: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  fabrica: 'M3 20V10l6 4v-4l6 4V5h4v15zM8 17h.01M12 17h.01M16 17h.01',
  caixa: 'M4 13h4l1.5 3h5L16 13h4M6 5h12l2 8v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-5z',
};
export function Icone({ nome, tam = 20 }) {
  return (
    <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={nome === 'mais' ? 2.6 : 1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={TRACOS[nome]} />
    </svg>
  );
}

/** Lugar guardado enquanto carrega: a tela não pula quando os dados chegam. */
export function Esqueleto({ linhas = 4 }) {
  return (
    <div className="nv-esq" role="status" aria-label="Carregando">
      {Array.from({ length: linhas }, (_, i) => <div key={i}><i style={{ width: `${46 - (i % 3) * 8}%` }} /><i style={{ width: `${70 - (i % 2) * 14}%` }} /></div>)}
    </div>
  );
}

export function Busca({ valor, aoMudar, dica, rotulo }) {
  return (
    <div className="nv-busca">
      <Icone nome="busca" tam={18} />
      <input type="search" value={valor} onChange={(e) => aoMudar(e.target.value)} placeholder={dica} aria-label={rotulo || dica} />
    </div>
  );
}

/** Pergunta antes de uma ação que não tem volta. Esc e toque fora desistem. */
export function Confirmar({ titulo, texto, botao, perigo, aoConfirmar, aoFechar }) {
  const ref = useRef(null);
  useEffect(() => {
    const antes = document.activeElement;
    ref.current?.focus();
    const tecla = (e) => { if (e.key === 'Escape') aoFechar(); };
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('keydown', tecla); antes?.focus?.(); };
  }, []);
  return (
    <div className="nv-veu" onClick={aoFechar}>
      <div className="nv-dialogo" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t" onClick={(e) => e.stopPropagation()}>
        <h2 id="dlg-t">{titulo}</h2>
        {texto && <p>{texto}</p>}
        <div className="nv-acoes">
          <button className="nv-btn" ref={ref} onClick={aoFechar}>Voltar</button>
          <button className={`nv-btn ${perigo ? 'perigo' : 'pri'}`} onClick={() => { aoConfirmar(); aoFechar(); }}>{botao}</button>
        </div>
      </div>
    </div>
  );
}

/** Aviso no pé da tela, com Desfazer quando dá para voltar atrás. */
export function Aviso({ aviso, aoFechar }) {
  useEffect(() => {
    if (!aviso) return undefined;
    const t = setTimeout(aoFechar, aviso.desfazer ? 8000 : 4500);
    return () => clearTimeout(t);
  }, [aviso]);
  if (!aviso) return null;
  return (
    <div className="nv-aviso" role="status" key={aviso.texto}>
      <span>{aviso.texto}</span>
      {aviso.desfazer && <button onClick={() => { aviso.desfazer(); aoFechar(); }}>Desfazer</button>}
    </div>
  );
}

// ── Apresentação de cada tela: aparece uma vez por login (guardado no servidor) ──
let vistasP = null;
const vistasDoServidor = () => (vistasP ||= authApi.intros().then((r) => new Set(r.data.vistas)).catch(() => { vistasP = null; return null; }));
export const esquecerIntros = () => { vistasP = null; };
export function useIntro(nome) {
  const [aberta, setAberta] = useState(false);
  useEffect(() => { let vivo = true; vistasDoServidor().then((v) => { if (vivo && v && !v.has(nome)) setAberta(true); }); return () => { vivo = false; }; }, [nome]);
  const fechar = () => {
    setAberta(false);
    vistasP?.then((v) => { if (v && !v.has(nome)) { v.add(nome); authApi.introVista(nome).catch(() => {}); } });
  };
  return { aberta, abrir: () => setAberta(true), fechar };
}
export function Intro({ intro, titulo, passos }) {
  if (!intro.aberta) return null;
  return (
    <section className="nv-card nv-intro" aria-label={titulo}>
      <div className="nv-intro-topo"><h2>{titulo}</h2><button className="nv-btn sm" onClick={intro.fechar}>Pular</button></div>
      <ol>{passos.map(([t, d]) => <li key={t}><b>{t}</b><span>{d}</span></li>)}</ol>
      <button className="nv-btn pri" onClick={intro.fechar}>Entendi</button>
    </section>
  );
}

export const semAcento = (s) => String(s || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/**
 * Cliente num campo só: digita o nome, escolhe na lista ou cadastra ali mesmo.
 * valor = { clienteId, novo, nome, telefone, email }
 */
export function EscolherCliente({ clientes, valor, aoMudar, id = 'cliente' }) {
  const [texto, setTexto] = useState('');
  const [aberto, setAberto] = useState(false);
  const [foco, setFoco] = useState(0);
  const escolhido = clientes.find((c) => c.id === valor.clienteId);
  const achados = useMemo(() => {
    const q = semAcento(texto).trim();
    const so = texto.replace(/\D/g, '');
    return clientes.filter((c) => !q || semAcento(c.nome).includes(q) || (so.length >= 4 && String(c.telefone || '').replace(/\D/g, '').includes(so))).slice(0, 6);
  }, [clientes, texto]);
  const novoPossivel = texto.trim().length >= 3 && !clientes.some((c) => semAcento(c.nome) === semAcento(texto).trim());
  const total = achados.length + (novoPossivel ? 1 : 0);
  const pegar = (i) => {
    if (i < achados.length) aoMudar({ clienteId: achados[i].id, novo: false, nome: '', telefone: '', email: '' });
    else if (novoPossivel) aoMudar({ clienteId: '', novo: true, nome: texto.trim(), telefone: '', email: '' });
    setAberto(false); setTexto(''); setFoco(0);
  };
  const limpar = () => aoMudar({ clienteId: '', novo: false, nome: '', telefone: '', email: '' });
  const set = (c) => (e) => aoMudar({ ...valor, [c]: e.target.value });

  if (escolhido) return (
    <div className="nv-field"><label>Cliente</label>
      <div className="nv-escolhido"><b>{escolhido.nome}</b><button type="button" className="nv-link" onClick={limpar}>Trocar</button></div>
    </div>
  );
  if (valor.novo) return (
    <div className="nv-novo">
      <div className="nv-field"><label htmlFor={`${id}-nome`}>Cliente novo <button type="button" className="nv-link" onClick={limpar}>Procurar outro</button></label><input id={`${id}-nome`} value={valor.nome} onChange={set('nome')} /></div>
      <div className="nv-field"><label htmlFor={`${id}-fone`}>WhatsApp com DDD</label><input id={`${id}-fone`} inputMode="tel" value={valor.telefone} onChange={set('telefone')} placeholder="53 99999-0000" autoFocus /></div>
      <div className="nv-field"><label htmlFor={`${id}-email`}>E-mail <span className="nv-hint">opcional</span></label><input id={`${id}-email`} inputMode="email" value={valor.email} onChange={set('email')} /></div>
    </div>
  );
  return (
    <div className="nv-field nv-combo">
      <label htmlFor={id}>Cliente</label>
      <input
        id={id} role="combobox" aria-expanded={aberto} aria-controls={`${id}-lista`} autoComplete="off" placeholder="Digite o nome" value={texto}
        onChange={(e) => { setTexto(e.target.value); setAberto(true); setFoco(0); }} onFocus={() => setAberto(true)} onBlur={() => setTimeout(() => setAberto(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setFoco((f) => Math.min(f + 1, total - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setFoco((f) => Math.max(f - 1, 0)); }
          if (e.key === 'Enter' && aberto && total) { e.preventDefault(); pegar(foco); }
          if (e.key === 'Escape') setAberto(false);
        }}
      />
      {aberto && total > 0 && (
        <ul id={`${id}-lista`} role="listbox" className="nv-lista">
          {achados.map((c, i) => <li key={c.id} role="option" aria-selected={foco === i} onMouseDown={(e) => { e.preventDefault(); pegar(i); }}>{c.nome}<small>{c.telefone || ''}</small></li>)}
          {novoPossivel && <li role="option" aria-selected={foco === achados.length} className="novo" onMouseDown={(e) => { e.preventDefault(); pegar(achados.length); }}>Cadastrar {texto.trim()}</li>}
        </ul>
      )}
    </div>
  );
}
export const porqueCliente = (c) => {
  if (!c.novo) return c.clienteId ? '' : 'Escolha o cliente.';
  if (c.nome.trim().length < 3) return 'Digite o nome do cliente.';
  if (c.telefone.replace(/\D/g, '').length < 10) return 'Digite o WhatsApp com DDD.';
  if (c.email.trim() && !/^\S+@\S+\.\S+$/.test(c.email.trim())) return 'Confira o e-mail ou deixe em branco.';
  return '';
};
export const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const dataCurta = (d) => (d ? new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '');
export const dataCheia = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : '');
export const REFEICAO = { ALMOCO: 'almoço', JANTAR: 'jantar' };
/** Endereço do WhatsApp com a mensagem escrita (quem envia é a pessoa). Null se não houver número. */
export function linkWhats(telefone, texto) {
  const fone = String(telefone || '').replace(/\D/g, '');
  if (fone.length < 10) return null;
  return `https://wa.me/${fone.length > 11 && fone.startsWith('55') ? fone : `55${fone}`}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
}
