/**
 * Pruebas de integración de HU-003: «Registrar la venta de un vehículo
 * con control atómico de inventario y cierre de la solicitud».
 *
 * A diferencia de verify-api.mjs (que valida el contrato del mock en memoria),
 * este arnés golpea la API PHP real por HTTP y comprueba los efectos en MySQL.
 *
 * Uso:
 *   node --test tests/hu-003.test.mjs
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

/** Prefijo de los códigos que crea este arnés; sirve para limpiar sin tocar datos reales. */
const PREFIJO = "CRX-HU003-";
const CORREO = "hu003-prueba@carexp.mx";

const CUENTAS = {
  vendedor: { correo: "vendedor@carexp.mx", password: "Vende2026" },
  cliente: { correo: "cliente@carexp.mx", password: "Carexp2026" },
};

const tokens = {};
let precio = 0;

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

async function iniciarSesion(cuenta) {
  const { estado, datos } = await peticion("/auth/login", {
    metodo: "POST",
    cuerpo: cuenta,
  });

  assert.equal(estado, 200, `login de ${cuenta.correo} falló`);
  return datos.token;
}

/** Da de alta una unidad propia del arnés y devuelve su código. */
async function crearVehiculo(sufijo) {
  const codigo = `${PREFIJO}${sufijo}`;

  const { estado, datos } = await peticion("/vehiculos", {
    metodo: "POST",
    token: tokens.vendedor,
    cuerpo: {
      marca: "Nissan",
      modelo: "HU-003 Prueba",
      version: "",
      anio: 2027,
      precio,
      km: 1000,
      condicion: "Seminuevo",
      garantiaMeses: 6,
      codigo,
    },
  });

  assert.equal(estado, 201, `no se pudo crear ${codigo}: ${JSON.stringify(datos)}`);
  return codigo;
}

/** Consulta directa a MySQL (solo lectura) para verificar lo que la API no expone. */
function consultar(sql) {
  return execFileSync(MYSQL, ["-u", "root", "-N", "-B", BD, "-e", sql], {
    encoding: "utf8",
  }).trim();
}

function limpiar() {
  // El orden respeta las claves foráneas: ventas -> solicitudes -> unidades.
  const sql = `
    DELETE FROM ventas
     WHERE vehiculo_id IN (SELECT id FROM vehiculos WHERE codigo LIKE '${PREFIJO}%');
    DELETE FROM solicitudes
     WHERE vehiculo_id IN (SELECT id FROM vehiculos WHERE codigo LIKE '${PREFIJO}%')
        OR cliente_id IN (SELECT id FROM clientes WHERE correo LIKE 'hu003%');
    DELETE FROM vehiculos WHERE codigo LIKE '${PREFIJO}%';
    DELETE FROM modelos_vehiculo WHERE modelo LIKE 'HU-003%';
    DELETE FROM clientes WHERE correo LIKE 'hu003%';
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

before(async () => {
  limpiar();

  tokens.vendedor = await iniciarSesion(CUENTAS.vendedor);
  tokens.cliente = await iniciarSesion(CUENTAS.cliente);

  // Precio distinto por corrida: si dos ejecuciones se solapan, no colisionan.
  precio = 150000 + (Date.now() % 90000);
});

after(() => {
  limpiar();
});

/* -------------------------------------------------------------------- casos */

describe("HU-003 · Registrar venta con control atómico de inventario", () => {
  it("escenario 1: registra la venta, emite folio VTA- y marca la unidad Vendido", async () => {
    const vehiculoId = await crearVehiculo("A");

    const { estado, datos } = await peticion("/ventas/nueva", {
      metodo: "POST",
      token: tokens.vendedor,
      cuerpo: {
        vehiculoId,
        solicitudId: null,
        cliente: {
          nombre: "Prueba HU-003",
          telefono: "5512340000",
          correo: CORREO,
          metodoPago: "Transferencia",
        },
      },
    });

    assert.equal(estado, 201, JSON.stringify(datos));
    assert.equal(datos.ok, true);

    // El folio lo emite el servidor, no el cliente.
    assert.match(datos.venta.folio, /^VTA-\d{6}$/);
    assert.equal(datos.venta.cliente, "Prueba HU-003");
    assert.equal(datos.venta.metodoPago, "Transferencia");

    // El total es el precio de la unidad en el catálogo, no un dato del payload.
    assert.equal(datos.venta.total, precio);
    assert.match(datos.venta.vehiculo, /Nissan/);

    // Efecto en el inventario.
    const ficha = await peticion(`/vehiculos/${vehiculoId}`);
    assert.equal(ficha.estado, 200);
    assert.equal(ficha.datos.vehiculo.estado, "Vendido");

    // Efecto en las métricas del panel.
    const resumen = await peticion("/ventas/resumen", { token: tokens.vendedor });
    assert.equal(resumen.estado, 200);
    assert.ok(resumen.datos.vendidosHoy >= 1);
    assert.ok(resumen.datos.totalHoy >= precio);
  });

  it("escenario 2: rechaza datos incompletos y no deja rastro en el inventario", async () => {
    const vehiculoId = await crearVehiculo("B");

    const { estado, datos } = await peticion("/ventas/nueva", {
      metodo: "POST",
      token: tokens.vendedor,
      cuerpo: { vehiculoId, solicitudId: null, cliente: {} },
    });

    assert.equal(estado, 400);
    assert.equal(datos.ok, false);
    assert.equal(datos.codigo, "DATOS_INCOMPLETOS");
    assert.equal(
      datos.mensaje,
      "Faltan datos del cliente. Corrígelos y vuelve a intentar.",
    );

    // Un error por campo, con las claves que la UI usa para pintarlos.
    assert.deepEqual(Object.keys(datos.errores).sort(), [
      "correo",
      "metodoPago",
      "nombre",
      "telefono",
    ]);

    // Atomicidad: el rechazo no puede haber tocado el estado de la unidad.
    const ficha = await peticion(`/vehiculos/${vehiculoId}`);
    assert.equal(ficha.datos.vehiculo.estado, "Disponible");
  });

  it("escenario 3: impide vender dos veces la misma unidad (409)", async () => {
    const vehiculoId = await crearVehiculo("C");

    const cuerpo = {
      vehiculoId,
      solicitudId: null,
      cliente: {
        nombre: "Prueba HU-003",
        telefono: "5512340000",
        correo: CORREO,
        metodoPago: "Contado",
      },
    };

    const primera = await peticion("/ventas/nueva", {
      metodo: "POST",
      token: tokens.vendedor,
      cuerpo,
    });
    assert.equal(primera.estado, 201);

    const segunda = await peticion("/ventas/nueva", {
      metodo: "POST",
      token: tokens.vendedor,
      cuerpo,
    });

    assert.equal(segunda.estado, 409);
    assert.equal(segunda.datos.codigo, "VEHICULO_NO_DISPONIBLE");
    assert.match(segunda.datos.mensaje, /ya fue vendido/);

    // La segunda venta no se registró: sigue existiendo una sola.
    const lista = await peticion("/vehiculos/disponibles", {
      token: tokens.vendedor,
    });
    assert.ok(lista.datos.vehiculos.every((v) => v.id !== vehiculoId));
  });

  it("escenario 4: exige sesión de vendedor o admin (401 y 403)", async () => {
    const vehiculoId = await crearVehiculo("D");
    const cuerpo = { vehiculoId, cliente: { nombre: "X", telefono: "1", correo: CORREO, metodoPago: "Contado" } };

    const sinToken = await peticion("/ventas/nueva", { metodo: "POST", cuerpo });
    assert.equal(sinToken.estado, 401);
    assert.equal(sinToken.datos.codigo, "SIN_SESION");

    const tokenFalso = await peticion("/ventas/nueva", {
      metodo: "POST",
      token: "a".repeat(64),
      cuerpo,
    });
    assert.equal(tokenFalso.estado, 401);
    assert.equal(tokenFalso.datos.codigo, "SESION_INVALIDA");

    const comoCliente = await peticion("/ventas/nueva", {
      metodo: "POST",
      token: tokens.cliente,
      cuerpo,
    });
    assert.equal(comoCliente.estado, 403);
    assert.equal(comoCliente.datos.codigo, "ACCESO_DENEGADO");

    // Ninguno de los tres intentos debe haber vendido la unidad.
    const ficha = await peticion(`/vehiculos/${vehiculoId}`);
    assert.equal(ficha.datos.vehiculo.estado, "Disponible");
  });

  it("caso borde: rechaza un método de pago que no está en el catálogo", async () => {
    const vehiculoId = await crearVehiculo("E");

    const { estado, datos } = await peticion("/ventas/nueva", {
      metodo: "POST",
      token: tokens.vendedor,
      cuerpo: {
        vehiculoId,
        cliente: {
          nombre: "Prueba HU-003",
          telefono: "5512340000",
          correo: CORREO,
          metodoPago: "Bitcoin",
        },
      },
    });

    assert.equal(estado, 400);
    assert.equal(datos.codigo, "DATOS_INCOMPLETOS");
    assert.equal(datos.mensaje, "Método de pago no reconocido.");
    assert.ok(datos.errores.metodoPago);

    const ficha = await peticion(`/vehiculos/${vehiculoId}`);
    assert.equal(ficha.datos.vehiculo.estado, "Disponible");
  });

  it("cierra la solicitud vinculada y le asigna el vendedor", async () => {
    const vehiculoId = await crearVehiculo("F");

    // El cliente deja sus datos desde la portada.
    const contacto = await peticion("/ventas/contacto", {
      metodo: "POST",
      token: tokens.cliente,
      cuerpo: { vehiculoId, canal: "web" },
    });
    assert.equal(contacto.estado, 201);
    assert.match(contacto.datos.folio, /^CTO-\d{6}$/);

    const cola = await peticion("/solicitudes", { token: tokens.vendedor });
    const solicitud = cola.datos.solicitudes.find((s) => s.vehiculoId === vehiculoId);
    assert.ok(solicitud, "la solicitud recién creada no aparece en la cola");
    assert.equal(solicitud.estado, "En espera");

    const venta = await peticion("/ventas/nueva", {
      metodo: "POST",
      token: tokens.vendedor,
      cuerpo: {
        vehiculoId,
        solicitudId: solicitud.id,
        cliente: {
          nombre: "Prueba HU-003",
          telefono: "5512340000",
          correo: CORREO,
          metodoPago: "Financiamiento",
        },
      },
    });
    assert.equal(venta.estado, 201, JSON.stringify(venta.datos));

    // La cola solo muestra pendientes: la solicitud atendida ya no aparece.
    const despues = await peticion("/solicitudes", { token: tokens.vendedor });
    const sigueEnCola = despues.datos.solicitudes.some((s) => s.id === solicitud.id);
    assert.equal(sigueEnCola, false);

    // Y en la base quedó cerrada y asignada, no borrada.
    const [estado, asignado] = consultar(
      `SELECT estado, vendedor_asignado_id FROM solicitudes WHERE id = ${solicitud.id}`,
    ).split("\t");
    assert.equal(estado, "Atendida");
    assert.ok(asignado && asignado !== "NULL");
  });
});
