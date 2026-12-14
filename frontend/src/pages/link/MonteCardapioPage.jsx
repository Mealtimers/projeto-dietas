import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { linkPublicoApi } from '../../services/api';
import '../../styles/novo.css';

// Link em que o cliente monta o próprio cardápio (público, pensado para o celular).
// O servidor é quem valida: aqui a tela só ajuda a pessoa a não errar.

const REFEICAO = { ALMOCO: 'almoço', JANTAR: 'jantar' };
const LIMITE_LISTA_DIRETA = 14; // acima disso o grupo abre por família
const TAMANHO_DO_LOTE_SUGERIDO = 5;
const descreve = (i) => (i.gramagem > 0 ? `${i.nome} ${i.gramagem} g` : i.nome);

function Centro({ titulo, texto }) {
  return (
    <div className="nv lk">
      <div className="lk-wrap lk-centro">
        <div className="lk-marca">Meal Time <i>Dietas</i></div>
        <h1 style={{ marginTop: 18 }}>{titulo}</h1>
        <p className="lk-sub">{texto}</p>
      </div>
    </div>
  );
}

export default function MonteCardapioPage() {
  const { token } = useParams();
  // Quando é a equipe montando pelo cliente (aberto pela tela de Pedidos), mudam só os textos.
  const equipe = new URLSearchParams(window.location.search).get('equipe') === '1';
  const [dados, setDados]   = useState(null);
  const [falha, setFalha]   = useState(null);
  const [tela, setTela]     = useState('montar');      // montar | revisar | enviado
  const [pratos, setPratos] = useState([]);            // [{ id, quantidade, itens: [{ chave, preparoId, nome, gramagem }] }]
  const [escolha, setEscolha] = useState({});          // chave -> preparoId
  const [gramas, setGramas]   = useState({});          // chave -> gramagem
  const [familia, setFamilia] = useState({});          // chave -> família aberta (só nos grupos grandes)
  const [qtd, setQtd]       = useState(1);
  const [obs, setObs]       = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erroEnvio, setErroEnvio] = useState(null);
  const [rodada, setRodada] = useState(0);             // muda a cada sugestão, para variar as combinações
  const [recusados, setRecusados] = useState([]);      // proteínas que o cliente tirou: a sugestão não traz de volta

  useEffect(() => {
    linkPublicoApi.abrir(token, equipe)
      .then((res) => {
        setDados(res.data);
        const g = {};
        (res.data.grupos || []).forEach((grupo) => { g[grupo.chave] = grupo.padrao; });
        setGramas(g);
        setQtd(Math.min(5, res.data.totalPratos || 1));
      })
      .catch((err) => setFalha(err.response?.data?.error || 'Não consegui abrir o link. Confira a internet e tente de novo.'));
  }, [token]);

  const grupos  = dados?.grupos || [];
  const total   = dados?.totalPratos || 0;
  const montados = pratos.reduce((s, p) => s + p.quantidade, 0);
  const faltam  = Math.max(total - montados, 0);

  const nomePorId = useMemo(() => {
    const m = new Map();
    grupos.forEach((g) => g.familias.forEach((f) => f.opcoes.forEach((o) => m.set(o.id, o.nome))));
    return m;
  }, [grupos]);

  if (falha) return <Centro titulo="Link indisponível" texto={falha} />;
  if (!dados) return <Centro titulo="Abrindo o seu cardápio" texto="Só um instante." />;
  if (dados.situacao === 'expirado') return <Centro titulo="Este link venceu" texto="Peça um novo para quem te atendeu na Meal Time." />;
  if (dados.situacao === 'enviado' || tela === 'enviado')
    return equipe
      ? <Centro titulo="Cardápio registrado" texto="Pode fechar esta aba. O pedido está em Para confirmar, na tela de Pedidos." />
      : <Centro titulo="Pedido enviado" texto="Recebemos o seu cardápio. A equipe confirma o valor pelo WhatsApp antes de produzir." />;

  const obrigatorioFaltando = grupos.find((g) => g.obrigatorio && !escolha[g.chave]);
  const porque = faltam === 0
    ? 'Você já montou todos os pratos combinados.'
    : obrigatorioFaltando ? `Escolha a ${obrigatorioFaltando.titulo.toLowerCase()} para continuar.` : '';

  const adicionar = () => {
    const itens = grupos
      .filter((g) => escolha[g.chave])
      .map((g) => ({ chave: g.chave, preparoId: escolha[g.chave], nome: nomePorId.get(escolha[g.chave]), gramagem: gramas[g.chave] }));
    const novos = [...pratos, { id: Date.now(), quantidade: Math.min(qtd, faltam), itens }];
    const resta = total - novos.reduce((s, p) => s + p.quantidade, 0);
    setPratos(novos);
    setEscolha({});                       // a gramagem escolhida fica, para o próximo prato
    setQtd(Math.max(Math.min(5, resta), 1));
    if (resta <= 0) setTela('revisar');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const tirar = (id) => {
    const saiu = pratos.find((p) => p.id === id);
    if (saiu) setRecusados((r) => [...r, saiu.itens[0].preparoId]);
    const novos = pratos.filter((p) => p.id !== id);
    setPratos(novos);
    setQtd(Math.max(Math.min(5, total - novos.reduce((s, p) => s + p.quantidade, 0)), 1));
  };

  const enviar = async () => {
    setEnviando(true); setErroEnvio(null);
    try {
      await linkPublicoApi.enviar(token, {
        pratos: pratos.map((p) => ({ quantidade: p.quantidade, itens: p.itens.map((i) => ({ preparoId: i.preparoId, gramagem: i.gramagem })) })),
        observacoes: obs,
      });
      setTela('enviado');
      window.scrollTo({ top: 0 });
    } catch (err) {
      setErroEnvio(err.response?.data?.error || 'Não consegui enviar. Confira a internet e tente de novo.');
    } finally {
      setEnviando(false);
    }
  };

  const resumoItens = (itens) => itens.slice(1).map(descreve).join(', ');

  // Sugestão: fecha os pratos que faltam com os preparos que mais saem, em lotes de 5,
  // um preparo diferente por lote. O cliente tira o que não quiser.
  const ordem = dados.sugestao || {};
  const podeSugerir = faltam > 0 && (ordem.proteina || []).length > 0;
  const sugerir = () => {
    const nLotes = Math.max(1, Math.round(faltam / TAMANHO_DO_LOTE_SUGERIDO));
    const base = Math.floor(faltam / nLotes), sobra = faltam % nLotes;
    const jaNoPedido = new Set(pratos.flatMap((p) => p.itens.map((x) => x.preparoId)));
    const novos = [];
    for (let i = 0; i < nLotes; i++) {
      const itens = grupos
        .filter((g) => (ordem[g.chave] || []).length > 0)
        .map((g) => {
          // primeiro o que o cliente ainda não tem no pedido; se já tem de tudo, roda a lista inteira
          const aceitos = ordem[g.chave].filter((id) => !recusados.includes(id));
          const todos = aceitos.length > 0 ? aceitos : ordem[g.chave];
          const ineditos = todos.filter((id) => !jaNoPedido.has(id));
          const lista = ineditos.length > 0 ? ineditos : todos;
          const preparoId = lista[(i + (ineditos.length > 0 ? 0 : rodada)) % lista.length];
          return { chave: g.chave, preparoId, nome: nomePorId.get(preparoId), gramagem: gramas[g.chave] ?? g.padrao };
        });
      const assinatura = itens.map((x) => x.preparoId).join('|');
      const quantidade = base + (i < sobra ? 1 : 0);
      const igual = novos.find((n) => n.assinatura === assinatura);
      if (igual) igual.quantidade += quantidade;            // mesma combinação: soma em vez de duplicar a linha
      else novos.push({ id: Date.now() + i, quantidade, itens, assinatura });
    }
    setPratos([...pratos, ...novos.map(({ assinatura, ...p }) => p)]);
    setRodada((r) => r + 1);
    setEscolha({});
    setTela('revisar');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // ── Revisão ────────────────────────────────────────────────────────────────
  if (tela === 'revisar') {
    return (
      <div className="nv lk" style={{ paddingBottom: 40 }}>
        <div className="lk-wrap">
          <div className="lk-marca">Meal Time <i>Dietas</i></div>
          <h1>Seu pedido</h1>
          <p className="lk-sub">
            {montados} de {total} pratos em {pratos.length} {pratos.length === 1 ? 'combinação' : 'combinações'}.
          </p>

          <div className="nv-card" style={{ marginTop: 16, padding: '4px 16px' }}>
            {pratos.map((p) => (
              <div className="lk-item" key={p.id}>
                <b>{p.quantidade}×</b>
                <div>
                  {descreve(p.itens[0])}
                  {p.itens.length > 1 && <small>{resumoItens(p.itens)}</small>}
                </div>
                <button className="lk-tirar" onClick={() => tirar(p.id)}>Tirar</button>
              </div>
            ))}
            {pratos.length === 0 && <p className="lk-sub" style={{ padding: '14px 0' }}>Nenhum prato montado ainda.</p>}
          </div>

          {faltam > 0 && (
            <button className="lk-cta sec" onClick={() => setTela('montar')}>
              Montar mais {faltam} {faltam === 1 ? 'prato' : 'pratos'}
            </button>
          )}
          {podeSugerir && (
            <button className="lk-cta sec" onClick={sugerir}>Sugerir {faltam === total ? 'o cardápio' : 'o restante'}</button>
          )}

          <div className="lk-grupo">
            <h2>Alguma observação <span>opcional</span></h2>
            <textarea
              id="lk-obs" rows={3} maxLength={1000} style={{ marginTop: 8 }}
              placeholder="Ex.: sem cebola no frango"
              value={obs} onChange={(e) => setObs(e.target.value)}
            />
          </div>

          {erroEnvio && <div className="nv-msg err" style={{ marginTop: 14 }}>{erroEnvio}</div>}
          <button className="lk-cta" onClick={enviar} disabled={faltam > 0 || enviando || pratos.length === 0}>
            {enviando ? 'Enviando…' : equipe ? 'Registrar cardápio' : 'Enviar pedido'}
          </button>
          <div className="lk-porque">
            {faltam > 0
              ? `Faltam ${faltam} ${faltam === 1 ? 'prato' : 'pratos'} para fechar os ${total} combinados.`
              : equipe ? 'Depois de registrar, confirme o valor na tela de Pedidos.' : 'A equipe confirma o valor pelo WhatsApp antes de produzir.'}
          </div>
        </div>
      </div>
    );
  }

  // ── Montagem ───────────────────────────────────────────────────────────────
  return (
    <div className="nv lk">
      <div className="lk-wrap">
        <div className="lk-marca">Meal Time <i>Dietas</i></div>
        <h1>{equipe ? `Cardápio de ${dados.cliente || 'cliente'}` : dados.cliente ? `${dados.cliente}, monte seu cardápio` : 'Monte seu cardápio'}</h1>
        <p className="lk-sub">
          {total} pratos de {REFEICAO[dados.tipoRefeicao] || 'refeição'}. Escolha um prato, diga quantos iguais quer e repita até fechar.
        </p>
        {dados.recado && <div className="lk-recado">{dados.recado}</div>}

        {podeSugerir && (
          <div className="nv-card lk-sugere">
            <div>
              <b>Prefere uma sugestão?</b>
              <div className="nv-hint">Fechamos {faltam === total ? `os ${total} pratos` : `os ${faltam} que faltam`} com os preparos que mais saem. Você tira o que não quiser.</div>
            </div>
            <button className="nv-btn" onClick={sugerir}>Sugerir</button>
          </div>
        )}

        {grupos.map((g) => (
          <section className="lk-grupo" key={g.chave}>
            <h2>{g.titulo} {!g.obrigatorio && <span>opcional</span>}</h2>
            {!g.obrigatorio && (
              <div className="lk-ops" style={{ marginTop: 8 }}>
                <button
                  className="lk-op" aria-pressed={!escolha[g.chave]}
                  onClick={() => setEscolha((e) => ({ ...e, [g.chave]: null }))}
                >
                  Sem {g.titulo.toLowerCase()}
                </button>
              </div>
            )}
            {(() => {
              // Grupo grande: primeiro a família (Frango, Carne...), depois os preparos dela.
              // Grupo pequeno: tudo de uma vez. A tela mostra a escolha, não o catálogo inteiro.
              const todas = g.familias.flatMap((f) => f.opcoes);
              const grande = todas.length > LIMITE_LISTA_DIRETA;
              const aberta = grande ? g.familias.find((f) => f.nome === familia[g.chave]) : null;
              const opcoes = grande ? (aberta?.opcoes || []) : todas;
              return (
                <>
                  {grande && (
                    <div className="lk-gr" style={{ marginTop: 8 }}>
                      {g.familias.map((f) => (
                        <button
                          key={f.nome} className="lk-g" aria-pressed={familia[g.chave] === f.nome}
                          onClick={() => setFamilia((x) => ({ ...x, [g.chave]: f.nome }))}
                        >
                          {f.nome}
                        </button>
                      ))}
                    </div>
                  )}
                  {opcoes.length > 0 && (
                    <div className="lk-ops" style={{ marginTop: 10 }}>
                      {opcoes.map((o) => (
                        <button
                          key={o.id} className="lk-op" aria-pressed={escolha[g.chave] === o.id}
                          onClick={() => setEscolha((e) => ({ ...e, [g.chave]: o.id }))}
                        >
                          {o.nome}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
            {escolha[g.chave] && g.gramagens.some((x) => x > 0) && (
              <div className="lk-gr">
                <small>Quantidade no prato</small>
                {g.gramagens.map((gr) => (
                  <button
                    key={gr} className="lk-g" aria-pressed={gramas[g.chave] === gr}
                    onClick={() => setGramas((x) => ({ ...x, [g.chave]: gr }))}
                  >
                    {gr} g
                  </button>
                ))}
              </div>
            )}
          </section>
        ))}

        <section className="lk-grupo">
          <h2>Quantos pratos iguais a este</h2>
          <div className="nv-card lk-qtd">
            <span className="nv-hint">{faltam > 0 ? `Faltam ${faltam} para fechar os ${total}.` : 'Quantidade combinada fechada.'}</span>
            <div className="lk-step">
              <button aria-label="Um a menos" onClick={() => setQtd((q) => Math.max(q - 1, 1))} disabled={qtd <= 1}>−</button>
              {Math.min(qtd, Math.max(faltam, 1))}
              <button aria-label="Um a mais" onClick={() => setQtd((q) => Math.min(q + 1, faltam))} disabled={qtd >= faltam}>+</button>
            </div>
          </div>
          <button className="lk-cta" onClick={adicionar} disabled={Boolean(porque)}>Adicionar ao pedido</button>
          <div className="lk-porque">{porque}</div>
        </section>
      </div>

      <div className="lk-barra">
        <div>
          <div>
            <b>{montados} de {total} pratos</b>
            <small>{pratos.length} {pratos.length === 1 ? 'combinação' : 'combinações'} até aqui</small>
          </div>
          <button onClick={() => setTela('revisar')} disabled={pratos.length === 0}>Ver pedido</button>
        </div>
      </div>
    </div>
  );
}
