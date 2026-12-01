-- =====================================================================
-- CAREXP — carexp_db_3fn
-- Esquema normalizado (3FN) alineado al contrato HTTP de api.js.
--
-- Pegar completo en la pestaña SQL de phpMyAdmin (XAMPP) y ejecutar.
-- DESTRUCTIVO: borra y recrea la base.
--
-- Convenciones de mapeo con el frontend (las aplica el backend PHP, no
-- la base):
--   vehiculos.codigo  -> vehiculo.id en el JSON  ("CRX-2018-014")
--   marcas.nombre || modelos_vehiculo.modelo || anio -> vehiculo.modelo
--   (la versión, si existe, se agrega como "· versión")
--   solicitudes.creado_en -> solicitudes.recibida ("Hace 12 min")
--   historial_taller.descripcion -> intervenciones[i].detalle
--   clientes.telefono NULL -> "—" en el JSON
-- =====================================================================

DROP DATABASE IF EXISTS carexp_db_3fn;
CREATE DATABASE carexp_db_3fn
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE carexp_db_3fn;

-- ---------------------------------------------------------------------
-- 1. Usuarios (credenciales y rol de autorización)
-- ---------------------------------------------------------------------
CREATE TABLE usuarios (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    nombre        VARCHAR(120) NOT NULL,
    correo        VARCHAR(150) NOT NULL,
    -- bcrypt = 60 chars, argon2id ~97: VARCHAR(255) sirve para ambos.
    -- Nunca SHA-256 sin sal (eso era el mock del navegador).
    password_hash VARCHAR(255) NOT NULL,
    rol           ENUM('cliente', 'vendedor', 'admin') NOT NULL DEFAULT 'cliente',
    creado_en     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_usuarios_correo UNIQUE (correo)
    -- La colación utf8mb4_unicode_ci hace el UNIQUE insensible a mayúsculas,
    -- igual que el login del frontend (que compara en minúsculas).
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 2. Sesiones activas (Bearer token emitido por el servidor)
-- ---------------------------------------------------------------------
CREATE TABLE sesiones (
    id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    usuario_id INT UNSIGNED NOT NULL,
    -- 32 bytes aleatorios en hex = 64 chars exactos (bin2hex(random_bytes(32))).
    -- Se guarda el token, nunca un JWT sin firmar generado en el cliente.
    token      CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    creado_en  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expira_en  DATETIME NOT NULL,
    CONSTRAINT uq_sesiones_token UNIQUE (token),
    CONSTRAINT fk_sesiones_usuario
        FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
        ON DELETE CASCADE,
    INDEX idx_sesiones_expira (expira_en)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 3. Clientes (la parte que compra; puede o no tener cuenta web)
-- ---------------------------------------------------------------------
CREATE TABLE clientes (
    id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    usuario_id INT UNSIGNED NULL,
    nombre     VARCHAR(120) NOT NULL,
    -- NULL permitido a propósito: "Contactar asesor" solo exige sesión,
    -- el formulario del frontend no pide teléfono.
    telefono   VARCHAR(30) NULL,
    correo     VARCHAR(150) NOT NULL,
    CONSTRAINT uq_clientes_usuario UNIQUE (usuario_id),
    CONSTRAINT uq_clientes_correo UNIQUE (correo),
    CONSTRAINT fk_clientes_usuario
        FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
        ON DELETE SET NULL
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 4. Catálogo de marcas
-- ---------------------------------------------------------------------
CREATE TABLE marcas (
    id     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(80) NOT NULL,
    CONSTRAINT uq_marcas_nombre UNIQUE (nombre)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 5. Catálogo de modelos: qué se vende, no cuántos hay
--    El stock NO se guarda: es COUNT de unidades disponibles por modelo
--    (vista v_stock_modelos). Un contador en columna se desincroniza.
-- ---------------------------------------------------------------------
CREATE TABLE modelos_vehiculo (
    id        INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    marca_id  INT UNSIGNED NOT NULL,
    -- Nombre base SIN marca y SIN año: "Versa", "Sedán".
    modelo    VARCHAR(100) NOT NULL,
    -- Acabado/versión opcional: "1.6L Automático". Vacío si no aplica.
    version   VARCHAR(80) NOT NULL DEFAULT '',
    anio      SMALLINT UNSIGNED NOT NULL,
    -- Ficha técnica del MODELO: todos los ejemplares de este año
    -- equipan y consumen lo mismo. NULL = no cargada todavía.
    motor       VARCHAR(60) NULL,
    transmision VARCHAR(60) NULL,
    traccion    VARCHAR(40) NULL,
    cilindros   TINYINT UNSIGNED NULL,
    rendimiento DECIMAL(4, 1) NULL,  -- km/L mixto
    CONSTRAINT uq_modelos_marca_modelo_version_anio
        UNIQUE (marca_id, modelo, version, anio),
    CONSTRAINT fk_modelos_marca
        FOREIGN KEY (marca_id) REFERENCES marcas(id),
    INDEX idx_modelos_marca (marca_id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 6. Vehículos: cada fila es UNA unidad física en el almacén
--    Dos Versa 2018 idénticos = dos filas con distinto código.
-- ---------------------------------------------------------------------
CREATE TABLE vehiculos (
    id        INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    -- Identificador de negocio usado por el frontend en las URLs
    -- (/api/vehiculos/CRX-2018-014) y en data-vehiculo-id.
    codigo    VARCHAR(30) NOT NULL,
    -- Qué modelo es esta unidad. La marca y el año viven en el modelo.
    modelo_id INT UNSIGNED NOT NULL,
    km        INT UNSIGNED NOT NULL DEFAULT 0,
    -- Precio de ESTA unidad: dos iguales pueden diferir por kilometraje.
    precio    DECIMAL(12, 2) NOT NULL,
    -- Foto de ESTA unidad, relativa a la raíz del sitio:
    -- 'img/vehiculos/nissan-versa-2018-1.jpg'. NULL = se usa el placeholder.
    imagen    VARCHAR(255) NULL,
    -- Condición y garantía son de ESTA unidad: dos autos del mismo
    -- año no tienen el mismo desgaste ni la misma cobertura.
    condicion ENUM('Seminuevo', 'Usado certificado', 'Usado')
              NOT NULL DEFAULT 'Seminuevo',
    garantia_meses TINYINT UNSIGNED NULL,
    estado    ENUM('Disponible', 'Vendido') NOT NULL DEFAULT 'Disponible',
    creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_vehiculos_codigo UNIQUE (codigo),
    CONSTRAINT fk_vehiculos_modelo
        FOREIGN KEY (modelo_id) REFERENCES modelos_vehiculo(id),
    INDEX idx_vehiculos_estado (estado),
    INDEX idx_vehiculos_modelo (modelo_id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 6b. Stock por modelo (calculado, no almacenado)
-- ---------------------------------------------------------------------
CREATE VIEW v_stock_modelos AS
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

-- ---------------------------------------------------------------------
-- 7. Historial de taller
-- ---------------------------------------------------------------------
CREATE TABLE historial_taller (
    id                      INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    vehiculo_id             INT UNSIGNED NOT NULL,
    fecha                   DATE NOT NULL,
    -- El frontend pinta "fecha · tipo: detalle".
    tipo                    VARCHAR(40) NOT NULL,
    descripcion             TEXT NOT NULL,
    kilometraje_intervencion INT UNSIGNED NULL,
    CONSTRAINT fk_historial_vehiculo
        FOREIGN KEY (vehiculo_id) REFERENCES vehiculos(id)
        ON DELETE CASCADE,
    INDEX idx_historial_vehiculo_fecha (vehiculo_id, fecha)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 8. Catálogo de métodos de pago
--    Los valores deben ser EXACTAMENTE los `value` del <select> de
--    vendedor.html: Contado | Transferencia | Tarjeta | Financiamiento.
-- ---------------------------------------------------------------------
CREATE TABLE metodos_pago (
    id     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(50) NOT NULL,
    CONSTRAINT uq_metodos_pago_nombre UNIQUE (nombre)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 9. Solicitudes de contacto (folio CTO-)
-- ---------------------------------------------------------------------
CREATE TABLE solicitudes (
    id                   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    folio                VARCHAR(30) NOT NULL,
    -- NULL = "Sin preferencia" (el panel ya contempla ese caso).
    vehiculo_id          INT UNSIGNED NULL,
    cliente_id           INT UNSIGNED NOT NULL,
    vendedor_asignado_id INT UNSIGNED NULL,
    canal                ENUM('web', 'telefono', 'presencial') NOT NULL DEFAULT 'web',
    -- 'En espera' es literal del frontend: el resumen cuenta ese valor
    -- y el botón "Atender" compara contra él.
    estado               ENUM('En espera', 'En atención', 'Atendida') NOT NULL DEFAULT 'En espera',
    creado_en            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_solicitudes_folio UNIQUE (folio),
    CONSTRAINT fk_solicitudes_vehiculo
        FOREIGN KEY (vehiculo_id) REFERENCES vehiculos(id)
        ON DELETE SET NULL,
    CONSTRAINT fk_solicitudes_cliente
        FOREIGN KEY (cliente_id) REFERENCES clientes(id),
    CONSTRAINT fk_solicitudes_vendedor
        FOREIGN KEY (vendedor_asignado_id) REFERENCES usuarios(id)
        ON DELETE SET NULL,
    INDEX idx_solicitudes_estado_fecha (estado, creado_en)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 10. Solicitudes de financiamiento (folio FIN-)
--    El frontend solo envía vehiculoId; enganche y plazo quedan NULL
--    hasta que un asesor los capture.
-- ---------------------------------------------------------------------
CREATE TABLE solicitudes_financiamiento (
    id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    folio        VARCHAR(30) NOT NULL,
    vehiculo_id  INT UNSIGNED NOT NULL,
    cliente_id   INT UNSIGNED NOT NULL,
    enganche     DECIMAL(12, 2) NULL,
    plazo_meses  SMALLINT UNSIGNED NULL,
    estado       ENUM('Recibida', 'En evaluación', 'Aprobada', 'Rechazada') NOT NULL DEFAULT 'Recibida',
    creado_en    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_fin_folio UNIQUE (folio),
    CONSTRAINT fk_fin_vehiculo
        FOREIGN KEY (vehiculo_id) REFERENCES vehiculos(id),
    CONSTRAINT fk_fin_cliente
        FOREIGN KEY (cliente_id) REFERENCES clientes(id),
    INDEX idx_fin_estado_fecha (estado, creado_en)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 11. Cotizaciones de seguro (folio SEG-)
--     El frontend NO envía cobertura: por eso es NULL.
-- ---------------------------------------------------------------------
CREATE TABLE cotizaciones_seguro (
    id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    folio       VARCHAR(30) NOT NULL,
    vehiculo_id INT UNSIGNED NOT NULL,
    cliente_id  INT UNSIGNED NOT NULL,
    cobertura   VARCHAR(80) NULL,
    creado_en   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_seg_folio UNIQUE (folio),
    CONSTRAINT fk_seg_vehiculo
        FOREIGN KEY (vehiculo_id) REFERENCES vehiculos(id),
    CONSTRAINT fk_seg_cliente
        FOREIGN KEY (cliente_id) REFERENCES clientes(id),
    INDEX idx_seg_fecha (creado_en)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 12. Ventas (folio VTA-)
--     vehiculo_id UNIQUE = un vehículo solo se vende una vez -> es lo
--     que respalda el 409 VEHICULO_NO_DISPONIBLE.
-- ---------------------------------------------------------------------
CREATE TABLE ventas (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    folio          VARCHAR(30) NOT NULL,
    vehiculo_id    INT UNSIGNED NOT NULL,
    solicitud_id   INT UNSIGNED NULL,
    cliente_id     INT UNSIGNED NOT NULL,
    vendedor_id    INT UNSIGNED NOT NULL,
    metodo_pago_id INT UNSIGNED NOT NULL,
    total          DECIMAL(12, 2) NOT NULL,
    fecha_venta    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_ventas_folio UNIQUE (folio),
    CONSTRAINT uq_ventas_vehiculo UNIQUE (vehiculo_id),
    CONSTRAINT uq_ventas_solicitud UNIQUE (solicitud_id),
    CONSTRAINT fk_ventas_vehiculo
        FOREIGN KEY (vehiculo_id) REFERENCES vehiculos(id),
    CONSTRAINT fk_ventas_solicitud
        FOREIGN KEY (solicitud_id) REFERENCES solicitudes(id)
        ON DELETE SET NULL,
    CONSTRAINT fk_ventas_cliente
        FOREIGN KEY (cliente_id) REFERENCES clientes(id),
    CONSTRAINT fk_ventas_vendedor
        FOREIGN KEY (vendedor_id) REFERENCES usuarios(id),
    CONSTRAINT fk_ventas_metodo_pago
        FOREIGN KEY (metodo_pago_id) REFERENCES metodos_pago(id),
    INDEX idx_ventas_fecha (fecha_venta)
) ENGINE=InnoDB;

-- =====================================================================
-- Datos semilla (los mismos del mock, para que el sitio arranque)
-- =====================================================================

-- Contraseñas: bcrypt de Carexp2026 / Vende2026 / Admin2026
INSERT INTO usuarios (nombre, correo, password_hash, rol) VALUES
  ('María Fernanda López', 'cliente@carexp.mx',
   '$2y$10$SdxV52YgV3syMIbxfAFR8.pbakjgflX3YKyXhtrsECphsIkGwAdhC', 'cliente'),
  ('Luis Alberto Ramos', 'vendedor@carexp.mx',
   '$2y$10$G4oLd1btlodB4vgAqEzUhe3XpesNUAxa0ddpcz1K0jLXR8.szBpF.', 'vendedor'),
  ('Carmen Díaz', 'admin@carexp.mx',
   '$2y$10$IAMasp6Upd.IsmgzX5PbD.657SenSvS0K3wGfmEBlJthdrc28rs52', 'admin');

INSERT INTO marcas (nombre) VALUES ('Nissan'), ('Volkswagen'), ('Honda');

INSERT INTO modelos_vehiculo
  (marca_id, modelo, version, anio, motor, transmision, traccion, cilindros, rendimiento)
VALUES
  (1, 'Sedán', '1.6L Automático', 2017, '1.6L 4 Cilindros', 'Automática 6 Vel', 'Delantera (FWD)', 4, 16.0),
  (1, 'Versa', '',                2018, '1.6L 4 Cilindros', 'CVT',              'Delantera (FWD)', 4, 16.5),
  (2, 'Vento', '',                2016, '1.4L TSI',         'DSG 7 Vel',        'Delantera (FWD)', 4, 15.0),
  (3, 'City',  '',                2019, '1.5L 4 Cilindros', 'CVT',              'Delantera (FWD)', 4, 17.0);

INSERT INTO vehiculos (codigo, modelo_id, km, precio, imagen, condicion, garantia_meses) VALUES
  ('CRX-2017-001', 1, 85000, 125000.00, 'img/vehiculos/nissan-sedan-2017-1.jpg',      'Seminuevo', 6),
  ('CRX-2018-014', 2, 62000, 140000.00, 'img/vehiculos/nissan-versa-2018-1.jpg',      'Seminuevo', 6),
  ('CRX-2016-009', 3, 98000, 115000.00, 'img/vehiculos/volkswagen-vento-2016-1.jpg',  'Usado',     3),
  ('CRX-2019-021', 4, 48000, 168000.00, 'img/vehiculos/honda-city-2019-1.jpg',        'Seminuevo', 6);

INSERT INTO clientes (usuario_id, nombre, telefono, correo) VALUES
  (1, 'María Fernanda López', NULL,            'cliente@carexp.mx'),
  (NULL, 'Jorge Ramírez',     '55 5550 0187',  'jorge.ramirez@correo.com'),
  (NULL, 'Ana Sofía Torres',  '55 5550 0233',  'ana.torres@correo.com');

INSERT INTO solicitudes (folio, vehiculo_id, cliente_id, estado) VALUES
  ('CTO-001042', 2, 1, 'En espera'),
  ('CTO-001041', 3, 2, 'En espera'),
  ('CTO-001039', 1, 3, 'En espera');

INSERT INTO historial_taller (vehiculo_id, fecha, tipo, descripcion, kilometraje_intervencion) VALUES
  (1, '2026-08-12', 'Diagnóstico', 'Inspección mecánica aprobada',          84000),
  (1, '2026-08-20', 'Reparación',  'Cambio de balatas y afinación',         85000);

INSERT INTO metodos_pago (nombre) VALUES
  ('Contado'), ('Transferencia'), ('Tarjeta'), ('Financiamiento');

-- =====================================================================
-- Usuario de aplicación con privilegios mínimos.
-- La API NO se conecta como root. Credenciales en api/config.php
-- (sobreescribibles con CAREXP_DB_USER / CAREXP_DB_PASS).
-- Si tu instalación no permite CREATE USER, creá el usuario a mano.
-- =====================================================================
CREATE USER IF NOT EXISTS 'carexp_app'@'localhost' IDENTIFIED BY 'carexp_2026_local';
GRANT SELECT, INSERT, UPDATE, DELETE ON carexp_db_3fn.* TO 'carexp_app'@'localhost';
FLUSH PRIVILEGES;
