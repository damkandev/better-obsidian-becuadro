import { App, BasesEntry, BasesPropertyId, BasesView, Keymap, Menu, QueryController, TFile, WorkspaceLeaf, debounce, parseLinktext, setIcon } from "obsidian";

import { AVISO_GIT, pendientes } from "./git";

export const LISTA = "becuadro-lista";

// Cuánto avanzó cada estado: 0 sin empezar, 1 terminado, -1 backlog, -2 descartado.
const ESTADOS: Record<string, number> = {
  backlog: -1,
  shaping: 0,
  "no comenzado": 0,
  "betting table": 0.25,
  priorizado: 0.25,
  qa: 0.75,
  demo: 0.9,
  building: 0.5,
  cooking: 0.5,
  staged: 0.75,
  deployed: 0.9,
  done: 1,
  listo: 1,
  deprecado: -2,
  descartado: -2,
};
// ponytail: las opciones de cada propiedad están fijas, como en la metodología. Leerlas de la bóveda si cambian seguido.
export const OPCIONES: Record<string, (pitch: boolean) => string[]> = {
  estado: pitch => pitch
    ? ["backlog", "shaping", "betting table", "building", "done", "deprecado"]
    : ["no comenzado", "cooking", "staged", "deployed", "listo", "descartado"],
  prioridad: () => ["alta", "media", "baja"],
  "tamaño": pitch => pitch ? ["S", "M", "L"] : ["s", "m", "l"],
};
const PERSONAS = ["encargado", "shaper"];
export const NIVEL: Record<string, number> = { alta: 3, media: 2, baja: 1 };

// Abre la nota en una pestaña dividida a la derecha y la reutiliza en los clics siguientes. La primera vez entra deslizándose.
let lateral: WorkspaceLeaf | null = null;
const desplegados = new Set<string>(); // pitches abiertos en la Lista, mientras dure la sesión

// Orden de las tareas dentro de un pitch, como en Linear: en curso, por empezar, listas y descartadas.
export const rango = (estado: string) => {
  const v = ESTADOS[estado.toLowerCase()] ?? 0;
  return v > 0 && v < 1 ? 0 : v === 1 ? 2 : v === -2 ? 3 : 1;
};
export const enCurso = (estado: string) => { const v = ESTADOS[estado.toLowerCase()] ?? 0; return v >= 0.5 && v < 1; };
export async function abrirAlLado(app: App, archivo: TFile, desde: HTMLElement) {
  const ws = app.workspace;
  let origen: WorkspaceLeaf | null = null;
  ws.iterateRootLeaves(l => { if (l.view.containerEl.contains(desde)) origen = l; });
  if (!origen) return;
  const grupo = (origen as WorkspaceLeaf).parent;
  let enUso = false;
  let otra: WorkspaceLeaf | null = null; // una pestaña de otro grupo, si ya hay una división
  ws.iterateRootLeaves(l => {
    if (l === lateral && l.parent !== grupo) enUso = true;
    if (!otra && l.parent !== grupo) otra = l;
  });
  if (!enUso) lateral = otra;
  const nueva = !lateral;
  lateral ??= ws.createLeafBySplit(origen, "vertical");
  const hoja = lateral;
  await hoja.openFile(archivo, { active: false });
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  // Al crear la división entra la pestaña entera; al cambiar de nota, solo su contenido.
  const el = nueva ? hoja.view.containerEl.parentElement ?? hoja.view.containerEl : hoja.view.containerEl;
  el.animate(
    nueva
      ? [{ opacity: 0, transform: "translateX(32px)" }, { opacity: 1, transform: "none" }]
      : [{ opacity: 0.4, transform: "translateX(8px)" }, { opacity: 1, transform: "none" }],
    { duration: nueva ? 260 : 180, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
  );
}

const svg = (cuerpo: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none">${cuerpo}</svg>`;

// Ícono de estado como el de Linear: un anillo que se llena según el avance.
export function iconoEstado(estado: string) {
  const f = ESTADOS[estado.toLowerCase()];
  if (f === undefined) return "";
  if (f === -1) return svg(`<circle cx="8" cy="8" r="6" stroke="var(--bq-tenue)" stroke-width="1.5" stroke-dasharray="2.2 2"/>`);
  if (f === -2) return svg(`<circle cx="8" cy="8" r="7" fill="var(--bq-tenue)"/><path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" stroke="var(--papel)" stroke-width="1.5" stroke-linecap="round"/>`);
  if (f === 1) return svg(`<circle cx="8" cy="8" r="7" fill="var(--bq-hecho)"/><path d="M5 8.2l2 2 4-4.2" stroke="var(--papel)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`);
  const color = f === 0 ? "var(--bq-tenue)" : "var(--bq-curso)";
  const c = 2 * Math.PI * 2.5;
  return svg(`<circle cx="8" cy="8" r="6" stroke="${color}" stroke-width="1.5"/>` +
    (f > 0 ? `<circle cx="8" cy="8" r="2.5" stroke="${color}" stroke-width="5" stroke-dasharray="${f * c} ${c}" transform="rotate(-90 8 8)"/>` : ""));
}

export function iconoPrioridad(valor: string) {
  const n = NIVEL[valor.toLowerCase()] ?? 0;
  if (!n) return svg(`<path d="M3 8h2M7 8h2M11 8h2" stroke="var(--bq-tenue)" stroke-width="1.5" stroke-linecap="round"/>`);
  return svg([0, 1, 2].map(i =>
    `<rect x="${2 + i * 4.5}" y="${11 - i * 3}" width="3" height="${3 + i * 3}" rx="1" fill="currentColor" opacity="${i < n ? 1 : 0.22}"/>`).join(""));
}

export function anillo(avance: number) {
  const c = 2 * Math.PI * 6;
  return svg(`<circle cx="8" cy="8" r="6" stroke="var(--bq-tenue)" stroke-opacity=".35" stroke-width="2"/>` +
    `<circle cx="8" cy="8" r="6" stroke="var(--bq-curso)" stroke-width="2" stroke-linecap="round" stroke-dasharray="${avance * c} ${c}" transform="rotate(-90 8 8)"/>`);
}

export const iniciales = (nombre: string) => nombre.split(/\s+/).map(p => p[0]).slice(0, 2).join("").toUpperCase();
export const titulo = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const texto = (v: unknown) => (v === null || v === undefined ? "" : Array.isArray(v) ? v.join(", ") : String(v));

export const frontmatter = (app: App, archivo: TFile): Record<string, any> => app.metadataCache.getFileCache(archivo)?.frontmatter ?? {};

// Las tareas de cada pitch, según la propiedad `pitch` de cada tarea, ya ordenadas como en Linear.
export function tareasPorPitch(app: App) {
  const mapa = new Map<string, TFile[]>();
  for (const archivo of app.vault.getMarkdownFiles()) {
    const fm = frontmatter(app, archivo);
    if (fm.tipo !== "tarea" || !fm.pitch) continue;
    const destino = app.metadataCache.getFirstLinkpathDest(parseLinktext(texto(fm.pitch).replace(/^\[\[|\]\]$/g, "")).path, archivo.path);
    if (!destino) continue;
    mapa.set(destino.path, [...(mapa.get(destino.path) ?? []), archivo]);
  }
  const clave = (t: TFile) => rango(texto(frontmatter(app, t).estado));
  for (const lista of mapa.values()) lista.sort((a, b) => clave(a) - clave(b) || a.basename.localeCompare(b.basename, "es"));
  return mapa;
}

export class Lista extends BasesView {
  type = LISTA;

  private recien: string | null = null;

  constructor(controller: QueryController, private contenedor: HTMLElement) {
    super(controller);
    this.register(() => contenedor.removeClass("bq-lista"));
    // Bases solo redibuja cuando cambian los pitches; las tareas desplegadas también deben seguir al día.
    const redibujar = debounce(() => this.onDataUpdated(), 150, true);
    this.register(() => redibujar.cancel()); // si no, dibuja encima de la vista que sigue
    this.registerEvent(this.app.metadataCache.on("changed", (_archivo, _datos, cache) => {
      if (cache.frontmatter?.tipo === "tarea" && desplegados.size) redibujar();
    }));
    this.registerEvent((this.app.workspace as any).on(AVISO_GIT, redibujar)); // un pitch se subió o pasó a borrador
  }

  onDataUpdated() {
    const el = this.contenedor;
    el.empty();
    el.addClass("bq-lista");
    const orden = this.config.getOrder();
    const subtitulo = orden.find(p => p === "note.problema");
    const columnas = orden.filter(p => p !== "file.name" && p !== subtitulo);
    const tareas = tareasPorPitch(this.app);
    const conAvance = this.data.data.some(e => this.fm(e.file).tipo === "pitch");

    const cabeza = el.createDiv("bq-lista-cabeza");
    cabeza.createDiv({ cls: "bq-lista-nombre", text: "Nombre" });
    for (const p of columnas) cabeza.createDiv({ cls: `bq-col bq-col-${this.tipo(p)}`, text: titulo(this.config.getDisplayName(p)) });
    if (conAvance) cabeza.createDiv({ cls: "bq-col bq-col-avance", text: "Avance" });

    for (const grupo of this.grupos()) {
      if (grupo.hasKey()) {
        const valor = texto(grupo.key?.toString());
        const cab = el.createDiv("bq-lista-grupo");
        cab.createSpan("bq-estado").innerHTML = iconoEstado(valor);
        cab.createSpan({ text: titulo(valor) });
        cab.createSpan({ cls: "bq-cuenta", text: String(grupo.entries.length) });
      }
      for (const entrada of grupo.entries) {
        const propias = tareas.get(entrada.file.path) ?? [];
        this.fila(el, entrada, subtitulo, columnas, conAvance, propias);
        if (desplegados.has(entrada.file.path)) this.subtareas(el, entrada.file.path, propias);
      }
    }
    this.recien = null;
  }

  // Bases ordena los grupos por letra. Si la propiedad tiene opciones, van en ese orden: backlog, shaping, betting table, building…
  private grupos() {
    const { property = "", direction } = (this.config as any).groupBy ?? {};
    const pitch = this.data.data.some(e => this.fm(e.file).tipo === "pitch");
    const opciones = OPCIONES[property.replace(/^note\./, "")]?.(pitch).map(o => o.toLowerCase());
    if (!opciones) return this.data.groupedData;
    const lugar = (g: { key?: unknown }) => { const i = opciones.indexOf(texto(g.key?.toString()).toLowerCase()); return i < 0 ? opciones.length : i; };
    return [...this.data.groupedData].sort((x, y) => (lugar(x) - lugar(y)) * (direction === "DESC" ? -1 : 1));
  }

  // Las tareas del pitch, sangradas bajo su fila: estado editable, título y encargado.
  subtareas(padre: HTMLElement, pitch: string, tareas: TFile[]) {
    const entra = this.recien === pitch;
    if (!tareas.length) {
      padre.createDiv({ cls: "bq-lista-tarea is-vacia" + (entra ? " bq-entra" : ""), text: "Sin tareas" });
      return;
    }
    tareas.forEach((tarea, i) => {
      const fm = this.fm(tarea);
      const estado = texto(fm.estado);
      const fila = padre.createDiv("bq-lista-tarea");
      if (entra) {
        fila.addClass("bq-entra");
        fila.style.setProperty("--i", String(Math.min(i, 8)));
      }
      fila.toggleClass("is-cerrada", rango(estado) >= 2);
      fila.addEventListener("click", evt => {
        if (Keymap.isModEvent(evt)) this.app.workspace.getLeaf(true).openFile(tarea);
        else abrirAlLado(this.app, tarea, fila);
      });
      this.editable(fila.createSpan("bq-estado"), tarea, "estado", false).innerHTML = iconoEstado(estado);
      fila.createSpan({ cls: "bq-lista-titulo", text: tarea.basename });
      fila.createSpan({ cls: "bq-tarea-estado", text: titulo(estado) });
      const encargado = texto(fm.encargado);
      const quien = this.editable(fila.createSpan("bq-tarea-persona"), tarea, "encargado", false);
      if (encargado) quien.createSpan({ cls: "bq-avatar", text: iniciales(encargado), attr: { "aria-label": encargado } });
      else quien.createSpan({ cls: "bq-vacio", text: "—" });
    });
  }

  fila(padre: HTMLElement, entrada: BasesEntry, subtitulo: BasesPropertyId | undefined, columnas: BasesPropertyId[], conAvance: boolean, tareas: TFile[]) {
    const fm = this.fm(entrada.file);
    const pitch = fm.tipo === "pitch";
    const fila = padre.createDiv("bq-lista-fila");
    fila.addEventListener("click", evt => {
      if (Keymap.isModEvent(evt)) this.app.workspace.getLeaf(Keymap.isModEvent(evt)).openFile(entrada.file);
      else abrirAlLado(this.app, entrada.file, fila);
    });

    const nombre = fila.createDiv("bq-lista-nombre");
    if (pitch) {
      const abierto = desplegados.has(entrada.file.path);
      const flecha = nombre.createSpan({ cls: "bq-desplegar", attr: { "aria-label": abierto ? "Ocultar tareas" : "Ver tareas" } });
      flecha.toggleClass("is-abierto", abierto);
      setIcon(flecha, "chevron-right");
      flecha.addEventListener("click", evt => {
        evt.stopPropagation();
        if (abierto) desplegados.delete(entrada.file.path);
        else {
          desplegados.add(entrada.file.path);
          this.recien = entrada.file.path;
        }
        this.onDataUpdated();
      });
    }
    if (fm.estado) this.editable(nombre.createSpan("bq-estado"), entrada.file, "estado", pitch).innerHTML = iconoEstado(texto(fm.estado));
    if (fm.id) nombre.createSpan({ cls: "bq-lista-id", text: texto(fm.id) });
    nombre.createSpan({ cls: "bq-lista-titulo", text: entrada.file.basename });
    if (pitch && pendientes.get(entrada.file.path) === "nueva") nombre.createSpan({ cls: "bq-lista-borrador", text: "Borrador" });
    if (subtitulo) nombre.createSpan({ cls: "bq-lista-sub", text: texto(fm.problema) });

    for (const p of columnas) {
      const clave = p.replace(/^note\./, "");
      const valor = p.startsWith("note.") ? texto(fm[clave]) : texto(entrada.getValue(p)?.toString());
      const celda = fila.createDiv(`bq-col bq-col-${this.tipo(p)}`);
      if (clave === "prioridad") celda.innerHTML = iconoPrioridad(valor);
      else if (PERSONAS.includes(clave)) {
        if (valor) celda.createSpan({ cls: "bq-avatar", text: iniciales(valor), attr: { "aria-label": valor } });
        else celda.createSpan({ cls: "bq-vacio", text: "—" });
      } else if (clave === "estado") {
        celda.createSpan("bq-estado").innerHTML = iconoEstado(valor);
        celda.createSpan({ text: valor });
      } else celda.setText(valor || "—");
      if (!valor) celda.addClass("is-vacio");
      if (clave in OPCIONES || PERSONAS.includes(clave)) this.editable(celda, entrada.file, clave, pitch);
    }

    if (!conAvance) return;
    const celda = fila.createDiv("bq-col bq-col-avance");
    const vivas = tareas.filter(t => rango(texto(this.fm(t).estado)) < 3);
    if (!vivas.length) {
      celda.createSpan({ cls: "bq-vacio", text: "—" });
      return;
    }
    const total = vivas.length;
    const hechas = vivas.filter(t => rango(texto(this.fm(t).estado)) === 2).length;
    celda.createSpan("bq-anillo").innerHTML = anillo(hechas / total);
    celda.createSpan({ text: `${Math.round((hechas / total) * 100)}%`, attr: { "aria-label": `${hechas} de ${total} tareas` } });
  }

  // Un clic en la celda abre un menú con las opciones y guarda la elegida en la nota.
  editable(el: HTMLElement, archivo: TFile, clave: string, pitch: boolean) {
    el.addClass("is-editable");
    el.addEventListener("click", evt => {
      evt.stopPropagation();
      const actual = texto(this.fm(archivo)[clave]);
      const opciones = PERSONAS.includes(clave) ? this.personas() : OPCIONES[clave](pitch);
      const menu = new Menu().setUseNativeMenu(false);
      for (const opcion of ["", ...opciones]) {
        menu.addItem(item => {
          item.setTitle(opcion ? titulo(opcion) : "Sin asignar").setChecked(opcion === actual).onClick(() => {
            this.app.fileManager.processFrontMatter(archivo, fm => { fm[clave] = opcion || null; });
          });
          if (clave === "estado" && opcion) item.setIcon("circle");
        });
      }
      const caja = el.getBoundingClientRect();
      menu.showAtPosition({ x: caja.left, y: caja.bottom + 4 });
    });
    return el;
  }

  personas(): string[] {
    const opciones = this.app.vault.getFileByPath("operacion/opciones.md");
    return opciones ? this.fm(opciones).personas ?? [] : [];
  }

  fm(archivo: TFile) {
    return frontmatter(this.app, archivo);
  }

  tipo(p: BasesPropertyId) {
    const clave = p.replace(/^note\./, "");
    if (clave === "prioridad") return "icono";
    if (PERSONAS.includes(clave)) return "persona";
    if (clave === "estado") return "estado";
    return "texto";
  }
}
