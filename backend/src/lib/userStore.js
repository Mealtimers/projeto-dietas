'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');

// ── Helpers ─────────────────────────────────────────────────────────

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function hashPassword(pass) {
  const secret = process.env.JWT_SECRET || 'dev-secret';
  return crypto.createHash('sha256').update(pass + secret).digest('hex');
}

// Os usuários ficam no banco (tabela Usuario). Em memória fica uma cópia, para o
// login e o middleware continuarem síncronos; toda mudança é gravada no banco em
// seguida, uma de cada vez. O arquivo users.json só é lido uma vez, para trazer
// quem existia antes da troca (14/12/2026).
let cache = [];
let fila = Promise.resolve();

function lerArquivo() {
  try {
    if (!fs.existsSync(USERS_FILE)) return [];
    return JSON.parse(fs.readFileSync(USERS_FILE, 'utf-8'));
  } catch {
    return [];
  }
}

const paraBanco = (u) => ({
  id: u.id, nome: u.nome, login: u.login, email: u.email || null, senhaHash: u.senhaHash,
  role: u.role || 'operador', ativo: u.ativo !== false,
  criadoEm: u.criadoEm ? new Date(u.criadoEm) : new Date(),
});
const doBanco = (r) => ({ ...r, criadoEm: r.criadoEm instanceof Date ? r.criadoEm.toISOString() : r.criadoEm });

/** Carrega do banco antes de o servidor aceitar pedidos. */
async function iniciar() {
  const prisma = require('./prisma');
  const linhas = await prisma.usuario.findMany();
  if (linhas.length) {
    cache = linhas.map(doBanco);
  } else {
    cache = lerArquivo();
    if (cache.length) await gravarTudo(cache);
  }
}

function gravarTudo(users) {
  const prisma = require('./prisma');
  fila = fila.then(() => prisma.$transaction([
    prisma.usuario.deleteMany({ where: { id: { notIn: users.map((u) => u.id) } } }),
    ...users.map((u) => prisma.usuario.upsert({ where: { id: u.id }, create: paraBanco(u), update: paraBanco(u) })),
  ])).catch((e) => console.error('[auth] não consegui gravar os usuários no banco:', e.message));
  return fila;
}

function loadUsers() { return cache; }

/** Para testes: usa esta lista sem passar pelo banco. */
function usarLista(users) { cache = users; }

function saveUsers(users) {
  cache = users;
  return gravarTudo(users);
}

// ── Seed / sincronia do admin padrão ─────────────────────────────────
// Sempre garante que o admin definido por ADMIN_USER/ADMIN_PASS existe
// com o hash correto (JWT_SECRET pode ter rotacionado, e o filesystem
// pode ser persistente entre deploys). Se admin-1 já existir, atualiza
// APENAS ele — não mexe em outros usuários criados via UI.

function seedDefaultAdmin() {
  const adminUser = process.env.ADMIN_USER || 'admin';
  const adminPass = process.env.ADMIN_PASS || 'changeme';
  const desejadoHash = hashPassword(adminPass);

  const users = loadUsers();
  const existente = users.find((u) => u.id === 'admin-1');

  if (!existente) {
    users.push({
      id: 'admin-1',
      nome: 'Administrador',
      login: adminUser,
      email: null,
      senhaHash: desejadoHash,
      role: 'admin',
      ativo: true,
      criadoEm: new Date().toISOString(),
    });
    saveUsers(users);
    console.log('[auth] Admin padrão criado:', adminUser);
    return;
  }

  // Já existe — se hash ou login estiverem out-of-sync com env, corrige
  let mudou = false;
  if (existente.login !== adminUser)     { existente.login = adminUser; mudou = true; }
  if (existente.senhaHash !== desejadoHash) { existente.senhaHash = desejadoHash; mudou = true; }
  if (existente.ativo === false)         { existente.ativo = true; mudou = true; }

  if (mudou) {
    saveUsers(users);
    console.log('[auth] Admin padrão sincronizado com ADMIN_USER/ADMIN_PASS:', adminUser);
  }
}

// ── CRUD ─────────────────────────────────────────────────────────────

function getUsers() { return loadUsers(); }
function esperarGravacao() { return fila; }

function findByLogin(login) {
  if (!login) return null;
  return loadUsers().find(u => u.login === login && u.ativo !== false) || null;
}

function findById(id) {
  return loadUsers().find(u => u.id === id) || null;
}

function findByEmail(email) {
  if (!email) return null;
  const e = email.toLowerCase().trim();
  return loadUsers().find(u => u.email && u.email.toLowerCase() === e && u.ativo !== false) || null;
}

function addUser(user) {
  const users = loadUsers();
  users.push(user);
  saveUsers(users);
}

function updateUser(id, updates) {
  const users = loadUsers();
  const idx = users.findIndex(u => u.id === id);
  if (idx === -1) return null;
  Object.assign(users[idx], updates);
  saveUsers(users);
  return users[idx];
}

function removeUser(id) {
  const users = loadUsers();
  const idx = users.findIndex(u => u.id === id);
  if (idx === -1) return null;
  const [removed] = users.splice(idx, 1);
  saveUsers(users);
  return removed;
}

function sanitize(u) {
  return { id: u.id, nome: u.nome, login: u.login, email: u.email || null, role: u.role, ativo: u.ativo, criadoEm: u.criadoEm };
}

module.exports = {
  hashPassword,
  iniciar,
  esperarGravacao,
  usarLista,
  seedDefaultAdmin,
  getUsers,
  findByLogin,
  findById,
  findByEmail,
  addUser,
  updateUser,
  removeUser,
  sanitize,
};
