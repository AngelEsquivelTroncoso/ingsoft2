/**
 * Pruebas de integración de HU-004: «Registro público de clientes».
 *
 * A diferencia de verify-api.mjs (que valida el contrato del mock en memoria),
 * este arnés golpea la API PHP real por HTTP y comprueba los efectos en MySQL.
 *
 * Uso:
 *   node --test tests/hu-004.test.mjs
 *
 * Requisitos:
 *   - El servidor de desarrollo en http://localhost:8000 (router.php).
 *   - MySQL accesible con el cliente de XAMPP, para crear y limpiar fixtures.
 *
 * Variables de entorno opcionales:
 *   CAREXP_API    base de la API (por defecto http://localhost:8000/api)
 *   CAREXP_MYSQL  binario del cliente mysql (por defecto /opt/lampp/bin/mysql)
 *   CAREXP_BD     nombre de la base (por defecto carexp_db_3fn)
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, describe, it } from "node:test";

const API = process.env.CAREXP_API ?? "http://localhost:8000/api";
const MYSQL = process.env.CAREXP_MYSQL ?? "/opt/lampp/bin/mysql";
const BD = process.env.CAREXP_BD ?? "carexp_db_3fn";

/** Las cuentas del arnés llevan este prefijo para limpiarlas sin tocar datos reales. */
const CORREO = "hu004-cliente@carexp.mx";
const CORREO_ESCALADA = "hu004-escalada@carexp.mx";
const PASSWORD = "Carexp2026";

/* ---------------------------------------------------------------- utilidades */

async function peticion(ruta, { metodo = "GET", token, cuerpo } = {}) {
  const cabeceras = {};

  if (cuerpo !== undefined) {
    cabeceras["Content-Type"] = "application/json";
  }
  if (token) {
    cabeceras.Authorization = `Bearer ${token}`;
  }

  const respuesta = await fetch(`${API}${ruta}`, {
    method: metodo,
    headers: cabeceras,
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });

  let datos = null;
  try {
    datos = await respuesta.json();
  } catch {
    datos = null;
  }

  return { estado: respuesta.status, datos };
}

/** Consulta directa a MySQL (solo lectura) para verificar lo que la API no expone. */
function consultar(sql) {
  return execFileSync(MYSQL, ["-u", "root", "-N", "-B", BD, "-e", sql], {
    encoding: "utf8",
  }).trim();
}

function limpiar() {
  // El orden respeta las claves foráneas: solicitudes -> clientes -> usuarios.
  const sql = `
    DELETE FROM solicitudes
     WHERE cliente_id IN (SELECT id FROM clientes WHERE correo LIKE 'hu004-%');
    DELETE FROM clientes WHERE correo LIKE 'hu004-%';
    DELETE FROM usuarios WHERE correo LIKE 'hu004-%';
  `;

  try {
    execFileSync(MYSQL, ["-u", "root", BD, "-e", sql], { stdio: "pipe" });
  } catch (error) {
    console.warn(
      `[aviso] No se pudieron limpiar los fixtures con ${MYSQL}: ${error.message}`,
    );
  }
}

/* ------------------------------------------------------------------ contexto */

before(() => {
  limpiar();
});

after(() => {
  limpiar();
});

/* -------------------------------------------------------------------- casos */

describe("HU-004 · Registro público de clientes", () => {
  it("escenario 1: crea la cuenta con rol cliente y deja la sesión iniciada", async () => {
    const { estado, datos } = await peticion("/auth/registro", {
      metodo: "POST",
      cuerpo: {
        nombre: "Prueba HU-004",
        correo: CORREO,
        password: PASSWORD,
      },
    });

    assert.equal(estado, 201, JSON.stringify(datos));
    assert.equal(datos.ok, true);
    assert.equal(datos.usuario.rol, "cliente");
    assert.equal(datos.usuario.correo, CORREO);
    assert.equal(datos.usuario.nombre, "Prueba HU-004");
    assert.match(datos.token, /^[a-f0-9]{64}$/);

    // El token del alta ya sirve para el resto de la API.
    const sesion = await peticion("/auth/sesion", { token: datos.token });
    assert.equal(sesion.estado, 200);
    assert.equal(sesion.datos.usuario.correo, CORREO);

    // La contraseña se guarda como hash (bcrypt/argon2), nunca en claro.
    const hash = consultar(
      `SELECT password_hash FROM usuarios WHERE correo = '${CORREO}'`,
    );
    assert.notEqual(hash, PASSWORD);
    assert.match(hash, /^\$(2y\$|argon2)/);

    // El rol lo decidió el servidor y quedó en la base.
    const rol = consultar(
      `SELECT rol FROM usuarios WHERE correo = '${CORREO}'`,
    );
    assert.equal(rol, "cliente");
  });

  it("escenario 2: rechaza un correo ya registrado aunque cambie mayúsculas", async () => {
    const { estado, datos } = await peticion("/auth/registro", {
      metodo: "POST",
      cuerpo: {
        nombre: "Otra Persona",
        correo: CORREO.toUpperCase(),
        password: PASSWORD,
      },
    });

    assert.equal(estado, 409);
    assert.equal(datos.ok, false);
    assert.equal(datos.codigo, "CORREO_YA_REGISTRADO");
    assert.ok(datos.errores.correo);

    // No hubo una segunda fila.
    const filas = consultar(
      `SELECT COUNT(*) FROM usuarios WHERE correo = '${CORREO}'`,
    );
    assert.equal(filas, "1");
  });

  it("escenario 3: rechaza datos inválidos con un error por campo", async () => {
    const { estado, datos } = await peticion("/auth/registro", {
      metodo: "POST",
      cuerpo: {
        nombre: "Al",
        correo: "hu004-sin-arroba",
        password: "1234567",
      },
    });

    assert.equal(estado, 400);
    assert.equal(datos.ok, false);
    assert.equal(datos.codigo, "DATOS_INCOMPLETOS");
    assert.deepEqual(Object.keys(datos.errores).sort(), [
      "correo",
      "nombre",
      "password",
    ]);

    // Nada se insertó.
    const filas = consultar(
      "SELECT COUNT(*) FROM usuarios WHERE correo LIKE 'hu004-sin%'",
    );
    assert.equal(filas, "0");
  });

  it("escenario 4: ignora un rol enviado en el cuerpo (escalada de privilegios)", async () => {
    const { estado, datos } = await peticion("/auth/registro", {
      metodo: "POST",
      cuerpo: {
        nombre: "Eva Escalada",
        correo: CORREO_ESCALADA,
        password: PASSWORD,
        rol: "admin",
      },
    });

    assert.equal(estado, 201, JSON.stringify(datos));
    assert.equal(datos.usuario.rol, "cliente");

    const rol = consultar(
      `SELECT rol FROM usuarios WHERE correo = '${CORREO_ESCALADA}'`,
    );
    assert.equal(rol, "cliente");
  });

  it("escenario 5: el cliente nuevo contacta a un asesor sin cargar clientes a mano", async () => {
    const login = await peticion("/auth/login", {
      metodo: "POST",
      cuerpo: { correo: CORREO, password: PASSWORD },
    });
    assert.equal(login.estado, 200, JSON.stringify(login.datos));

    const contacto = await peticion("/ventas/contacto", {
      metodo: "POST",
      token: login.datos.token,
      cuerpo: { vehiculoId: "CRX-2017-001" },
    });

    assert.equal(contacto.estado, 201, JSON.stringify(contacto.datos));
    assert.equal(contacto.datos.ok, true);
    assert.match(contacto.datos.folio, /^CTO-\d{6}$/);

    // clienteDeUsuario() creó y vinculó la fila en `clientes` sola.
    const vinculados = consultar(
      `SELECT COUNT(*)
         FROM clientes c
         JOIN usuarios u ON u.id = c.usuario_id
        WHERE u.correo = '${CORREO}'`,
    );
    assert.equal(vinculados, "1");
  });
});
