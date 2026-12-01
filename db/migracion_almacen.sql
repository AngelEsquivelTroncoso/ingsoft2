-- =====================================================================
-- CAREXP — migración: almacén (modelo != unidad)
--
-- Ejecutar UNA vez sobre una base creada con la versión anterior de
-- carexp_db_3fn.sql. Conserva vehículos, ventas, solicitudes e historial.
--
-- Antes:  vehiculos (codigo, marca_id, modelo, anio, km, precio, estado)
-- Después: modelos_vehiculo (marca_id, modelo, version, anio)
--          vehiculos (codigo, modelo_id, km, precio, estado)
--
-- El stock NO se guarda en ninguna columna: se calcula con la vista
-- v_stock_modelos a partir de las unidades.
-- =====================================================================

USE carexp_db_3fn;

-- ---------------------------------------------------------------------
-- 1. Catálogo técnico: qué modelos existen (no cuántos hay)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS modelos_vehiculo (
    id       INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    marca_id INT UNSIGNED NOT NULL,
    -- Nombre base SIN marca y SIN año: "Versa", "Sedán".
    modelo   VARCHAR(100) NOT NULL,
    -- Acabado/versión opcional: "1.6L Automático". Vacío si no aplica.
    version  VARCHAR(80) NOT NULL DEFAULT '',
    anio     SMALLINT UNSIGNED NOT NULL,
    CONSTRAINT uq_modelos_marca_modelo_version_anio UNIQUE (marca_id, modelo, version, anio),
    CONSTRAINT fk_modelos_marca
        FOREIGN KEY (marca_id) REFERENCES marcas(id),
    INDEX idx_modelos_marca (marca_id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 2. La unidad apunta a su modelo
-- ---------------------------------------------------------------------
ALTER TABLE vehiculos
    ADD COLUMN IF NOT EXISTS modelo_id INT UNSIGNED NULL AFTER codigo;

-- Un modelo por cada combinación distinta que hoy vive en vehiculos.
-- Se parte "Sedán 2017 · 1.6L Automático" en base + versión.
INSERT INTO modelos_vehiculo (marca_id, modelo, version, anio)
SELECT DISTINCT
       v.marca_id,
       TRIM(SUBSTRING_INDEX(v.modelo, ' · ', 1)),
       CASE
           WHEN LOCATE(' · ', v.modelo) > 0
           THEN TRIM(SUBSTRING(v.modelo, LOCATE(' · ', v.modelo) + 3))
           ELSE ''
       END,
       v.anio
  FROM vehiculos v
 WHERE v.modelo_id IS NULL;

-- Vincular cada unidad con su modelo (todavía con el año dentro del nombre).
UPDATE vehiculos v
  JOIN modelos_vehiculo mo
    ON mo.marca_id = v.marca_id
   AND mo.anio     = v.anio
   AND mo.modelo   = TRIM(SUBSTRING_INDEX(v.modelo, ' · ', 1))
   SET v.modelo_id = mo.id
 WHERE v.modelo_id IS NULL;

-- El año ya vive en modelos_vehiculo.anio: sobra al final del nombre.
UPDATE modelos_vehiculo
   SET modelo = TRIM(SUBSTRING(modelo, 1, CHAR_LENGTH(modelo) - CHAR_LENGTH(anio) - 1))
 WHERE modelo LIKE CONCAT('% ', anio)
   AND CHAR_LENGTH(modelo) > CHAR_LENGTH(anio);

-- ---------------------------------------------------------------------
-- 3. vehiculos deja de duplicar marca/modelo/año
--    Si alguna fila quedó sin modelo_id, este ALTER falla: preferible
--    un error visible a unidades huérfanas.
-- ---------------------------------------------------------------------
ALTER TABLE vehiculos
    MODIFY COLUMN modelo_id INT UNSIGNED NOT NULL,
    DROP FOREIGN KEY IF EXISTS fk_vehiculos_marca,
    DROP INDEX IF EXISTS idx_vehiculos_marca,
    DROP COLUMN IF EXISTS marca_id,
    DROP COLUMN IF EXISTS modelo,
    DROP COLUMN IF EXISTS anio,
    ADD INDEX IF NOT EXISTS idx_vehiculos_modelo (modelo_id),
    ADD CONSTRAINT fk_vehiculos_modelo
        FOREIGN KEY (modelo_id) REFERENCES modelos_vehiculo(id);

-- ---------------------------------------------------------------------
-- 4. Stock calculado (nunca almacenado)
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_stock_modelos AS
SELECT mo.id                          AS modelo_id,
       ma.nombre                      AS marca,
       mo.modelo                      AS modelo,
       mo.version                     AS version,
       mo.anio                        AS anio,
       CAST(COALESCE(SUM(v.estado = 'Disponible'), 0) AS UNSIGNED) AS disponibles,
       CAST(COALESCE(SUM(v.estado = 'Vendido'), 0) AS UNSIGNED)    AS vendidos,
       COUNT(v.id)                    AS total
  FROM modelos_vehiculo mo
  JOIN marcas ma ON ma.id = mo.marca_id
  LEFT JOIN vehiculos v ON v.modelo_id = mo.id
 GROUP BY mo.id, ma.nombre, mo.modelo, mo.version, mo.anio;
