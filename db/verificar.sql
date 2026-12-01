-- =====================================================================
-- CAREXP — auditoría rápida de la base
-- Pegar completo en phpMyAdmin (pestaña SQL) o correr con:
--   /opt/lampp/bin/mysql -u root < db/verificar.sql
--
-- Sirve para comprobar, después de usar el sitio, que lo que hiciste se
-- guardó bien y que las llaves foráneas no dejaron nada huérfano.
-- =====================================================================

USE carexp_db_3fn;

-- 1. Últimas solicitudes de contacto (lo que llega desde la portada).
SELECT s.folio,
       c.nombre,
       COALESCE(c.telefono, '(sin teléfono)') AS telefono,
       c.correo,
       COALESCE(v.codigo, '(sin preferencia)') AS vehiculo,
       s.canal,
       s.estado,
       s.creado_en
  FROM solicitudes s
  JOIN clientes c ON c.id = s.cliente_id
  LEFT JOIN vehiculos v ON v.id = s.vehiculo_id
 ORDER BY s.id DESC
 LIMIT 10;

-- 2. Ventas con todas las referencias resueltas (no hay texto repetido).
SELECT ve.folio,
       v.codigo AS vehiculo,
       CONCAT(ma.nombre, ' ', mo.modelo) AS modelo,
       c.nombre AS cliente,
       u.nombre AS vendedor,
       mp.nombre AS metodo_pago,
       ve.total,
       ve.fecha_venta
  FROM ventas ve
  JOIN vehiculos v ON v.id = ve.vehiculo_id
  JOIN modelos_vehiculo mo ON mo.id = v.modelo_id
  JOIN marcas ma ON ma.id = mo.marca_id
  JOIN clientes c ON c.id = ve.cliente_id
  JOIN usuarios u ON u.id = ve.vendedor_id
  JOIN metodos_pago mp ON mp.id = ve.metodo_pago_id
 ORDER BY ve.id DESC;

-- 3. Integridad: todas las filas deben dar 0.
SELECT 'solicitudes sin cliente'           AS chequeo, COUNT(*) AS filas
  FROM solicitudes s LEFT JOIN clientes c ON c.id = s.cliente_id
 WHERE c.id IS NULL
UNION ALL
SELECT 'ventas sin vendedor', COUNT(*)
  FROM ventas ve LEFT JOIN usuarios u ON u.id = ve.vendedor_id
 WHERE u.id IS NULL
UNION ALL
SELECT 'vehículos vendidos sin venta', COUNT(*)
  FROM vehiculos v LEFT JOIN ventas ve ON ve.vehiculo_id = v.id
 WHERE v.estado = 'Vendido' AND ve.id IS NULL
UNION ALL
SELECT 'ventas con vehículo aún disponible', COUNT(*)
  FROM ventas ve JOIN vehiculos v ON v.id = ve.vehiculo_id
 WHERE v.estado <> 'Vendido'
UNION ALL
SELECT 'clientes duplicados por correo', COUNT(*)
  FROM (SELECT correo FROM clientes GROUP BY correo HAVING COUNT(*) > 1) d;

-- 4. Lo mismo que muestra el panel (GET /api/ventas/resumen).
SELECT (SELECT COUNT(*) FROM solicitudes WHERE estado = 'En espera')  AS en_espera,
       (SELECT COUNT(*) FROM vehiculos WHERE estado = 'Disponible')   AS disponibles,
       (SELECT COUNT(*) FROM ventas WHERE DATE(fecha_venta) = CURDATE()) AS vendidos_hoy,
       (SELECT COALESCE(SUM(total), 0) FROM ventas
         WHERE DATE(fecha_venta) = CURDATE())                          AS total_hoy;

-- 5. Sesiones emitidas (la última es la tuya si acabás de entrar).
SELECT u.correo,
       u.rol,
       s.creado_en,
       s.expira_en,
       IF(s.expira_en > NOW(), 'vigente', 'vencida') AS estado
  FROM sesiones s
  JOIN usuarios u ON u.id = s.usuario_id
 ORDER BY s.id DESC
 LIMIT 5;

-- 6. Almacén: cuántas unidades hay de cada modelo (misma vista que usa
--    GET /api/almacen). Si un modelo tiene 0 disponibles, se agotó.
SELECT marca,
       CONCAT(modelo, IF(version = '', '', CONCAT(' · ', version)), ' ', anio) AS modelo,
       disponibles,
       vendidos,
       total
  FROM v_stock_modelos
 ORDER BY marca, modelo;
