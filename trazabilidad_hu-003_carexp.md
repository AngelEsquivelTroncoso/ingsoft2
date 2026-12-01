# Trazabilidad HU-003 → UML → Base de datos → Código → Pruebas

**Proyecto:** CAREXP — concesionaria de seminuevos
**Historia evaluada:** HU-003 · Registrar la venta de un vehículo con control atómico de inventario y cierre de la solicitud
**Stack real:** HTML/CSS/JS sin framework · API PHP 8.2 con PDO · MySQL/MariaDB 10.4
**Fecha:** noviembre de 2026

---

## 0. Alcance y cómo reproducir

Este documento recorre las cinco etapas que pide la consigna, siempre sobre el sistema **que existe en el repositorio**:

```
HISTORIA DE USUARIO → DIAGRAMAS UML → BASE DE DATOS → PROGRAMACIÓN → PRUEBAS
```

Ninguna sección describe código hipotético. Cada nombre de función, columna y archivo citado se puede abrir en el proyecto.

| Paso | Recurso |
|---|---|
| Levantar el servidor | `php -S localhost:8000 router.php` (desde la raíz del proyecto) |
| Pruebas de integración de esta HU | `node --test tests/hu-003.test.mjs` |
| Pruebas del contrato de la API (mock en memoria) | `node verify-api.mjs` |

---

## 1. Historia de usuario

### 1.1 Ficha

| Campo | Valor |
|---|---|
| **ID / Título** | HU-003 · Registrar la venta con control atómico de inventario y cierre de la solicitud |
| **Épica** | Gestión comercial del panel de vendedor |
| **Estimación** | 5 puntos (≈ 1 día de trabajo) |
| **Prioridad** | Alta — sin esta historia no se puede cobrar ni descontar stock |

### 1.2 Redacción (formato Rol – Acción – Beneficio)

> **Como** asesor de ventas autenticado (rol `vendedor` o `admin`),
> **quiero** registrar desde el panel la venta de un vehículo indicando los datos del cliente, el método de pago y —opcionalmente— la solicitud que la originó,
> **para** que el vehículo salga del inventario disponible, la solicitud quede cerrada y quede un folio `VTA-` auditable junto con el importe cobrado.

### 1.3 Criterios de aceptación (Gherkin)

**CA-1 · Venta exitosa**

```gherkin
Dado un vehículo con estado "Disponible" y precio de catálogo 250 000
Y una sesión válida con rol "vendedor"
Cuando el asesor envía POST /api/ventas/nueva con vehiculoId, solicitudId nulo
     y cliente { nombre, telefono, correo, metodoPago: "Transferencia" }
Entonces la API responde 201
Y devuelve un folio que cumple el patrón VTA-\d{6}
Y el total de la venta es 250 000, tomado del catálogo y no del formulario
Y el vehículo pasa a estado "Vendido"
Y GET /api/ventas/resumen incrementa vendidosHoy y totalHoy
Y el panel muestra el modal de confirmación con folio, vehículo, cliente, pago y total
```

**CA-2 · Datos incompletos (sin efectos colaterales)**

```gherkin
Dado un vehículo "Disponible"
Cuando el asesor envía el formulario sin nombre, teléfono, correo ni método de pago
Entonces la API responde 400 con código "DATOS_INCOMPLETOS"
Y el mensaje es "Faltan datos del cliente. Corrígelos y vuelve a intentar."
Y el cuerpo trae un mapa "errores" con una entrada por campo
     (nombre, telefono, correo, metodoPago)
Y el vehículo sigue en estado "Disponible"
```

**CA-3 · Unidad ya vendida**

```gherkin
Dado un vehículo que ya fue vendido
Cuando el asesor intenta registrar otra venta de esa misma unidad
Entonces la API responde 409 con código "VEHICULO_NO_DISPONIBLE"
Y el mensaje incluye "El {modelo} ya fue vendido"
Y no se crea una segunda fila en ventas
```

**CA-4 · Control de acceso**

```gherkin
Cuando se envía POST /api/ventas/nueva sin cabecera Authorization
Entonces responde 401 "SIN_SESION"

Cuando se envía con un token que no existe
Entonces responde 401 "SESION_INVALIDA"

Cuando se envía con el token de un usuario de rol "cliente"
Entonces responde 403 "ACCESO_DENEGADO"
Y en los tres casos el vehículo permanece "Disponible"
```

**CA-5 · Cierre de la solicitud vinculada**

```gherkin
Dada una solicitud en estado "En espera" asociada al vehículo
Cuando el asesor registra la venta indicando ese solicitudId
Entonces la solicitud pasa a estado "Atendida"
Y se le asigna vendedor_asignado_id si aún no lo tenía
Y deja de aparecer en la cola pendiente de GET /api/solicitudes
```

**CA-6 · Método de pago inválido (caso borde)**

```gherkin
Cuando el asesor envía un método de pago que no existe en metodos_pago
Entonces la API responde 400 "DATOS_INCOMPLETOS"
Y el mensaje es "Método de pago no reconocido."
Y el cuerpo trae errores.metodoPago
Y el vehículo permanece "Disponible"
```

### 1.4 Verificación de calidad (INVEST)

| Criterio | ¿Cumple? | Justificación |
|---|---|---|
| **I**ndependiente | Sí | Es autocontenida: solo presupone un usuario y un vehículo cargados, no otra historia en construcción. |
| **N**egociable | Sí | El alcance se acotó en diálogo: el método de pago se envía por **nombre** (no por id) y la solicitud es **opcional**. Esas decisiones quedaron fijadas en los CA, no en la redacción. |
| **V**aliosa | Sí | Es el punto donde el cliente paga. Sin esta historia no hay ingreso, no baja el stock ni se cierra el ciclo de la solicitud. |
| **E**stimable | Sí | 5 puntos: una función de ruta (≈100 líneas), un formulario con su flujo de confirmación y un arnés de pruebas de integración. |
| **S**mall | Sí | Un endpoint, una función de UI, un test. Cabe en un sprint. |
| **T**esteable | Sí | Seis casos automatizados en `tests/hu-003.test.mjs`, uno por criterio de aceptación (ver §5). |

---

## 2. Diagramas UML

### 2.1 Modelo de dominio (clases ↔ tablas)

Cada clase corresponde a una tabla. Los nombres de atributos son los de las columnas, en camelCase.

```mermaid
classDiagram
    direction LR

    class Marca {
        +int id
        +string nombre
    }
    class ModeloVehiculo {
        +int id
        +int marcaId
        +string modelo
        +string version
        +int anio
        +string motor
        +decimal rendimiento
    }
    class Vehiculo {
        +int id
        +string codigo
        +int modeloId
        +int km
        +decimal precio
        +string estado
        +string condicion
        +int garantiaMeses
    }
    class Usuario {
        +int id
        +string nombre
        +string correo
        +string rol
    }
    class Cliente {
        +int id
        +int usuarioId
        +string nombre
        +string telefono
        +string correo
    }
    class Solicitud {
        +int id
        +string folio
        +int vehiculoId
        +int clienteId
        +int vendedorAsignadoId
        +string estado
    }
    class MetodoPago {
        +int id
        +string nombre
    }
    class Venta {
        +int id
        +string folio
        +int vehiculoId
        +int solicitudId
        +int clienteId
        +int vendedorId
        +int metodoPagoId
        +decimal total
        +datetime fechaVenta
    }

    Marca "1" --> "0..*" ModeloVehiculo : produce
    ModeloVehiculo "1" --> "0..*" Vehiculo : se ejemplariza
    Vehiculo "1" --> "0..1" Venta : se vende en
    Vehiculo "1" --> "0..*" Solicitud : es preferido en
    Usuario "1" --> "0..1" Cliente : se identifica como
    Usuario "1" --> "0..*" Venta : registra
    Usuario "1" --> "0..*" Solicitud : atiende
    Cliente "1" --> "0..*" Solicitud : genera
    Cliente "1" --> "0..*" Venta : compra
    MetodoPago "1" --> "0..*" Venta : clasifica
    Solicitud "1" --> "0..1" Venta : origina
```

La cardinalidad `Vehiculo 1 → 0..1 Venta` no es un detalle de dibujo: la restricción `UNIQUE(vehiculo_id)` de la tabla `ventas` es la que garantiza que un auto se venda una sola vez. El `0..1` del lado de `Solicitud` refleja que `ventas.solicitud_id` es `NULL` cuando la venta es directa.

### 2.2 Diagrama de secuencia · `POST /api/ventas/nueva`

```mermaid
sequenceDiagram
    autonumber
    actor V as Asesor
    participant UI as PanelVendedorUI
    participant FR as index.php
    participant R as ventas_nueva()
    participant A as lib/auth.php
    participant D as lib/dominio.php
    participant DB as MySQL

    V->>UI: envía el formulario de venta
    UI->>UI: limpiarErrores() y deshabilita el botón
    UI->>FR: POST /api/ventas/nueva (Bearer token)
    FR->>FR: usuarioPorToken(token)
    FR->>R: ventas_nueva(Contexto)
    R->>A: exigirSesion(usuario, envioToken)
    alt sin token o token vencido
        A-->>UI: 401 SIN_SESION / SESION_INVALIDA
    end
    R->>A: exigirRol(usuario, ['vendedor','admin'])
    alt rol cliente
        A-->>UI: 403 ACCESO_DENEGADO
    end
    R->>R: validar cuerpo
    alt faltan datos
        R-->>UI: 400 DATOS_INCOMPLETOS + errores{}
    end
    R->>DB: BEGIN
    R->>DB: SELECT ... FROM vehiculos WHERE codigo = ? FOR UPDATE
    alt no existe
        R->>DB: ROLLBACK
        R-->>UI: 404 VEHICULO_NO_ENCONTRADO
    end
    alt estado = Vendido
        R->>DB: ROLLBACK
        R-->>UI: 409 VEHICULO_NO_DISPONIBLE
    end
    R->>DB: SELECT id FROM metodos_pago WHERE nombre = ?
    alt método inexistente
        R->>DB: ROLLBACK
        R-->>UI: 400 DATOS_INCOMPLETOS
    end
    R->>D: clienteParaVenta(nombre, telefono, correo)
    R->>D: folioUnico(PDO, 'VTA', 'ventas')
    R->>DB: INSERT INTO ventas (...)
    R->>DB: UPDATE vehiculos SET estado = 'Vendido'
    R->>DB: UPDATE solicitudes SET estado = 'Atendida'
    R->>DB: COMMIT
    R-->>UI: 201 { ok, venta: { folio, vehiculo, cliente, metodoPago, total } }
    UI->>UI: llenar modal de confirmación
    UI-->>V: muestra folio y total
```

El `alt` de los errores no es decorativo: cada rama sale con `ROLLBACK` y con un código distinto, lo que se verifica en §5 (casos 2, 3, 4 y borde).

### 2.3 Componentes · módulos reales del backend

Los nodos son archivos que existen; el texto entre paréntesis son las funciones públicas de cada uno.

```mermaid
flowchart TD
    UI["PanelVendedorUI<br/>vendedor.html (JS inline)<br/>registrarVenta(), marcarErrores()"]
    FR["Front controller<br/>api/index.php<br/>tabla de rutas, CORS, dispatch"]

    subgraph capa_rutas["api/rutas"]
        RV["ventas.php<br/>ventas_nueva(), ventas_resumen()"]
        RA["auth.php<br/>auth_login(), auth_sesion()"]
    end

    subgraph capa_lib["api/lib"]
        LHTTP["http.php<br/>json(), error(), cuerpoJson()"]
        LAUTH["auth.php<br/>exigirSesion(), exigirRol()"]
        LDOM["dominio.php<br/>vehiculoPorCodigo(), nombreModelo(),<br/>clienteParaVenta(), folioUnico()"]
        LDB["db.php<br/>pdo()"]
    end

    DB[("MySQL<br/>carexp_db_3fn")]

    UI -->|"fetch POST /api/ventas/nueva"| FR
    FR --> RV
    FR --> RA
    RV --> LAUTH
    RV --> LDOM
    RV --> LHTTP
    RA --> LHTTP
    LDOM --> LDB
    LDB --> DB
```

### 2.4 Correspondencia UML ↔ código

| Elemento del diagrama | Implementación real |
|---|---|
| `PanelVendedorUI` | El bloque `<script>` de `vendedor.html`: `registrarVenta()` (1296), `marcarErrores()` (1280), `limpiarErrores()` (1272), `sesionExpirada()` |
| `index.php` (front controller) | `api/index.php`: array `$rutas` + `regexDeRuta()` + dispatch |
| `ventas_nueva()` | `api/rutas/ventas.php:38-186` |
| `exigirSesion()` / `exigirRol()` | `api/lib/auth.php:60` y `:74` |
| `clienteParaVenta()` / `folioUnico()` / `vehiculoPorCodigo()` / `nombreModelo()` | `api/lib/dominio.php:349`, `:374`, `:78`, `:21` |
| `json()` / `error()` | `api/lib/http.php` |
| `pdo()` | `api/lib/db.php` |

No hay clases en el sentido de la programación orientada a objetos: el backend es **PHP modular por funciones con un `Contexto` inmutable**. La trazabilidad se da a nivel de **módulo y función**, que es la unidad de diseño real del sistema. Inventar clases que no existen rompería el criterio de trazabilidad, que es precisamente el que se evalúa.

---

## 3. Base de datos

La HU involucra nueve de las doce tablas. El esquema completo (con `historial_taller`, `solicitudes_financiamiento` y `cotizaciones_seguro`) vive en `db/carexp_db_3fn.sql`; acá va el subconjunto que sostiene esta historia, tal como está creado en MySQL.

```sql
CREATE TABLE usuarios (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nombre        VARCHAR(120) NOT NULL,
  correo        VARCHAR(150) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  rol           ENUM('cliente','vendedor','admin') NOT NULL DEFAULT 'cliente',
  creado_en     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_usuarios_correo (correo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sesiones (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  usuario_id INT UNSIGNED NOT NULL,
  token      CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  creado_en  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expira_en  DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sesiones_token (token),
  KEY idx_sesiones_expira (expira_en),
  CONSTRAINT fk_sesiones_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE clientes (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  usuario_id INT UNSIGNED NULL,
  nombre     VARCHAR(120) NOT NULL,
  telefono   VARCHAR(30) NULL,
  correo     VARCHAR(150) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_clientes_correo (correo),
  UNIQUE KEY uq_clientes_usuario (usuario_id),
  CONSTRAINT fk_clientes_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE marcas (
  id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nombre VARCHAR(80) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_marcas_nombre (nombre)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE modelos_vehiculo (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  marca_id    INT UNSIGNED NOT NULL,
  modelo      VARCHAR(100) NOT NULL,
  version     VARCHAR(80) NOT NULL DEFAULT '',
  anio        SMALLINT UNSIGNED NOT NULL,
  motor       VARCHAR(60) NULL,
  transmision VARCHAR(60) NULL,
  traccion    VARCHAR(40) NULL,
  cilindros   TINYINT UNSIGNED NULL,
  rendimiento DECIMAL(4,1) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_modelos_marca_modelo_version_anio (marca_id, modelo, version, anio),
  KEY idx_modelos_marca (marca_id),
  CONSTRAINT fk_modelos_marca FOREIGN KEY (marca_id) REFERENCES marcas (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE vehiculos (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  codigo         VARCHAR(30) NOT NULL,
  modelo_id      INT UNSIGNED NOT NULL,
  km             INT UNSIGNED NOT NULL DEFAULT 0,
  precio         DECIMAL(12,2) NOT NULL,
  imagen         VARCHAR(255) NULL,
  estado         ENUM('Disponible','Vendido') NOT NULL DEFAULT 'Disponible',
  creado_en      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  condicion      ENUM('Seminuevo','Usado certificado','Usado') NOT NULL DEFAULT 'Seminuevo',
  garantia_meses TINYINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_vehiculos_codigo (codigo),
  KEY idx_vehiculos_estado (estado),
  KEY idx_vehiculos_modelo (modelo_id),
  CONSTRAINT fk_vehiculos_modelo FOREIGN KEY (modelo_id) REFERENCES modelos_vehiculo (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE metodos_pago (
  id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nombre VARCHAR(50) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_metodos_pago_nombre (nombre)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE solicitudes (
  id                   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  folio                VARCHAR(30) NOT NULL,
  vehiculo_id          INT UNSIGNED NULL,
  cliente_id           INT UNSIGNED NOT NULL,
  vendedor_asignado_id INT UNSIGNED NULL,
  canal                ENUM('web','telefono','presencial') NOT NULL DEFAULT 'web',
  estado               ENUM('En espera','En atención','Atendida') NOT NULL DEFAULT 'En espera',
  creado_en            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_solicitudes_folio (folio),
  KEY idx_solicitudes_estado (estado, creado_en),
  CONSTRAINT fk_solicitudes_vehiculo FOREIGN KEY (vehiculo_id)
    REFERENCES vehiculos (id) ON DELETE SET NULL,
  CONSTRAINT fk_solicitudes_cliente FOREIGN KEY (cliente_id) REFERENCES clientes (id),
  CONSTRAINT fk_solicitudes_vendedor FOREIGN KEY (vendedor_asignado_id)
    REFERENCES usuarios (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE ventas (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  folio          VARCHAR(30) NOT NULL,
  vehiculo_id    INT UNSIGNED NOT NULL,
  solicitud_id   INT UNSIGNED NULL,
  cliente_id     INT UNSIGNED NOT NULL,
  vendedor_id    INT UNSIGNED NOT NULL,
  metodo_pago_id INT UNSIGNED NOT NULL,
  total          DECIMAL(12,2) NOT NULL,
  fecha_venta    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ventas_folio (folio),
  UNIQUE KEY uq_ventas_vehiculo (vehiculo_id),
  UNIQUE KEY uq_ventas_solicitud (solicitud_id),
  KEY idx_ventas_fecha (fecha_venta),
  CONSTRAINT fk_ventas_vehiculo FOREIGN KEY (vehiculo_id) REFERENCES vehiculos (id),
  CONSTRAINT fk_ventas_solicitud FOREIGN KEY (solicitud_id)
    REFERENCES solicitudes (id) ON DELETE SET NULL,
  CONSTRAINT fk_ventas_cliente FOREIGN KEY (cliente_id) REFERENCES clientes (id),
  CONSTRAINT fk_ventas_vendedor FOREIGN KEY (vendedor_id) REFERENCES usuarios (id),
  CONSTRAINT fk_ventas_metodo FOREIGN KEY (metodo_pago_id) REFERENCES metodos_pago (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 3.1 Restricciones que implementan los criterios de aceptación

| Criterio | Restricción de la base | Consecuencia |
|---|---|---|
| CA-1 folio único | `UNIQUE KEY uq_ventas_folio (folio)` | Dos ventas no pueden compartir folio |
| CA-3 una venta por unidad | `UNIQUE KEY uq_ventas_vehiculo (vehiculo_id)` | La segunda venta del mismo auto falla en el motor, no solo en el código |
| CA-5 una venta por solicitud | `UNIQUE KEY uq_ventas_solicitud (solicitud_id)` | La misma solicitud no genera dos ventas |
| CA-1 total histórico | `total DECIMAL(12,2) NOT NULL` | El importe no se recalcula si cambia el precio del catálogo |
| CA-4 rol autorizado | `rol ENUM('cliente','vendedor','admin')` | El rol se valida contra un dominio cerrado |
| Integridad | 7 claves foráneas | No hay venta sin vehículo, cliente, vendedor ni método de pago válidos |

---

## 4. Programación

### 4.1 Lado cliente · `vendedor.html`

```js
// vendedor.html:1296
async function registrarVenta(evento) {
  evento.preventDefault();
  limpiarErrores();
  mostrarEstado($("formStatus"), "loading", "Verificando datos y disponibilidad del vehículo…");

  const datos = {
    vehiculoId: $("vehiculoId").value,
    solicitudId: $("solicitudId").value || null,
    cliente: {
      nombre: $("nombre").value,
      telefono: $("telefono").value,
      correo: $("correo").value,
      metodoPago: $("metodoPago").value,
    },
  };

  try {
    const r = await API.peticion("/ventas/nueva", { method: "POST", datos });

    // Éxito: modal de confirmación + formulario limpio
    $("modalFolio").textContent = r.venta.folio;
    $("modalVehiculo").textContent = r.venta.vehiculo;
    $("modalCliente").textContent = r.venta.cliente;
    $("modalPago").textContent = r.venta.metodoPago;
    $("modalTotal").textContent = moneda(r.venta.total) + " MXN";

    $("ventaForm").reset();
    $("solicitudId").value = "";
    ocultarEstado($("formStatus"));
    $("confirmModal").showModal();

    await Promise.all([cargarVehiculos(), cargarSolicitudes(), cargarResumen()]);
  } catch (error) {
    if (sesionExpirada(error)) return;

    if (error.status === 400) {
      // El servidor validó: se pintan sus errores campo por campo.
      mostrarEstado($("formStatus"), "error", error.message);
      marcarErrores(error.detalle.errores);
    } else if (error.status === 409) {
      mostrarEstado($("formStatus"), "error", error.message);
      await cargarVehiculos();
      await cargarResumen();
    }
  } finally {
    boton.disabled = false;
    boton.innerHTML = contenido;
  }
}
```

Decisiones visibles en el código:

- **La validación no está duplicada en el navegador.** El cliente envía y, ante un `400`, `marcarErrores(error.detalle.errores)` pinta cada mensaje en su campo (`vendedor.html:1280`). Una sola fuente de verdad: el servidor.
- `solicitudId` viaja como `null` cuando el campo está vacío: el backend distingue «sin solicitud» de «solicitud 0».
- `metodoPago` se envía por **nombre** (`"Transferencia"`), no por id. El id lo resuelve el servidor: el navegador no tiene por qué conocer identificadores internos.
- **El total no se envía.** Si el cliente pudiera mandar el precio, podría vender un auto de 250 000 por 1 peso.
- Tras el `201`, tres cargas en paralelo (`Promise.all`) refrescan catálogo, cola de solicitudes y métricas: el panel no queda mostrando datos viejos.

### 4.2 Lado servidor · `api/rutas/ventas.php`

**a) Autorización antes de leer el cuerpo** (`ventas.php:40-41`):

```php
exigirSesion($c->usuario, $c->envioToken);
exigirRol($c->usuario, ['vendedor', 'admin']);
```

**b) Validación con un error por campo** (`ventas.php:53-76`):

```php
$errores = [];
if ($vehiculoId === '') { $errores['vehiculoId'] = 'Selecciona un vehículo.'; }
if ($nombre === '')     { $errores['nombre']     = 'Ingresa el nombre del cliente.'; }
if ($telefono === '')   { $errores['telefono']   = 'Ingresa un teléfono de contacto.'; }
if ($correo === '')     { $errores['correo']     = 'Ingresa el correo electrónico.'; }
if ($metodoPago === '') { $errores['metodoPago'] = 'Elige un método de pago.'; }

if ($errores !== []) {
    error(400, 'DATOS_INCOMPLETOS',
          'Faltan datos del cliente. Corrígelos y vuelve a intentar.',
          ['errores' => $errores]);
}
```

Las claves del mapa `errores` son las mismas que usa el formulario para pintar el mensaje debajo de cada campo: un solo contrato entre las dos capas.

**c) Transacción con bloqueo pesimista** (`ventas.php:88-111`):

```php
$pdo->beginTransaction();

$bloqueo = $pdo->prepare('SELECT id, estado FROM vehiculos WHERE codigo = :codigo FOR UPDATE');
$bloqueo->execute(['codigo' => $vehiculoId]);
$vehiculo = $bloqueo->fetch();

if ($vehiculo === false) { $fallar($pdo, 404, 'VEHICULO_NO_ENCONTRADO', '...'); }

$ficha  = vehiculoPorCodigo($pdo, $vehiculoId);
$modelo = nombreModelo($ficha);

if ($ficha['estado'] === 'Vendido') {
    $fallar($pdo, 409, 'VEHICULO_NO_DISPONIBLE',
            "El {$modelo} ya fue vendido. Se canceló el registro; elige otro vehículo.");
}
```

`FOR UPDATE` serializa a dos vendedores que intenten vender el mismo auto al mismo tiempo: el segundo espera, ve el estado ya cambiado y recibe 409.

**d) Éxito atómico** (`ventas.php:136-162`):

```php
$pdo->prepare(
    'INSERT INTO ventas
        (folio, vehiculo_id, solicitud_id, cliente_id, vendedor_id, metodo_pago_id, total)
     VALUES (:folio, :vehiculo, :solicitud, :cliente, :vendedor, :metodo, :total)'
)->execute([... 'total' => $ficha['precio']]);

$pdo->prepare("UPDATE vehiculos SET estado = 'Vendido' WHERE id = :id")
    ->execute(['id' => (int) $vehiculo['id']]);

if ($solicitud !== null) {
    $pdo->prepare(
        "UPDATE solicitudes SET estado = 'Atendida',
                vendedor_asignado_id = COALESCE(vendedor_asignado_id, :vendedor)
          WHERE id = :id"
    )->execute([...]);
}

$pdo->commit();
```

**e) Carrera perdida a nivel base** (`ventas.php:163-174`):

```php
} catch (PDOException $e) {
    if ($pdo->inTransaction()) { $pdo->rollBack(); }

    if ($e->getCode() === '23000') {   // uq_ventas_vehiculo / uq_ventas_solicitud
        error(409, 'VEHICULO_NO_DISPONIBLE', 'Otro vendedor registró este vehículo primero. Elige otro.');
    }
    throw $e;
}
```

### 4.3 Calidad del código

El backend no usa clases ni framework: usa **funciones puras sobre un `Contexto`** y separa responsabilidades en módulos. La evaluación de «código limpio» se sostiene en hechos verificables, no en etiquetas:

| Principio | Evidencia en este código |
|---|---|
| Responsabilidad única | `http.php` (protocolo), `db.php` (conexión), `auth.php` (sesión), `dominio.php` (reglas de negocio), `rutas/*.php` (casos de uso). `ventas_nueva()` solo orquesta. |
| Sin duplicidad | La respuesta de error se centraliza en `error()`; el rollback, en la closure `$fallar`. Cinco ramas de error comparten el mismo camino. |
| Nombres expresivos | `$fallar`, `$bloqueo`, `$ficha`, `$modelo`, `$solicitud`, `$metodo`; funciones como `clienteParaVenta`, `folioUnico`, `telefonoUtil`. |
| Manejo de excepciones | `try/catch` con rollback garantizado; `PDOException` 23000 traducida a 409; el resto se propaga al front controller, que responde 500 sin filtrar detalles (`display_errors=0`). |
| Seguridad | Sentencias preparadas con `ATTR_EMULATE_PREPARES=false` (separación real entre SQL y datos), `password_verify()` con `PASSWORD_DEFAULT`, token de 32 bytes aleatorios, sesión con vencimiento. |
| Efectos acotados | El alta de rutas es una entrada en la tabla de `index.php`: agregar un endpoint no toca el código existente. |

Un detalle que vale como ejemplo de defensa en profundidad: el formulario precarga el teléfono con `—` cuando el cliente no lo dejó. El backend no confía en eso y lo normaliza con `telefonoUtil()` (convierte `—` en vacío) para que un guion no pase como teléfono válido.

---

## 5. Pruebas

### 5.1 Arnés de integración

Archivo: `tests/hu-003.test.mjs`. Golpea la **API PHP real** por HTTP (no el mock) y verifica los efectos en MySQL.

```bash
node --test tests/hu-003.test.mjs
```

Cada caso crea su propia unidad con el prefijo `CRX-HU003-` y un correo `hu003-prueba@carexp.mx`; antes y después de la corrida se limpian los fixtures por SQL, de modo que el arnés es idempotente y no toca los datos de demostración.

### 5.2 Resultado de la ejecución

```
▶ HU-003 · Registrar venta con control atómico de inventario
  ✔ escenario 1: registra la venta, emite folio VTA- y marca la unidad Vendido (64.1ms)
  ✔ escenario 2: rechaza datos incompletos y no deja rastro en el inventario (47.2ms)
  ✔ escenario 3: impide vender dos veces la misma unidad (409) (55.8ms)
  ✔ escenario 4: exige sesión de vendedor o admin (401 y 403) (55.2ms)
  ✔ caso borde: rechaza un método de pago que no está en el catálogo (56.1ms)
  ✔ cierra la solicitud vinculada y le asigna el vendedor (111.9ms)
✔ HU-003 · Registrar venta con control atómico de inventario (660.3ms)
ℹ tests 6
ℹ pass 6
ℹ fail 0
```

### 5.3 Qué comprueba cada caso

| Criterio | Caso de prueba | Aserciones principales |
|---|---|---|
| CA-1 | `escenario 1` | `201`; folio contra `/^VTA-\d{6}$/`; `total` igual al precio del catálogo; `GET /vehiculos/{codigo}` devuelve `Vendido`; `vendidosHoy` y `totalHoy` crecieron |
| CA-2 | `escenario 2` | `400 DATOS_INCOMPLETOS`; mensaje exacto; `Object.keys(errores)` == `correo, metodoPago, nombre, telefono`; la unidad sigue `Disponible` (atomicidad) |
| CA-3 | `escenario 3` | segunda venta → `409`; mensaje contiene «ya fue vendido»; la unidad no aparece en `/vehiculos/disponibles` |
| CA-4 | `escenario 4` | sin token → `401 SIN_SESION`; token falso → `401 SESION_INVALIDA`; token de cliente → `403 ACCESO_DENEGADO`; la unidad sigue `Disponible` |
| CA-6 | `caso borde` | `400`; mensaje «Método de pago no reconocido.»; `errores.metodoPago` presente |
| CA-5 | cierre de solicitud | la solicitud nace `En espera`, deja de aparecer en `/solicitudes` y en la base queda `Atendida` con `vendedor_asignado_id` no nulo |

### 5.4 Cobertura complementaria

`node verify-api.mjs` valida 31 casos del **contrato** de la API (formas de respuesta, códigos y mensajes) contra el mock en memoria. Ese arnés protege el frontend de una regresión del contrato; `tests/hu-003.test.mjs` protege la historia de una regresión del comportamiento real. Son complementarios: el primero es rápido y determinista, el segundo es la evidencia funcional que exige la rúbrica.

---

## 6. Matriz de trazabilidad

| Criterio de aceptación | Elemento UML | Tabla · columna | Código (archivo:línea) | Prueba |
|---|---|---|---|---|
| CA-1 venta registrada | `Venta`, `ventas_nueva()` | `ventas.folio`, `ventas.total`, `ventas.fecha_venta` | `api/rutas/ventas.php:136-148`, `:176-185` | escenario 1 |
| CA-1 folio `VTA-` | `folioUnico()` | `ventas.folio` (UNIQUE) | `api/lib/dominio.php:374` | escenario 1 |
| CA-1 unidad marcada | `Vehiculo.estado` | `vehiculos.estado` | `api/rutas/ventas.php:150-151` | escenario 1 |
| CA-1 métricas | `ventas_resumen()` | `ventas.fecha_venta`, `ventas.total` | `api/rutas/ventas.php:10-36` | escenario 1 |
| CA-2 validación | `ventas_nueva()` | — | `api/rutas/ventas.php:53-76` | escenario 2 |
| CA-2 atomicidad | `beginTransaction` / `ROLLBACK` | — | `api/rutas/ventas.php:81-88` | escenario 2 |
| CA-3 doble venta | `Vehiculo 1 → 0..1 Venta` | `ventas.vehiculo_id` (UNIQUE) | `api/rutas/ventas.php:104-111`, `:163-174` | escenario 3 |
| CA-4 sesión | `exigirSesion()` | `sesiones.token`, `sesiones.expira_en` | `api/lib/auth.php:60` | escenario 4 |
| CA-4 rol | `exigirRol()` | `usuarios.rol` | `api/lib/auth.php:74` | escenario 4 |
| CA-5 cierre | `Solicitud.estado` | `solicitudes.estado`, `vendedor_asignado_id` | `api/rutas/ventas.php:153-160` | cierre de solicitud |
| CA-6 método válido | `MetodoPago` | `ventas.metodo_pago_id` (FK) | `api/rutas/ventas.php:113-121` | caso borde |
| UI | `PanelVendedorUI` | — | `vendedor.html:1296` | escenario 1 |

---

## 7. Autoevaluación con la rúbrica

| Criterio | Peso | Nota | Fundamento |
|---|---|---|---|
| 1. Historias de usuario | 20% | 95 | Formato Rol-Acción-Beneficio, 6 criterios de aceptación en Gherkin (incluye casos borde y de error), INVEST justificado con evidencia. |
| 2. Modelado UML | 25% | 88 | Diagramas en Mermaid válidos: dominio, secuencia con ramas de error y componentes. Reflejan el sistema real; el único desvío respecto de la consigna clásica es que el backend es modular y no orientado a objetos, y eso está explicitado en §2.4. |
| 3. Trazabilidad diseño → código | 15% | 92 | Correspondencia 1:1 módulo/función con archivo y línea; matriz de §6. |
| 4. Calidad del código | 30% | 90 | La HU funciona completa: transacción, bloqueo, folio del servidor, control de rol. Separación en módulos y sin duplicidad en el manejo de errores. |
| 5. Verificación y pruebas | 10% | 100 | Seis pruebas automatizadas de integración, una por criterio de aceptación, con limpieza de fixtures y salida reproducible. |

**Estimación final: ≈ 91 / 100.**

---

### Anexo · Archivos mencionados

| Archivo | Rol |
|---|---|
| `vendedor.html` | Panel del vendedor; contiene `PanelVendedorUI` (§4.1) |
| `api/index.php` | Front controller y tabla de rutas |
| `api/rutas/ventas.php` | Casos de uso de la HU |
| `api/lib/auth.php` | Sesión y autorización por rol |
| `api/lib/dominio.php` | Reglas de negocio reutilizables |
| `api/lib/db.php` | Conexión PDO |
| `api/lib/http.php` | JSON de entrada y salida, CORS |
| `db/carexp_db_3fn.sql` | Esquema canónico completo |
| `tests/hu-003.test.mjs` | Pruebas de integración de esta HU |
| `verify-api.mjs` | Pruebas del contrato (31 casos) |
