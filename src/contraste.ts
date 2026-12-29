import { App, FileSystemAdapter, MarkdownPostProcessorContext, MarkdownView, Notice, Scope, TFile, debounce, editorInfoField, setIcon } from "obsidian";
import { StateEffect } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { Cambio, CitaFuente, Conserva, Contraste, Propuesta, Punto, Resolucion, Veredicto, aplicar, buscar, comprobar, enElRepo, enNota, fechaDe, haceCuanto, leerContraste, leerResolucion, lineaDe, lineaDeLog, masReciente, paso, resoluciones, tramos } from "./agentes";
import { NOMBRES, adjunto, etiqueta } from "./chat";
import { consultar, detenerConsultas } from "./consultas";
import { AVISO_GIT, fs, pendientes } from "./git";
import { frontmatter } from "./lista";
import type Becuadro from "./main";

// Lo que un pitch dice contra lo que dicen sus fuentes. El agente compara y el plugin comprueba cada cita en su archivo,
// destaca los fragmentos en la nota y, al pasar el cursor, muestra las dos caras.
// Se guarda en .git: las citas quedan solo en este computador y nunca se suben con la nota.
const ARCHIVO = ".git/becuadro-contraste.json";
const VEREDICTOS: Record<Veredicto, string> = { no: "No se sostiene", parte: "Se sostiene en parte", si: "Se sostiene" };
const GRUPOS: [Veredicto, string, string][] = [["no", "no se sostiene", "no se sostienen"], ["parte", "en parte", "en parte"], ["si", "se sostiene", "se sostienen"]];
const RESUELTOS: [string, string, string] = ["resuelto", "resuelto", "resueltos"];

const CONSERVA: Record<Conserva, string> = { pitch: "conservar lo que dice el pitch", fuentes: "seguir a las fuentes", ambas: "conservar una parte de cada uno" };

const todos = new Map<string, Contraste>();
// Un encargo de resolución en curso, de uno o varios puntos: qué está haciendo, qué abrió y cómo detenerlo.
type Trabajo = { texto: string; archivos: string[]; parar: () => void };
const pensando = new Map<string, Trabajo>(); // puntos que esperan su propuesta
const contrastando = new Set<string>(); // notas que el agente está comparando
const claveDe = (ruta: string, punto: Punto) => `${ruta}#${punto.texto}`;
export const yaResueltos = (ruta: string) => todos.get(ruta)?.puntos.filter(p => p.resuelto) ?? [];
const lugar = (app: App) => `${(app.vault.adapter as FileSystemAdapter).getBasePath()}/${ARCHIVO}`;

function cargar(app: App) {
  let datos: Record<string, unknown> = {};
  try { datos = JSON.parse(fs().readFileSync(lugar(app), "utf8")); } catch {} // aún no hay ninguno
  todos.clear();
  for (const [ruta, c] of Object.entries(datos)) {
    const leido = leerContraste(JSON.stringify(c));
    if (leido) todos.set(ruta, leido);
  }
}

function escribir(app: App) {
  const datos = Object.fromEntries([...todos].map(([ruta, c]) => [ruta, { nota: ruta, sin_leer: c.sinLeer, puntos: c.puntos }]));
  try { fs().writeFileSync(lugar(app), JSON.stringify(datos, null, 2)); }
  catch { new Notice("No pude guardar el contraste: la bóveda no está en un repositorio de git. Se pierde al cerrar Obsidian."); }
}

// Guarda lo que respondió el agente. Sin una ruta válida, vale para la nota de la conversación.
export function guardarContraste(app: App, contraste: Contraste, nota?: TFile) {
  const archivo = app.vault.getFileByPath(contraste.nota) ?? nota;
  if (!archivo) return void new Notice("El contraste no dice de qué nota es.");
  // Lo ya resuelto se conserva: al contrastar de nuevo, el agente lo recibe para no repetirlo.
  const nuevos = new Set(contraste.puntos.map(p => p.texto)), resueltos = yaResueltos(archivo.path).filter(p => !nuevos.has(p.texto));
  todos.set(archivo.path, { ...contraste, puntos: [...contraste.puntos, ...resueltos] });
  escribir(app);
  entrando = archivo.path;
  repintar(app);
  window.setTimeout(() => { entrando = ""; repintar(app, false); }, 1600);
}

const puntoDe = (r: Resolucion) => todos.get(r.nota)?.puntos.find(p => p.texto === r.texto);

export function marcarContraste(app: App, ruta: string, enCurso: boolean) {
  contrastando[enCurso ? "add" : "delete"](ruta);
  app.workspace.trigger(AVISO_GIT);
}

// Devuelve el punto, si calza con alguno.
export function guardarResolucion(app: App, r: Resolucion): Punto | undefined {
  const punto = puntoDe(r);
  if (!punto) {
    new Notice("La propuesta no calza con ningún punto del contraste.");
    return;
  }
  const { nota: _nota, texto: _texto, fuera, ...propuesta } = r;
  punto.resolucion = propuesta;
  punto.contra = comprobar(punto.contra, fuera);
  punto.favor = comprobar(punto.favor, fuera);
  delete punto.resuelto; // una propuesta nueva se aprueba de nuevo
  escribir(app);
  repintar(app);
  return punto;
}

function editorDeNota(app: App, archivo: TFile) {
  let editor: MarkdownView | undefined;
  notas(app, vista => { if (vista.file === archivo && vista.getMode() === "source") editor ??= vista; });
  return editor?.editor;
}

const textoDe = async (app: App, archivo: TFile) => editorDeNota(app, archivo)?.getValue() ?? await app.vault.cachedRead(archivo);

// Aplica los cambios y su línea del Log en un solo paso. Por el editor, si la nota está abierta: así Cmd+Z deshace todo junto y
// el cursor no salta. Si algo no calza, no cambia nada y devuelve false.
async function escribirEnNota(app: App, archivo: TFile, cambios: Cambio[], log: string) {
  const linea = lineaDeLog(log, new Date()), editor = editorDeNota(app, archivo);
  if (editor) {
    const lista = tramos(editor.getValue(), cambios, linea);
    if (lista) editor.transaction({ changes: lista.map(t => ({ from: editor.offsetToPos(t.desde), to: editor.offsetToPos(t.hasta), text: t.texto })) });
    return !!lista;
  }
  let calza = false;
  await app.vault.process(archivo, texto => {
    const nueva = aplicar(texto, cambios, linea);
    calza = nueva !== null;
    return nueva ?? texto;
  });
  return calza;
}

const quienDecide = (punto: Punto) => punto.resolucion?.log?.match(/^([^—]{2,60}?) — /)?.[1] ?? "Claude";

// La persona aprobó: el cambio entra a la nota, la decisión queda en su Log y el punto deja de estar destacado.
let asiento = 0;
async function resolver(app: App, ruta: string, punto: Punto) {
  const archivo = app.vault.getFileByPath(ruta), propuesta = punto.resolucion;
  if (!archivo || !propuesta) return false;
  // Lo nuevo queda teñido un momento, para ver qué cambió.
  const antes = asentando;
  asentando = [...antes, ...propuesta.cambios.map(c => c.despues.trim()).filter(Boolean)];
  if (!await escribirEnNota(app, archivo, propuesta.cambios, propuesta.log ?? `${quienDecide(punto)} — Se resolvió «${punto.texto}»: ${CONSERVA[propuesta.conserva]}.`)) {
    asentando = antes;
    return false;
  }
  window.clearTimeout(asiento);
  asiento = window.setTimeout(() => { asentando = []; repintar(app, false); }, 1900);
  punto.resuelto = true;
  punto.cuando = new Date().toISOString();
  escribir(app);
  repintar(app);
  return true;
}

// Vuelve a quedar pendiente. El texto de la nota no se toca; el Log lo cuenta.
async function reabrir(app: App, archivo: TFile, punto: Punto) {
  await escribirEnNota(app, archivo, [], `${quienDecide(punto)} — El punto «${punto.texto}» vuelve a quedar pendiente.`);
  delete punto.resuelto;
  delete punto.cuando;
  escribir(app);
  repintar(app);
}

const numeroDe = (ruta: string, texto: string) => (todos.get(ruta)?.puntos.findIndex(p => p.texto === texto) ?? -1) + 1;
const enLista = (n: number[]) => n.length < 2 ? `${n[0]}` : `${n.slice(0, -1).join(", ")} y ${n.at(-1)}`;

// Le pide al agente cómo resolvería uno o varios puntos. Un lote lo ve un solo agente, para que sus propuestas no se crucen.
// Corre aparte del chat y cada propuesta se muestra apenas llega.
async function postular(plugin: Becuadro, archivo: TFile, pedidos: Punto[]) {
  const app = plugin.app, ruta = archivo.path, puntos = pedidos.filter(p => !pensando.has(claveDe(ruta, p)));
  if (!puntos.length) return;
  const trabajo: Trabajo = { texto: "En espera de su turno…", archivos: [], parar: () => {} };
  const faltan = new Set(puntos.map(p => p.texto)), claves = new Map(puntos.map(p => [p.texto, claveDe(ruta, p)]));
  for (const clave of claves.values()) pensando.set(clave, trabajo);
  actualizar(app, ruta);
  const decididos = todos.get(ruta)!.puntos.filter(p => p.resolucion && !faltan.has(p.texto));
  const encargo = plugin.encargoPostular(ruta, await Promise.all(puntos.map(p => conFechas(app, p))), decididos);
  let leidas = 0, detenido = false;
  const parar = consultar(plugin, (app.vault.adapter as FileSystemAdapter).getBasePath(), encargo, {
    alPartir: () => mostrarPaso(app, trabajo, PENSANDO),
    alPaso: texto => {
      const p = paso(texto);
      for (const r of p.tipo === "leer" ? p.archivos : []) {
        if (app.vault.getFileByPath(r) && !trabajo.archivos.includes(r)) trabajo.archivos.push(r);
      }
      mostrarPaso(app, trabajo, AFUERA.test(texto) ? "Abriendo una fuente de afuera…" : p.tipo === "otro" ? PENSANDO : `${etiqueta(p)}…`);
    },
    alTexto: escrito => {
      const lista = resoluciones(escrito);
      for (; leidas < lista.length; leidas++) {
        // Con un solo punto no hay dónde confundirse, aunque el agente no copie igual el fragmento.
        const texto = puntos.length === 1 ? puntos[0].texto : lista[leidas].texto;
        const punto = guardarResolucion(app, { ...lista[leidas], nota: ruta, texto });
        if (!punto || !faltan.delete(texto)) continue;
        pensando.delete(claves.get(texto)!);
        actualizar(app, ruta, claves.get(texto));
      }
    },
    alFin: aviso => {
      const sin = [...faltan].map(t => numeroDe(ruta, t)).filter(Boolean), llegaron = puntos.length - faltan.size;
      for (const t of faltan) pensando.delete(claves.get(t)!);
      if (aviso) new Notice(`${NOMBRES[plugin.chat]} no pudo responder: ${aviso}`, 10000);
      else if (sin.length && !detenido) new Notice(`No llegó una propuesta para ${sin.length > 1 ? "los puntos" : "el punto"} ${enLista(sin)}. Postúlala de nuevo.`);
      else if (llegaron && ficha?.ruta !== ruta) new Notice(llegaron > 1 ? `Hay ${llegaron} propuestas por revisar.` : `Ya hay una propuesta para el punto ${numeroDe(ruta, puntos[0].texto)}.`);
      actualizar(app, ruta);
    },
  });
  trabajo.parar = () => { detenido = true; parar(); };
}

// Cambió algo de los puntos de una nota: sus números y la ficha abierta, si es de alguno de ellos.
function actualizar(app: App, ruta: string, llego?: string) {
  app.workspace.trigger(AVISO_GIT);
  if (ficha?.ruta === ruta) ficha.dibujar(!!llego && ficha.clave === llego);
}

// Un paso no redibuja la ficha: solo cambia su línea de actividad.
function mostrarPaso(app: App, trabajo: Trabajo, texto: string) {
  trabajo.texto = texto;
  const el = ficha?.trabajo?.() === trabajo && ficha.el.querySelector<HTMLElement>(".bq-contraste-actividad");
  if (el) pintarActividad(app, el, trabajo);
}

// Movimiento. Todo se apaga si el sistema pide menos.
const CURVA = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const suave = () => window.matchMedia("(prefers-reduced-motion: no-preference)").matches;
let entrando = ""; // la nota cuyo contraste acaba de llegar: sus fragmentos se pintan uno tras otro
let asentando: string[] = []; // los textos que acaba de poner una resolución

// El fragmento y su número se encienden juntos. Va en una hoja de estilos: tocar las clases dentro del editor lo haría redibujar.
let luz: HTMLStyleElement | undefined;
function encender(ruta?: string, i?: number) {
  luz ??= document.head.createEl("style");
  luz.textContent = ruta === undefined ? "" : `:is(.bq-contraste, .bq-contraste-numero)[data-punto="${i}"][data-nota="${CSS.escape(ruta)}"] { --bq-fuerza: 38%; }`;
}

// En el editor: cada fragmento se busca en el texto de la nota, así sigue en su lugar mientras se edita.
const cambio = StateEffect.define<null>();
const marcas = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = decorar(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.transactions.some(t => t.effects.some(e => e.is(cambio)))) this.decorations = decorar(u.view);
    }
  },
  { decorations: v => v.decorations },
);

function decorar(view: EditorView) {
  const ruta = view.state.field(editorInfoField, false)?.file?.path ?? "";
  const contraste = todos.get(ruta);
  if (!contraste) return Decoration.none;
  const texto = view.state.doc.toString();
  const nuevos = asentando.flatMap(t => {
    const i = texto.indexOf(t);
    return i < 0 ? [] : [Decoration.mark({ class: "bq-contraste-asienta" }).range(i, i + t.length)];
  });
  let orden = 0;
  return Decoration.set([...nuevos, ...contraste.puntos.flatMap((p, i) => {
    const donde = p.resuelto ? null : enNota(texto, p.texto);
    if (!donde) return [];
    const entra = entrando === ruta;
    return [Decoration.mark({
      class: `bq-contraste is-${p.veredicto}${entra ? " is-entrando" : ""}`,
      attributes: { "data-punto": String(i), "data-nota": ruta, ...(entra ? { style: `--i: ${orden++}` } : {}) },
    }).range(...donde)];
  })], true);
}

// En lectura, los enlaces ya están dibujados: del fragmento queda solo lo que se ve.
const visible = (texto: string) => texto.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");

function lectura(el: HTMLElement, ctx: MarkdownPostProcessorContext) {
  const ruta = ctx.sourcePath, seccion = ctx.getSectionInfo(el);
  todos.get(ruta)?.puntos.forEach((p, i) => {
    if (p.resuelto) return;
    // La misma frase puede estar en otra sección, como el Log: vale solo la que se marca en el editor.
    const lugar = seccion && enNota(seccion.text, p.texto), linea = lugar && seccion.text.slice(0, lugar[0]).split("\n").length - 1;
    if (linea === null || linea < seccion!.lineStart || linea > seccion!.lineEnd) return;
    const donde = buscar(el.textContent ?? "", visible(p.texto));
    if (!donde) return;
    const caminante = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodos: [Text, number, number][] = [];
    for (let pos = 0; caminante.nextNode();) {
      const n = caminante.currentNode as Text, desde = Math.max(donde[0] - pos, 0), hasta = Math.min(donde[1] - pos, n.data.length);
      if (desde < hasta) nodos.push([n, desde, hasta]);
      pos += n.data.length;
    }
    for (const [n, desde, hasta] of nodos) {
      const rango = document.createRange();
      rango.setStart(n, desde);
      rango.setEnd(n, hasta);
      rango.surroundContents(createSpan({ cls: `bq-contraste is-${p.veredicto}`, attr: { "data-punto": i, "data-nota": ruta } }));
    }
  });
}

function notas(app: App, hacer: (vista: MarkdownView) => void) {
  app.workspace.iterateAllLeaves(hoja => { if (hoja.view instanceof MarkdownView) hacer(hoja.view); });
}

const editorDe = (vista: MarkdownView) => (vista.editor as any).cm as EditorView | undefined;

function repintar(app: App, lectura = true) {
  notas(app, vista => {
    editorDe(vista)?.dispatch({ effects: cambio.of(null) });
    if (lectura) vista.previewMode.rerender(true);
  });
  app.workspace.trigger(AVISO_GIT); // las barras
}

// La ficha con las dos caras de un punto. Se queda mientras el cursor esté en el fragmento o en ella; Escape la cierra.
// Al pedir una propuesta queda fija, para esperarla ahí, hasta que se haga clic afuera.
type Datos = { clave: string; ruta: string; i?: number; fija?: boolean; trabajo?: () => Trabajo | undefined }; // sin `i`, es la de varios puntos
let ficha: Datos & { el: HTMLElement; dibujar: (llego?: boolean) => Promise<void>; cerrar: () => void } | undefined;
let cierre = 0, apertura = 0;
const cerrar = () => {
  window.clearTimeout(cierre);
  window.clearTimeout(apertura);
  ficha?.cerrar();
  ficha = undefined;
  encender();
};
const luego = () => {
  window.clearTimeout(cierre);
  if (!ficha?.fija) cierre = window.setTimeout(cerrar, 260);
};

async function mostrar(plugin: Becuadro, ruta: string, i: number, ancla: HTMLElement) {
  const punto = todos.get(ruta)?.puntos[i];
  window.clearTimeout(cierre);
  if (!punto || ficha?.clave === claveDe(ruta, punto)) return;
  const clave = claveDe(ruta, punto);
  await abrir(plugin.app, { clave, ruta, i, trabajo: () => pensando.get(clave) }, ancla, async (cuerpo, pie, llego) => {
    await contenido(plugin.app, cuerpo, i, punto, llego);
    acciones(plugin, pie, ruta, i, punto);
  });
}

async function abrir(app: App, datos: Datos, ancla: HTMLElement, llenar: (cuerpo: HTMLElement, pie: HTMLElement, llego: boolean) => Promise<void>) {
  cerrar();
  const el = document.body.createDiv({ cls: "bq-contraste-ficha", attr: { role: "dialog", "aria-labelledby": "bq-contraste-punto" } }); // un aria-label saldría como tooltip
  const teclas = new Scope(app.scope);
  teclas.register([], "Escape", cerrar);
  app.keymap.pushScope(teclas);
  const caja = ancla.getBoundingClientRect();
  let abierta = false, vuelta = 0;
  const dibujar = async (llego = false) => {
    const nuevo = createDiv("bq-contraste-ficha-cuerpo"), pie = createDiv("bq-contraste-acciones");
    const esta = ++vuelta;
    await llenar(nuevo, pie, llego);
    if (ficha?.el !== el || esta !== vuelta) return; // se pasó a otro, o cambió algo, mientras se leían las fuentes
    const antes = el.getBoundingClientRect(), leido = el.querySelector(".bq-contraste-ficha-cuerpo")?.scrollTop ?? 0;
    el.replaceChildren(nuevo, pie);
    // Debajo del fragmento o encima, donde haya más espacio; así no lo tapa.
    el.setCssStyles({ maxHeight: "" });
    const abajo = window.innerHeight - caja.bottom - 16, arriba = caja.top - 16;
    const va = el.offsetHeight <= abajo || abajo >= arriba, alto = Math.min(el.offsetHeight, Math.max(va ? abajo : arriba, 160));
    el.setCssStyles({
      maxHeight: `${alto}px`,
      left: `${Math.max(12, Math.min(caja.left, window.innerWidth - el.offsetWidth - 12))}px`,
      top: `${Math.max(12, va ? caja.bottom + 6 : caja.top - 6 - alto)}px`,
      visibility: "visible",
    });
    if (!llego) nuevo.scrollTop = leido; // lo que se estaba leyendo no se mueve; una propuesta que llega se ve desde arriba
    const ahora = el.getBoundingClientRect();
    if (!abierta) {
      // Sale del fragmento: crece desde su lado.
      abierta = true;
      el.style.transformOrigin = `${caja.left + Math.min(caja.width, ahora.width) / 2 - ahora.left}px ${va ? "0%" : "100%"}`;
      el.style.setProperty("--desde", va ? "-6px" : "6px");
      el.addClass("is-abriendo");
      el.addEventListener("animationend", () => el.removeClass("is-abriendo"), { once: true });
    } else if (suave() && Math.abs(ahora.height - antes.height) > 1) {
      el.animate({ height: [`${antes.height}px`, `${ahora.height}px`], top: [`${antes.top}px`, `${ahora.top}px`] }, { duration: 280, easing: CURVA });
    }
  };
  ficha = {
    ...datos, el, dibujar,
    cerrar: () => {
      app.keymap.popScope(teclas);
      if (!suave() || !abierta) return el.remove();
      el.addClass("is-cerrando");
      window.setTimeout(() => el.remove(), 120);
    },
  };
  if (datos.i !== undefined) encender(datos.ruta, datos.i);
  el.addEventListener("mouseenter", () => window.clearTimeout(cierre));
  el.addEventListener("mouseleave", luego);
  await dibujar();
}

async function contenido(app: App, el: HTMLElement, i: number, punto: Punto, llego: boolean) {
  el.createDiv({ cls: `bq-contraste-veredicto is-${punto.veredicto}`, attr: { id: "bq-contraste-punto" }, text: `${i + 1}. ${VEREDICTOS[punto.veredicto]}` });
  if (punto.choca) el.createDiv({ text: punto.choca });
  // Con una propuesta, es lo que hay que decidir: va antes que las citas y reemplaza a «Cómo queda».
  if (punto.resolucion) {
    const caja = dibujarPropuesta(el, punto.resolucion, punto.resuelto);
    caja.toggleClass("is-nueva", llego);
    if (punto.cuando) caja.createDiv({ cls: "bq-contraste-pie", text: `Aprobado el ${new Date(punto.cuando).toLocaleString("es-CL", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: false })}` });
  }
  await citas(app, el, "En contra", punto.contra);
  await citas(app, el, "A favor", punto.favor);
  if (punto.queda && !punto.resolucion) {
    el.createDiv({ cls: "bq-contraste-titulo", text: "Cómo queda" });
    el.createDiv({ text: punto.queda });
  }
}

// La opinión del agente y el cambio exacto que haría en la nota.
function dibujarPropuesta(el: HTMLElement, propuesta: Propuesta, resuelto = false) {
  const caja = el.createDiv("bq-contraste-propuesta");
  caja.createDiv({ cls: "bq-contraste-propuesta-titulo", text: `${resuelto ? "Resuelto" : "Propuesta"}: ${CONSERVA[propuesta.conserva]}` });
  caja.createDiv({ text: propuesta.opinion });
  if (!propuesta.cambios.length) caja.createDiv({ cls: "bq-contraste-pie", text: "El texto del pitch queda igual." });
  for (const { antes, despues } of propuesta.cambios) {
    const cambio = caja.createDiv("bq-contraste-cambio");
    cambio.createEl("del", { text: antes.trim() });
    if (despues.trim()) cambio.createEl("ins", { text: despues.trim() });
  }
  return caja;
}

const crearBoton = (el: HTMLElement, texto: string, alClic: (b: HTMLButtonElement) => void, clase = "") => {
  const b = el.createEl("button", { text: texto, cls: clase });
  b.addEventListener("click", () => alClic(b));
  return b;
};

function acciones(plugin: Becuadro, el: HTMLElement, ruta: string, i: number, punto: Punto) {
  const app = plugin.app, archivo = app.vault.getFileByPath(ruta), clave = claveDe(ruta, punto);
  if (!archivo) return;
  const trabajo = pensando.get(clave);
  if (trabajo) return actividad(app, el, trabajo);
  const boton = (texto: string, alClic: (b: HTMLButtonElement) => void, clase = "") => crearBoton(el, texto, alClic, clase);
  if (punto.resuelto) return void boton("Reabrir", () => { cerrar(); reabrir(app, archivo, punto); });
  if (punto.resolucion) boton("Resolver", async b => {
    if (!await resolver(app, ruta, punto)) return void new Notice("La nota cambió y la propuesta ya no calza. Postula otra.");
    listo(b);
    const esta = ficha;
    if (suave()) await sleep(480); // el visto bueno se alcanza a ver
    if (ficha === esta) cerrar();
  }, "mod-cta");
  boton(punto.resolucion ? "Postular otra" : "Postular resolución", () => {
    if (ficha?.clave === clave) ficha.fija = true;
    postular(plugin, archivo, [punto]);
  });
  boton("Seguir en el chat", async () => {
    cerrar();
    const nota = await textoDe(app, archivo), donde = enNota(nota, punto.texto), linea = donde ? nota.slice(0, donde[0]).split("\n").length : 1;
    const texto = [punto.texto, `Choca: ${punto.choca}`, punto.resolucion && `Propuesta: ${punto.resolucion.opinion}`].filter(Boolean).join("\n");
    // El encargo va sin mostrarse: así la conversación sabe del punto y puede cambiar la propuesta.
    const decididos = todos.get(ruta)!.puntos.filter(p => p.resolucion && p !== punto);
    const contexto = `(Contexto del punto ${i + 1}. Responde a lo que te escribí arriba; entrega el bloque «resolucion» solo si la propuesta cambia o si te la pido.)\n\n${plugin.encargoPostular(ruta, [await conFechas(app, punto)], decididos)}${punto.resolucion ? `\n\nLa propuesta vigente es:\n${JSON.stringify(punto.resolucion, null, 2)}` : ""}`;
    (await plugin.conversacionDe(archivo)).citar({ ruta, desde: linea, hasta: linea, texto, contexto });
  });
}

// Mientras piensa: qué hace, qué abrió y cómo detenerlo.
function actividad(app: App, el: HTMLElement, trabajo: Trabajo) {
  el.addClass("is-pensando");
  pintarActividad(app, el.createDiv("bq-contraste-actividad"), trabajo);
  crearBoton(el, "Detener", () => trabajo.parar());
}

// La ficha de varios puntos: los que faltan, con su propuesta si ya la tienen, para postular o aprobar los elegidos de una vez.
async function mostrarVarios(plugin: Becuadro, archivo: TFile, ancla: HTMLElement) {
  const app = plugin.app, ruta = archivo.path, clave = `${ruta}#`;
  if (ficha?.clave === clave) return cerrar();
  const pendientesDe = () => (todos.get(ruta)?.puntos ?? []).map((p, i) => ({ p, i })).filter(({ p }) => !p.resuelto);
  const fuera = new Set<string>(), abiertos = new Set<string>(); // lo que la persona desmarcó o desplegó, para no perderlo al redibujar
  const trabajo = () => pendientesDe().map(({ p }) => pensando.get(claveDe(ruta, p))).find(Boolean);
  await abrir(app, { clave, ruta, fija: true, trabajo }, ancla, async (cuerpo, pie) => {
    const nota = await textoDe(app, archivo), filas = pendientesDe();
    const calza = (p: Punto) => !!p.resolucion && tramos(nota, p.resolucion.cambios) !== null;
    cuerpo.createDiv({ cls: "bq-contraste-titulo-varios", attr: { id: "bq-contraste-punto" }, text: filas.length ? "Resolver varios puntos" : "No quedan puntos por resolver." });
    for (const { p, i } of filas) {
      const fila = cuerpo.createDiv("bq-contraste-varios-fila"), cabeza = fila.createEl("label");
      const caja = cabeza.createEl("input", { type: "checkbox" });
      caja.checked = !fuera.has(p.texto);
      caja.addEventListener("change", () => {
        fuera[caja.checked ? "delete" : "add"](p.texto);
        botones();
      });
      cabeza.createSpan({ cls: `bq-contraste-numero is-${p.veredicto}`, text: String(i + 1) });
      cabeza.createSpan({ text: p.texto });
      cabeza.addEventListener("mouseenter", () => encender(ruta, i));
      cabeza.addEventListener("mouseleave", () => encender());
      if (pensando.has(claveDe(ruta, p))) fila.createDiv({ cls: "bq-contraste-pie", text: "Esperando su propuesta" });
      else if (!p.resolucion) fila.createDiv({ cls: "bq-contraste-pie", text: p.choca });
      else {
        const detalle = fila.createEl("details");
        detalle.open = abiertos.has(p.texto);
        detalle.addEventListener("toggle", () => { abiertos[detalle.open ? "add" : "delete"](p.texto); });
        detalle.createEl("summary", { text: calza(p) ? `Propuesta: ${CONSERVA[p.resolucion.conserva]}` : "Su propuesta ya no calza con la nota: hay que postular otra" });
        dibujarPropuesta(detalle, p.resolucion);
      }
    }
    const enCurso = trabajo();
    if (enCurso) actividad(app, pie, enCurso);
    const barra = pie.createDiv("bq-contraste-varios-botones");
    const botones = () => {
      barra.empty();
      const elegidos = pendientesDe().map(({ p }) => p).filter(p => !fuera.has(p.texto) && !pensando.has(claveDe(ruta, p)));
      const listos = elegidos.filter(calza), sin = elegidos.filter(p => !calza(p));
      if (listos.length) crearBoton(barra, `Resolver ${listos.length}`, async b => {
        b.disabled = true;
        await resolverVarios(plugin, archivo, listos);
        if (ficha?.clave !== clave) return;
        if (pendientesDe().length) ficha.dibujar();
        else {
          listo(b);
          if (suave()) await sleep(480);
          if (ficha?.clave === clave) cerrar();
        }
      }, "mod-cta");
      if (sin.length) crearBoton(barra, `Postular ${sin.length}`, () => { postular(plugin, archivo, sin); }, listos.length ? "" : "mod-cta");
    };
    botones();
  });
}

// Uno tras otro, en el orden de la nota. Si un cambio dejó a otro sin calzar, ese no se aplica y el agente lo rehace.
async function resolverVarios(plugin: Becuadro, archivo: TFile, puntos: Punto[]) {
  const chocan: Punto[] = [];
  for (const p of puntos) if (!await resolver(plugin.app, archivo.path, p)) chocan.push(p);
  const hechos = puntos.length - chocan.length;
  const van = hechos === 1 ? "Resolviste 1 punto." : `Resolviste ${hechos} puntos.`;
  if (!chocan.length) return void new Notice(van);
  new Notice(`${van} ${chocan.length > 1 ? "Los puntos" : "El punto"} ${enLista(chocan.map(p => numeroDe(archivo.path, p.texto)))} ya no ${chocan.length > 1 ? "calzaban" : "calzaba"} con la nota: Claude está rehaciendo la propuesta.`, 8000);
  postular(plugin, archivo, chocan);
}

const PENSANDO = "Pensando cómo resolverlo…", A_LA_VISTA = 3;
// Un MCP, la web o un comando que sale de este computador. Codex nombra sus MCP «servidor.herramienta».
const AFUERA = /^(mcp__|Web(Fetch|Search)|Buscar )|^[\w-]+\.[\w-]+$|\$ .*\b(aside|curl|gh)\s/;

// Qué hace el agente y qué archivos abrió. Se actualiza en su lugar: entra el nuevo y, si no caben, el más antiguo pasa a la cuenta.
function pintarActividad(app: App, el: HTMLElement, { texto, archivos }: Trabajo) {
  const linea = el.querySelector(".bq-contraste-pensando") ?? el.createDiv({ cls: "bq-contraste-pensando", attr: { "aria-live": "polite" } });
  if (linea.textContent !== texto) linea.setText(texto);
  if (!archivos.length) return;
  const caja = el.querySelector<HTMLElement>(".bq-adjuntos") ?? el.createDiv("bq-adjuntos");
  const recientes = archivos.slice(-A_LA_VISTA), estan = new Set<string>();
  caja.querySelectorAll<HTMLElement>(".bq-adjunto").forEach(a => {
    if (recientes.includes(a.dataset.nota!)) estan.add(a.dataset.nota!);
    else a.remove();
  });
  caja.querySelector(".bq-contraste-mas")?.remove();
  for (const ruta of recientes) {
    if (estan.has(ruta)) continue;
    adjunto(app, caja, ruta).addEventListener("click", () => {
      cerrar();
      app.workspace.openLinkText(ruta, "", "tab");
    });
  }
  if (archivos.length > A_LA_VISTA) caja.createSpan({ cls: "bq-contraste-mas", text: `y ${archivos.length - A_LA_VISTA} más`, attr: { "aria-label": archivos.slice(0, -A_LA_VISTA).map(r => r.split("/").pop()!.replace(/\.md$/, "")).join("\n") } });
}

// El botón confirma: un visto que se dibuja y «Resuelto».
function listo(boton: HTMLButtonElement) {
  boton.disabled = true;
  boton.empty();
  boton.addClass("is-listo");
  setIcon(boton.createSpan(), "check");
  boton.createSpan({ text: "Resuelto" });
}

// Cada cita con su archivo, su línea y de cuándo es, de la más reciente a la más antigua.
async function ubicar(app: App, lista: CitaFuente[]) {
  const ubicadas = await Promise.all(lista.map(async c => {
    const web = /^https?:/.test(c.fuente), archivo = web ? null : app.vault.getFileByPath(c.fuente) ?? app.metadataCache.getFirstLinkpathDest(c.fuente, "");
    const texto = archivo ? await app.vault.cachedRead(archivo) : null;
    let linea = texto === null ? null : lineaDe(texto, c.cita);
    // El código está en la misma carpeta: se comprueba aquí, y vale como está hoy.
    const codigo = archivo?.extension === "md" ? null : enElRepo(c.fuente);
    if (codigo && !linea && await app.vault.adapter.exists(codigo)) linea = lineaDe(await app.vault.adapter.read(codigo), c.cita);
    if (codigo && linea) return { ...c, web, archivo, linea, fecha: null, hace: "código actual", codigo };
    const fecha = fechaDe(archivo ? { ...c, fuente: archivo.path } : c, texto, linea);
    return { ...c, web, archivo, linea, fecha, hace: fecha ? haceCuanto(fecha, new Date()) : "", codigo: null };
  }));
  return ubicadas.sort(masReciente);
}

// El punto como se lo lleva el agente para resolverlo: con la fecha de cada cita ya calculada.
export type PuntoConFechas = Awaited<ReturnType<typeof conFechas>>;
async function conFechas(app: App, punto: Punto) {
  const lista = async (citas: CitaFuente[]) => (await ubicar(app, citas)).map(({ cita, quien, fecha, hace, hora, fuente, archivo, linea, comprobada }) =>
    ({ cita, quien, fecha: fecha ?? (hace || "sin fecha"), hace, hora, fuente, comprobada: archivo || linea ? !!linea : comprobada ?? "falta" }));
  const { texto, veredicto, choca, queda } = punto;
  return { texto, veredicto, choca, contra: await lista(punto.contra), favor: await lista(punto.favor), queda };
}

async function citas(app: App, el: HTMLElement, titulo: string, lista: CitaFuente[]) {
  if (!lista.length) return;
  el.createDiv({ cls: "bq-contraste-titulo", text: titulo });
  for (const c of await ubicar(app, lista)) {
    const hoja = el.createDiv("bq-contraste-cita");
    hoja.createDiv({ text: `«${c.cita}»` });
    const pie = hoja.createDiv("bq-contraste-pie");
    const { web, archivo, linea, codigo } = c;
    const dia = c.fecha?.split("-").slice(1).reverse().map(Number).join("/");
    const quien = [c.quien, [dia, c.hora].filter(Boolean).join(", "), c.hace].filter(Boolean).join(" · ");
    if (quien) pie.createDiv({ text: quien });
    if (archivo || web || codigo) {
      const abrir = pie.createEl("button", { text: (codigo ? codigo.split("/").pop() : archivo?.basename) ?? c.fuente, attr: { "aria-label": codigo ?? c.fuente } });
      // La nota se abre en la línea de la cita, en otra pestaña: la del pitch no se pierde.
      abrir.addEventListener("click", () => {
        cerrar();
        if (archivo && !codigo) app.workspace.getLeaf("tab").openFile(archivo, linea ? { eState: { line: linea - 1 } } : {});
        else if (web) window.open(c.fuente);
        else (app as any).openWithDefaultApp(codigo);
      });
    } else if (c.fuente) pie.createDiv({ text: c.fuente });
    // La cita la escribió un agente: si no está tal cual en el archivo, se avisa.
    // Lo de afuera lo busca el agente con sus herramientas, al contrastar o al postular una resolución.
    if (linea || (!archivo && c.comprobada)) {
      if (!linea) pie.createDiv({ text: "Claude abrió la fuente y la encontró." });
    } else pie.createDiv({ cls: archivo || c.comprobada === false ? "bq-contraste-duda" : "", text: archivo ? "No encontré esta cita en la nota. Revísala." : c.comprobada === false ? "Claude abrió la fuente y no la encontró. Revísala." : "Falta comprobarla en su fuente. Claude la busca al postular una resolución." });
  }
}

// Barra sobre el pitch: cuántos puntos hay de cada veredicto, con un número que lleva a cada uno.
function barra(plugin: Becuadro, vista: MarkdownView) {
  const app = plugin.app, archivo = vista.file;
  const vieja = vista.containerEl.querySelector(":scope > .bq-contraste-barra");
  const contraste = archivo ? todos.get(archivo.path) : undefined;
  const falta = !!archivo && !contraste && frontmatter(app, archivo).tipo === "pitch" && pendientes.get(archivo.path) === "nueva";
  if (!archivo || (!contraste && !falta)) return vieja?.remove();
  const texto = vista.editor.getValue(), hay = contraste?.puntos.map(p => !!enNota(texto, p.texto)) ?? [];
  const enCurso = contrastando.has(archivo.path), piensa = contraste?.puntos.map(p => pensando.has(claveDe(archivo.path, p))) ?? [];
  const estado = JSON.stringify([archivo.path, contraste, hay, enCurso, piensa]);
  if (vieja?.getAttribute("data-estado") === estado) return;
  // Dónde estaba cada número: al resolver un punto, viaja a su grupo nuevo.
  const estaban = new Map<string, { x: number; y: number; clase: string }>();
  if (suave() && entrando !== archivo.path) vieja?.querySelectorAll<HTMLElement>(`.bq-contraste-numero[data-nota="${CSS.escape(archivo.path)}"]`)
    .forEach(n => { const { x, y } = n.getBoundingClientRect(); estaban.set(n.dataset.punto!, { x, y, clase: n.className }); });
  vieja?.remove();
  const el = createDiv({ cls: "bq-contraste-barra", attr: { "data-estado": estado } });
  if (!contraste) el.createSpan({ cls: "bq-contraste-grupo", text: "Sin contrastar con sus fuentes" });
  else if (!contraste.puntos.length) el.createSpan({ cls: "bq-contraste-grupo", text: "Contrastado: no choca con sus fuentes" });
  let orden = 0;
  for (const [veredicto, uno, varios] of contraste ? [...GRUPOS, RESUELTOS] : []) {
    const suyos = contraste!.puntos.map((p, i) => ({ p, i })).filter(({ p }) => (p.resuelto ? "resuelto" : p.veredicto) === veredicto);
    if (!suyos.length) continue;
    const grupo = el.createSpan("bq-contraste-grupo");
    grupo.createSpan({ text: `${suyos.length} ${suyos.length === 1 ? uno : varios}` });
    for (const { p, i } of suyos) {
      const boton = grupo.createEl("button", { cls: `bq-contraste-numero is-${veredicto}`, text: String(i + 1), attr: { "data-punto": i, "data-nota": archivo.path, "aria-label": hay[i] || p.resuelto ? p.texto : `«${p.texto}» ya no está en la nota` } });
      boton.toggleClass("is-cambiado", !hay[i] && !p.resuelto);
      boton.toggleClass("is-pensando", piensa[i]);
      if (entrando === archivo.path) {
        boton.addClass("is-entrando");
        boton.style.setProperty("--i", String(orden++));
      }
      // Al pasar por el número se enciende su fragmento; al salir, vuelve a mandar la ficha abierta.
      boton.addEventListener("mouseenter", () => encender(archivo.path, i));
      boton.addEventListener("mouseleave", () => encender(ficha?.ruta, ficha?.i));
      boton.toggleClass("is-propuesto", !!p.resolucion && !p.resuelto);
      boton.addEventListener("click", () => ir(plugin, vista, archivo.path, i, boton));
    }
  }
  if (contraste?.sinLeer.length) el.createSpan({ cls: "bq-contraste-sin", text: `${contraste.sinLeer.length} sin leer`, attr: { "aria-label": contraste.sinLeer.join("\n") } });
  const botones = el.createDiv("bq-contraste-botones");
  if ((contraste?.puntos.filter(p => !p.resuelto).length ?? 0) > 1) {
    const varios = botones.createEl("button", { cls: "bq-contraste-hacer bq-contraste-varios" });
    setIcon(varios.createSpan(), "list-checks");
    varios.createSpan({ text: "Resolver varios" });
    varios.addEventListener("click", () => mostrarVarios(plugin, archivo, varios));
  }
  const boton = botones.createEl("button", { cls: "bq-contraste-hacer" });
  setIcon(boton.createSpan("bq-contraste-balanza"), "scale");
  boton.createSpan({ text: enCurso ? "Contrastando…" : contraste ? "Contrastar de nuevo" : "Contrastar" });
  boton.disabled = enCurso;
  boton.toggleClass("is-en-curso", enCurso);
  boton.addEventListener("click", () => plugin.contrastar(archivo));
  vista.contentEl.before(el);
  el.querySelectorAll<HTMLElement>(".bq-contraste-numero").forEach(n => {
    const antes = estaban.get(n.dataset.punto!), { x, y } = n.getBoundingClientRect();
    if (!antes) return;
    if (Math.hypot(antes.x - x, antes.y - y) > 1) n.animate({ transform: [`translate(${antes.x - x}px, ${antes.y - y}px)`, "none"] }, { duration: 420, easing: CURVA });
    if (n.hasClass("is-propuesto") && !antes.clase.includes("is-propuesto")) n.addClass("is-aviso");
  });
}

// Lleva al fragmento y abre su ficha. Si el texto ya cambió, la ficha sale junto al número.
async function ir(plugin: Becuadro, vista: MarkdownView, ruta: string, i: number, boton: HTMLElement) {
  const donde = enNota(vista.editor.getValue(), todos.get(ruta)!.puntos[i].texto);
  const marca = () => Array.from(vista.contentEl.querySelectorAll<HTMLElement>(`.bq-contraste[data-punto="${i}"]`)).find(m => m.offsetParent);
  cerrar();
  encender(ruta, i);
  if (donde) {
    const [desde, hasta] = donde.map(p => vista.editor.offsetToPos(p));
    if (!await deslizar(vista, donde[0], marca())) {
      if (vista.getMode() === "preview") vista.previewMode.applyScroll(desde.line);
      else vista.editor.scrollIntoView({ from: desde, to: hasta }, true);
      await sleep(120); // el editor dibuja las líneas al llegar
    }
  }
  await mostrar(plugin, ruta, i, marca() ?? boton);
}

// Baja o sube hasta el fragmento, si está cerca. De lejos sería un viaje largo: devuelve false y se salta directo.
async function deslizar(vista: MarkdownView, posicion: number, marca?: HTMLElement) {
  const cm = editorDe(vista), lectura = vista.getMode() === "preview";
  const caja = lectura ? vista.contentEl.querySelector<HTMLElement>(".markdown-preview-view") : cm?.scrollDOM;
  if (!suave() || !caja || (lectura && !marca)) return false;
  const y = marca ? marca.getBoundingClientRect().top : cm!.documentTop + cm!.lineBlockAt(posicion).top;
  const tope = Math.max(0, Math.min(caja.scrollTop + y - caja.getBoundingClientRect().top - caja.clientHeight * 0.4, caja.scrollHeight - caja.clientHeight));
  const viaje = Math.abs(tope - caja.scrollTop);
  if (viaje > caja.clientHeight * 3) return false;
  if (viaje < 2) return true;
  await new Promise<void>(llega => {
    caja.addEventListener("scrollend", () => llega(), { once: true });
    window.setTimeout(llega, 900);
    caja.scrollTo({ top: tope, behavior: "smooth" });
  });
  return true;
}

export function contrastar(plugin: Becuadro) {
  const app = plugin.app;
  cargar(app);
  plugin.registerEditorExtension(marcas);
  plugin.registerMarkdownPostProcessor((el, ctx) => lectura(el, ctx));
  const barras = () => notas(app, vista => barra(plugin, vista));
  plugin.registerEvent((app.workspace as any).on(AVISO_GIT, barras));
  plugin.registerEvent(app.workspace.on("layout-change", barras));
  plugin.registerEvent(app.workspace.on("file-open", barras));
  plugin.registerEvent(app.workspace.on("editor-change", debounce(barras, 500, true)));
  plugin.registerEvent(app.metadataCache.on("changed", barras));
  plugin.registerEvent(app.vault.on("rename", (archivo, antes) => mover(app, antes, archivo.path)));
  plugin.registerEvent(app.vault.on("delete", archivo => mover(app, archivo.path)));
  const marca = (evt: Event) => (evt.target as HTMLElement).closest?.<HTMLElement>(".bq-contraste");
  const afuera = (evt: Event) => { if (ficha && !ficha.el.contains(evt.target as Node)) cerrar(); };
  plugin.registerDomEvent(document, "mouseover", evt => {
    const m = marca(evt);
    if (!m || ficha?.fija) return;
    const ruta = m.dataset.nota!, i = Number(m.dataset.punto);
    window.clearTimeout(cierre);
    window.clearTimeout(apertura);
    encender(ruta, i);
    // Un respiro antes de abrir: cruzar el texto, o ir hacia la ficha, no abre otra.
    apertura = window.setTimeout(() => { if (m.isConnected) mostrar(plugin, ruta, i, m); }, ficha ? 160 : 90);
  });
  plugin.registerDomEvent(document, "mouseout", evt => {
    if (!marca(evt) || ficha?.fija) return;
    window.clearTimeout(apertura);
    encender(ficha?.ruta, ficha?.i);
    luego();
  });
  plugin.registerDomEvent(document, "mousedown", afuera);
  // La de varios puntos se queda al bajar por la nota, para revisar mientras se elige.
  plugin.registerDomEvent(document, "wheel", evt => { if (ficha?.i !== undefined) afuera(evt); }, { passive: true });
  plugin.register(() => {
    detenerConsultas();
    cerrar();
    luz?.remove();
    luz = undefined;
    document.querySelectorAll(".bq-contraste-barra").forEach(el => el.remove());
  });
  app.workspace.onLayoutReady(() => repintar(app));
}

function mover(app: App, antes: string, ahora?: string) {
  const contraste = todos.get(antes);
  if (!contraste) return;
  todos.delete(antes);
  if (ahora) todos.set(ahora, contraste);
  escribir(app);
  repintar(app);
}

// En la conversación, el bloque ```contraste se resume: el detalle está en la nota.
export function resumenContraste(fuente: string, el: HTMLElement) {
  const contraste = leerContraste(fuente);
  if (!contraste) return void el.createDiv({ cls: "bq-opciones-cargando", text: "Contrastando con las fuentes…" });
  const caja = el.createDiv("bq-contraste-resumen");
  if (!contraste.puntos.length) caja.createDiv({ text: "No choca con sus fuentes." });
  contraste.puntos.forEach((p, i) => {
    const fila = caja.createDiv("bq-contraste-fila");
    fila.createSpan({ cls: `bq-contraste-numero is-${p.veredicto}`, text: String(i + 1), attr: { "aria-label": VEREDICTOS[p.veredicto] } });
    fila.createSpan({ text: p.choca || p.texto });
  });
  if (contraste.sinLeer.length) caja.createDiv({ cls: "bq-contraste-pie", text: `Sin leer: ${contraste.sinLeer.join("; ")}` });
}

// La propuesta también se ve en la conversación, y se puede aprobar ahí mismo.
export function resumenResolucion(app: App, fuente: string, el: HTMLElement) {
  const r = leerResolucion(fuente);
  if (!r) return void el.createDiv({ cls: "bq-opciones-cargando", text: "Pensando cómo resolverlo…" });
  dibujarPropuesta(el, r);
  const boton = el.createDiv("bq-contraste-acciones").createEl("button", { cls: "mod-cta", text: "Resolver" });
  boton.addEventListener("click", async () => {
    const punto = puntoDe(r);
    if (!punto || punto.resuelto) return new Notice(punto ? "Este punto ya está resuelto." : "Este punto ya no está en el contraste.");
    const { nota: _nota, texto: _texto, fuera: _fuera, ...propuesta } = r;
    punto.resolucion = propuesta; // vale la que se está viendo, aunque haya otra más nueva
    if (!await resolver(app, r.nota, punto)) return new Notice("La nota cambió y la propuesta ya no calza. Pide otra.");
    listo(boton);
  });
}
