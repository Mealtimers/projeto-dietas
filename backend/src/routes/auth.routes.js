'use strict';

const express    = require('express');
const jwt        = require('jsonwebtoken');
const crypto     = require('crypto');
const nodemailer = require('nodemailer');
const router     = express.Router();
const auth       = require('../middlewares/auth');
const store      = require('../lib/userStore');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret';

// ── SMTP config ─────────────────────────────────────────────────────
const SMTP_HOST = process.env.SMTP_HOST || 'smtp.gmail.com';
const SMTP_PORT = Number(process.env.SMTP_PORT) || 587;
const SMTP_USER = process.env.SMTP_USER || '';
const SMTP_PASS = process.env.SMTP_PASS || '';

// ── Recovery tokens (in memory, 15 min TTL) ─────────────────────────
const resetTokens = new Map();

// Quem cria e muda acessos: administrador que NÃO foi criado pela tela de Acessos
// (o admin padrão e quem entra pelo Painel Geral). Talison, 15/12/2026: a Thaís
// entra como administradora, mas acesso fica com ele.
const gerenciaAcessos = (u) => u?.role === 'admin' && !String(u.userId || '').startsWith('user-');

// ── POST /api/auth/login ────────────────────────────────────────────
router.post('/login', (req, res) => {
  const { usuario, senha } = req.body || {};
  if (!usuario || !senha) {
    return res.status(400).json({ error: 'Usuário e senha são obrigatórios.' });
  }

  const user = store.findByLogin(usuario);
  if (!user || user.senhaHash !== store.hashPassword(senha)) {
    return res.status(401).json({ error: 'Usuário ou senha incorretos.' });
  }

  const token = jwt.sign(
    { userId: user.id, usuario: user.login, nome: user.nome, role: user.role },
    JWT_SECRET,
    { expiresIn: '12h' }
  );

  res.json({ token, usuario: user.login, nome: user.nome, role: user.role, expiraEm: '12h' });
});

// ── POST /api/auth/recover — solicitar código ───────────────────────
router.post('/recover', async (req, res) => {
  const { email } = req.body || {};
  if (!email) return res.status(400).json({ error: 'Email obrigatório.' });

  const user = store.findByEmail(email);
  // Sempre retorna sucesso para não revelar se email existe
  if (!user) return res.json({ ok: true, message: 'Se o email existir, enviaremos o código.' });

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const hash = crypto.createHash('sha256').update(code).digest('hex');
  resetTokens.set(hash, { userId: user.id, expiresAt: Date.now() + 15 * 60 * 1000 });

  if (SMTP_USER && SMTP_PASS) {
    try {
      const transporter = nodemailer.createTransport({
        host: SMTP_HOST, port: SMTP_PORT, secure: SMTP_PORT === 465,
        auth: { user: SMTP_USER, pass: SMTP_PASS },
      });
      await transporter.sendMail({
        from: `"Gerador de Pedidos — Meal Time" <${SMTP_USER}>`, to: email,
        subject: 'Recuperação de Senha — Gerador de Pedidos',
        html: `<div style="font-family:Inter,Arial,sans-serif;max-width:460px;margin:0 auto;padding:32px;background:#141518;color:#f0f0f0;border-radius:12px;">
          <div style="text-align:center;margin-bottom:24px;">
            <h2 style="margin:12px 0 4px;color:#f0f0f0;font-size:18px;">Gerador de Pedidos — Meal Time</h2>
            <p style="color:#888;font-size:13px;margin:0;">Recuperação de senha</p>
          </div>
          <div style="background:#1a1b1f;padding:20px;border-radius:10px;text-align:center;margin-bottom:20px;">
            <p style="color:#aaa;font-size:13px;margin:0 0 12px;">Seu código de recuperação:</p>
            <div style="font-size:32px;font-weight:800;letter-spacing:8px;color:#22C55E;font-family:monospace;">${code}</div>
          </div>
          <p style="color:#888;font-size:12px;text-align:center;">Expira em <strong style="color:#f0f0f0;">15 minutos</strong>.</p>
        </div>`,
      });
    } catch (e) { console.error('[Recovery] Erro email:', e.message); }
  }

  res.json({ ok: true, message: 'Se o email existir, enviaremos o código.' });
});

// ── POST /api/auth/reset — redefinir senha com código ───────────────
router.post('/reset', (req, res) => {
  const { email, code, novaSenha } = req.body || {};
  if (!email || !code || !novaSenha) return res.status(400).json({ error: 'Email, código e nova senha obrigatórios.' });
  if (String(novaSenha).length < 8) return res.status(400).json({ error: 'A senha deve ter pelo menos 8 caracteres.' });

  const hash = crypto.createHash('sha256').update(code).digest('hex');
  const entry = resetTokens.get(hash);
  if (!entry || entry.expiresAt < Date.now()) return res.status(400).json({ error: 'Código inválido ou expirado.' });

  const user = store.findById(entry.userId);
  if (!user || !user.email || user.email.toLowerCase() !== email.toLowerCase().trim()) {
    return res.status(400).json({ error: 'Código inválido.' });
  }

  store.updateUser(user.id, { senhaHash: store.hashPassword(novaSenha) });
  resetTokens.delete(hash);
  console.log(`[auth] Senha redefinida via recovery para: ${user.login}`);

  res.json({ ok: true, message: 'Senha alterada com sucesso.' });
});

// A senha do administrador padrão vem do servidor (ADMIN_PASS) e volta a ela a cada
// início: trocar por aqui parecia dar certo e se desfazia na publicação seguinte.
const AVISO_PADRAO = 'Esta senha fica guardada no servidor e não se troca por aqui.';
const errosDeSenha = new Map();

// ── POST /api/auth/change-password — trocar senha (logado) ──────────
router.post('/change-password', auth, (req, res) => {
  const { senhaAtual, novaSenha } = req.body || {};
  if (!senhaAtual || !novaSenha) return res.status(400).json({ error: 'Senha atual e nova senha obrigatórias.' });
  if (req.user.painel) return res.status(403).json({ error: 'Você entrou pelo Painel. A senha se troca lá.' });
  if (req.user.userId === 'admin-1') return res.status(403).json({ error: AVISO_PADRAO });
  if (String(novaSenha).length < 8) return res.status(400).json({ error: 'A nova senha deve ter pelo menos 8 caracteres.' });

  const user = store.findById(req.user.userId);
  if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });

  // Cinco senhas erradas em 10 minutos travam a troca (por pessoa)
  const erros = (errosDeSenha.get(user.id) || []).filter((t) => Date.now() - t < 10 * 60 * 1000);
  if (erros.length >= 5) return res.status(429).json({ error: 'Muitas tentativas. Tente de novo em 10 minutos.' });

  if (user.senhaHash !== store.hashPassword(senhaAtual)) {
    errosDeSenha.set(user.id, [...erros, Date.now()]);
    return res.status(400).json({ error: 'Senha atual incorreta.' });
  }

  store.updateUser(user.id, { senhaHash: store.hashPassword(novaSenha) });
  console.log(`[auth] Senha alterada pelo usuário: ${user.login}`);

  res.json({ ok: true, message: 'Senha alterada com sucesso.' });
});

// ── GET /api/auth/me — dados do usuário logado ──────────────────────
router.get('/me', auth, (req, res) => {
  // Quem entrou pelo Painel Geral sem cadastro local não tem registro aqui
  const gerencia = gerenciaAcessos(req.user);
  if (req.user.sso) return res.json({ id: req.user.userId, nome: req.user.nome, login: req.user.usuario, role: req.user.role, sso: true, gerenciaAcessos: gerencia });
  const user = store.findById(req.user.userId);
  if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });
  res.json({ ...store.sanitize(user), gerenciaAcessos: gerencia });
});

// ── Apresentações já vistas (uma vez por login, em qualquer aparelho) ──
// Ficam na tabela Ajuste, uma linha por login: { chave: 'intros:<login>', valor: ['pedidos', ...] }
const chaveIntros = (req) => `intros:${req.user.usuario}`;
router.get('/intros', auth, async (req, res, next) => {
  try {
    const a = await require('../lib/prisma').ajuste.findUnique({ where: { chave: chaveIntros(req) } });
    res.json({ vistas: Array.isArray(a?.valor) ? a.valor : [] });
  } catch (e) { next(e); }
});
router.post('/intros', auth, async (req, res, next) => {
  try {
    const nome = String(req.body?.nome || '');
    if (!/^[a-z0-9-]{2,40}$/.test(nome)) return res.status(400).json({ error: 'Apresentação inválida.' });
    const prisma = require('../lib/prisma');
    const chave = chaveIntros(req);
    const a = await prisma.ajuste.findUnique({ where: { chave } });
    const vistas = [...new Set([...(Array.isArray(a?.valor) ? a.valor : []), nome])].slice(-50);
    await prisma.ajuste.upsert({ where: { chave }, create: { chave, valor: vistas }, update: { valor: vistas } });
    res.json({ vistas });
  } catch (e) { next(e); }
});

// ── CRUD Usuários (admin only) ──────────────────────────────────────

router.get('/usuarios', auth, (req, res) => {
  if (!gerenciaAcessos(req.user)) return res.status(403).json({ error: 'Só quem administra os acessos pode fazer isso.' });
  res.json({ ok: true, users: store.getUsers().map(store.sanitize) });
});

router.post('/usuarios', auth, (req, res) => {
  if (!gerenciaAcessos(req.user)) return res.status(403).json({ error: 'Só quem administra os acessos pode fazer isso.' });
  const { nome, login, senha, role, email } = req.body || {};

  if (!nome || !login || !senha) return res.status(400).json({ error: 'Nome, login e senha são obrigatórios.' });
  const validRoles = ['admin', 'operador'];
  const finalRole = validRoles.includes(role) ? role : 'operador';

  if (store.getUsers().some((u) => u.login.toLowerCase() === String(login).trim().toLowerCase()))
    return res.status(409).json({ error: 'Esse login já existe (pode estar desativado).' });
  if (String(senha).length < 6) return res.status(400).json({ error: 'A senha precisa ter pelo menos 6 caracteres.' });

  const user = {
    id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    nome: String(nome).trim(),
    login: String(login).trim(),
    email: email ? email.toLowerCase().trim() : null,
    senhaHash: store.hashPassword(senha),
    role: finalRole,
    ativo: true,
    criadoEm: new Date().toISOString(),
  };
  store.addUser(user);
  console.log(`[auth] Usuário criado: ${login} (${finalRole})`);
  res.json({ ok: true, user: store.sanitize(user) });
});

router.put('/usuarios/:id', auth, (req, res) => {
  if (!gerenciaAcessos(req.user)) return res.status(403).json({ error: 'Só quem administra os acessos pode fazer isso.' });
  const { nome, role, senha, ativo, email } = req.body || {};
  const user = store.findById(req.params.id);
  if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });

  const updates = {};
  if (nome !== undefined) updates.nome = nome;
  if (role !== undefined && ['admin', 'operador'].includes(role)) updates.role = role;
  if (senha) {
    if (String(senha).length < 6) return res.status(400).json({ error: 'A senha precisa ter pelo menos 6 caracteres.' });
    updates.senhaHash = store.hashPassword(senha);
  }
  if (user.id === 'admin-1' && (ativo === false || (role && role !== 'admin')))
    return res.status(400).json({ error: 'O administrador padrão não pode ser desativado nem rebaixado.' });
  if (ativo !== undefined) updates.ativo = ativo;
  if (email !== undefined) updates.email = email ? email.toLowerCase().trim() : null;

  const updated = store.updateUser(req.params.id, updates);
  console.log(`[auth] Usuário editado: ${updated.login}`);
  res.json({ ok: true, user: store.sanitize(updated) });
});

router.delete('/usuarios/:id', auth, (req, res) => {
  if (!gerenciaAcessos(req.user)) return res.status(403).json({ error: 'Só quem administra os acessos pode fazer isso.' });
  const user = store.findById(req.params.id);
  if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });
  if (user.id === 'admin-1') return res.status(400).json({ error: 'Não é possível excluir o admin padrão.' });
  store.removeUser(req.params.id);
  console.log(`[auth] Usuário excluído: ${user.login}`);
  res.json({ ok: true });
});

module.exports = router;
module.exports.gerenciaAcessos = gerenciaAcessos;

// Minha conta: o que a janela mostra (o mesmo formato em todos os sistemas)
module.exports.conta = (req, res) => {
  const u = store.findById(req.user.userId), painel = !!req.user.painel, padrao = req.user.userId === 'admin-1';
  res.json({
    ok: true, nome: req.user.nome || req.user.usuario, usuario: req.user.usuario, email: (u && u.email) || '',
    acesso: req.user.role === 'admin' ? 'Administrador' : 'Operação',
    painel, senha: !painel && !padrao, senhaMin: 8, avisoSenha: padrao ? AVISO_PADRAO : '',
  });
};
