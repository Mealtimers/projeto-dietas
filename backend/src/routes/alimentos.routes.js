const express = require('express');
const router = express.Router();
const alimentosController = require('../controllers/alimentos.controller');
const validate = require('../middlewares/validate');
const { criarAlimento, atualizarAlimento, criarPreparo } = require('../schemas/alimentos.schema');

router.get('/', alimentosController.listar);
router.get('/:id', alimentosController.buscarPorId);
router.post('/', validate(criarAlimento), alimentosController.criar);
router.put('/:id', validate(atualizarAlimento), alimentosController.atualizar);
router.delete('/:id', alimentosController.deletar);
router.post('/:id/preparos', validate(criarPreparo), alimentosController.adicionarPreparo);
router.put('/preparos/:preparoId', alimentosController.atualizarPreparo);
router.delete('/preparos/:preparoId', alimentosController.deletarPreparo);
router.put('/preparos/:preparoId/mealcontrol-link',    alimentosController.vincularMealcontrol);
router.delete('/preparos/:preparoId/mealcontrol-link', alimentosController.desvincularMealcontrol);

module.exports = router;
