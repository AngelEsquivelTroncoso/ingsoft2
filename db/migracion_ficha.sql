-- ============================================================
-- Migración: ficha técnica del modelo + condición de la unidad
-- ============================================================
-- La ficha técnica (motor, transmisión, tracción, cilindros,
-- rendimiento) es del MODELO: dos Versa 2018 equipan y consumen lo
-- mismo. La condición y la garantía son de la UNIDAD: dos autos del
-- mismo año no tienen el mismo desgaste ni la misma garantía.
--
-- Es idempotente: las columnas usan IF NOT EXISTS y los UPDATE
-- solo pisan filas que ya existen.
-- ============================================================

ALTER TABLE modelos_vehiculo
  ADD COLUMN IF NOT EXISTS motor       VARCHAR(60)      NULL AFTER anio,
  ADD COLUMN IF NOT EXISTS transmision VARCHAR(60)      NULL AFTER motor,
  ADD COLUMN IF NOT EXISTS traccion    VARCHAR(40)      NULL AFTER transmision,
  ADD COLUMN IF NOT EXISTS cilindros   TINYINT UNSIGNED NULL AFTER traccion,
  ADD COLUMN IF NOT EXISTS rendimiento DECIMAL(4,1)     NULL AFTER cilindros;

ALTER TABLE vehiculos
  ADD COLUMN IF NOT EXISTS condicion ENUM('Seminuevo','Usado certificado','Usado')
      NOT NULL DEFAULT 'Seminuevo' AFTER imagen,
  ADD COLUMN IF NOT EXISTS garantia_meses TINYINT UNSIGNED NULL AFTER condicion;

-- ------------------------------------------------------------
-- Ficha técnica de los modelos que ya existen en el catálogo
-- ------------------------------------------------------------

UPDATE modelos_vehiculo mo
  JOIN marcas ma ON ma.id = mo.marca_id
   SET mo.motor       = '1.6L 4 Cilindros',
       mo.transmision = 'Automática 6 Vel',
       mo.traccion    = 'Delantera (FWD)',
       mo.cilindros   = 4,
       mo.rendimiento = 16.0
 WHERE ma.nombre = 'Nissan' AND mo.modelo = 'Sedán' AND mo.anio = 2017;

UPDATE modelos_vehiculo mo
  JOIN marcas ma ON ma.id = mo.marca_id
   SET mo.motor       = '1.6L 4 Cilindros',
       mo.transmision = 'CVT',
       mo.traccion    = 'Delantera (FWD)',
       mo.cilindros   = 4,
       mo.rendimiento = 16.5
 WHERE ma.nombre = 'Nissan' AND mo.modelo = 'Versa' AND mo.anio = 2018;

UPDATE modelos_vehiculo mo
  JOIN marcas ma ON ma.id = mo.marca_id
   SET mo.motor       = '1.4L TSI',
       mo.transmision = 'DSG 7 Vel',
       mo.traccion    = 'Delantera (FWD)',
       mo.cilindros   = 4,
       mo.rendimiento = 15.0
 WHERE ma.nombre = 'Volkswagen' AND mo.modelo = 'Vento' AND mo.anio = 2016;

UPDATE modelos_vehiculo mo
  JOIN marcas ma ON ma.id = mo.marca_id
   SET mo.motor       = '1.5L 4 Cilindros',
       mo.transmision = 'CVT',
       mo.traccion    = 'Delantera (FWD)',
       mo.cilindros   = 4,
       mo.rendimiento = 17.0
 WHERE ma.nombre = 'Honda' AND mo.modelo = 'City' AND mo.anio = 2019;

UPDATE modelos_vehiculo mo
  JOIN marcas ma ON ma.id = mo.marca_id
   SET mo.motor       = '1.8L 4 Cilindros',
       mo.transmision = 'CVT',
       mo.traccion    = 'Delantera (FWD)',
       mo.cilindros   = 4,
       mo.rendimiento = 15.5
 WHERE ma.nombre = 'Nissan' AND mo.modelo = 'Sentra' AND mo.anio = 2017;

-- ------------------------------------------------------------
-- Condición y garantía de las unidades cargadas
-- ------------------------------------------------------------

UPDATE vehiculos SET condicion = 'Usado', garantia_meses = 3
 WHERE codigo = 'CRX-2016-009';

UPDATE vehiculos SET condicion = 'Seminuevo', garantia_meses = 6
 WHERE codigo IN ('CRX-2017-001', 'CRX-2017-002', 'CRX-2019-023');

-- ------------------------------------------------------------
-- Verificación: 5 modelos con ficha, 4 unidades con garantía
-- ------------------------------------------------------------

SELECT ma.nombre AS marca, mo.modelo, mo.anio, mo.motor, mo.transmision,
       mo.traccion, mo.cilindros, mo.rendimiento
  FROM modelos_vehiculo mo
  JOIN marcas ma ON ma.id = mo.marca_id
 ORDER BY ma.nombre, mo.modelo;

SELECT codigo, condicion, garantia_meses, estado
  FROM vehiculos
 ORDER BY codigo;
