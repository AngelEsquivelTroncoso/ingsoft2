# Plan — Registro de clientes (CAREXP)

## 1. Situación actual (verificada en código)

El login funciona y es el único punto de entrada de cuentas; **no existe registro en ningún lado**:

| Capa | Archivo | Qué hay hoy |
| --- | --- | --- |
| Backend PHP | `api/rutas/auth.php` | `auth_login`, `auth_sesion`, `auth_cerrar`. Nada de alta. |
| Rutas | `api/index.php:44-69` | Solo `POST /auth/login`, `GET /auth/sesion`, `POST /auth/cerrar-sesion`. |
| Mock | `api.js:288-351` | Mismos tres endpoints simulados. |
| Frontend | `login.html` | Formulario y cuentas demo, sin enlace a alta (`auth__links`, línea 89-95). |
| Sesión | `auth.js:123-141` | `iniciar()` y `cerrar()`; no hay `registrar()`. |
| Rutas UI | `ui.js:13-17` | `inicio`, `panel`, `acceso`. Falta `registro`. |
| Modelo | `db/carexp_db_3fn.sql:28-40` | `usuarios` ya soporta el alta: `correo` UNIQUE y `rol` `DEFAULT 'cliente'`. |
| Cliente | `db/carexp_db_3fn.sql:63-76` + `api/lib/dominio.php:310` | `clientes` se crea/vincula **perezosamente** con `clienteDeUsuario()` en la primera solicitud. |

Conclusión: no hay que tocar el esquema. Falta el caso de uso de punta a punta en las dos
implementaciones del contrato (mock `api.js` y PHP real), más la página y sus enlaces.

## 2. Alcance

**Dentro**
- `POST /api/auth/registro` en el backend PHP y en el servidor simulado.
- Página `registro.html` con validación de cliente y estados de carga/error.
- `Auth.registrar()` y `UI.RUTAS.registro`.
- Enlaces de entrada: `login.html` y navbar de `index.html`.
- Pruebas del contrato (mock) e integración (PHP + MySQL).
- README: contrato, errores, árbol de archivos y límites.

**Fuera (se anota como deuda, no se implementa)**
- Alta de vendedores/administradores desde el panel (`POST /admin/usuarios`).
- Recuperación de contraseña.
- Rate limiting, captcha y verificación de correo.
- Perfil editable del cliente.

## 3. Decisiones de diseño

1. **Un contrato, dos implementaciones.** `api.js` es la fuente de verdad del contrato
   (README lo declara), así que el endpoint se agrega primero al mock y después al PHP, o al
   revés, pero con el mismo JSON de entrada/salida. Nunca uno solo.
2. **El rol lo decide el servidor.** Se ignora cualquier `rol` del cuerpo: el alta pública
   siempre inserta `rol = 'cliente'` (o deja el `DEFAULT`). Es la única defensa contra
   "registrarme como admin" cambiando el body.
3. **Auto-login al registrar.** El alta devuelve `token` + `usuario`, igual que el login, y el
   frontend guarda la sesión y redirige a `index.html`. Evita un segundo paso y reutiliza
   `Auth.destinoPorRol()`.
4. **No se crea fila en `clientes`.** `clienteDeUsuario()` ya la crea y vincula en la primera
   solicitud (contacto/financiamiento/seguro). Crearla en el alta duplicaría la regla y abre
   un `409` por choque con `clientes.correo` cuando un asesor cargó el correo a mano.
5. **Contraseña:** mínimo 8 caracteres, máximo 72 **bytes** (bcrypt trunca en silencio a 72;
   el mock usa SHA-256 y no trunca, pero la regla tiene que ser la misma en ambos lados).
   La confirmación se valida solo en el navegador y no viaja en el body.
6. **Hash:** PHP `password_hash(PASSWORD_DEFAULT)`; mock `sha256Hex()` existente
   (`api.js:210`). Es la limitación ya documentada del prototipo, no una regresión.

## 4. Contrato

`POST /api/auth/registro` — público.

```jsonc
// request
{ "nombre": "Ana Ruiz", "correo": "ana@correo.com", "password": "secreta123" }

// 201
{ "ok": true,
  "token": "…",
  "usuario": { "id": 4, "nombre": "Ana Ruiz", "correo": "ana@correo.com", "rol": "cliente" } }
```

| Caso | Código | `codigo` | Notas |
| --- | --- | --- | --- |
| Alta correcta | `201` | — | Emite sesión en `sesiones` (PHP) / token `tk.*` (mock). |
| Campos inválidos | `400` | `DATOS_INCOMPLETOS` | Con `errores: { campo: mensaje }`, convención ya usada en `solicitudes.php`. |
| Correo ya registrado | `409` | `CORREO_YA_REGISTRADO` | Se detecta antes del `INSERT` y también se captura `23000`. |
| Sin `crypto.subtle` (solo mock) | `503` | `CRIPTO_NO_DISPONIBLE` | Mismo criterio que el login: falla cerrado. |
| Cuerpo no JSON | `400` | `DATOS_INCOMPLETOS` | Lo resuelve `cuerpoJson()`. |

Reglas por campo (idénticas en las cuatro capas: HTML, `auth.js`/`registro.html`, mock, PHP):

- `nombre`: 3–120 caracteres, recortado. Obligatorio.
- `correo`: formato válido, ≤150, `trim` + minúsculas.
- `password`: ≥8 caracteres, ≤72 bytes. Obligatorio.
- `confirmar`: igual a `password` (solo navegador).

## 5. Fases

### Fase 1 — Backend PHP

1. En `api/rutas/auth.php`, extraer de `auth_login` (líneas 44-58) dos helpers privados del
   archivo:
   - `emitirSesion(PDO $pdo, int $usuarioId, int $horas): string` — limpia vencidas del
     usuario, inserta en `sesiones`, devuelve el token.
   - `usuarioPublico(array $fila): array` — `id`, `nombre`, `correo`, `rol`, nunca el hash.
2. Agregar `auth_registro(Contexto $c)`:
   validar → pre-chequear correo → `INSERT INTO usuarios (nombre, correo, password_hash)` →
   `lastInsertId()` → `emitirSesion()` → `json([...], 201)`.
3. Capturar `PDOException` con `getCode() === '23000'` y responder
   `409 CORREO_YA_REGISTRADO` (evita el `409 CONFLICTO` genérico de `api/index.php:133`).
4. Registrar la ruta en `api/index.php` junto a las otras de `/auth`
   (`['POST', '/auth/registro', 'auth_registro']`).

**Hecho cuando:** `curl -X POST localhost:8000/api/auth/registro` crea una fila en `usuarios`
con `rol='cliente'`, devuelve token y `GET /auth/sesion` con ese token responde `200`.

### Fase 2 — Servidor simulado (`api.js`)

1. Nuevo bloque `POST /auth/registro` antes de `/auth/sesion`, junto al login (línea ~288).
2. Reutilizar `EMAIL_RE` (línea 192), `sha256Hex()`, `publico()` y `crearToken()`.
3. Generar id secuencial con el patrón existente: `USR-` + `String(n).padStart(3, "0")`
   calculado desde `db.usuarios`.
4. Duplicado comparando en minúsculas (el `UNIQUE` real es `utf8mb4_unicode_ci`).
5. Devolver `201` con `token` y `usuario`, nunca `passwordHash`.

**Hecho cuando:** `node verify-api.mjs` ejercita el endpoint y el mock se comporta igual que
el PHP en códigos y forma del JSON.

### Fase 3 — Frontend

1. `ui.js`: `registro: "registro.html"` en `RUTAS`.
2. `auth.js`: `registrar(nombre, correo, password)` con el mismo patrón que `iniciar()`
   (POST, `guardar()`, devolver usuario) y exportarlo.
3. `registro.html` nueva, clonando la estructura de `login.html`:
   - `body.auth-page`, `main.auth`, `section.auth__card`, `form#registroForm`.
   - Campos `nombre`, `correo`, `password`, `confirmar` con `label`, `form__input`,
     `form__error` por campo (`nombreError`, …) y `aria-describedby`.
   - Región `div.feedback#authStatus` (`role="status" aria-live="polite" hidden`).
   - `novalidate`, `autocomplete` correcto (`name`, `email`, `new-password`).
   - Sin `data-rol-requerido` (página pública) y sin bloque de cuentas demo.
   - Si ya hay sesión, redirigir con `Auth.destinoPorRol()` como hace `login.html:175-180`.
   - Al éxito, `window.location.replace(UI.RUTAS.inicio)`.
4. Enlaces:
   - `login.html` (`auth__links`): separador + `Crear cuenta` → `registro.html`.
   - `index.html` (`pintarSesion()`, líneas 304-319): si no hay sesión, además de
     "Ingresar", agregar "Crear cuenta" → `registro.html`.
5. `style.css`: solo si falta algo; `.auth*` ya cubre la tarjeta, los campos y los enlaces.

**Hecho cuando:** desde `login.html` se llega al alta, se crea la cuenta, se entra logueado y
el navbar muestra el nombre; con un correo repetido el error aparece bajo el campo.

### Fase 4 — Pruebas

1. `verify-api.mjs` (mock, sin MySQL):
   - alta válida → `201`, token no vacío, sin `passwordHash`.
   - `rol: "admin"` en el body → usuario devuelto con `rol: "cliente"`.
   - correo repetido (mismo correo con mayúsculas) → `409 CORREO_YA_REGISTRADO`.
   - nombre corto, correo inválido, password corta → `400` con `errores` por campo.
   - `GET /auth/sesion` con el token del alta → `200`.
2. `tests/hu-004.test.mjs` (PHP + MySQL, mismo arnés que `hu-003.test.mjs`):
   - correo de fixture `hu004-prueba@carexp.mx`; `after()` borra `usuarios`/`sesiones`/
     `clientes` de ese correo.
   - alta → login con esas credenciales → `200`.
   - alta duplicada → `409`.
   - `POST /ventas/contacto` con el token nuevo → `201` y fila en `clientes` vinculada
     (`usuario_id` no nulo), lo que prueba que no hace falta crear el cliente en el alta.

**Hecho cuando:** ambas suites pasan en verde y no quedan fixtures en la base.

### Fase 5 — Documentación

- `README.md`: fila en la tabla de contrato, códigos nuevos (`CORREO_YA_REGISTRADO`),
  `registro.html` en la tabla de archivos y en el árbol, mención en "Límites de seguridad"
  (enumeración de correos y falta de rate limiting).
- `trazabilidad_completa_…md`: HU-004 opcional con criterios Gherkin, si se va a entregar
  como evidencia académica.

## 6. Criterios de aceptación

```gherkin
Escenario: alta de cliente nuevo
  Dado que no tengo cuenta
  Cuando envío nombre, correo y contraseña válidos
  Entonces la API responde 201 con token y usuario con rol "cliente"
  Y quedo con sesión iniciada y el navbar muestra mi nombre

Escenario: correo ya registrado
  Cuando intento registrarme con un correo existente
  Entonces la API responde 409 CORREO_YA_REGISTRADO
  Y el formulario muestra el error junto al campo correo sin perder lo escrito

Escenario: datos inválidos
  Cuando envío nombre de 2 caracteres, correo sin @ o contraseña de 7 caracteres
  Entonces la API responde 400 DATOS_INCOMPLETOS con errores por campo
  Y el navegador ya bloquea el envío con los mismos mensajes

Escenario: escalada de rol
  Cuando envío "rol": "admin" en el cuerpo del alta
  Entonces el usuario se crea igualmente con rol "cliente"

Escenario: página pública
  Dado que no tengo sesión
  Cuando abro registro.html
  Entonces veo el formulario sin guardas de rol
  Y puedo volver al login desde el enlace inferior
```

## 7. Riesgos y trampas conocidas

- **El mock no persiste.** `db` vive en memoria de la página (`api.js:16-20`): un usuario
  creado con `SIMULAR_BACKEND` desaparece al recargar, así que "registrarme y volver a entrar"
  solo se puede probar contra el PHP real. Hay que decirlo en el README y en la demo.
- **bcrypt trunca a 72 bytes.** Validar con `strlen()` en PHP, no `mb_strlen()`, para el tope.
- **`clientes.correo` es UNIQUE.** Si un asesor ya cargó ese correo, el vínculo perezoso lo
  resuelve; si alguien decide crear el cliente en el alta, ahí sí hay `409` que manejar.
- **`api/index.php:133`** convierte cualquier `23000` en `409 CONFLICTO`: hay que capturarlo
  dentro del manejador para devolver el código específico.
- **Enumeración de correos.** El `409` revela si una cuenta existe. Aceptable en el prototipo;
  en producción se responde `202` genérico y se confirma por correo.
- **Abuso del endpoint.** Sin rate limiting ni captcha, es un vector trivial de spam. Queda
  como deuda explícita en el README.
- **Duplicación de validaciones.** Las reglas viven en cuatro lugares (HTML, página, mock,
  PHP). Es inevitable con backend simulado; el contrato de la sección 4 es la referencia y
  las pruebas de la fase 4 verifican que no se separen.

## 8. Orden de ejecución

```
Fase 1 (PHP) → Fase 2 (mock) → Fase 3 (frontend) → Fase 4 (pruebas) → Fase 5 (docs)
```

Las fases 1 y 2 fijan el contrato; 3 consume; 4 congela; 5 documenta lo que quedó.
Sin la fase 4 no se considera terminado: el proyecto ya tiene dos implementaciones del mismo
contrato y es exactamente donde aparecen las divergencias.

## 9. Estado de implementación (2026-11-24)

| Fase | Estado | Evidencia |
| --- | --- | --- |
| 1 · Backend PHP | Hecha | `api/rutas/auth.php` (`auth_registro`, `auth_emitir_sesion`, `auth_usuario_publico`), ruta en `api/index.php`. `php -l` limpio con `/opt/lampp/bin/php`. |
| 2 · Mock | Hecha | `POST /auth/registro` en `api.js`, `siguienteIdUsuario()`, constantes `PASSWORD_MIN`/`PASSWORD_MAX_BYTES`. |
| 3 · Frontend | Hecha | `registro.html`, `Auth.registrar()`, `UI.RUTAS.registro`, enlaces en `login.html` y navbar de `index.html`. |
| 4 · Pruebas | Parcial | `node verify-api.mjs` → 43 casos en verde (20 de registro). `tests/hu-004.test.mjs` escrito y con sintaxis válida, **sin ejecutar**: MySQL/XAMPP no está levantado en esta máquina (`/opt/lampp/bin/mysql` no conecta al socket). |
| 5 · Docs | Hecha | README: contrato, códigos, archivos, árbol, límites, verificación y próximos pasos. Trazabilidad HU-004 queda opcional. |

Pendiente para cerrar del todo: levantar MySQL (`/opt/lampp/lampp start`), correr
`node --test tests/hu-004.test.mjs` y probar el flujo en el navegador (alta,
correo duplicado y login posterior).
