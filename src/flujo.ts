import { setIcon } from "obsidian";

// Bloques de los pitches dibujados en vez de en monoespaciado. Las dos variantes leen lo mismo:
// cada línea «Rol: contenido» (o «[rol] contenido») es un paso; las que empiezan con espacios siguen al anterior;
// una línea con solo «↓» es una flecha hacia abajo; «·» separa datos, que van como fichas.
// ```flujo-chat: quien habla va en globo; lo que viene tras dos espacios y «→» es una nota.
// ```flujo: «→» encadena pasos, «1.» numera y el resto es texto. Hoy y el pitch anterior van atenuados.

const ICONOS: Record<string, string> = {
  postulante: "user-round",
  persona: "user-round",
  agente: "bot",
  equipo: "users-round",
  candidato: "id-card",
  vacante: "briefcase",
  hoy: "clock",
  propuesta: "lightbulb",
  "pitch anterior": "history",
  "este pitch": "target",
};
const ANTES = new Set(["hoy", "pitch anterior"]);
const HABLAN = new Set(["postulante", "persona", "agente", "equipo"]);

type Paso = { rol: string; lineas: string[] } | "flecha";

function leer(fuente: string): Paso[] {
  const pasos: Paso[] = [];
  for (const linea of fuente.split("\n")) {
    if (!linea.trim()) continue;
    if (/^\s*↓\s*$/.test(linea)) {
      pasos.push("flecha");
      continue;
    }
    const m = linea.match(/^(\[[^\]]+\]|[^\s:[][^:]{0,24}):?\s+(.*)$/);
    const ultimo = pasos[pasos.length - 1];
    if (m && !/^\s/.test(linea)) pasos.push({ rol: m[1].replace(/[[\]]/g, "").trim(), lineas: [m[2].trim()] });
    else if (ultimo && ultimo !== "flecha") ultimo.lineas.push(linea.trim());
    else pasos.push({ rol: "", lineas: [linea.trim()] });
  }
  return pasos;
}

function fichas(padre: HTMLElement, texto: string, clase = "bq-dato") {
  texto.split(/\s*·\s*/).filter(Boolean).forEach(t => padre.createSpan({ cls: clase, text: t }));
}

function pasos(padre: HTMLElement, texto: string) {
  const linea = padre.createDiv("bq-flujo-linea");
  const numero = texto.match(/^(\d+)\.\s+(.*)$/);
  const cuerpo = numero ? numero[2] : texto;
  if (numero) linea.createSpan({ cls: "bq-flujo-numero", text: numero[1] });
  if (cuerpo.includes("→"))
    cuerpo.split(/\s*→\s*/).forEach((paso, i) => {
      if (i) setIcon(linea.createSpan("bq-flujo-sig"), "arrow-right");
      linea.createSpan({ cls: "bq-dato", text: paso });
    });
  else if (cuerpo.includes("·")) fichas(linea, cuerpo);
  else linea.createSpan({ cls: "bq-flujo-texto", text: cuerpo });
}

function chat(padre: HTMLElement, texto: string, habla: boolean) {
  const [mensaje, nota] = texto.split(/\s{2,}→\s*/);
  const linea = padre.createDiv("bq-flujo-linea");
  if (habla) linea.createSpan({ cls: "bq-burbuja", text: mensaje });
  else fichas(linea, mensaje);

  if (nota) {
    const notas = padre.createDiv("bq-flujo-notas");
    setIcon(notas.createSpan("bq-flujo-sig"), "corner-down-right");
    fichas(notas, nota, "bq-nota");
  }
}

export function flujo(fuente: string, el: HTMLElement, esChat: boolean) {
  const caja = el.createDiv("bq-flujo");
  for (const paso of leer(fuente)) {
    const fila = caja.createDiv("bq-flujo-paso");
    if (paso === "flecha") {
      fila.addClass("is-flecha");
      fila.createDiv();
      setIcon(fila.createDiv("bq-flujo-abajo"), "arrow-down");
      continue;
    }
    const clave = paso.rol.toLowerCase();
    const rol = fila.createDiv("bq-flujo-rol");
    if (paso.rol) {
      setIcon(rol.createSpan("bq-flujo-icono"), ICONOS[clave] ?? "circle-dot");
      rol.createSpan({ text: paso.rol });
    }
    const cuerpo = fila.createDiv("bq-flujo-cuerpo");
    fila.toggleClass("is-agente", clave === "agente");
    fila.toggleClass("is-antes", !esChat && ANTES.has(clave));
    for (const linea of paso.lineas) esChat ? chat(cuerpo, linea, HABLAN.has(clave)) : pasos(cuerpo, linea);
  }
}
