-- ============================================================
-- CAREXP — migración: foto por unidad + catálogo público
-- ============================================================
-- Agrega la ruta de la foto a cada unidad. La foto pertenece a la
-- UNIDAD (ese auto, con ese kilometraje), no al modelo: dos Versa
-- iguales pueden tener fotos distintas.
--
-- La ruta se guarda relativa a la raíz del sitio:
--   img/vehiculos/nissan-versa-2018-1.jpg
--
-- Ejecutar sobre una base carexp_db_3fn ya existente:
--   /opt/lampp/bin/mysql -u root carexp_db_3fn < db/migracion_imagenes.sql
-- ============================================================

ALTER TABLE vehiculos
    ADD COLUMN IF NOT EXISTS imagen VARCHAR(255) NULL AFTER precio;

-- Fotos de referencia de las unidades demo. Si ya tienen una foto
-- cargada, no se toca.
UPDATE vehiculos SET imagen = 'img/vehiculos/nissan-sedan-2017-1.jpg'
 WHERE codigo = 'CRX-2017-001' AND imagen IS NULL;

UPDATE vehiculos SET imagen = 'img/vehiculos/nissan-versa-2018-1.jpg'
 WHERE codigo = 'CRX-2018-014' AND imagen IS NULL;

UPDATE vehiculos SET imagen = 'img/vehiculos/volkswagen-vento-2016-1.jpg'
 WHERE codigo = 'CRX-2016-009' AND imagen IS NULL;

UPDATE vehiculos SET imagen = 'img/vehiculos/honda-city-2019-1.jpg'
 WHERE codigo = 'CRX-2019-021' AND imagen IS NULL;

SELECT codigo, imagen, estado FROM vehiculos ORDER BY codigo;
