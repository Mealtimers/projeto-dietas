-- Parâmetros vindos de outros sistemas (ex.: custo da embalagem padrão D100 + selo + etiqueta).
CREATE TABLE "Ajuste" (
    "chave" TEXT NOT NULL,
    "valor" JSONB NOT NULL,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Ajuste_pkey" PRIMARY KEY ("chave")
);
