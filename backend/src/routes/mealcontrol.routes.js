'use strict';

const express = require('express');
const router  = express.Router();
const mc      = require('../lib/mealcontrolClient');
const sync    = require('../services/mealcontrolSync.service');

// GET /api/mealcontrol/recipes
router.get('/recipes', async (req, res, next) => {
  try { res.json(await mc.listRecipes()); }
  catch (err) { next(err); }
});

// POST /api/mealcontrol/refresh
router.post('/refresh', async (req, res, next) => {
  try {
    const data = await mc.listRecipes({ force: true });
    res.json({ ok: true, ...data, refreshedAt: new Date().toISOString() });
  } catch (err) { next(err); }
});

// POST /api/mealcontrol/sincronizar — atualiza custo, nome e situação da ficha em cada preparo vinculado
router.post('/sincronizar', async (req, res, next) => {
  try { res.json(await sync.sincronizar()); }
  catch (err) {
    console.error('[mealcontrol-sync] manual falhou:', err.message);
    res.status(502).json({ ok: false, error: `Não consegui sincronizar com o MealControl: ${err.message}` });
  }
});

// GET /api/mealcontrol/sincronizacao — último relatório (null se ainda não rodou desde a subida)
router.get('/sincronizacao', (req, res) => res.json({ ultimo: sync.ultimoRelatorio() }));

// GET /api/mealcontrol/health
router.get('/health', async (req, res) => {
  try {
    const r = await fetch(`${mc.baseUrl()}/api/health`);
    res.json({ ok: true, mealcontrol: await r.json(), configured: mc.isConfigured() });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message, configured: mc.isConfigured() });
  }
});

module.exports = router;
