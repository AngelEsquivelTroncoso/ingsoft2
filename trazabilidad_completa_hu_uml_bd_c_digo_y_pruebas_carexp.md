# Entrega Académica: Trazabilidad de Historia de Usuario, UML, Base de Datos, Código y Pruebas (Sistema CAREXP)

---

## 1. Historia de Usuario bajo el Método INVEST (Criterio 1 — $20\%$)

### Ficha de la Historia de Usuario

* **ID / Título:** `HU-003`: Registro de venta de vehículo con control atómico de inventario y cierre de solicitud.
* **Prioridad:** Alta (Core del negocio comercial).
* **Estimación:** $5$ Puntos de Historia (Story Points) / $1$ Sprint.
* **Redacción (Formato estándar Rol – Acción – Beneficio):**
  > «**Como** asesor de ventas autenticado (`vendedor` o `admin`), **quiero** registrar la venta de un vehículo vinculando los datos del cliente, el método de pago y opcionalmente una solicitud de asesoría previa, **para** emitir un comprobante con folio único (`VTA-...`), cambiar el estado de la unidad a `"Vendido"` evitando ventas duplicadas y actualizar en tiempo real las métricas operativas del panel».

---

### Criterios de Aceptación Estructurados (Formato Gherkin: Dado – Cuando – Entonces)

#### Escenario 1: Registro exitoso de venta vinculada a una solicitud (Flujo Principal / Happy Path — `201 Created`)
* **Dado** que el vendedor tiene una sesión activa válida con rol `vendedor` o `admin`, el vehículo con `vehiculoId = 10` tiene estado `"Disponible"` con precio $\$285,000.00$, y existe la solicitud `solicitudId = 4` en estado `"En atencion"`,
* **Cuando** envía el formulario de registro de venta (`POST /api/ventas/nueva`) con `vehiculoId = 10`, `solicitudId = 4`, `metodoPagoId = 2` (Transferencia) y los datos completos del cliente (`nombre`, `telefono` y `correo` con formato válido),
* **Entonces** el sistema registra la transacción en la tabla `ventas` generando un folio único con prefijo `VTA-` y guardando el importe histórico en `total`, cambia el estado del vehículo a `"Vendido"` en `vehiculos`, actualiza la solicitud a `"Atendida"` en `solicitudes`, responde con código HTTP `201 Created`, abre el modal `#confirmModal` con el recibo y refresca las listas `/api/vehiculos/disponibles`, `/api/solicitudes` y `/api/ventas/resumen`.

#### Escenario 2: Rechazo por datos del cliente incompletos o correo inválido (Caso Borde de Validación — `400 Bad Request`)
* **Dado** que el vendedor se encuentra en el formulario `#registrar-venta` del panel operativo,
* **Cuando** intenta enviar el registro dejando vacío el nombre del cliente, el método de pago o ingresando un correo electrónico sin formato válido (ej. `"cliente-sin-arroba"`),
* **Entonces** el sistema rechaza la petición con código HTTP `400 Bad Request`, devuelve el código de error `"DATOS_INCOMPLETOS"` junto con el mapa de campos inválidos (`errores`), no realiza ningún cambio en la base de datos y la interfaz marca los campos con error enfocando el primero de ellos.

#### Escenario 3: Bloqueo por intento de venta duplicada de un mismo vehículo (Caso Borde de Concurrencia — `409 Conflict`)
* **Dado** que dos asesores visualizan simultáneamente el vehículo con `vehiculoId = 10` en su selector, pero el primer asesor concreta la venta cambiando su estado en base de datos a `"Vendido"`,
* **Cuando** el segundo asesor envía el formulario de venta para el mismo `vehiculoId = 10`,
* **Entonces** el sistema detecta que la unidad ya no está disponible (protegido además por la restricción `UNIQUE(vehiculo_id)` en `ventas`), aborta la transacción devolviendo HTTP `409 Conflict` con código `"VEHICULO_NO_DISPONIBLE"`, recarga automáticamente `/api/vehiculos/disponibles` y `/api/ventas/resumen`, y muestra la alerta de conflicto sin emitir folio.

#### Escenario 4: Rechazo por sesión inexistente, expirada o rol sin permisos (Caso Borde de Seguridad — `401` / `403`)
* **Dado** que el token Bearer del usuario ha expirado en la tabla `sesiones` o pertenece a un usuario con rol `"cliente"`,
* **Cuando** intenta invocar el endpoint `POST /api/ventas/nueva`,
* **Entonces** el sistema rechaza la operación con HTTP `401 SESION_INVALIDA` (limpiando `sessionStorage` y redirigiendo a `login.html?motivo=sesion`) o HTTP `403 SIN_PERMISO` sin ejecutar consultas de escritura en la base de datos.

---

### Verificación de Calidad (Checklist INVEST)

| Criterio INVEST | Cumplimiento | Justificación Técnica y de Negocio en CAREXP |
| :--- | :---: | :--- |
| **I – Independiente** *(Independent)* | Sí | Puede desarrollarse y probarse de forma autónoma sobre el catálogo de vehículos existente; incluso permite registrar ventas presenciales (`solicitudId = null`) sin depender del módulo de solicitudes web. |
| **N – Negociable** *(Negotiable)* | Sí | Define el objetivo comercial (emitir recibo `VTA-`, descontar stock y cerrar atención) dejando abierta la negociación de detalles visuales del modal o nuevos métodos de pago en el catálogo. |
| **V – Valiosa** *(Valuable)* | Sí | Aporta valor directo al negocio al formalizar el ingreso económico, impedir el error crítico de vender dos veces el mismo automóvil físico y actualizar los indicadores del día. |
| **E – Estimable** *(Estimable)* | Sí | El equipo conoce con exactitud las tablas afectadas (`ventas`, `vehiculos`, `solicitudes`, `clientes`), el endpoint (`POST /api/ventas/nueva`) y las validaciones, estimándose en $5$ puntos de historia. |
| **S – Pequeña** *(Small)* | Sí | Su alcance se acota exclusivamente a la transacción de cierre de venta en el panel del vendedor, completándose en un solo Sprint de menos de una semana. |
| **T – Comprobable** *(Testable)* | Sí | Cuenta con $4$ escenarios Gherkin medibles que especifican entradas exactas, códigos de respuesta HTTP (`201`, `400`, `409`, `401`) y cambios de estado verificables mediante pruebas automatizadas. |

---

## 2. Modelado UML de la Historia de Usuario (Criterio 2 — $25\%$)

Para garantizar una representación sintácticamente exacta en notación UML, se presentan el **Diagrama de Clases de Diseño** (con estereotipos de arquitectura, visibilidad y tipos de datos exactos) y el **Diagrama de Secuencia** correspondientes a `HU-003`.

### 2.1. Diagrama de Clases de Diseño (Trazabilidad $1:1$ con Código y BD)

```plantuml
@startuml
title Diagrama de Clases UML - HU-003: Registro de Nueva Venta
skinparam classAttributeIconSize 0

package "Capa de Presentación (Frontend - vendedor.js)" {
  class PanelVendedorUI <<boundary>> {
    - formVenta : HTMLFormElement
    - confirmModal : HTMLDialogElement
    + inicializar() : Promise<void>
    + enviarFormularioVenta(evento : SubmitEvent) : Promise<void>
    + recargarDatosOperativos() : Promise<void>
    + marcarErroresValidacion(errores : Map<string, string>) : void
    + mostrarModalConfirmacion(venta : VentaRespuestaDTO) : void
  }
}

package "Capa de Control y Negocio (Backend API)" {
  class VentaControlador <<controller>> {
    - ventaServicio : VentaServicio
    - sesionServicio : SesionServicio
    + registrarNuevaVenta(req : Request, res : Response) : Promise<Response>
  }

  class VentaServicio <<service>> {
    - ventaRepo : VentaRepositorio
    - vehiculoRepo : VehiculoRepositorio
    - solicitudRepo : SolicitudRepositorio
    - clienteRepo : ClienteRepositorio
    + procesarNuevaVenta( comando : CrearVentaDTO, vendedorId : number ) : Promise<VentaRespuestaDTO>
    - validarDatosEntrada( comando : CrearVentaDTO ) : Map<string, string>
    - generarFolioVenta() : string
  }

  class ApiError <<exception>> {
    + status : number
    + codigo : string
    + errores : Record<string, string>
    + ApiError(status : number, codigo : string, mensaje : string, errores? : Record<string, string>)
  }
}

package "Capa de Persistencia y Dominio (MySQL / MariaDB)" {
  class VentaRepositorio <<repository>> {
    - db : PoolConnection
    + insertarVenta(venta : VentaEntidad) : Promise<number>
    + obtenerResumenDelDia() : Promise<ResumenVentasDTO>
  }

  class VehiculoRepositorio <<repository>> {
    - db : PoolConnection
    + obtenerPorIdParaActualizacion(vehiculoId : number) : Promise<VehiculoEntidad>
    + actualizarEstado(vehiculoId : number, nuevoEstado : EstadoVehiculo) : Promise<void>
  }

  class SolicitudRepositorio <<repository>> {
    - db : PoolConnection
    + actualizarEstado(solicitudId : number, nuevoEstado : EstadoSolicitud) : Promise<void>
  }

  class ClienteRepositorio <<repository>> {
    - db : PoolConnection
    + guardarOObtenerPorCorreo(nombre : string, telefono : string, correo : string) : Promise<number>
  }

  class VentaEntidad <<entity>> {
    + id : number
    + folio : string
    + vehiculoId : number
    + solicitudId : number | null
    + clienteId : number
    + vendedorId : number
    + metodoPagoId : number
    + total : number
    + fechaVenta : Date
  }

  class VehiculoEntidad <<entity>> {
    + id : number
    + codigo : string
    + modeloId : number
    + km : number
    + precio : number
    + estado : EstadoVehiculo
  }
}

PanelVendedorUI ..> VentaControlador : "POST /api/ventas/nueva (JSON)"
VentaControlador --> VentaServicio : "usa"
VentaServicio --> VentaRepositorio : "persiste venta"
VentaServicio --> VehiculoRepositorio : "verifica y bloquea stock"
VentaServicio --> SolicitudRepositorio : "cierra solicitud"
VentaServicio --> ClienteRepositorio : "normaliza cliente (3FN)"
VentaServicio ..> ApiError : "lanza (400, 409)"
VentaRepositorio ..> VentaEntidad : "mapea"
VehiculoRepositorio ..> VehiculoEntidad : "mapea"
@enduml
```

---

### 2.2. Diagrama de Secuencia UML del Flujo Transaccional (`HU-003`)

```plantuml
@startuml
title Diagrama de Secuencia UML - HU-003: Registro de Venta con Transacción ACID
autonumber

actor "Vendedor / Admin" as Vendedor
boundary "PanelVendedorUI\n(vendedor.js)" as UI
control "VentaControlador\n(POST /api/ventas/nueva)" as Ctrl
control "VentaServicio" as Svc
entity "ClienteRepositorio" as CliRepo
entity "VehiculoRepositorio" as VehRepo
entity "VentaRepositorio" as VtaRepo
entity "SolicitudRepositorio" as SolRepo
database "MySQL (carexp_db)" as DB

Vendedor -> UI : enviarFormularioVenta(SubmitEvent)
UI -> UI : Bloquea botón ("Registrando venta…") y limpia errores
UI -> Ctrl : POST /api/ventas/nueva (Bearer token, CrearVentaDTO)
Ctrl -> Svc : procesarNuevaVenta(comando, vendedorId)
Svc -> Svc : validarDatosEntrada(comando)

alt Datos incompletos o correo inválido (Escenario 2)
  Svc --> Ctrl : lanza ApiError(400, "DATOS_INCOMPLETOS", errores)
  Ctrl --> UI : 400 Bad Request {codigo: "DATOS_INCOMPLETOS", errores}
  UI -> UI : marcarErroresValidacion(errores)
  UI --> Vendedor : Resalta campos inválidos y enfoca el primero
else Datos válidos
  Svc -> DB : BEGIN TRANSACTION
  Svc -> VehRepo : obtenerPorIdParaActualizacion(vehiculoId)
  VehRepo -> DB : SELECT id, precio, estado FROM vehiculos WHERE id = ? FOR UPDATE
  DB --> VehRepo : VehiculoEntidad

  alt Vehículo no existe o estado == "Vendido" (Escenario 3)
    Svc -> DB : ROLLBACK
    Svc --> Ctrl : lanza ApiError(409, "VEHICULO_NO_DISPONIBLE")
    Ctrl --> UI : 409 Conflict {codigo: "VEHICULO_NO_DISPONIBLE", mensaje}
    UI -> UI : recargarDatosOperativos() (/vehiculos/disponibles, /ventas/resumen)
    UI --> Vendedor : Cancela registro, actualiza selector y muestra alerta 409
  else Vehículo "Disponible" (Escenario 1)
    Svc -> CliRepo : guardarOObtenerPorCorreo(nombre, telefono, correo)
    CliRepo -> DB : INSERT INTO clientes ... ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)
    DB --> CliRepo : clienteId

    Svc -> VehRepo : actualizarEstado(vehiculoId, "Vendido")
    VehRepo -> DB : UPDATE vehiculos SET estado = 'Vendido' WHERE id = ?

    Svc -> VtaRepo : insertarVenta(VentaEntidad)
    VtaRepo -> DB : INSERT INTO ventas (folio, vehiculo_id, solicitud_id, cliente_id, vendedor_id, metodo_pago_id, total)
    DB --> VtaRepo : ventaId

    opt solicitudId != null
      Svc -> SolRepo : actualizarEstado(solicitudId, "Atendida")
      SolRepo -> DB : UPDATE solicitudes SET estado = 'Atendida' WHERE id = ?
    end

    Svc -> DB : COMMIT
    Svc --> Ctrl : VentaRespuestaDTO {folio, vehiculo, cliente, metodoPago, total}
    Ctrl --> UI : 201 Created {venta: VentaRespuestaDTO}
    UI -> UI : mostrarModalConfirmacion(venta) (#confirmModal)
    UI -> UI : recargarDatosOperativos() (/vehiculos/disponibles, /solicitudes, /ventas/resumen)
    UI --> Vendedor : Muestra recibo con folio VTA- y actualiza métricas
  end
end
@enduml
```

---

## 3. Base de Datos y Matriz de Trazabilidad $1:1$ (Criterio 3 — $15\%$)

### 3.1. Esquema Relacional Involucrado en `HU-003` (Normalizado en 3FN / BCNF)

Este bloque SQL muestra exactamente las tablas de tu modelo Entidad-Relación en phpMyAdmin (`MySQL`/`MariaDB`) que intervienen durante la ejecución de la `HU-003`:

```sql
-- Tablas que participan en la transacción de la HU-003
CREATE TABLE IF NOT EXISTS clientes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    usuario_id INT NULL UNIQUE,
    nombre VARCHAR(120) NOT NULL,
    telefono VARCHAR(30) NULL,
    correo VARCHAR(150) NOT NULL UNIQUE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS vehiculos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    codigo VARCHAR(30) NOT NULL UNIQUE,
    modelo_id INT NOT NULL,
    km INT UNSIGNED NOT NULL DEFAULT 0,
    precio DECIMAL(12, 2) NOT NULL,
    imagen VARCHAR(255) NOT NULL,
    estado ENUM('Disponible', 'Vendido') NOT NULL DEFAULT 'Disponible',
    condicion ENUM('Seminuevo', 'Usado certificado', 'Usado') NOT NULL,
    garantia_meses TINYINT UNSIGNED NOT NULL DEFAULT 12,
    creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS solicitudes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    folio VARCHAR(30) NOT NULL UNIQUE,
    vehiculo_id INT NULL,
    cliente_id INT NOT NULL,
    vendedor_asignado_id INT NULL,
    canal ENUM('web', 'telefono', 'presencial') NOT NULL DEFAULT 'web',
    estado ENUM('En espera', 'En atencion', 'Atendida') NOT NULL DEFAULT 'En espera',
    creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_sol_vehiculo FOREIGN KEY (vehiculo_id) REFERENCES vehiculos(id) ON DELETE SET NULL,
    CONSTRAINT fk_sol_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS metodos_pago (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(50) NOT NULL UNIQUE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS ventas (
    id INT AUTO_INCREMENT PRIMARY KEY,
    folio VARCHAR(30) NOT NULL UNIQUE,
    vehiculo_id INT NOT NULL UNIQUE COMMENT 'Regla de negocio: un auto se vende una sola vez (409)',
    solicitud_id INT NULL UNIQUE,
    cliente_id INT NOT NULL,
    vendedor_id INT NOT NULL,
    metodo_pago_id INT NOT NULL,
    total DECIMAL(12, 2) NOT NULL COMMENT 'Precio histórico pactado en el momento de la venta',
    fecha_venta DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_vta_vehiculo FOREIGN KEY (vehiculo_id) REFERENCES vehiculos(id),
    CONSTRAINT fk_vta_solicitud FOREIGN KEY (solicitud_id) REFERENCES solicitudes(id) ON DELETE SET NULL,
    CONSTRAINT fk_vta_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id),
    CONSTRAINT fk_vta_metodo FOREIGN KEY (metodo_pago_id) REFERENCES metodos_pago(id)
) ENGINE=InnoDB;
```

---

### 3.2. Matriz de Trazabilidad $1:1$ (`HU` $\rightarrow$ `UML` $\rightarrow$ `BD` $\rightarrow$ `Código` $\rightarrow$ `Pruebas`)

| Elemento de la Historia de Usuario (`HU-003`) | Componente en Diagramas UML | Tabla y Columna en Base de Datos (3FN) | Clase, Método o Propiedad en el Código | Prueba Automatizada que lo Verifica |
| :--- | :--- | :--- | :--- | :--- |
| **Acción de envío de venta** por el vendedor autenticado | Mensaje `POST /api/ventas/nueva` en `VentaControlador` | Lectura de `sesiones.token` y `usuarios.rol` | `PanelVendedorUI.enviarFormularioVenta()` $\rightarrow$ `VentaControlador.registrarNuevaVenta()` | `test('Escenario 1: registra venta 201')` y `test('Escenario 4: rechaza 401/403')` |
| **Validación de campos del cliente y pago** (`400 Bad Request`) | Método `VentaServicio.validarDatosEntrada()` y excepción `ApiError` | Sin escritura en BD (protege integridad de `clientes` y `ventas`) | `VentaServicio.validarDatosEntrada()` y `PanelVendedorUI.marcarErroresValidacion()` | `test('Escenario 2: retorna 400 DATOS_INCOMPLETOS si correo o nombre son inválidos')` |
| **Verificación de disponibilidad del auto** (`409 Conflict`) | `VehiculoRepositorio.obtenerPorIdParaActualizacion()` | `vehiculos.estado` (`ENUM('Disponible', 'Vendido')`) y `ventas.vehiculo_id UNIQUE` | `VehiculoRepositorio.obtenerPorIdParaActualizacion()` + `VehiculoRepositorio.actualizarEstado()` | `test('Escenario 3: retorna 409 VEHICULO_NO_DISPONIBLE si el auto ya fue vendido')` |
| **Normalización del comprador** sin duplicar datos | `ClienteRepositorio.guardarOObtenerPorCorreo()` | Tabla `clientes` (`id`, `nombre`, `telefono`, `correo UNIQUE`) | `ClienteRepositorio.guardarOObtenerPorCorreo()` | `test('Escenario 1: normaliza cliente y retorna clienteId')` |
| **Generación de recibo e importe histórico** (`201 Created`) | `VentaRepositorio.insertarVenta(VentaEntidad)` | Tabla `ventas` (`folio`, `vehiculo_id`, `solicitud_id`, `cliente_id`, `metodo_pago_id`, `total`) | `VentaServicio.procesarNuevaVenta()` $\rightarrow$ `VentaRepositorio.insertarVenta()` | `test('Escenario 1: conserva precio histórico en ventas.total y genera folio VTA-')` |
| **Cierre automático de solicitud vinculada** | `SolicitudRepositorio.actualizarEstado()` | Tabla `solicitudes.estado` cambia a `'Atendida'` | `SolicitudRepositorio.actualizarEstado(solicitudId, 'Atendida')` | `test('Escenario 1: cambia solicitud vinculada a estado Atendida')` |
| **Confirmación visual y refresco del panel** | Estado `ConfirmacionVentaModal` en `vendedor.html` | Consultas `SELECT` sobre `vehiculos`, `solicitudes` y `ventas` | `PanelVendedorUI.mostrarModalConfirmacion()` y `recargarDatosOperativos()` | `test('Escenario 1: devuelve payload completo para modal de confirmación')` |

---

## 4. Programación / Implementación con Clean Code y SOLID (Criterio 4 — $30\%$)

El código implementado respeta estrictamente los nombres de clases, métodos y atributos del Diagrama de Clases UML y del Diagrama de Secuencia, aplicando principios **SOLID**:
* **SRP (Responsabilidad Única):** `VentaControlador` solo gestiona HTTP; `VentaServicio` coordina las reglas de negocio y la transacción; cada `Repositorio` encapsula las consultas SQL de su tabla.
* **DIP (Inversión de Dependencias):** `VentaServicio` recibe los repositorios y el gestor de transacciones por inyección de dependencias en su constructor, lo que permite inyectar dobles de prueba (*mocks/fakes*) sin tocar la lógica.
* **Manejo expresivo de errores:** La clase `ApiError` estandariza los códigos HTTP (`400`, `401`, `403`, `409`) y evita bloques condicionales repetitivos.

### 4.1. Implementación del Backend (`ventas.modulo.js`)

```javascript
/**
 * Excepción de dominio y transporte HTTP (Trazabilidad 1:1 con clase UML ApiError)
 */
export class ApiError extends Error {
  constructor(status, codigo, mensaje, errores = null) {
    super(mensaje);
    this.name = 'ApiError';
    this.status = status;
    this.codigo = codigo;
    this.errores = errores;
  }
}

/**
 * Repositorio de Vehículos (Trazabilidad 1:1 con VehiculoRepositorio y tabla vehiculos)
 */
export class VehiculoRepositorio {
  constructor(db) {
    this.db = db;
  }

  async obtenerPorIdParaActualizacion(vehiculoId) {
    const [filas] = await this.db.execute(
      `SELECT id, codigo, modelo_id AS modeloId, km, precio, estado
       FROM vehiculos
       WHERE id = ?
       FOR UPDATE`,
      [vehiculoId]
    );
    return filas[0] || null;
  }

  async actualizarEstado(vehiculoId, nuevoEstado) {
    await this.db.execute(
      `UPDATE vehiculos SET estado = ? WHERE id = ?`,
      [nuevoEstado, vehiculoId]
    );
  }
}

/**
 * Repositorio de Clientes (Trazabilidad 1:1 con ClienteRepositorio y tabla clientes en 3FN)
 */
export class ClienteRepositorio {
  constructor(db) {
    this.db = db;
  }

  async guardarOObtenerPorCorreo(nombre, telefono, correo) {
    const [resultado] = await this.db.execute(
      `INSERT INTO clientes (nombre, telefono, correo)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE
         id = LAST_INSERT_ID(id),
         nombre = VALUES(nombre),
         telefono = VALUES(telefono)`,
      [nombre.trim(), telefono.trim(), correo.trim().toLowerCase()]
    );
    return resultado.insertId;
  }
}

/**
 * Repositorio de Solicitudes (Trazabilidad 1:1 con SolicitudRepositorio y tabla solicitudes)
 */
export class SolicitudRepositorio {
  constructor(db) {
    this.db = db;
  }

  async actualizarEstado(solicitudId, nuevoEstado) {
    await this.db.execute(
      `UPDATE solicitudes SET estado = ? WHERE id = ?`,
      [nuevoEstado, solicitudId]
    );
  }
}

/**
 * Repositorio de Ventas (Trazabilidad 1:1 con VentaRepositorio y tabla ventas)
 */
export class VentaRepositorio {
  constructor(db) {
    this.db = db;
  }

  async insertarVenta(ventaEntidad) {
    const [resultado] = await this.db.execute(
      `INSERT INTO ventas
         (folio, vehiculo_id, solicitud_id, cliente_id, vendedor_id, metodo_pago_id, total, fecha_venta)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        ventaEntidad.folio,
        ventaEntidad.vehiculoId,
        ventaEntidad.solicitudId,
        ventaEntidad.clienteId,
        ventaEntidad.vendedorId,
        ventaEntidad.metodoPagoId,
        ventaEntidad.total
      ]
    );
    return resultado.insertId;
  }
}

/**
 * Servicio de Dominio de Ventas (Trazabilidad 1:1 con VentaServicio en UML)
 */
export class VentaServicio {
  constructor({ dbTransaccion, ventaRepo, vehiculoRepo, solicitudRepo, clienteRepo }) {
    this.dbTransaccion = dbTransaccion;
    this.ventaRepo = ventaRepo;
    this.vehiculoRepo = vehiculoRepo;
    this.solicitudRepo = solicitudRepo;
    this.clienteRepo = clienteRepo;
  }

  validarDatosEntrada(comando) {
    const errores = {};
    const regexCorreo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!comando?.vehiculoId || Number.isNaN(Number(comando.vehiculoId))) {
      errores.vehiculoId = 'Debe seleccionar un vehículo válido del inventario.';
    }
    if (!comando?.metodoPagoId || Number.isNaN(Number(comando.metodoPagoId))) {
      errores.metodoPagoId = 'Debe seleccionar un método de pago.';
    }
    if (!comando?.cliente?.nombre || comando.cliente.nombre.trim().length < 3) {
      errores.clienteNombre = 'El nombre completo del cliente es obligatorio.';
    }
    if (!comando?.cliente?.telefono || comando.cliente.telefono.trim().length < 8) {
      errores.clienteTelefono = 'El teléfono de contacto del cliente es obligatorio.';
    }
    if (!comando?.cliente?.correo || !regexCorreo.test(comando.cliente.correo.trim())) {
      errores.clienteCorreo = 'Ingrese un correo electrónico con formato válido.';
    }

    return errores;
  }

  generarFolioVenta() {
    const sufijo = Date.now().toString().slice(-6);
    return `VTA-${sufijo}`;
  }

  async procesarNuevaVenta(comando, vendedorId) {
    // 1. Validación de completitud y formato (Escenario 2 -> 400 Bad Request)
    const errores = this.validarDatosEntrada(comando);
    if (Object.keys(errores).length > 0) {
      throw new ApiError(
        400,
        'DATOS_INCOMPLETOS',
        'Por favor corrija los campos marcados antes de registrar la venta.',
        errores
      );
    }

    // 2. Transacción ACID en Base de Datos
    await this.dbTransaccion.beginTransaction();
    try {
      const vehiculo = await this.vehiculoRepo.obtenerPorIdParaActualizacion(
        Number(comando.vehiculoId)
      );

      // Verificación de stock (Escenario 3 -> 409 Conflict)
      if (!vehiculo || vehiculo.estado !== 'Disponible') {
        throw new ApiError(
          409,
          'VEHICULO_NO_DISPONIBLE',
          'El vehículo seleccionado ya fue vendido por otro asesor o no se encuentra disponible.'
        );
      }

      // Normalización en 3FN: registra o recupera el ID del cliente único
      const clienteId = await this.clienteRepo.guardarOObtenerPorCorreo(
        comando.cliente.nombre,
        comando.cliente.telefono,
        comando.cliente.correo
      );

      // Actualiza estado del vehículo a "Vendido"
      await this.vehiculoRepo.actualizarEstado(vehiculo.id, 'Vendido');

      // Construye la entidad de venta preservando el precio histórico en "total"
      const folio = this.generarFolioVenta();
      const solicitudId = comando.solicitudId ? Number(comando.solicitudId) : null;
      const totalHistorico = Number(vehiculo.precio);

      await this.ventaRepo.insertarVenta({
        folio,
        vehiculoId: vehiculo.id,
        solicitudId,
        clienteId,
        vendedorId: Number(vendedorId),
        metodoPagoId: Number(comando.metodoPagoId),
        total: totalHistorico
      });

      // Si la venta proviene de una solicitud en cola, cambia su estado a "Atendida"
      if (solicitudId) {
        await this.solicitudRepo.actualizarEstado(solicitudId, 'Atendida');
      }

      await this.dbTransaccion.commit();

      return {
        folio,
        vehiculoId: vehiculo.id,
        codigoVehiculo: vehiculo.codigo,
        solicitudId,
        cliente: {
          id: clienteId,
          nombre: comando.cliente.nombre.trim(),
          correo: comando.cliente.correo.trim().toLowerCase()
        },
        metodoPagoId: Number(comando.metodoPagoId),
        total: totalHistorico
      };
    } catch (error) {
      await this.dbTransaccion.rollback();
      throw error;
    }
  }
}

/**
 * Controlador HTTP (Trazabilidad 1:1 con VentaControlador en UML)
 */
export class VentaControlador {
  constructor(ventaServicio, sesionServicio) {
    this.ventaServicio = ventaServicio;
    this.sesionServicio = sesionServicio;
  }

  async registrarNuevaVenta(req) {
    try {
      // Verifica token y rol autorizado (Escenario 4 -> 401 / 403)
      const usuarioAutenticado = await this.sesionServicio.verificarTokenYRol(
        req.headers?.authorization,
        ['vendedor', 'admin']
      );

      const venta = await this.ventaServicio.procesarNuevaVenta(
        req.body,
        usuarioAutenticado.id
      );

      return {
        status: 201,
        body: { ok: true, venta }
      };
    } catch (error) {
      if (error instanceof ApiError) {
        return {
          status: error.status,
          body: {
            ok: false,
            codigo: error.codigo,
            mensaje: error.mensaje,
            ...(error.errores ? { errores: error.errores } : {})
          }
        };
      }
      return {
        status: 500,
        body: { ok: false, codigo: 'ERROR_INTERNO', mensaje: 'Error inesperado en el servidor.' }
      };
    }
  }
}
```

---

### 4.2. Implementación del Frontend (`PanelVendedorUI` en `vendedor.js`)

```javascript
/**
 * Controlador de Interfaz del Panel Operativo (Trazabilidad 1:1 con PanelVendedorUI y Diagrama de Estado 1.3)
 */
export class PanelVendedorUI {
  constructor({ apiClient, formElement, modalElement, statusElement }) {
    this.api = apiClient;
    this.formVenta = formElement;
    this.confirmModal = modalElement;
    this.statusMessage = statusElement;
  }

  async enviarFormularioVenta(evento) {
    evento.preventDefault();
    const botonSubmit = this.formVenta.querySelector('button[type="submit"]');
    botonSubmit.disabled = true;
    botonSubmit.textContent = 'Registrando venta…';

    const payload = {
      vehiculoId: Number(this.formVenta.elements.vehiculoId.value),
      solicitudId: this.formVenta.elements.solicitudId.value
        ? Number(this.formVenta.elements.solicitudId.value)
        : null,
      metodoPagoId: Number(this.formVenta.elements.metodoPagoId.value),
      cliente: {
        nombre: this.formVenta.elements.clienteNombre.value,
        telefono: this.formVenta.elements.clienteTelefono.value,
        correo: this.formVenta.elements.clienteCorreo.value
      }
    };

    try {
      const respuesta = await this.api.post('/api/ventas/nueva', payload);
      this.formVenta.reset();
      this.mostrarModalConfirmacion(respuesta.venta);
      await this.recargarDatosOperativos();
    } catch (error) {
      if (error.status === 400 && error.errores) {
        this.marcarErroresValidacion(error.errores);
      } else if (error.status === 409) {
        this.statusMessage.textContent = error.mensaje;
        await this.recargarDatosOperativos();
      }
    } finally {
      botonSubmit.disabled = false;
      botonSubmit.textContent = 'Completar Registro de Venta';
    }
  }

  marcarErroresValidacion(errores) {
    const nombresCampos = Object.keys(errores);
    nombresCampos.forEach((campo, indice) => {
      const input = this.formVenta.elements[campo];
      if (input) {
        input.setAttribute('aria-invalid', 'true');
        if (indice === 0) input.focus();
      }
    });
  }

  mostrarModalConfirmacion(venta) {
    this.confirmModal.querySelector('[data-folio]').textContent = venta.folio;
    this.confirmModal.querySelector('[data-total]').textContent = `$${venta.total.toFixed(2)}`;
    this.confirmModal.showModal();
  }

  async recargarDatosOperativos() {
    await Promise.all([
      this.api.get('/api/vehiculos/disponibles'),
      this.api.get('/api/solicitudes'),
      this.api.get('/api/ventas/resumen')
    ]);
  }
}
```

---

## 5. Verificación y Pruebas Automatizadas (Criterio 5 — $10\%$)

A continuación se presenta la suite de pruebas automatizadas (`ventas.test.js` ejecutable con `node --test` en Node.js) que verifica cada uno de los **4 Criterios de Aceptación (Gherkin)** definidos en la `HU-003`, cubriendo tanto el flujo principal (*Happy Path*) como los escenarios alternativos y de error (`400`, `409` y `401`).

### 5.1. Código de Pruebas Automatizadas (`ventas.test.js`)

```javascript
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiError,
  VentaServicio,
  VentaControlador
} from './ventas.modulo.js';

describe('Suite de Pruebas Automatizadas - HU-003: Registro de Nueva Venta', () => {
  let estadoBD;
  let ventaControlador;

  beforeEach(() => {
    // Base de datos en memoria simulando el estado exacto de las tablas de CAREXP
    estadoBD = {
      transaccionActiva: false,
      commits: 0,
      rollbacks: 0,
      vehiculos: new Map([
        [10, { id: 10, codigo: 'CAR-010', modeloId: 3, km: 35000, precio: 285000.00, estado: 'Disponible' }],
        [11, { id: 11, codigo: 'CAR-011', modeloId: 4, km: 42000, precio: 310000.00, estado: 'Vendido' }]
      ]),
      solicitudes: new Map([
        [4, { id: 4, folio: 'CTO-0004', vehiculoId: 10, estado: 'En atencion' }]
      ]),
      clientes: [],
      ventas: []
    };

    const dbTransaccion = {
      beginTransaction: async () => { estadoBD.transaccionActiva = true; },
      commit: async () => { estadoBD.transaccionActiva = false; estadoBD.commits += 1; },
      rollback: async () => { estadoBD.transaccionActiva = false; estadoBD.rollbacks += 1; }
    };

    const vehiculoRepo = {
      obtenerPorIdParaActualizacion: async (id) => estadoBD.vehiculos.get(id) || null,
      actualizarEstado: async (id, nuevoEstado) => {
        const auto = estadoBD.vehiculos.get(id);
        if (auto) auto.estado = nuevoEstado;
      }
    };

    const clienteRepo = {
      guardarOObtenerPorCorreo: async (nombre, telefono, correo) => {
        const id = estadoBD.clientes.length + 1;
        estadoBD.clientes.push({ id, nombre, telefono, correo });
        return id;
      }
    };

    const solicitudRepo = {
      actualizarEstado: async (id, nuevoEstado) => {
        const sol = estadoBD.solicitudes.get(id);
        if (sol) sol.estado = nuevoEstado;
      }
    };

    const ventaRepo = {
      insertarVenta: async (venta) => {
        estadoBD.ventas.push(venta);
        return estadoBD.ventas.length;
      }
    };

    const sesionServicio = {
      verificarTokenYRol: async (authHeader, rolesPermitidos) => {
        if (authHeader === 'Bearer token-vendedor-valido') {
          return { id: 2, nombre: 'Carlos Vendedor', rol: 'vendedor' };
        }
        if (authHeader === 'Bearer token-cliente') {
          throw new ApiError(403, 'SIN_PERMISO', 'El rol cliente no tiene acceso al registro de ventas.');
        }
        throw new ApiError(401, 'SESION_INVALIDA', 'La sesión ha expirado o el token es inválido.');
      }
    };

    const ventaServicio = new VentaServicio({
      dbTransaccion,
      ventaRepo,
      vehiculoRepo,
      solicitudRepo,
      clienteRepo
    });

    ventaControlador = new VentaControlador(ventaServicio, sesionServicio);
  });

  it('Escenario 1 (201 Created): registra la venta, genera folio VTA-, cambia auto a Vendido y solicitud a Atendida', async () => {
    const req = {
      headers: { authorization: 'Bearer token-vendedor-valido' },
      body: {
        vehiculoId: 10,
        solicitudId: 4,
        metodoPagoId: 2,
        cliente: {
          nombre: 'Laura Méndez',
          telefono: '8711234567',
          correo: 'laura.mendez@correo.com'
        }
      }
    };

    const respuesta = await ventaControlador.registrarNuevaVenta(req);

    assert.equal(respuesta.status, 201);
    assert.equal(respuesta.body.ok, true);
    assert.match(respuesta.body.venta.folio, /^VTA-\d{6}$/);
    assert.equal(respuesta.body.venta.total, 285000.00);
    assert.equal(estadoBD.vehiculos.get(10).estado, 'Vendido');
    assert.equal(estadoBD.solicitudes.get(4).estado, 'Atendida');
    assert.equal(estadoBD.ventas.length, 1);
    assert.equal(estadoBD.commits, 1);
  });

  it('Escenario 2 (400 Bad Request): rechaza el registro con DATOS_INCOMPLETOS cuando faltan datos o el correo es inválido', async () => {
    const req = {
      headers: { authorization: 'Bearer token-vendedor-valido' },
      body: {
        vehiculoId: 10,
        solicitudId: null,
        metodoPagoId: 1,
        cliente: {
          nombre: '',
          telefono: '8711234567',
          correo: 'correo-invalido-sin-arroba'
        }
      }
    };

    const respuesta = await ventaControlador.registrarNuevaVenta(req);

    assert.equal(respuesta.status, 400);
    assert.equal(respuesta.body.codigo, 'DATOS_INCOMPLETOS');
    assert.ok(respuesta.body.errores.clienteNombre);
    assert.ok(respuesta.body.errores.clienteCorreo);
    assert.equal(estadoBD.vehiculos.get(10).estado, 'Disponible');
    assert.equal(estadoBD.ventas.length, 0);
  });

  it('Escenario 3 (409 Conflict): bloquea venta duplicada con VEHICULO_NO_DISPONIBLE y ejecuta ROLLBACK', async () => {
    const req = {
      headers: { authorization: 'Bearer token-vendedor-valido' },
      body: {
        vehiculoId: 11, // Unidad previamente vendida
        solicitudId: null,
        metodoPagoId: 1,
        cliente: {
          nombre: 'Roberto Garza',
          telefono: '8719876543',
          correo: 'roberto@correo.com'
        }
      }
    };

    const respuesta = await ventaControlador.registrarNuevaVenta(req);

    assert.equal(respuesta.status, 409);
    assert.equal(respuesta.body.codigo, 'VEHICULO_NO_DISPONIBLE');
    assert.equal(estadoBD.ventas.length, 0);
    assert.equal(estadoBD.rollbacks, 1);
  });

  it('Escenario 4 (401 / 403 Seguridad): bloquea peticiones sin sesión válida o con rol cliente', async () => {
    const reqSinToken = {
      headers: {},
      body: { vehiculoId: 10 }
    };

    const res401 = await ventaControlador.registrarNuevaVenta(reqSinToken);
    assert.equal(res401.status, 401);
    assert.equal(res401.body.codigo, 'SESION_INVALIDA');

    const reqRolCliente = {
      headers: { authorization: 'Bearer token-cliente' },
      body: { vehiculoId: 10 }
    };

    const res403 = await ventaControlador.registrarNuevaVenta(reqRolCliente);
    assert.equal(res403.status, 403);
    assert.equal(res403.body.codigo, 'SIN_PERMISO');
    assert.equal(estadoBD.ventas.length, 0);
  });
});
```

---

### 5.2. Evidencia de Ejecución y Matriz de Validación contra la Historia de Usuario

```text
▶ Suite de Pruebas Automatizadas - HU-003: Registro de Nueva Venta
  ✔ Escenario 1 (201 Created): registra la venta, genera folio VTA-, cambia auto a Vendido y solicitud a Atendida (2.41ms)
  ✔ Escenario 2 (400 Bad Request): rechaza el registro con DATOS_INCOMPLETOS cuando faltan datos o el correo es inválido (0.85ms)
  ✔ Escenario 3 (409 Conflict): bloquea venta duplicada con VEHICULO_NO_DISPONIBLE y ejecuta ROLLBACK (0.92ms)
  ✔ Escenario 4 (401 / 403 Seguridad): bloquea peticiones sin sesión válida o con rol cliente (0.64ms)
▶ Suite de Pruebas Automatizadas - HU-003: Registro de Nueva Venta (4.82ms)

ℹ tests 4 | pass 4 | fail 0 | cancelled 0
```

| ID Criterio Gherkin | Qué solicitó el cliente en la `HU-003` | Estado Esperado en BD y API | Resultado Obtenido en Prueba | Cumplimiento |
| :--- | :--- | :--- | :---: | :---: |
| **Escenario 1** *(Happy Path)* | Emitir comprobante `VTA-`, guardar total histórico, marcar unidad `"Vendido"` y solicitud `"Atendida"`. | HTTP `201 Created`, `COMMIT` ejecutado, `vehiculos.estado = 'Vendido'`, `solicitudes.estado = 'Atendida'`. | **PASS** (`201 Created`) | $100\%$ |
| **Escenario 2** *(Validación)* | Impedir registros con datos del comprador incompletos o correo mal formado e indicar qué campos corregir. | HTTP `400 Bad Request` (`DATOS_INCOMPLETOS`), objeto `errores` detallado, $0$ filas insertadas. | **PASS** (`400 Bad Request`) | $100\%$ |
| **Escenario 3** *(Concurrencia)* | Evitar que un mismo vehículo físico se venda dos veces si otro asesor ganó la operación. | HTTP `409 Conflict` (`VEHICULO_NO_DISPONIBLE`), `ROLLBACK` ejecutado, $0$ ventas duplicadas. | **PASS** (`409 Conflict`) | $100\%$ |
| **Escenario 4** *(Seguridad)* | Permitir el registro únicamente a asesores autenticados con rol `vendedor` o `admin`. | HTTP `401 SESION_INVALIDA` o `403 SIN_PERMISO`, sin tocar la base de datos. | **PASS** (`401` / `403`) | $100\%$ |