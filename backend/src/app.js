require('dotenv').config();
const path        = require('path');
const fs          = require('fs');
const express     = require('express');
const cors        = require('cors');
const helmet      = require('helmet');
const rateLimit   = require('express-rate-limit');
const routes       = require('./routes/index');
const authRoutes   = require('./routes/auth.routes');
const portalRoutes = require('./routes/portal.routes');
const auth         = require('./middlewares/auth');
const errorHandler = require('./middlewares/errorHandler');
const userStore = require('./lib/userStore');

// ── Validação de JWT_SECRET em produção ─────────────────────────
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET não definido. Defina a variável de ambiente JWT_SECRET em produção.');
}

const app = express();


// ── Trust proxy (Railway/Heroku usa reverse proxy) ──────────────
app.set('trust proxy', 1);

// ── Segurança ────────────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: false,   // desabilita CSP — o frontend usa inline scripts do Vite
  crossOriginEmbedderPolicy: false,
}));

const allowedOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',').map(o => o.trim())
  : null; // null = aceita qualquer origem (dev ou quando não configurado)

app.use(cors({
  origin(origin, cb) {
    // Sem lista configurada → aceita tudo (mesma origem ou dev)
    if (!allowedOrigins || !origin || allowedOrigins.includes(origin)) return cb(null, true);
    cb(new Error('Origem não permitida pelo CORS'));
  },
  credentials: true,
}));

// ── Frontend estático (produção) ────────────────────────────────
// Detecta o caminho do frontend/dist dinamicamente (varia entre dev local e Railway)
const possibleDistPaths = [
  path.join(__dirname, '..', '..', 'frontend', 'dist'),      // dev local
  path.resolve(process.cwd(), '..', 'frontend', 'dist'),     // Railway (cwd = /app/backend)
  path.resolve(process.cwd(), 'frontend', 'dist'),           // Railway (cwd = /app)
  '/app/frontend/dist',                                       // Railway absoluto
];
const frontendDist = possibleDistPaths.find(p => fs.existsSync(path.join(p, 'index.html'))) || possibleDistPaths[0];
console.log('Frontend dist path:', frontendDist, '| exists:', fs.existsSync(path.join(frontendDist, 'index.html')));

app.use(express.static(frontendDist));

// Foto do cardápio pronto vem em base64: essa rota lê o corpo maior por conta
// própria, depois do login (links.routes.js), e não passa pelo limite de 1 MB.
const jsonPadrao = express.json({ limit: '1mb' });
app.use((req, res, next) => (req.path === '/api/links/cardapio-pronto/ler' ? next() : jsonPadrao(req, res, next)));

// Rate limiter global — 2000 req / 15 min por IP (apenas rotas /api)
app.use('/api', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 2000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas requisições. Tente novamente em alguns minutos.' },
}));

// Rate limiter restritivo APENAS para login — 20 tentativas / 15 min
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas tentativas de login. Tente novamente em 15 minutos.' },
});

// Rotas públicas (login com rate limiter restritivo, demais rotas auth sem limiter extra)
app.use('/api/auth/login', loginLimiter);
app.use('/api/auth', authRoutes);
app.use('/api/portal', portalRoutes);
app.use('/api/link', require('./routes/linkPublico.routes')); // link do cliente (público, por código)

// Rotas protegidas — exige token JWT
app.use('/api', auth, routes);

app.use(errorHandler);

// Catch-all: qualquer rota que NÃO seja /api retorna index.html (SPA routing)
app.get('*', (req, res) => {
  const indexPath = path.join(frontendDist, 'index.html');
  if (fs.existsSync(indexPath)) {
    res.sendFile(indexPath);
  } else {
    res.status(404).json({ error: 'Frontend não encontrado. Execute npm run build no frontend.' });
  }
});

const PORT = process.env.PORT || 3001;
// Usuários vêm do banco antes de aceitar login; depois garante o admin padrão.
userStore.iniciar()
  .catch((e) => console.error('[auth] não consegui ler os usuários do banco:', e.message))
  .then(() => userStore.seedDefaultAdmin())
  .then(() => app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  // Espelha o catálogo do MealControl (custo e situação da ficha) na subida e a cada 6 h
  require('./services/mealcontrolSync.service').agendar();
}));

module.exports = app;
