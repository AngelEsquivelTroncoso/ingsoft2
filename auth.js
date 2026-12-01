"use strict";

/**
 * CAREXP — auth.js
 * ------------------------------------------------------------------
 * Sesión del prototipo y guardas de navegación.
 *
 * ADVERTENCIA DE SEGURIDAD
 * Un frontend estático NO puede autenticar de verdad: cualquiera puede
 * escribir en sessionStorage desde la consola y "entrar". Esto modela
 * el FLUJO (login, sesión, roles, guardas, logout), no la seguridad.
 * En producción:
 *   - el token viaja en cookie httpOnly + Secure + SameSite
 *   - el servidor valida cada request y decide el rol
 *   - las guardas del cliente son solo UX
 * ------------------------------------------------------------------
 */

const Auth = (() => {
  const CLAVE = "carexp:sesion:v1";

  /* ---------------- Almacenamiento ---------------- */
  /**
   * sessionStorage puede estar bloqueado (p. ej. algunos navegadores con
   * file://). Si falla, se cae a memoria: la sesión funciona dentro de
   * la misma página pero no sobrevive a la navegación.
   */
  const respaldo = { valor: null };

  function almacenDisponible() {
    try {
      const prueba = "__carexp_test__";
      window.sessionStorage.setItem(prueba, "1");
      window.sessionStorage.removeItem(prueba);
      return true;
    } catch {
      return false;
    }
  }

  const hayAlmacen = almacenDisponible();

  function leerCrudo() {
    if (!hayAlmacen) return respaldo.valor;
    try {
      return window.sessionStorage.getItem(CLAVE);
    } catch {
      return respaldo.valor;
    }
  }

  function escribirCrudo(valor) {
    respaldo.valor = valor;
    if (!hayAlmacen) return;
    try {
      if (valor === null) window.sessionStorage.removeItem(CLAVE);
      else window.sessionStorage.setItem(CLAVE, valor);
    } catch (error) {
      console.warn("[CAREXP] No se pudo escribir la sesión:", error);
    }
  }

  /* ---------------- Sesión ---------------- */
  function sesion() {
    const crudo = leerCrudo();
    if (!crudo) return null;
    try {
      const datos = JSON.parse(crudo);
      if (!datos || !datos.token || !datos.usuario) return null;
      return datos;
    } catch {
      return null;
    }
  }

  function guardar(sesionNueva) {
    escribirCrudo(JSON.stringify(sesionNueva));
  }

  function limpiar() {
    escribirCrudo(null);
  }

  const usuario = () => sesion()?.usuario || null;
  const rol = () => usuario()?.rol || null;
  const estaLogueado = () => sesion() !== null;

  /** ¿El rol actual está en la lista? Sin sesión devuelve false. */
  const tieneRol = (roles) => {
    const actual = rol();
    return actual ? roles.includes(actual) : false;
  };

  /** A dónde va cada rol después de entrar. */
  const destinoPorRol = (rolUsuario) =>
    rolUsuario === API.ROL.CLIENTE ? UI.RUTAS.inicio : UI.RUTAS.panel;

  /* ---------------- Navegación ---------------- */
  const rutaActual = () =>
    window.location.pathname.split("/").pop() + window.location.search;

  /**
   * Evita redirecciones abiertas: solo acepta rutas relativas del sitio.
   * (Un `?redirect=https://otro.sitio` sería un open redirect.)
   */
  function destinoSeguro(valor, porDefecto) {
    if (!valor) return porDefecto;
    const limpio = String(valor).trim();
    if (!limpio) return porDefecto;
    if (/^(?:[a-z]+:)?\/\//i.test(limpio)) return porDefecto;
    if (limpio.startsWith("\\")) return porDefecto;
    if (!/^[A-Za-z0-9._%\-/?=&]+$/.test(limpio)) return porDefecto;
    return limpio;
  }

  function irAAcceso(motivo) {
    const destino = encodeURIComponent(rutaActual());
    const extra = motivo ? `&motivo=${encodeURIComponent(motivo)}` : "";
    window.location.replace(`${UI.RUTAS.acceso}?redirect=${destino}${extra}`);
  }

  /* ---------------- Casos de uso ---------------- */
  async function iniciar(correo, password) {
    const respuesta = await API.peticion("/auth/login", {
      method: "POST",
      datos: { correo, password },
    });
    guardar({ token: respuesta.token, usuario: respuesta.usuario });
    return respuesta.usuario;
  }

  /**
   * Alta de cliente. El backend ignora cualquier rol que mande el cliente:
   * la cuenta nueva siempre es de cliente. Deja la sesión iniciada.
   */
  async function registrar(nombre, correo, password) {
    const respuesta = await API.peticion("/auth/registro", {
      method: "POST",
      datos: { nombre, correo, password },
    });
    guardar({ token: respuesta.token, usuario: respuesta.usuario });
    return respuesta.usuario;
  }

  async function cerrar() {
    try {
      await API.peticion("/auth/cerrar-sesion", { method: "POST" });
    } catch (error) {
      console.error("[CAREXP] Cerrar sesión:", error);
    } finally {
      limpiar();
      window.location.replace(UI.RUTAS.acceso);
    }
  }

  /**
   * Valida la sesión contra el servidor y aplica las guardas declaradas
   * en la página con <body data-rol-requerido="vendedor,admin">.
   *
   * Devuelve:
   *   { ok: true,  usuario }
   *   { ok: false, motivo: "sesion"  }  -> redirige a login.html
   *   { ok: false, motivo: "permiso" }  -> la página muestra el 403
   */
  async function proteger() {
    const requisitos = (document.body.dataset.rolRequerido || "")
      .split(",")
      .map((r) => r.trim())
      .filter(Boolean);

    const actual = sesion();
    if (!actual) {
      irAAcceso("sesion");
      return { ok: false, motivo: "sesion" };
    }

    let confirmado;
    try {
      const respuesta = await API.peticion("/auth/sesion");
      confirmado = respuesta.usuario;
      guardar({ token: actual.token, usuario: confirmado });
    } catch (error) {
      console.warn("[CAREXP] Sesión rechazada:", error.message);
      limpiar();
      irAAcceso("sesion");
      return { ok: false, motivo: "sesion" };
    }

    if (requisitos.length > 0 && !requisitos.includes(confirmado.rol)) {
      return { ok: false, motivo: "permiso", usuario: confirmado };
    }

    return { ok: true, usuario: confirmado };
  }

  /**
   * Para acciones puntuales de una página pública ("Contactar asesor"):
   * si no hay sesión, manda al login y devuelve false.
   */
  function requerirSesion() {
    if (sesion()) return true;
    irAAcceso("sesion");
    return false;
  }

  /* ---------------- Cableado con el cliente HTTP ---------------- */
  API.conectarSesion(() => sesion()?.token || null);

  return {
    CLAVE,
    hayAlmacen,
    sesion,
    usuario,
    rol,
    estaLogueado,
    tieneRol,
    destinoPorRol,
    destinoSeguro,
    rutaActual,
    iniciar,
    registrar,
    cerrar,
    proteger,
    requerirSesion,
    limpiar,
  };
})();
