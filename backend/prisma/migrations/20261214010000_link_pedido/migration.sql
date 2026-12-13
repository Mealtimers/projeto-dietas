-- Link em que o cliente monta o próprio cardápio
CREATE TABLE IF NOT EXISTS "LinkPedido" (
    "id"           TEXT NOT NULL,
    "token"        TEXT NOT NULL,
    "clienteId"    TEXT NOT NULL,
    "totalPratos"  INTEGER NOT NULL,
    "tipoRefeicao" "TipoRefeicao" NOT NULL DEFAULT 'ALMOCO',
    "recado"       TEXT,
    "expiraEm"     TIMESTAMP(3) NOT NULL,
    "criadoPor"    TEXT,
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "abertoEm"     TIMESTAMP(3),
    "enviadoEm"    TIMESTAMP(3),
    "pedidoId"     TEXT,
    CONSTRAINT "LinkPedido_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "LinkPedido_token_key" ON "LinkPedido"("token");
CREATE UNIQUE INDEX IF NOT EXISTS "LinkPedido_pedidoId_key" ON "LinkPedido"("pedidoId");
CREATE INDEX IF NOT EXISTS "LinkPedido_clienteId_idx" ON "LinkPedido"("clienteId");
ALTER TABLE "LinkPedido" ADD CONSTRAINT "LinkPedido_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "Cliente"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LinkPedido" ADD CONSTRAINT "LinkPedido_pedidoId_fkey" FOREIGN KEY ("pedidoId") REFERENCES "PedidoDieta"("id") ON DELETE SET NULL ON UPDATE CASCADE;
