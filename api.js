"use strict";

/**
 * CAREXP — api.js
 * ------------------------------------------------------------------
 * Servidor de aplicaciones SIMULADO + cliente HTTP.
 *
 * Este archivo es la ÚNICA fuente de verdad del "backend" del
 * prototipo: catálogo, solicitudes, ventas, usuarios y autenticación.
 * Las dos pantallas (index.html y vendedor.html) consumen los mismos
 * endpoints, de modo que el contrato es uno solo.
 *
 * Para pasar a un backend real: poner SIMULAR_BACKEND = false.
 * El resto del código de las páginas no cambia.
 *
 * OJO: el estado de la base vive en la memoria de la página. Al
 * recargar, `db` vuelve a los valores semilla. Lo único que sobrevive
 * a la navegación es la sesión (token en sessionStorage, ver auth.js),
 * porque el token se resuelve contra `db.usuarios` y no contra un
 * almacén de sesiones en memoria.
 * ------------------------------------------------------------------
 */

const API = (() => {
  /* ---------------- Configuración ---------------- */
  const API_BASE = "/api";
  // false = habla con el backend PHP real (api/ + MySQL carexp_db_3fn).
  // El arnés de pruebas (verify-api.mjs) fuerza el modo simulado con
  // globalThis.CAREXP_SIMULAR_BACKEND = true antes de cargar este archivo.
  const SIMULAR_BACKEND = globalThis.CAREXP_SIMULAR_BACKEND ?? false;
  const LATENCIA_MS = 700;

  const ROL = Object.freeze({
    CLIENTE: "cliente",
    VENDEDOR: "vendedor",
    ADMIN: "admin",
  });

  // Mismas reglas que el backend PHP (api/rutas/auth.php).
  const PASSWORD_MIN = 8;
  const PASSWORD_MAX_BYTES = 72;
  const NOMBRE_MIN = 3;
  const NOMBRE_MAX = 120;
  const CORREO_MAX = 150;

  /* ---------------- Base de datos simulada ---------------- */
  /**
   * Las contraseñas se guardan SOLO como hash (SHA-256 en hexadecimal).
   * En un backend real serían bcrypt/argon2 en la base de datos y el
   * hash nunca se calcula en el navegador.
   */
  const db = {
    usuarios: [
      {
        id: "USR-001",
        nombre: "María Fernanda López",
        correo: "cliente@carexp.mx",
        rol: ROL.CLIENTE,
        passwordHash:
          "c6bb8f3bf0990dde5ee4a56f83c5f9debe8e708cf27a4eb2d3cba5f3e42005a7",
      },
      {
        id: "USR-002",
        nombre: "Luis Alberto Ramos",
        correo: "vendedor@carexp.mx",
        rol: ROL.VENDEDOR,
        passwordHash:
          "a08dd832ef2561b8fc15fe2ce903f7d89e0c6774f21b863250d45f814ba7a235",
      },
      {
        id: "USR-003",
        nombre: "Carmen Díaz",
        correo: "admin@carexp.mx",
        rol: ROL.ADMIN,
        passwordHash:
          "059a50ce956b7ec61527c7ecc0c55b5a009dc54ab4acddce8852b46baa2aba30",
      },
    ],

    vehiculos: [
      {
        id: "CRX-2017-001",
        modelo: "Nissan Sedán 2017 · 1.6L Automático",
        anio: 2017,
        km: 85000,
        precio: 125000,
        estado: "Disponible",
        imagen: "img/vehiculos/nissan-sedan-2017-1.jpg",
        motor: "1.6L 4 Cilindros",
        transmision: "Automática 6 Vel",
        traccion: "Delantera (FWD)",
        cilindros: 4,
        rendimiento: 16,
        condicion: "Seminuevo",
        garantiaMeses: 6,
      },
      {
        id: "CRX-2018-014",
        modelo: "Nissan Versa 2018",
        anio: 2018,
        km: 62000,
        precio: 140000,
        estado: "Disponible",
        imagen: "img/vehiculos/nissan-versa-2018-1.jpg",
        motor: "1.6L 4 Cilindros",
        transmision: "CVT",
        traccion: "Delantera (FWD)",
        cilindros: 4,
        rendimiento: 16.5,
        condicion: "Seminuevo",
        garantiaMeses: 6,
      },
      {
        id: "CRX-2016-009",
        modelo: "Volkswagen Vento 2016",
        anio: 2016,
        km: 98000,
        precio: 115000,
        estado: "Disponible",
        imagen: "img/vehiculos/volkswagen-vento-2016-1.jpg",
        motor: "1.4L TSI",
        transmision: "DSG 7 Vel",
        traccion: "Delantera (FWD)",
        cilindros: 4,
        rendimiento: 15,
        condicion: "Usado",
        garantiaMeses: 3,
      },
      {
        id: "CRX-2019-021",
        modelo: "Honda City 2019",
        anio: 2019,
        km: 48000,
        precio: 168000,
        estado: "Disponible",
        imagen: "img/vehiculos/honda-city-2019-1.jpg",
        motor: "1.5L 4 Cilindros",
        transmision: "CVT",
        traccion: "Delantera (FWD)",
        cilindros: 4,
        rendimiento: 17,
        condicion: "Seminuevo",
        garantiaMeses: 6,
      },
    ],

    solicitudes: [
      {
        id: "SOL-1042",
        cliente: "María Fernanda López",
        telefono: "55 5550 0142",
        correo: "mf.lopez@correo.com",
        vehiculoId: "CRX-2018-014",
        recibida: "Hace 12 min",
        estado: "En espera",
      },
      {
        id: "SOL-1041",
        cliente: "Jorge Ramírez",
        telefono: "55 5550 0187",
        correo: "jorge.ramirez@correo.com",
        vehiculoId: "CRX-2016-009",
        recibida: "Hace 35 min",
        estado: "En espera",
      },
      {
        id: "SOL-1039",
        cliente: "Ana Sofía Torres",
        telefono: "55 5550 0233",
        correo: "ana.torres@correo.com",
        vehiculoId: "CRX-2017-001",
        recibida: "Hace 1 h",
        estado: "En espera",
      },
    ],

    ventas: [],
  };

  /**
   * Simula que OTRO vendedor vende el Honda City mientras el panel
   * sigue abierto: a los 8 s el catálogo cargado queda desactualizado
   * y, si lo elegís, el servidor responde 409.
   */
  setTimeout(() => {
    const honda = db.vehiculos.find((v) => v.id === "CRX-2019-021");
    if (honda) honda.estado = "Vendido";
  }, 8000);

  /* ---------------- Utilidades del servidor ---------------- */
  const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const json = (cuerpo, status = 200) =>
    new Response(JSON.stringify(cuerpo), {
      status,
      headers: { "Content-Type": "application/json" },
    });

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  /** Devuelve el usuario sin datos sensibles (nunca el hash). */
  const publico = ({ passwordHash, ...resto }) => resto;

  /** Siguiente id con el patrón del seed: USR-001, USR-002, ... */
  function siguienteIdUsuario() {
    const maximo = db.usuarios.reduce((mayor, usuario) => {
      const numero = Number(String(usuario.id).replace(/\D+/g, "")) || 0;
      return numero > mayor ? numero : mayor;
    }, 0);

    return `USR-${String(maximo + 1).padStart(3, "0")}`;
  }

  /**
   * SHA-256 en hexadecimal. Devuelve null si el navegador no expone
   * crypto.subtle: en ese caso el login FALLA CERRADO (401), nunca
   * compara en texto plano.
   */
  /** Fotos de img/vehiculos. El backend real lee la carpeta del disco. */
  const FOTOS = [
    "honda-city-2019-1.jpg",
    "nissan-sedan-2017-1.jpg",
    "nissan-versa-2018-1.jpg",
    "volkswagen-vento-2016-1.jpg",
  ];

  async function sha256Hex(texto) {
    const cripto = globalThis.crypto;
    if (!cripto || !cripto.subtle) return null;
    const datos = new TextEncoder().encode(texto);
    const buffer = await cripto.subtle.digest("SHA-256", datos);
    return [...new Uint8Array(buffer)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  /*
   * Token de sesión del prototipo: "tk.<idUsuario>.<timestamp>".
   * NO es un JWT y NO está firmado — no puede estarlo en el cliente.
   * Un backend real devuelve una cookie httpOnly + SameSite o un JWT
   * firmado, y el servidor guarda la sesión.
   */
  const TOKEN_RE = /^tk\.([A-Za-z0-9-]+)\.(\d{10,})$/;

  const crearToken = (idUsuario) => `tk.${idUsuario}.${Date.now()}`;

  function usuarioPorToken(token) {
    if (!token) return null;
    const partes = TOKEN_RE.exec(token);
    if (!partes) return null;
    return db.usuarios.find((u) => u.id === partes[1]) || null;
  }

  /* ---------------- Sesión del cliente HTTP ---------------- */
  // auth.js inyecta acá su lector de sesión para no mezclar transporte
  // con almacenamiento.
  let proveedorToken = () => null;
  const conectarSesion = (fn) => {
    if (typeof fn === "function") proveedorToken = fn;
  };

  /* ---------------- Guardas de autorización ---------------- */
  /** 401 si no hay sesión válida. Devuelve null si todo bien. */
  function sinSesion() {
    return json(
      {
        ok: false,
        codigo: "SIN_SESION",
        mensaje: "Necesitás iniciar sesión para continuar.",
      },
      401,
    );
  }

  /** 403 si el rol no está autorizado. Devuelve null si todo bien. */
  function sinPermiso(usuario) {
    return json(
      {
        ok: false,
        codigo: "ACCESO_DENEGADO",
        mensaje: `Tu rol (${usuario.rol}) no tiene permiso para esta operación.`,
      },
      403,
    );
  }

  /* ---------------- Servidor simulado ---------------- */
  async function fetchSimulado(url, opciones = {}) {
    await esperar(LATENCIA_MS);

    const metodo = (opciones.method || "GET").toUpperCase();
    const analizada = new URL(url, window.location.origin);
    const ruta = analizada.pathname.startsWith(API_BASE)
      ? analizada.pathname.slice(API_BASE.length)
      : analizada.pathname;
    const segmentos = ruta.split("/").filter(Boolean);
    const body = opciones.body ? JSON.parse(opciones.body) : {};

    const autorizacion = (opciones.headers || {}).Authorization || "";
    const token = autorizacion.replace(/^Bearer\s+/i, "");
    const usuario = usuarioPorToken(token);

    /* ----- Autenticación ----- */

    // POST /api/auth/login
    if (metodo === "POST" && ruta === "/auth/login") {
      const correo = String(body.correo || "")
        .trim()
        .toLowerCase();
      const password = String(body.password || "");
      const encontrado = db.usuarios.find(
        (u) => u.correo.toLowerCase() === correo,
      );
      const hash = await sha256Hex(password);

      // Sin crypto.subtle no se puede comparar el hash. Falla cerrado:
      // nunca se compara en texto plano (ver README).
      if (!hash) {
        return json(
          {
            ok: false,
            codigo: "CRIPTO_NO_DISPONIBLE",
            mensaje:
              "Este navegador no permite verificar credenciales en este contexto. Abrí el sitio con un servidor local (python3 -m http.server).",
          },
          503,
        );
      }

      // Mismo mensaje para correo inexistente y contraseña incorrecta:
      // no se filtra qué dato falló.
      if (!encontrado || hash !== encontrado.passwordHash) {
        return json(
          {
            ok: false,
            codigo: "CREDENCIALES_INVALIDAS",
            mensaje: "Correo o contraseña incorrectos.",
          },
          401,
        );
      }

      return json({
        ok: true,
        token: crearToken(encontrado.id),
        usuario: publico(encontrado),
      });
    }

    // POST /api/auth/registro
    // Alta pública de clientes. El rol NUNCA se lee del cuerpo: la única
    // cuenta que puede crearse por acá es de cliente.
    if (metodo === "POST" && ruta === "/auth/registro") {
      const nombre = String(body.nombre || "").trim();
      const correo = String(body.correo || "")
        .trim()
        .toLowerCase();
      const password = String(body.password || "");
      const errores = {};

      if (nombre.length < NOMBRE_MIN || nombre.length > NOMBRE_MAX) {
        errores.nombre = `Escribe tu nombre (entre ${NOMBRE_MIN} y ${NOMBRE_MAX} caracteres).`;
      }

      if (!EMAIL_RE.test(correo) || correo.length > CORREO_MAX) {
        errores.correo = "El correo electrónico no es válido.";
      }

      if (password.length < PASSWORD_MIN) {
        errores.password = `La contraseña debe tener al menos ${PASSWORD_MIN} caracteres.`;
      } else if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
        // bcrypt trunca a 72 bytes: la regla es la misma en los dos backends.
        errores.password = `La contraseña no puede superar los ${PASSWORD_MAX_BYTES} bytes.`;
      }

      if (Object.keys(errores).length > 0) {
        return json(
          {
            ok: false,
            codigo: "DATOS_INCOMPLETOS",
            mensaje: "Revisa los datos del formulario.",
            errores,
          },
          400,
        );
      }

      if (db.usuarios.some((u) => u.correo.toLowerCase() === correo)) {
        return json(
          {
            ok: false,
            codigo: "CORREO_YA_REGISTRADO",
            mensaje: "Ya existe una cuenta con ese correo.",
            errores: { correo: "Ya existe una cuenta con ese correo." },
          },
          409,
        );
      }

      const hash = await sha256Hex(password);

      // Sin crypto.subtle no se puede guardar el hash. Falla cerrado,
      // igual que el login: nunca se persiste la contraseña en claro.
      if (!hash) {
        return json(
          {
            ok: false,
            codigo: "CRIPTO_NO_DISPONIBLE",
            mensaje:
              "Este navegador no permite registrar credenciales en este contexto. Abrí el sitio con un servidor local (python3 -m http.server).",
          },
          503,
        );
      }

      const nuevo = {
        id: siguienteIdUsuario(),
        nombre,
        correo,
        rol: ROL.CLIENTE,
        passwordHash: hash,
      };
      db.usuarios.push(nuevo);

      return json(
        {
          ok: true,
          token: crearToken(nuevo.id),
          usuario: publico(nuevo),
        },
        201,
      );
    }

    // GET /api/auth/sesion
    if (metodo === "GET" && ruta === "/auth/sesion") {
      if (!usuario) {
        return json(
          {
            ok: false,
            codigo: "SESION_INVALIDA",
            mensaje: "La sesión expiró o no es válida.",
          },
          401,
        );
      }
      return json({ ok: true, usuario: publico(usuario) });
    }

    // POST /api/auth/cerrar-sesion  (idempotente)
    if (metodo === "POST" && ruta === "/auth/cerrar-sesion") {
      return json({ ok: true, mensaje: "Sesión cerrada correctamente." });
    }

    /* ----- Catálogo (público) ----- */

    // GET /api/vehiculos/buscar?q=...
    if (metodo === "GET" && ruta === "/vehiculos/buscar") {
      const q = (analizada.searchParams.get("q") || "").trim().toLowerCase();
      if (!q) {
        return json(
          { ok: false, mensaje: "Escribe un término para buscar." },
          400,
        );
      }
      const resultados = db.vehiculos.filter((v) =>
        `${v.modelo} ${v.anio} ${v.id}`.toLowerCase().includes(q),
      );
      return json({
        ok: true,
        total: resultados.length,
        resultados: resultados.map((v) => ({
          id: v.id,
          modelo: v.modelo,
          anio: v.anio,
          precio: v.precio,
        })),
      });
    }

    // GET /api/vehiculos/catalogo?q=&anio=  (público: lo que se puede elegir)
    if (metodo === "GET" && ruta === "/vehiculos/catalogo") {
      const q = (analizada.searchParams.get("q") || "").trim().toLowerCase();
      const anio = Number(analizada.searchParams.get("anio") || 0);

      const vehiculos = db.vehiculos.filter(
        (v) =>
          v.estado === "Disponible" &&
          (!q || `${v.modelo} ${v.anio} ${v.id}`.toLowerCase().includes(q)) &&
          (!anio || v.anio === anio),
      );

      return json({ ok: true, total: vehiculos.length, vehiculos });
    }

    // GET /api/vehiculos/disponibles  (personal de la agencia)
    if (metodo === "GET" && ruta === "/vehiculos/disponibles") {
      if (!usuario) return sinSesion();
      if (![ROL.VENDEDOR, ROL.ADMIN].includes(usuario.rol)) {
        return sinPermiso(usuario);
      }
      return json({
        ok: true,
        vehiculos: db.vehiculos.filter((v) => v.estado === "Disponible"),
      });
    }

    // GET /api/vehiculos/{id}  (público: ficha del vehículo)
    if (metodo === "GET" && segmentos[0] === "vehiculos" && segmentos[1]) {
      const vehiculo = db.vehiculos.find((v) => v.id === segmentos[1]);
      if (!vehiculo) {
        return json(
          { ok: false, mensaje: "El vehículo no existe en el catálogo." },
          404,
        );
      }
      return json({ ok: true, vehiculo });
    }

    // GET /api/taller/vehiculos/{id}/historial  (público)
    if (
      metodo === "GET" &&
      segmentos[0] === "taller" &&
      segmentos[1] === "vehiculos" &&
      segmentos[3] === "historial"
    ) {
      return json({
        ok: true,
        vehiculoId: segmentos[2],
        intervenciones: [
          {
            fecha: "2026-08-12",
            tipo: "Diagnóstico",
            detalle: "Inspección mecánica aprobada",
          },
          {
            fecha: "2026-08-20",
            tipo: "Reparación",
            detalle: "Cambio de balatas y afinación",
          },
        ],
      });
    }

    /* ----- Solicitudes del cliente (requieren sesión) ----- */

    // POST /api/ventas/contacto
    if (metodo === "POST" && ruta === "/ventas/contacto") {
      if (!usuario) return sinSesion();

      const vehiculo = db.vehiculos.find((v) => v.id === body.vehiculoId);

      // En un backend real esto persiste; acá vive solo en la memoria
      // de esta página, así que el panel no lo verá al navegar.
      db.solicitudes.push({
        id: "SOL-" + String(Date.now()).slice(-6),
        cliente: usuario.nombre,
        telefono: "—",
        correo: usuario.correo,
        vehiculoId: body.vehiculoId,
        recibida: "Hace unos segundos",
        estado: "En espera",
      });

      return json(
        {
          ok: true,
          folio: "CTO-" + Date.now().toString().slice(-6),
          mensaje: vehiculo
            ? `Un asesor se comunicará contigo por el ${vehiculo.modelo}.`
            : "Un asesor se comunicará contigo pronto para revisar opciones y agendar una prueba de manejo.",
        },
        201,
      );
    }

    // POST /api/financiamiento/solicitudes
    if (metodo === "POST" && ruta === "/financiamiento/solicitudes") {
      if (!usuario) return sinSesion();
      return json(
        {
          ok: true,
          folio: "FIN-" + Date.now().toString().slice(-6),
          mensaje:
            "Tu solicitud de financiamiento fue enviada a las entidades financieras aliadas.",
        },
        201,
      );
    }

    // POST /api/seguros/cotizaciones
    if (metodo === "POST" && ruta === "/seguros/cotizaciones") {
      if (!usuario) return sinSesion();
      return json(
        {
          ok: true,
          folio: "SEG-" + Date.now().toString().slice(-6),
          mensaje:
            "Estamos cotizando tu seguro con las aseguradoras. Recibirás las opciones por correo.",
        },
        201,
      );
    }

    /* ----- Operación de la agencia (vendedor / admin) ----- */

    // GET /api/solicitudes
    if (metodo === "GET" && ruta === "/solicitudes") {
      if (!usuario) return sinSesion();
      if (![ROL.VENDEDOR, ROL.ADMIN].includes(usuario.rol)) {
        return sinPermiso(usuario);
      }
      const pendientes = db.solicitudes
        .filter((s) => s.estado !== "Atendida")
        .map((s) => ({
          ...s,
          vehiculoModelo: db.vehiculos.find((v) => v.id === s.vehiculoId)
            ?.modelo,
        }));
      return json({ ok: true, solicitudes: pendientes });
    }

    // PATCH /api/solicitudes/{id}/asignar
    if (
      metodo === "PATCH" &&
      segmentos[0] === "solicitudes" &&
      segmentos[2] === "asignar"
    ) {
      if (!usuario) return sinSesion();
      if (![ROL.VENDEDOR, ROL.ADMIN].includes(usuario.rol)) {
        return sinPermiso(usuario);
      }
      const solicitud = db.solicitudes.find((s) => s.id === segmentos[1]);
      if (!solicitud) {
        return json({ ok: false, mensaje: "La solicitud no existe." }, 404);
      }
      solicitud.estado = "En atención";
      return json({ ok: true, solicitud });
    }

    // GET /api/ventas/resumen
    if (metodo === "GET" && ruta === "/ventas/resumen") {
      if (!usuario) return sinSesion();
      if (![ROL.VENDEDOR, ROL.ADMIN].includes(usuario.rol)) {
        return sinPermiso(usuario);
      }
      return json({
        ok: true,
        enEspera: db.solicitudes.filter((s) => s.estado === "En espera").length,
        disponibles: db.vehiculos.filter((v) => v.estado === "Disponible")
          .length,
        vendidosHoy: db.ventas.length,
        totalHoy: db.ventas.reduce((suma, v) => suma + v.total, 0),
      });
    }

    // POST /api/ventas/nueva  (Diagrama de Actividad: Vendedor - Registrar Venta)
    if (metodo === "POST" && ruta === "/ventas/nueva") {
      if (!usuario) return sinSesion();
      if (![ROL.VENDEDOR, ROL.ADMIN].includes(usuario.rol)) {
        return sinPermiso(usuario);
      }

      const { vehiculoId, cliente = {}, solicitudId } = body;

      // 1) ¿La información del cliente está completa? -> 400
      const errores = {};
      if (!vehiculoId) errores.vehiculoId = "Selecciona un vehículo.";
      if (!cliente.nombre?.trim())
        errores.nombre = "Ingresa el nombre del cliente.";
      if (!cliente.telefono?.trim())
        errores.telefono = "Ingresa un teléfono de contacto.";
      if (!cliente.correo?.trim())
        errores.correo = "Ingresa el correo electrónico.";
      else if (!EMAIL_RE.test(cliente.correo))
        errores.correo = "El correo no tiene un formato válido.";
      if (!cliente.metodoPago)
        errores.metodoPago = "Elige un método de pago.";

      if (Object.keys(errores).length > 0) {
        return json(
          {
            ok: false,
            codigo: "DATOS_INCOMPLETOS",
            mensaje:
              "Faltan datos del cliente. Corrígelos y vuelve a intentar.",
            errores,
          },
          400,
        );
      }

      // 2) ¿El vehículo sigue disponible? -> 404 / 409
      const vehiculo = db.vehiculos.find((v) => v.id === vehiculoId);
      if (!vehiculo) {
        return json(
          {
            ok: false,
            codigo: "VEHICULO_NO_ENCONTRADO",
            mensaje: "El vehículo no existe en el catálogo.",
          },
          404,
        );
      }
      if (vehiculo.estado === "Vendido") {
        return json(
          {
            ok: false,
            codigo: "VEHICULO_NO_DISPONIBLE",
            mensaje: `El ${vehiculo.modelo} ya fue vendido. Se canceló el registro; elige otro vehículo.`,
          },
          409,
        );
      }

      // 3) Éxito -> 201, el vehículo pasa a "Vendido"
      vehiculo.estado = "Vendido";
      const venta = {
        folio: "VTA-" + String(Date.now()).slice(-6),
        vehiculo: vehiculo.modelo,
        cliente: cliente.nombre.trim(),
        metodoPago: cliente.metodoPago,
        total: vehiculo.precio,
      };
      db.ventas.push(venta);
      const solicitud = db.solicitudes.find((s) => s.id === solicitudId);
      if (solicitud) solicitud.estado = "Atendida";

      return json({ ok: true, venta }, 201);
    }

    // POST /api/vehiculos  (alta de una unidad en el almacén)
    if (metodo === "POST" && ruta === "/vehiculos") {
      if (!usuario) return sinSesion();
      if (![ROL.VENDEDOR, ROL.ADMIN].includes(usuario.rol)) {
        return sinPermiso(usuario);
      }

      const marca = String(body.marca || "").trim();
      const nombre = String(body.modelo || "").trim();
      const version = String(body.version || "").trim();
      const anio = Number(body.anio);
      const precio = Number(body.precio);
      const km = body.km === "" || body.km == null ? 0 : Number(body.km);
      const codigo = String(body.codigo || "")
        .trim()
        .toUpperCase();
      const anioMaximo = new Date().getFullYear() + 1;

      // Ficha técnica (del modelo) y estado (de la unidad), igual que el PHP.
      const motor = String(body.motor || "").trim();
      const transmision = String(body.transmision || "").trim();
      const traccion = String(body.traccion || "").trim();
      const cilindros =
        body.cilindros === "" || body.cilindros == null
          ? null
          : Number(body.cilindros);
      const rendimiento =
        body.rendimiento === "" || body.rendimiento == null
          ? null
          : Number(body.rendimiento);
      const condicion = String(body.condicion || "").trim() || "Seminuevo";
      const garantiaMeses =
        body.garantiaMeses === "" || body.garantiaMeses == null
          ? null
          : Number(body.garantiaMeses);
      const CONDICIONES = ["Seminuevo", "Usado certificado", "Usado"];

      // Mismas reglas y mismas claves que api/rutas/vehiculos.php.
      const errores = {};
      if (!marca) errores.marca = "Escribe la marca del vehículo.";
      if (!nombre)
        errores.modelo = "Escribe el modelo (por ejemplo, Versa).";
      if (!Number.isInteger(anio) || anio < 1950 || anio > anioMaximo)
        errores.anio = `El año debe estar entre 1950 y ${anioMaximo}.`;
      if (!Number.isFinite(precio) || precio <= 0)
        errores.precio = "El precio debe ser mayor que cero.";
      if (!Number.isInteger(km) || km < 0)
        errores.km = "El kilometraje debe ser un número entero positivo.";
      if (codigo && !/^[A-Z0-9][A-Z0-9-]{2,29}$/.test(codigo))
        errores.codigo =
          "El código debe tener entre 3 y 30 caracteres: letras, números y guiones.";
      if (
        cilindros !== null &&
        (!Number.isInteger(cilindros) || cilindros < 1 || cilindros > 16)
      )
        errores.cilindros = "Los cilindros deben ser un número entre 1 y 16.";
      if (
        rendimiento !== null &&
        (!Number.isFinite(rendimiento) ||
          rendimiento <= 0 ||
          rendimiento > 50)
      )
        errores.rendimiento =
          "El rendimiento debe ser un número entre 0 y 50 km/l.";
      if (!CONDICIONES.includes(condicion))
        errores.condicion =
          "La condición debe ser Seminuevo, Usado certificado o Usado.";
      if (
        garantiaMeses !== null &&
        (!Number.isInteger(garantiaMeses) ||
          garantiaMeses < 0 ||
          garantiaMeses > 120)
      )
        errores.garantiaMeses =
          "La garantía debe ser un número de meses entre 0 y 120.";

      // La foto se elige de la carpeta: solo nombres que existan en FOTOS.
      const imagen = String(body.imagen || "").trim();
      const prefijoFotos = "img/vehiculos/";
      const imagenOk =
        imagen === "" ||
        (imagen.startsWith(prefijoFotos) &&
          FOTOS.includes(imagen.slice(prefijoFotos.length)));

      if (!imagenOk) errores.imagen = "Elige una foto de la carpeta del catálogo.";

      if (Object.keys(errores).length > 0) {
        return json(
          {
            ok: false,
            codigo: "DATOS_INCOMPLETOS",
            mensaje:
              "Faltan datos del vehículo. Corrígelos y vuelve a intentar.",
            errores,
          },
          400,
        );
      }

      const prefijo = `CRX-${anio}-`;
      const id =
        codigo ||
        prefijo +
          String(
            db.vehiculos.filter((v) => v.id.startsWith(prefijo)).length + 1,
          ).padStart(3, "0");

      if (db.vehiculos.some((v) => v.id === id)) {
        return json(
          {
            ok: false,
            codigo: "VEHICULO_DUPLICADO",
            mensaje: `Ya existe una unidad con el código ${id}.`,
          },
          409,
        );
      }

      const nombreCompuesto = `${marca} ${nombre} ${anio}${version ? ` · ${version}` : ""}`;
      // Si el modelo ya está en el catálogo, se respeta su ficha: no se
      // pisa con la de un alta nueva.
      const existente = db.vehiculos.find((v) => v.modelo === nombreCompuesto);

      const vehiculo = {
        id,
        modelo: nombreCompuesto,
        anio,
        km,
        precio,
        estado: "Disponible",
        imagen: imagen || null,
        motor: existente ? existente.motor : motor || null,
        transmision: existente ? existente.transmision : transmision || null,
        traccion: existente ? existente.traccion : traccion || null,
        cilindros: existente ? existente.cilindros : cilindros,
        rendimiento: existente ? existente.rendimiento : rendimiento,
        condicion,
        garantiaMeses,
      };
      db.vehiculos.push(vehiculo);

      return json(
        {
          ok: true,
          mensaje: "Vehículo dado de alta en el almacén.",
          vehiculo,
        },
        201,
      );
    }

    // GET /api/almacen  (stock por modelo, calculado)
    if (metodo === "GET" && ruta === "/almacen") {
      if (!usuario) return sinSesion();
      if (![ROL.VENDEDOR, ROL.ADMIN].includes(usuario.rol)) {
        return sinPermiso(usuario);
      }

      const grupos = new Map();
      db.vehiculos.forEach((v) => {
        const grupo = grupos.get(v.modelo) || {
          modeloId: grupos.size + 1,
          marca: v.modelo.split(" ")[0],
          modelo: v.modelo,
          anio: v.anio,
          disponibles: 0,
          vendidos: 0,
          total: 0,
        };
        if (v.estado === "Disponible") grupo.disponibles += 1;
        else grupo.vendidos += 1;
        grupo.total += 1;
        grupos.set(v.modelo, grupo);
      });

      const modelos = [...grupos.values()];

      return json({
        ok: true,
        modelos,
        totales: {
          modelos: modelos.length,
          disponibles: modelos.reduce((suma, m) => suma + m.disponibles, 0),
          vendidos: modelos.reduce((suma, m) => suma + m.vendidos, 0),
        },
      });
    }

    // GET /api/imagenes  (fotos disponibles para el alta)
    if (metodo === "GET" && ruta === "/imagenes") {
      if (!usuario) return sinSesion();
      if (![ROL.VENDEDOR, ROL.ADMIN].includes(usuario.rol)) {
        return sinPermiso(usuario);
      }

      return json({
        ok: true,
        imagenes: FOTOS.map((archivo) => ({
          archivo,
          url: `img/vehiculos/${archivo}`,
        })),
      });
    }

    /* ----- Administración (solo admin) ----- */

    // GET /api/admin/usuarios
    if (metodo === "GET" && ruta === "/admin/usuarios") {
      if (!usuario) return sinSesion();
      if (usuario.rol !== ROL.ADMIN) return sinPermiso(usuario);
      return json({
        ok: true,
        usuarios: db.usuarios.map(publico),
      });
    }

    return json({ ok: false, mensaje: "Endpoint no encontrado." }, 404);
  }

  /* ---------------- Cliente HTTP ---------------- */
  class ApiError extends Error {
    constructor(mensaje, status, detalle = {}) {
      super(mensaje);
      this.name = "ApiError";
      this.status = status;
      this.detalle = detalle;
    }
  }

  /**
   * Envoltura de fetch(): agrega cabeceras JSON, adjunta el token de la
   * sesión activa y lanza ApiError con el mensaje del servidor cuando la
   * respuesta no es 2xx.
   */
  async function peticion(ruta, { method = "GET", datos } = {}) {
    const http = SIMULAR_BACKEND ? fetchSimulado : fetch;
    const token = proveedorToken();

    const cabeceras = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (token) cabeceras.Authorization = `Bearer ${token}`;

    const respuesta = await http(`${API_BASE}${ruta}`, {
      method,
      headers: cabeceras,
      body: datos ? JSON.stringify(datos) : undefined,
    });

    const cuerpo = await respuesta.json().catch(() => ({}));

    if (!respuesta.ok) {
      throw new ApiError(
        cuerpo.mensaje || `Error del servidor (${respuesta.status})`,
        respuesta.status,
        cuerpo,
      );
    }
    return cuerpo;
  }

  return {
    ROL,
    API_BASE,
    peticion,
    conectarSesion,
    // Solo para inspección desde la consola del navegador.
    _db: db,
  };
})();
