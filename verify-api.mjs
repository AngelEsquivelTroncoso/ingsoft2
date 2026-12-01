/* Harness de verificación del servidor simulado (Node 18+).
   No forma parte del sitio: se ejecuta con `node verify-api.mjs` solo si
   querés comprobar el contrato sin abrir el navegador. */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { webcrypto } from "node:crypto";

const fuente = readFileSync(new URL("./api.js", import.meta.url), "utf8");

const sandbox = {
  window: { location: { origin: "http://localhost:8000" } },
  // Fuerza el servidor simulado: este arnés no habla con MySQL.
  CAREXP_SIMULAR_BACKEND: true,
  crypto: webcrypto,
  Response,
  URL,
  TextEncoder,
  setTimeout,
  clearTimeout,
  console,
};
vm.createContext(sandbox);
vm.runInContext(fuente + "\nglobalThis.__API = API;", sandbox);

const API = sandbox.__API;
let fallos = 0;

function comprobar(nombre, condicion, extra = "") {
  if (condicion) {
    console.log(`  ok   ${nombre}`);
  } else {
    fallos += 1;
    console.log(`  FAIL ${nombre} ${extra}`);
  }
}

const capturar = async (fn) => {
  try {
    return { ok: true, valor: await fn() };
  } catch (error) {
    return { ok: false, error };
  }
};

/* ---------- Login ---------- */
const malo = await capturar(() =>
  API.peticion("/auth/login", {
    method: "POST",
    datos: { correo: "vendedor@carexp.mx", password: "incorrecta" },
  }),
);
comprobar(
  "login con contraseña incorrecta -> 401",
  !malo.ok && malo.error.status === 401,
  JSON.stringify(malo),
);

const vendedor = await capturar(() =>
  API.peticion("/auth/login", {
    method: "POST",
    datos: { correo: "vendedor@carexp.mx", password: "Vende2026" },
  }),
);
comprobar("login vendedor -> 200", vendedor.ok && !!vendedor.valor.token);
comprobar(
  "la respuesta no expone passwordHash",
  vendedor.ok && !("passwordHash" in vendedor.valor.usuario),
);

/* ---------- Sesión ---------- */
API.conectarSesion(() => vendedor.valor.token);
const sesion = await capturar(() => API.peticion("/auth/sesion"));
comprobar(
  "GET /auth/sesion con token -> rol vendedor",
  sesion.ok && sesion.valor.usuario.rol === "vendedor",
);

/* ---------- Autorización ---------- */
const adminComoVendedor = await capturar(() => API.peticion("/admin/usuarios"));
comprobar(
  "vendedor en /admin/usuarios -> 403",
  !adminComoVendedor.ok && adminComoVendedor.error.status === 403,
);

const sinToken = await capturar(() => {
  API.conectarSesion(() => null);
  return API.peticion("/solicitudes");
});
comprobar(
  "sin sesión en /solicitudes -> 401",
  !sinToken.ok && sinToken.error.status === 401,
);

const admin = await capturar(() =>
  API.peticion("/auth/login", {
    method: "POST",
    datos: { correo: "admin@carexp.mx", password: "Admin2026" },
  }),
);
comprobar("login admin -> 200", admin.ok && admin.valor.usuario.rol === "admin");

API.conectarSesion(() => admin.valor.token);
const usuarios = await capturar(() => API.peticion("/admin/usuarios"));
comprobar(
  "admin en /admin/usuarios -> 3 usuarios",
  usuarios.ok && usuarios.valor.usuarios.length === 3,
);

/* ---------- Registro de clientes ---------- */
API.conectarSesion(() => null);

const altaCliente = await capturar(() =>
  API.peticion("/auth/registro", {
    method: "POST",
    datos: {
      nombre: "Ana Ruiz",
      correo: "Ana.Ruiz@Correo.com",
      password: "secreta123",
    },
  }),
);
comprobar(
  "registro de cliente -> 201 con rol cliente",
  altaCliente.ok && altaCliente.valor.usuario.rol === "cliente",
  JSON.stringify(altaCliente.valor || altaCliente.error?.message),
);
comprobar(
  "registro normaliza el correo",
  altaCliente.ok && altaCliente.valor.usuario.correo === "ana.ruiz@correo.com",
);
comprobar("registro devuelve token", altaCliente.ok && !!altaCliente.valor.token);
comprobar(
  "registro no expone passwordHash",
  altaCliente.ok && !("passwordHash" in altaCliente.valor.usuario),
);

const sesionDelAlta = await capturar(() => {
  API.conectarSesion(() => altaCliente.valor.token);
  return API.peticion("/auth/sesion");
});
comprobar(
  "la sesión emitida por el alta es válida",
  sesionDelAlta.ok &&
    sesionDelAlta.valor.usuario.correo === "ana.ruiz@correo.com",
  JSON.stringify(sesionDelAlta.error?.message),
);

const loginDelAlta = await capturar(() =>
  API.peticion("/auth/login", {
    method: "POST",
    datos: { correo: "ana.ruiz@correo.com", password: "secreta123" },
  }),
);
comprobar(
  "la cuenta del alta puede volver a entrar",
  loginDelAlta.ok && loginDelAlta.valor.usuario.rol === "cliente",
);

const escalada = await capturar(() =>
  API.peticion("/auth/registro", {
    method: "POST",
    datos: {
      nombre: "Eva Admin",
      correo: "eva.admin@correo.com",
      password: "secreta123",
      rol: "admin",
    },
  }),
);
comprobar(
  "el rol del cuerpo se ignora -> cliente",
  escalada.ok && escalada.valor.usuario.rol === "cliente",
  JSON.stringify(escalada.valor || escalada.error?.message),
);

const duplicado = await capturar(() =>
  API.peticion("/auth/registro", {
    method: "POST",
    datos: {
      nombre: "Otra Ana",
      correo: "ANA.RUIZ@correo.com",
      password: "secreta123",
    },
  }),
);
comprobar(
  "correo duplicado (mayúsculas) -> 409",
  !duplicado.ok &&
    duplicado.error.status === 409 &&
    duplicado.error.detalle.codigo === "CORREO_YA_REGISTRADO",
  JSON.stringify(duplicado.error?.message),
);

const sinPassword = await capturar(() =>
  API.peticion("/auth/registro", {
    method: "POST",
    datos: { nombre: "Ana Ruiz", correo: "ana2@correo.com", password: "" },
  }),
);
comprobar(
  "contraseña vacía -> 400 con error por campo",
  !sinPassword.ok &&
    sinPassword.error.status === 400 &&
    !!sinPassword.error.detalle.errores.password,
);

const passwordCorta = await capturar(() =>
  API.peticion("/auth/registro", {
    method: "POST",
    datos: {
      nombre: "Ana Ruiz",
      correo: "ana3@correo.com",
      password: "1234567",
    },
  }),
);
comprobar(
  "contraseña de 7 caracteres -> 400",
  !passwordCorta.ok &&
    passwordCorta.error.status === 400 &&
    !!passwordCorta.error.detalle.errores.password,
);

const passwordLarga = await capturar(() =>
  API.peticion("/auth/registro", {
    method: "POST",
    datos: {
      nombre: "Ana Ruiz",
      correo: "ana4@correo.com",
      password: "x".repeat(73),
    },
  }),
);
comprobar(
  "contraseña de 73 bytes (bcrypt) -> 400",
  !passwordLarga.ok &&
    passwordLarga.error.status === 400 &&
    !!passwordLarga.error.detalle.errores.password,
);

const datosInvalidos = await capturar(() =>
  API.peticion("/auth/registro", {
    method: "POST",
    datos: { nombre: "Al", correo: "ana@", password: "secreta123" },
  }),
);
comprobar(
  "nombre corto y correo inválido -> 400 con ambos errores",
  !datosInvalidos.ok &&
    datosInvalidos.error.status === 400 &&
    !!datosInvalidos.error.detalle.errores.nombre &&
    !!datosInvalidos.error.detalle.errores.correo,
);

API.conectarSesion(() => null);

/* ---------- Catálogo público ---------- */
API.conectarSesion(() => null);
const ficha = await capturar(() => API.peticion("/vehiculos/CRX-2017-001"));
comprobar(
  "ficha pública del vehículo -> precio 125000",
  ficha.ok && ficha.valor.vehiculo.precio === 125000,
);

const busqueda = await capturar(() => API.peticion("/vehiculos/buscar?q=versa"));
comprobar(
  "búsqueda filtra por término -> 1 resultado",
  busqueda.ok && busqueda.valor.total === 1,
  JSON.stringify(busqueda.valor || busqueda.error?.message),
);

const historial = await capturar(() =>
  API.peticion("/taller/vehiculos/CRX-2017-001/historial"),
);
comprobar(
  "historial del taller -> 2 intervenciones",
  historial.ok && historial.valor.intervenciones.length === 2,
);

/* ---------- Registrar venta (vendedor) ---------- */
API.conectarSesion(() => vendedor.valor.token);

const incompleto = await capturar(() =>
  API.peticion("/ventas/nueva", {
    method: "POST",
    datos: { vehiculoId: "CRX-2017-001", cliente: { nombre: "X" } },
  }),
);
comprobar(
  "venta con datos incompletos -> 400 con errores por campo",
  !incompleto.ok &&
    incompleto.error.status === 400 &&
    Object.keys(incompleto.error.detalle.errores).length === 3,
);

const ventaOk = await capturar(() =>
  API.peticion("/ventas/nueva", {
    method: "POST",
    datos: {
      vehiculoId: "CRX-2017-001",
      solicitudId: "SOL-1039",
      cliente: {
        nombre: "Cliente Prueba",
        telefono: "55 5550 0000",
        correo: "prueba@correo.com",
        metodoPago: "Contado",
      },
    },
  }),
);
comprobar(
  "venta válida -> 201 con folio y total del vehículo",
  ventaOk.ok && ventaOk.valor.venta.total === 125000,
);

const repetida = await capturar(() =>
  API.peticion("/ventas/nueva", {
    method: "POST",
    datos: {
      vehiculoId: "CRX-2017-001",
      cliente: {
        nombre: "Cliente Prueba",
        telefono: "55 5550 0000",
        correo: "prueba@correo.com",
        metodoPago: "Contado",
      },
    },
  }),
);
comprobar(
  "mismo vehículo otra vez -> 409",
  !repetida.ok && repetida.error.status === 409,
);

const resumen = await capturar(() => API.peticion("/ventas/resumen"));
// 4 vehiculos - Honda City (se vendio solo a los 8 s) - CRX-2017-001 (venta del test) = 2
comprobar(
  "resumen refleja 1 venta y 2 disponibles",
  resumen.ok && resumen.valor.vendidosHoy === 1 && resumen.valor.disponibles === 2,
  JSON.stringify(resumen.valor),
);

/* ---------- Almacén y alta de unidades (vendedor) ---------- */
const almacen = await capturar(() => API.peticion("/almacen"));
comprobar(
  "GET /almacen agrupa por modelo y suma disponibles",
  almacen.ok &&
    almacen.valor.modelos.reduce((suma, m) => suma + m.disponibles, 0) === 2,
  JSON.stringify(almacen.valor || almacen.error?.message),
);

const alta = await capturar(() =>
  API.peticion("/vehiculos", {
    method: "POST",
    datos: {
      marca: "Nissan",
      modelo: "Versa",
      anio: 2018,
      precio: 145000,
      km: 30000,
    },
  }),
);
comprobar(
  "alta sin código -> 201 con código generado",
  alta.ok && /^CRX-2018-\d{3}$/.test(alta.valor?.vehiculo?.id || ""),
  JSON.stringify(alta.valor || alta.error?.message),
);

const almacenTrasAlta = await capturar(() => API.peticion("/almacen"));
const versa =
  almacenTrasAlta.ok &&
  almacenTrasAlta.valor.modelos.find((m) => m.modelo === "Nissan Versa 2018");
comprobar(
  "dos unidades del mismo modelo -> disponibles 2",
  !!versa && versa.disponibles === 2 && versa.total === 2,
  JSON.stringify(almacenTrasAlta.valor || almacenTrasAlta.error?.message),
);

const altaInvalida = await capturar(() =>
  API.peticion("/vehiculos", {
    method: "POST",
    datos: { marca: "", anio: 1900, precio: 0 },
  }),
);
comprobar(
  "alta incompleta -> 400 con errores por campo",
  !altaInvalida.ok &&
    altaInvalida.error.status === 400 &&
    !!altaInvalida.error.detalle.errores.anio,
);

const altaDuplicada = await capturar(() =>
  API.peticion("/vehiculos", {
    method: "POST",
    datos: {
      marca: "Nissan",
      modelo: "Versa",
      anio: 2018,
      precio: 145000,
      codigo: alta.valor?.vehiculo?.id,
    },
  }),
);
comprobar(
  "alta con código repetido -> 409",
  !altaDuplicada.ok && altaDuplicada.error.status === 409,
);

/* ---------- Catálogo público y fotos ---------- */
const catalogo = await capturar(() => API.peticion("/vehiculos/catalogo"));
comprobar(
  "catálogo público solo muestra unidades disponibles",
  catalogo.ok &&
    catalogo.valor.vehiculos.length > 0 &&
    catalogo.valor.vehiculos.every((v) => v.estado === "Disponible"),
  JSON.stringify(catalogo.valor?.total ?? catalogo.error?.message),
);

const catalogoVersa = await capturar(() =>
  API.peticion("/vehiculos/catalogo?q=versa"),
);
comprobar(
  "catálogo filtra por término",
  catalogoVersa.ok &&
    catalogoVersa.valor.total >= 1 &&
    catalogoVersa.valor.vehiculos.every((v) =>
      v.modelo.toLowerCase().includes("versa"),
    ),
  JSON.stringify(catalogoVersa.valor?.total ?? catalogoVersa.error?.message),
);

const fotos = await capturar(() => API.peticion("/imagenes"));
comprobar(
  "GET /imagenes lista las fotos de la carpeta",
  fotos.ok &&
    fotos.valor.imagenes.length === 4 &&
    fotos.valor.imagenes.every((f) => f.url.startsWith("img/vehiculos/")),
  JSON.stringify(fotos.valor?.imagenes?.length ?? fotos.error?.message),
);

const altaConFoto = await capturar(() =>
  API.peticion("/vehiculos", {
    method: "POST",
    datos: {
      marca: "Honda",
      modelo: "City",
      anio: 2019,
      precio: 170000,
      imagen: "img/vehiculos/honda-city-2019-1.jpg",
    },
  }),
);
comprobar(
  "alta con foto -> 201 y conserva la ruta",
  altaConFoto.ok &&
    altaConFoto.valor.vehiculo.imagen === "img/vehiculos/honda-city-2019-1.jpg",
  JSON.stringify(altaConFoto.valor?.vehiculo ?? altaConFoto.error?.message),
);

// Ruta fuera de la carpeta: no entra a la base.
const altaFotoTrampa = await capturar(() =>
  API.peticion("/vehiculos", {
    method: "POST",
    datos: {
      marca: "Honda",
      modelo: "City",
      anio: 2019,
      precio: 170000,
      imagen: "../api/config.php",
    },
  }),
);
comprobar(
  "foto fuera de la carpeta -> 400",
  !altaFotoTrampa.ok &&
    altaFotoTrampa.error.status === 400 &&
    !!altaFotoTrampa.error.detalle.errores.imagen,
  JSON.stringify(altaFotoTrampa.error?.detalle ?? ""),
);

/* ---------- Ficha técnica y condición de la unidad ---------- */
const altaConFicha = await capturar(() =>
  API.peticion("/vehiculos", {
    method: "POST",
    datos: {
      marca: "Mazda",
      modelo: "Mazda3",
      version: "Grand Touring",
      anio: 2021,
      precio: 289000,
      motor: "2.5L 4 Cilindros",
      transmision: "Automática 6 Vel",
      traccion: "Delantera (FWD)",
      cilindros: 4,
      rendimiento: 14.2,
      condicion: "Usado certificado",
      garantiaMeses: 12,
    },
  }),
);
comprobar(
  "alta con ficha -> 201 con motor, rendimiento y condición",
  altaConFicha.ok &&
    altaConFicha.valor.vehiculo.motor === "2.5L 4 Cilindros" &&
    altaConFicha.valor.vehiculo.rendimiento === 14.2 &&
    altaConFicha.valor.vehiculo.condicion === "Usado certificado",
  JSON.stringify(altaConFicha.valor?.vehiculo ?? altaConFicha.error?.message),
);

// La ficha es del modelo: un alta nueva no puede reescribirla.
const altaMismoModelo = await capturar(() =>
  API.peticion("/vehiculos", {
    method: "POST",
    datos: {
      marca: "Honda",
      modelo: "City",
      anio: 2019,
      precio: 175000,
      motor: "9.9L FALSO",
      cilindros: 8,
      rendimiento: 2,
      garantiaMeses: 6,
    },
  }),
);
comprobar(
  "alta de un modelo existente -> no pisa la ficha cargada",
  altaMismoModelo.ok &&
    altaMismoModelo.valor.vehiculo.motor === "1.5L 4 Cilindros" &&
    altaMismoModelo.valor.vehiculo.cilindros === 4,
  JSON.stringify(
    altaMismoModelo.valor?.vehiculo ?? altaMismoModelo.error?.message,
  ),
);

const fichaInvalida = await capturar(() =>
  API.peticion("/vehiculos", {
    method: "POST",
    datos: {
      marca: "Honda",
      modelo: "Civic",
      anio: 2020,
      precio: 200000,
      condicion: "Nuevo",
      cilindros: 99,
      rendimiento: 900,
    },
  }),
);
comprobar(
  "ficha inválida -> 400 con errores de condición, cilindros y rendimiento",
  !fichaInvalida.ok &&
    fichaInvalida.error.status === 400 &&
    !!fichaInvalida.error.detalle.errores.condicion &&
    !!fichaInvalida.error.detalle.errores.cilindros &&
    !!fichaInvalida.error.detalle.errores.rendimiento,
  JSON.stringify(fichaInvalida.error?.detalle ?? ""),
);

const catalogoFicha = await capturar(() =>
  API.peticion("/vehiculos/catalogo"),
);
comprobar(
  "catálogo público expone la ficha técnica y la condición",
  catalogoFicha.ok &&
    catalogoFicha.valor.vehiculos.every(
      (v) => "motor" in v && "cilindros" in v && "condicion" in v,
    ),
  JSON.stringify(catalogoFicha.valor?.vehiculos?.length ?? ""),
);

/* ---------- Cliente en endpoint de venta -> 403 ---------- */
const cliente = await capturar(() =>
  API.peticion("/auth/login", {
    method: "POST",
    datos: { correo: "cliente@carexp.mx", password: "Carexp2026" },
  }),
);
API.conectarSesion(() => cliente.valor.token);
const ventaComoCliente = await capturar(() =>
  API.peticion("/ventas/nueva", {
    method: "POST",
    datos: {
      vehiculoId: "CRX-2018-014",
      cliente: {
        nombre: "Cliente",
        telefono: "1",
        correo: "c@c.com",
        metodoPago: "Contado",
      },
    },
  }),
);
comprobar(
  "cliente intentando registrar venta -> 403",
  !ventaComoCliente.ok && ventaComoCliente.error.status === 403,
);

const contacto = await capturar(() =>
  API.peticion("/ventas/contacto", {
    method: "POST",
    datos: { vehiculoId: "CRX-2018-014" },
  }),
);
comprobar("cliente contactando asesor -> 201", contacto.ok);

console.log(fallos === 0 ? "\nTODO OK" : `\n${fallos} FALLOS`);
process.exit(fallos === 0 ? 0 : 1);
