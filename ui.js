"use strict";

/**
 * CAREXP — ui.js
 * ------------------------------------------------------------------
 * Helpers de interfaz compartidos por las dos pantallas.
 * No sabe nada del negocio ni de HTTP: solo DOM y formato.
 * ------------------------------------------------------------------
 */

const UI = (() => {
  /* ---------------- Rutas del sitio ---------------- */
  const RUTAS = Object.freeze({
    inicio: "index.html",
    panel: "vendedor.html",
    acceso: "login.html",
    registro: "registro.html",
  });

  /* ---------------- DOM ---------------- */
  const $ = (id) => document.getElementById(id);

  /** Crea un nodo con clase y texto (sin innerHTML: evita inyección). */
  function crear(etiqueta, clase, texto) {
    const nodo = document.createElement(etiqueta);
    if (clase) nodo.className = clase;
    if (texto !== undefined) nodo.textContent = texto;
    return nodo;
  }

  /* ---------------- Formato ---------------- */
  const moneda = (n) => "$" + Number(n).toLocaleString("es-MX");

  const numero = (n) => Number(n).toLocaleString("es-MX");

  /**
   * Placeholder cuando la unidad no tiene foto. Es un data URI: no genera
   * otra petición y nunca se ve el ícono de "imagen rota".
   */
  const SIN_FOTO =
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900">
        <rect width="1200" height="900" fill="#202024"/>
        <g fill="none" stroke="#3a3a40" stroke-width="16" stroke-linecap="round">
          <path d="M300 585h600"/>
          <path d="M360 585l52-110h376l52 110"/>
          <path d="M412 475h376"/>
        </g>
        <circle cx="470" cy="600" r="58" fill="none" stroke="#3a3a40" stroke-width="16"/>
        <circle cx="730" cy="600" r="58" fill="none" stroke="#3a3a40" stroke-width="16"/>
        <text x="600" y="760" text-anchor="middle" font-family="system-ui,sans-serif" font-size="46" fill="#5c5c63">Sin foto</text>
      </svg>`,
    );

  /* ---------------- Mensajes de estado ---------------- */
  const TIPOS = ["loading", "success", "error"];

  /**
   * Muestra un mensaje en una región aria-live.
   * Usa classList (no className) para no borrar clases ajenas al estado.
   */
  function mostrarEstado(elemento, tipo, texto) {
    if (!elemento) return;
    elemento.hidden = false;
    TIPOS.forEach((t) => elemento.classList.remove(`feedback--${t}`));
    elemento.classList.add(`feedback--${tipo}`);
    elemento.textContent = texto;
  }

  function ocultarEstado(elemento) {
    if (!elemento) return;
    elemento.hidden = true;
    TIPOS.forEach((t) => elemento.classList.remove(`feedback--${t}`));
    elemento.textContent = "";
  }

  /**
   * Ejecuta una tarea asíncrona mostrando "cargando", y luego el error si
   * falla. Deshabilita el botón para evitar envíos duplicados y restaura
   * su contenido original al terminar.
   */
  async function conEstado(boton, textoCarga, tarea, elementoEstado) {
    const contenidoOriginal = boton ? boton.innerHTML : "";
    if (boton) {
      boton.disabled = true;
      boton.setAttribute("aria-busy", "true");
      if (boton.classList.contains("cta-btn")) {
        boton.textContent = textoCarga;
      }
    }
    const salida =
      elementoEstado || $("statusMessage") || $("formStatus") || $("globalStatus");
    mostrarEstado(salida, "loading", textoCarga);

    try {
      return await tarea();
    } catch (error) {
      console.error("[CAREXP] Error:", error);
      mostrarEstado(
        salida,
        "error",
        error.message || "No se pudo completar la solicitud.",
      );
      return null;
    } finally {
      if (boton) {
        boton.disabled = false;
        boton.removeAttribute("aria-busy");
        boton.innerHTML = contenidoOriginal;
      }
    }
  }

  return {
    RUTAS,
    $,
    crear,
    moneda,
    numero,
    SIN_FOTO,
    mostrarEstado,
    ocultarEstado,
    conEstado,
  };
})();
