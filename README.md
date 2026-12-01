# CAREXP — concesionaria (frontend estático + backend PHP)

Sitio de tres páginas para modelar el flujo de una concesionaria:
catálogo y ficha de vehículo, inicio de sesión con roles, y panel de vendedor
con registro de ventas.

El proyecto trae dos modos, con el mismo contrato HTTP:

- **Backend PHP + MySQL** (modo actual): `api/` responde sobre la base
  normalizada `carexp_db_3fn`. En `api.js`, `SIMULAR_BACKEND = false`.
- **Servidor simulado**: el mismo `api.js` responde sin base de datos
  (`SIMULAR_BACKEND = true`). Sirve para trabajar solo el frontend y para
  `verify-api.mjs`.

## Cómo ejecutarlo

### Con backend real (recomendado)

1. Importar `db/carexp_db_3fn.sql` en phpMyAdmin. Crea la base, las tablas, los
   datos de demostración y el usuario `carexp_app` con permisos mínimos.
2. Arrancar Apache y MySQL de XAMPP: `sudo /opt/lampp/lampp start`.
3. Publicar el sitio en el servidor. El frontend pide `/api/...` en la raíz del
   origen, así que alcanza con dos enlaces simbólicos:

   ```bash
   ln -s "$PWD" /opt/lampp/htdocs/carexp
   ln -s "$PWD/api" /opt/lampp/htdocs/api
   ```

4. Abrir <http://localhost/carexp/index.html>.

Para revertir al servidor simulado: `SIMULAR_BACKEND = true` en `api.js`.

### Sin tocar Apache (servidor embebido de PHP)

Si no querés arrancar Apache (o no tenés `sudo`), el router `router.php` sirve
el sitio y la API en un solo proceso:

```bash
sudo /opt/lampp/lampp startmysql        # MySQL sí o sí
/opt/lampp/bin/php -S localhost:8000 router.php
```

Luego abrir <http://localhost:8000/index.html>. Es el mismo origen, así que
`/api/...` funciona sin CORS ni enlaces simbólicos.

### Solo frontend (sin base de datos)

```bash
python3 -m http.server 8000
# o: npx serve .
```

Luego abrir <http://localhost:8000/index.html>.

También funciona abriendo `index.html` directamente en Chrome o Firefox
(`file://`), pero conviene evitar ese modo: algunos navegadores bloquean
`crypto.subtle` o `sessionStorage` en ese contexto y el login falla de forma
deliberada (ver *Límites de seguridad*).

## Roles y permisos

| Rol        | Ver catálogo | Contactar / financiar / asegurar | Cola de solicitudes | Registrar venta | Gestionar usuarios |
| ---------- | :----------: | :------------------------------: | :-----------------: | :-------------: | :----------------: |
| `visitante`|       ✓      |       ✗ (redirige al login)      |          ✗          |        ✗        |          ✗         |
| `cliente`  |       ✓      |                ✓                 |          ✗          |        ✗        |          ✗         |
| `vendedor` |       ✓      |                ✓                 |          ✓          |        ✓        |          ✗         |
| `admin`    |       ✓      |                ✓                 |          ✓          |        ✓        |          ✓         |

### Cuentas de demostración

| Correo                | Contraseña   | Rol        |
| --------------------- | ------------ | ---------- |
| `cliente@carexp.mx`   | `Carexp2026` | `cliente`  |
| `vendedor@carexp.mx`  | `Vende2026`  | `vendedor` |
| `admin@carexp.mx`     | `Admin2026`  | `admin`    |

El botón **"Probar cuenta de vendedor"** de la pantalla de acceso rellena el
formulario. Las contraseñas no se guardan en texto plano ni siquiera en el mock:
`api.js` compara el hash SHA-256 recibido contra el hash almacenado.

## Archivos

| Archivo        | Responsabilidad                                                      |
| -------------- | -------------------------------------------------------------------- |
| `index.html`   | Portada, ficha del vehículo, búsqueda y CTAs de contacto.            |
| `login.html`   | Formulario de acceso, cuentas de demo, mensajes de error y retorno.  |
| `registro.html`| Alta pública de clientes: validación, errores por campo y auto-login. |
| `vendedor.html`| Panel: solicitudes, venta, almacén con alta de vehículos, resumen, usuarios. |
| `api.js`       | Cliente HTTP, contrato y servidor simulado opcional, `ApiError`.     |
| `auth.js`      | Sesión en `sessionStorage`, guardas por rol, `proteger()`, `cerrar()`.|
| `ui.js`        | Helpers de DOM, formato de moneda y estados de carga/éxito/error.    |
| `style.css`    | Tokens de diseño y todos los componentes (BEM + `:root`).            |
| `api/`         | Backend PHP: front controller, PDO, sesiones y reglas de negocio.    |
| `db/`          | Esquema 3FN (`carexp_db_3fn.sql`), auditoría y migraciones (`almacen`, `imagenes`, `ficha`). |
| `img/vehiculos/`| Fotos del catálogo (1200 × 900, JPG). El alta elige de acá.        |
| `router.php`   | Router para el servidor embebido de PHP (alternativa a Apache).      |

Se cargan como scripts clásicos (sin `type="module"`) para que funcionen
también bajo `file://`: `api.js` → `ui.js` → `auth.js` → script de la página.

## Backend real (PHP 8.1+ y MySQL)

```
api/
├── index.php          front controller: CORS, contexto, tabla de rutas
├── config.php         credenciales y parámetros (no se sirve por HTTP)
├── .htaccess          todo /api/* entra por index.php
├── lib/
│   ├── http.php       json(), error(), cuerpoJson(), CORS, ruta pedida
│   ├── db.php         PDO único, con `time_zone` fijo
│   ├── contexto.php   lo que recibe cada manejador
│   ├── auth.php       token Bearer, usuarioPorToken(), exigirSesion/Rol()
│   └── dominio.php    traducción base normalizada <-> JSON del frontend
└── rutas/
    ├── auth.php       login, registro, sesión, logout
    ├── vehiculos.php  búsqueda, catálogo público, disponibles, ficha, alta y fotos
    ├── taller.php     historial de intervenciones
    ├── solicitudes.php contacto, financiamiento, seguro, cola, asignar
    ├── ventas.php     resumen y registro de venta (transacción)
    └── admin.php      listado de usuarios
```

Decisiones que sostienen el contrato:

- **IDs de negocio**: el frontend identifica vehículos por `CRX-2018-014`
  (`vehiculos.codigo`), no por el `id` autoincremental. La traducción vive en
  `lib/dominio.php`.
- **Nombre comercial**: `marcas.nombre` + `modelos_vehiculo.modelo` + año (más
  la versión, si existe) se componen en el servidor: "Nissan" + "Sedán" + 2017 +
  "1.6L Automático" → "Nissan Sedán 2017 · 1.6L Automático". La base no repite
  la marca ni el año en cada unidad.
- **Modelo ≠ unidad**: `modelos_vehiculo` describe qué se vende (marca, modelo,
  versión, año); cada fila de `vehiculos` es UNA unidad física con su código,
  kilometraje y precio. Dos Versa 2018 idénticos son dos filas y suman 2 al
  stock.
- **Stock calculado**: no hay columna de existencias. `v_stock_modelos` cuenta
  unidades disponibles y vendidas por modelo, así que el stock no puede quedar
  desfasado: si se vende, baja; si se da de alta, sube.
- **Ficha técnica vs. condición**: motor, transmisión, tracción, cilindros y
  rendimiento describen al modelo (todos los Versa 2018 consumen lo mismo);
  condición y garantía describen a la unidad (dos Versa del mismo año no tienen
  el mismo desgaste). Por eso la ficha solo se escribe al crear un modelo nuevo:
  un alta sobre un modelo existente conserva la ficha cargada.
- **Sesiones**: el token son 32 bytes aleatorios en hex, se guarda en
  `sesiones` con vencimiento (8 h) y se valida en cada petición. `auth.js` no
  cambia: sigue guardando lo que el servidor le devuelve.
- **Contraseñas**: bcrypt con `password_hash()` / `password_verify()`; el hash
  nunca sale de la base. Se re-hashea solo si cambia el algoritmo.
- **Venta**: una transacción con `SELECT ... FOR UPDATE` bloquea el vehículo,
  inserta la venta, lo marca `Vendido` y cierra la solicitud. Dos vendedores
  simultáneos: uno gana, el otro recibe `409`.
- **Formatos**: `solicitudes.recibida` ("Hace 12 min") se calcula desde
  `creado_en`; `clientes.telefono NULL` se muestra como "—"; el teléfono "—"
  que llega del formulario se rechaza como dato vacío.

## Fotos del catálogo

Las fotos no se suben desde el navegador: viven en `img/vehiculos/` y el
vendedor elige una al dar de alta el vehículo (`GET /api/imagenes` lista la
carpeta). Si una unidad no tiene foto, el frontend muestra un placeholder
generado en el cliente.

**Medidas:** 1200 × 900 px (4:3), JPG calidad ~80, menos de 300 KB. Es el mismo
archivo para las tarjetas del catálogo y para el hero: el recorte es
`object-fit: cover`, así que el auto debe quedar centrado con ~10 % de margen.

**Nombre:** minúsculas, números y guiones (`nissan-versa-2018-1.jpg`). El
servidor solo acepta ese patrón y valida la ruta contra el disco:
`../../../api/config.php` o cualquier nombre inexistente devuelve `400`.

Para reemplazar una foto basta con sobrescribir el archivo con el mismo nombre;
no hay que tocar la base.

## Contrato HTTP

| Método | Ruta                                  | Acceso            |
| ------ | ------------------------------------- | ----------------- |
| POST   | `/api/auth/login`                     | público           |
| POST   | `/api/auth/registro`                  | público           |
| GET    | `/api/auth/sesion`                    | autenticado       |
| POST   | `/api/auth/cerrar-sesion`             | público/idempotente |
| GET    | `/api/vehiculos/{id}`                 | público           |
| GET    | `/api/vehiculos/buscar?q=`            | público           |
| GET    | `/api/vehiculos/catalogo?q=&anio=`    | público           |
| GET    | `/api/taller/vehiculos/{id}/historial`| público           |
| POST   | `/api/ventas/contacto`                | autenticado       |
| POST   | `/api/financiamiento/solicitudes`     | autenticado       |
| POST   | `/api/seguros/cotizaciones`           | autenticado       |
| GET    | `/api/vehiculos/disponibles`          | vendedor, admin   |
| POST   | `/api/vehiculos`                      | vendedor, admin   |
| GET    | `/api/imagenes`                       | vendedor, admin   |
| GET    | `/api/almacen`                        | vendedor, admin   |
| GET    | `/api/solicitudes`                    | vendedor, admin   |
| PATCH  | `/api/solicitudes/{id}/asignar`       | vendedor, admin   |
| GET    | `/api/ventas/resumen`                 | vendedor, admin   |
| POST   | `/api/ventas/nueva`                   | vendedor, admin   |
| GET    | `/api/admin/usuarios`                 | admin             |

Códigos de error usados: `401` (`SIN_SESION`, `SESION_INVALIDA`,
`CREDENCIALES_INVALIDAS`), `403` (`ACCESO_DENEGADO`), `404`,
`409` (`VEHICULO_NO_DISPONIBLE`, `VEHICULO_DUPLICADO`,
`CORREO_YA_REGISTRADO`), `400`
(`DATOS_INCOMPLETOS` con mapa `errores` por campo) y `503`
(`CRIPTO_NO_DISPONIBLE`).

`POST /api/auth/registro` crea **solo cuentas de cliente**: el rol lo fija el
servidor e ignora cualquier `rol` que venga en el cuerpo. Recibe `nombre`
(3–120 caracteres), `correo` (válido, ≤150) y `password` (mínimo 8 caracteres y
máximo 72 bytes, porque bcrypt trunca en silencio lo que sobra). Responde `201`
con `token` y `usuario`, así el alta deja la sesión iniciada sin un segundo
paso. La confirmación de contraseña se valida en el navegador y no se envía. No
crea la fila de `clientes`: eso lo sigue resolviendo `clienteDeUsuario()` en la
primera solicitud.

El JSON de un vehículo (`/api/vehiculos/{id}`, `/api/vehiculos/catalogo`,
`/api/vehiculos/disponibles`) incluye la ficha y el estado de la unidad:
`modelo`, `anio`, `km`, `precio`, `estado`, `imagen`, `motor`, `transmision`,
`traccion`, `cilindros`, `rendimiento`, `condicion`, `garantiaMeses`. Los
campos que no están cargados llegan como `null` (nunca como `0`), y el
frontend los muestra como "No especificado" o "Sin garantía".

`POST /api/vehiculos` acepta, además de `marca`, `modelo`, `version`, `anio`,
`precio`, `km`, `codigo` e `imagen`: `motor`, `transmision`, `traccion`,
`cilindros` (1–16), `rendimiento` (0 < r ≤ 50), `condicion` (`Seminuevo`,
`Usado certificado`, `Usado`) y `garantiaMeses` (0–120). Los cinco primeros
solo se guardan si el modelo es nuevo.

La distinción 401 / 403 es intencional: **401** significa "no sé quién sos",
**403** significa "sé quién sos y no tenés permiso".

## Límites de seguridad (leer antes de evaluar)

Con `SIMULAR_BACKEND = false` la autorización y las contraseñas son reales: el
servidor decide el rol en cada petición, el token vive en `sesiones` con
vencimiento y las contraseñas son bcrypt. Lo que **sigue** pendiente:

- Las guardas por rol del navegador son modelado de UX. La que manda es la del
  servidor (`exigirRol()`), pero el cliente no debe ser la única barrera.
- La sesión vive en `sessionStorage`: es legible por JavaScript (XSS) y se
  pierde al cerrar la pestaña. En producción corresponden cookies `HttpOnly`,
  `Secure` y `SameSite`, más un token CSRF.
- El sitio corre en HTTP local: sin TLS, el token y la contraseña viajan en
  claro.
- No hay límite de intentos de login (rate limiting) ni bloqueo por fuerza
  bruta, y tampoco límite de altas en `/auth/registro`: el `409` de un correo
  repetido revela qué cuentas existen (enumeración).
- El usuario de MySQL `carexp_app` se crea con una clave conocida en el
  repositorio: es para desarrollo local, no para producción.
- En modo simulado (`SIMULAR_BACKEND = true`) todo lo anterior vuelve a ser
  maqueta: token `tk.*` sin expiración, SHA-256 en el navegador y estado que se
  pierde al recargar.

## Comportamientos de demostración

- A los 8 segundos de cargar el panel, el Honda City (`CRX-2019-021`) se marca
  como vendido en otra "pestaña" imaginaria: sirve para provocar el `409` al
  intentar registrarlo. **Solo con `SIMULAR_BACKEND = true`**; con el backend
  real, el `409` aparece cuando otro vendedor vende ese vehículo de verdad.
- El precio de la ficha, del financiamiento y del total de la venta sale de una
  única fuente (`GET /api/vehiculos/{id}`), no de literales en el HTML.
- `POST /api/ventas/contacto` agrega una solicitud real a la cola del panel: lo
  que se envía desde la portada aparece en `vendedor.html`.
- **Registro**: con el backend PHP la cuenta queda en MySQL y sirve para volver a
  entrar. Con el servidor simulado (`SIMULAR_BACKEND = true`) la base vive en
  memoria: la cuenta se crea y se usa, pero desaparece al recargar la página.
- **Almacén**: el stock sale de contar unidades, no de un número editable. Dar de
  alta dos veces el mismo modelo deja "2 disponibles"; vender una unidad deja "1
  disponible, 1 vendido". Un modelo sin unidades se muestra como "Agotado" y no
  desaparece: sigue existiendo el catálogo, no la existencia.
- **Ficha técnica en la portada**: motor, rendimiento, condición y garantía
  salen de la base, no de literales en el HTML. Cambiar de tarjeta cambia
  también esos bloques: el City 2019 es 1.5L / CVT / 17 km/l / Seminuevo, el
  Vento 2016 es 1.4L TSI / DSG / 15 km/l / Usado con 3 meses de garantía.

## Verificación

```bash
# Sintaxis
node --check api.js && node --check ui.js && node --check auth.js
for f in $(find api -name '*.php'); do php -l "$f"; done

# Contrato contra el servidor simulado (no toca MySQL)
node verify-api.mjs
```

`verify-api.mjs` (Node 18+) ejercita el servidor simulado sin navegador: login
correcto e incorrecto, 401 vs 403, registro (alta válida, correo duplicado, rol
forzado a cliente y validaciones por campo), ficha pública, búsqueda, historial,
venta válida, `409` por vehículo ya vendido, resumen, almacén, alta de vehículos,
catálogo público, elección de foto, ficha técnica (alta con ficha, modelo
existente que no se pisa y ficha inválida → 400). Los 43 casos deben pasar. El
arnés fuerza el modo simulado con `globalThis.CAREXP_SIMULAR_BACKEND = true`, así
que corre igual con el backend PHP activo.

Para verificar el backend real, el camino es el navegador
(<http://localhost/carexp/index.html>), `curl` contra las mismas rutas o la suite
de integración con MySQL:

```bash
node --test tests/hu-004.test.mjs   # registro: alta, duplicado, validaciones y vínculo con clientes
```

## Próximos pasos posibles

1. Mover el token a una cookie `HttpOnly` + `SameSite` con token CSRF.
2. Capturar teléfono en el flujo de contacto y enganche/plazo en financiamiento
   (hoy quedan `NULL`).
3. Editar y dar de baja unidades, y agregar el estado `Reservado` al almacén
   (hoy solo alta y venta).
4. Paginación y filtros en la cola de solicitudes.
5. Rate limiting en `/auth/login` y `/auth/registro`, verificación de correo por
   enlace y limpieza programada de sesiones vencidas.
