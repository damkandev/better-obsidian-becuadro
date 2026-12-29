import { Plugin, debounce, setIcon } from "obsidian";
import { iconoEstado, iconoPrioridad, iniciales, titulo } from "./lista";
import { lectura } from "./variables";

// Ícono de cada propiedad, en la columna de la clave.
const CLAVES: Record<string, string> = {
  id: "hash",
  estado: "circle-dashed",
  prioridad: "signal-high",
  "tamaño": "ruler",
  problema: "circle-alert",
  shaper: "user-round",
  encargado: "user-round",
  equipo: "users-round",
  ciclo: "refresh-cw",
  inicio: "calendar",
  fin: "calendar-check",
  pitch: "target",
  este_sprint: "zap",
  depende_de: "link-2",
  historial_sprints: "history",
};

// Las propiedades con selector muestran una ficha con ícono, como los botones de propiedades de Linear.
// El <select> queda encima, invisible, así que el clic sigue abriendo el menú.
function ficha(clave: string, valor: string, el: HTMLElement) {
  el.empty();
  el.toggleClass("is-vacio", !valor);
  const icono = el.createSpan("bq-ficha-icono");
  if (clave === "estado") icono.innerHTML = iconoEstado(valor || "shaping");
  else if (clave === "prioridad") icono.innerHTML = iconoPrioridad(valor);
  else if (clave === "shaper" || clave === "encargado") {
    if (valor) icono.createSpan({ cls: "bq-avatar", text: iniciales(valor) });
    else setIcon(icono, "user-round");
  } else if (clave === "tamaño") icono.createSpan({ cls: "bq-talla", text: valor ? valor.toUpperCase() : "–" });
  else setIcon(icono, CLAVES[clave] ?? "circle");
  el.createSpan({ text: valor ? (clave === "tamaño" ? { s: "Chico", m: "Mediano", l: "Grande" }[valor.toLowerCase()] ?? valor : titulo(valor)) : "Sin asignar" });
}

function decorar(raiz: HTMLElement) {
  raiz.querySelectorAll<HTMLElement>(".cm-table-widget .table-cell-wrapper").forEach(lectura);
  raiz.querySelectorAll<HTMLElement>(".metadata-property[data-property-key]").forEach(prop => {
    const clave = prop.dataset.propertyKey!;
    const cabeza = prop.querySelector<HTMLElement>(".metadata-property-key");
    if (cabeza && !cabeza.querySelector(".bq-clave-icono")) setIcon(cabeza.createSpan("bq-clave-icono"), CLAVES[clave] ?? "dot");
    if (cabeza && cabeza.firstElementChild?.className !== "bq-clave-icono") cabeza.prepend(cabeza.querySelector(".bq-clave-icono")!);

    const select = prop.querySelector<HTMLSelectElement>(".becuadro-editor select");
    if (!select) return;
    const editor = select.parentElement!;
    editor.addClass("bq-con-ficha");
    let el = editor.querySelector<HTMLElement>(":scope > .bq-ficha");
    if (!el) el = editor.createSpan("bq-ficha");
    if (el.dataset.valor !== select.value || !el.childElementCount) {
      el.dataset.valor = select.value;
      ficha(clave, select.value, el);
    }
  });
}

export function propiedadesLindas(plugin: Plugin) {
  const todo = debounce(() => decorar(document.body), 50, true);
  // ponytail: observa todo el body; decorar es idempotente y barato. Acotarlo a las notas si algún día pesa.
  const observador = new MutationObserver(todo);
  observador.observe(document.body, { childList: true, subtree: true });
  plugin.register(() => {
    observador.disconnect();
    document.querySelectorAll(".bq-ficha, .bq-clave-icono").forEach(el => el.remove());
    document.querySelectorAll(".bq-con-ficha").forEach(el => el.removeClass("bq-con-ficha"));
  });
  plugin.registerDomEvent(document, "change", evt => {
    if ((evt.target as HTMLElement).closest(".metadata-property")) todo();
  });
  todo();
}
