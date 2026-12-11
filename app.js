"use strict";

(() => {
  const MAXIMO_BYTES = 4096;
  const formulario = document.querySelector("#formulario");
  const catalogo = leerCatalogo();
  const ESPERA_CIERRE_MS = 8000;
  // telegram-web-app.js crea WebApp en cualquier navegador; fuera de Telegram su plataforma es "unknown".
  const webAppOriginal = window.Telegram?.WebApp;
  const webApp = webAppOriginal && webAppOriginal.platform !== "unknown" ? webAppOriginal : null;
  const boton = document.querySelector("#enviar");
  const mensaje = document.querySelector("#mensaje");
  const campoRca = document.querySelector("#requiere_rca");
  const grupoRca = document.querySelector("#grupo-descripcion-rca");
  const detalleEstado = document.querySelector("#grupo-estado-detalle");
  const fechaSolucion = document.querySelector("#hora_solucion");
  const solucionPendiente = document.querySelector("#hora-solucion-pendiente");

  function leerCatalogo() {
    try {
      const valor = new URLSearchParams(window.location.search).get("catalogo");
      const datos = valor ? JSON.parse(valor) : null;
      if (!datos || typeof datos !== "object" || Array.isArray(datos)) return null;
      return datos;
    } catch {
      return null;
    }
  }

  function mostrarMensaje(texto) {
    mensaje.textContent = texto;
    mensaje.hidden = false;
  }

  function normalizar(texto) {
    return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("es");
  }

  function llenarOpciones(select) {
    const valores = catalogo?.[select.dataset.catalogo];
    if (!Array.isArray(valores) || valores.length === 0 || !valores.every((v) => typeof v === "string")) {
      throw new Error("No se pudieron cargar las opciones del formulario. Contacta al administrador.");
    }
    select.replaceChildren(new Option("Selecciona una opción", ""));
    for (const valor of valores) select.add(new Option(valor, valor));
  }

  function formatearFecha(valor) {
    const [fecha, hora] = valor.split("T");
    const [anio, mes, dia] = fecha.split("-");
    return `${dia}/${mes}/${anio} ${hora}`;
  }

  function fechaLocal(clave) {
    const elemento = formulario.querySelector(`[data-clave="${clave}"]`);
    return elemento.type === "datetime-local" && elemento.value ? formatearFecha(elemento.value) : elemento.value.trim();
  }

  function construirEnvio() {
    const campos = {};
    for (const elemento of formulario.querySelectorAll("[data-clave]")) {
      campos[elemento.dataset.clave] = elemento.dataset.clave.startsWith("hora_")
        ? fechaLocal(elemento.dataset.clave)
        : elemento.value.trim();
    }
    campos.hora_solucion = solucionPendiente.checked ? "Pendiente" : fechaLocal("hora_solucion");
    if (normalizar(campos.requiere_rca) !== "si") campos.descripcion_rca = "";
    return {
      campos,
      estado_detalle: detalleEstado.hidden
        ? ""
        : document.querySelector("#estado_detalle").value.trim(),
    };
  }

  function estadoEsEleccion() {
    return Array.isArray(catalogo.estado_actual) && catalogo.estado_actual.length > 0;
  }

  function configurarCampos() {
    // Si Estado es texto libre en SharePoint no llega en el catálogo: se cambia a campo de texto antes de llenar listas.
    if (!estadoEsEleccion()) {
      const selector = document.querySelector("#estado_actual");
      const entrada = document.createElement("input");
      entrada.id = selector.id;
      entrada.dataset.clave = selector.dataset.clave;
      entrada.type = "text";
      entrada.required = true;
      selector.replaceWith(entrada);
      detalleEstado.hidden = true;
      document.querySelector("#estado_detalle").required = false;
    }
    for (const select of formulario.querySelectorAll("select[data-catalogo]")) {
      llenarOpciones(select);
    }
  }

  function actualizarCondicionales() {
    const requiereRca = normalizar(campoRca.value) === "si";
    grupoRca.hidden = !requiereRca;
    document.querySelector("#descripcion_rca").required = requiereRca;
    if (!requiereRca) document.querySelector("#descripcion_rca").value = "";
    const estadoConOpciones = estadoEsEleccion();
    detalleEstado.hidden = !estadoConOpciones;
    document.querySelector("#estado_detalle").required = estadoConOpciones;
  }

  function bytesUtf8(texto) {
    return new TextEncoder().encode(texto).length;
  }

  function validarAntesDeEnviar() {
    if (!formulario.reportValidity()) return false;
    const warroom = document.querySelector("#link_warroom").value.trim();
    if (normalizar(warroom) !== "no" && !/^https:\/\/[^ ]+/i.test(warroom)) {
      mostrarMensaje("El Link de Warroom debe ser una URL https:// válida o «No».");
      document.querySelector("#link_warroom").focus();
      return false;
    }
    if (!webApp) {
      mostrarMensaje("Abre el formulario desde el botón del bot en Telegram.");
      return false;
    }
    return true;
  }

  try {
    if (!catalogo) throw new Error("No se pudo cargar el catálogo de opciones. Ábrelo desde el bot.");
    configurarCampos();
    actualizarCondicionales();
    campoRca.addEventListener("change", actualizarCondicionales);
    solucionPendiente.addEventListener("change", () => {
      fechaSolucion.disabled = solucionPendiente.checked;
      fechaSolucion.required = !solucionPendiente.checked;
      if (solucionPendiente.checked) fechaSolucion.value = "";
    });
    webApp?.ready();
    webApp?.expand();
    formulario.addEventListener("submit", (evento) => {
      evento.preventDefault();
      if (!validarAntesDeEnviar()) return;
      const datos = JSON.stringify(construirEnvio());
      if (bytesUtf8(datos) > MAXIMO_BYTES) {
        mostrarMensaje("El formulario supera el tamaño permitido por Telegram. Reduce la descripción e inténtalo de nuevo.");
        return;
      }
      const restablecerBoton = (texto) => {
        boton.disabled = false;
        boton.textContent = "Revisar y enviar";
        mostrarMensaje(texto);
      };
      boton.disabled = true;
      boton.textContent = "Enviando…";
      try {
        webApp.sendData(datos);
        // Si Telegram acepta el envío cierra la Mini App; si sigue abierta, se libera el botón.
        window.setTimeout(
          () => restablecerBoton("No se recibió respuesta de Telegram. Cierra el formulario y vuelve a abrirlo desde el bot."),
          ESPERA_CIERRE_MS,
        );
      } catch {
        restablecerBoton("No se pudo enviar el formulario. Comprueba tu conexión e inténtalo de nuevo.");
      }
    });
  } catch (error) {
    mostrarMensaje(error instanceof Error ? error.message : "No se pudo abrir el formulario.");
    boton.disabled = true;
  }
})();
