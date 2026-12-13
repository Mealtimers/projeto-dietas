const express = require('express');
const router = express.Router();
const clientesController = require('../controllers/clientes.controller');
const validate = require('../middlewares/validate');
const { criarCliente, atualizarCliente, deletarVarios } = require('../schemas/clientes.schema');
const { requireAdmin } = require('../middlewares/auth');

router.get('/', clientesController.listar);
router.post('/', validate(criarCliente), clientesController.criar);
router.delete('/', validate(deletarVarios), clientesController.deletarVarios);
router.post('/crm/vincular-todos', requireAdmin, clientesController.vincularCrmTodos);
router.get('/:id', clientesController.buscarPorId);
router.post('/:id/crm', clientesController.vincularCrm);
router.put('/:id', validate(atualizarCliente), clientesController.atualizar);
router.delete('/:id', clientesController.deletar);

module.exports = router;
