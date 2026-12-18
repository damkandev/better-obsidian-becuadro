import { LISTA, Lista, abrirAlLado } from "./lista";
import { propiedadesLindas } from "./propiedades";
import { flujo } from "./flujo";
import { variables } from "./variables";
import { HISTORIAL, Historial } from "./historial";
import { App, ItemView, TAbstractFile, Keymap, Menu, Plugin, TFile, TFolder, Vault, WorkspaceLeaf, debounce, setIcon } from "obsidian";

const NAV = "becuadro-nav";
const INICIO = "becuadro-inicio";
// ponytail: carpeta fija de la bóveda de operación; si falta, se usa la raíz. Hacerla ajuste si otra bóveda lo pide.
const RAIZ = "operacion";
const ICONOS: Record<string, string> = { md: "file", base: "table-2", canvas: "layout-dashboard" };
const CARPETAS: Record<string, string> = {
  fuentes: "library",
  pitches: "target",
  plantillas: "layout-template",
  reuniones: "calendar",
  tareas: "list-checks",
  vistas: "layout-grid",
};

export default class Becuadro extends Plugin {
  abiertas = new Set<string>();

  async onload() {
    await this.vestir();
    this.abiertas = new Set((await this.loadData())?.abiertas ?? []);
    this.registerView(NAV, leaf => new Nav(leaf, this));
    this.registerView(INICIO, leaf => new Inicio(leaf));
    // En las tablas de Bases, toda la fila abre su nota en el panel derecho, salvo los controles que editan una celda.
    this.registerDomEvent(document, "click", evt => {
      const objetivo = evt.target as HTMLElement;
      const fila = objetivo.closest<HTMLElement>(".bases-tbody .bases-tr");
      if (!fila || objetivo.closest("input, select, button, a, .internal-link, [contenteditable=true], .multi-select-container")) return;
      const ruta = fila.querySelector<HTMLElement>(".internal-link")?.dataset.href;
      const archivo = ruta && this.app.metadataCache.getFirstLinkpathDest(ruta, "");
      if (!archivo) return;
      if (Keymap.isModEvent(evt)) this.app.workspace.getLeaf(Keymap.isModEvent(evt)).openFile(archivo);
      else abrirAlLado(this.app, archivo, fila);
    });
    // Los selectores de propiedades abren un menú de Obsidian, con los colores del plugin, en vez del menú nativo del sistema.
    const selectorDe = (evt: MouseEvent) =>
      evt.button === 0 ? (evt.target as HTMLElement).closest<HTMLSelectElement>("select.becuadro-editor, .becuadro-editor select") : null;
    this.registerDomEvent(document, "mousedown", evt => { if (selectorDe(evt)) evt.preventDefault(); }, { capture: true });
    this.registerDomEvent(document, "click", evt => {
      const select = selectorDe(evt);
      if (!select) return;
      // En macOS, Obsidian usa el menú del sistema, que sale oscuro: se pide el de Obsidian, con el papel de becuadro.
      const menu = new Menu().setUseNativeMenu(false);
      for (const opcion of Array.from(select.options)) {
        menu.addItem(item => item.setTitle(opcion.text).setChecked(opcion.selected).onClick(() => {
          if (opcion.selected) return;
          select.value = opcion.value;
          select.dispatchEvent(new Event("change", { bubbles: true }));
        }));
      }
      const caja = select.getBoundingClientRect();
      // En el siguiente ciclo: si no, el mismo clic que lo abre lo cierra.
      window.setTimeout(() => menu.showAtPosition({ x: caja.left, y: caja.bottom + 4 }));
    }, { capture: true });
    // Al marcar o desmarcar un checkbox, la casilla late una vez. Solo en ese cambio, no cuando Bases redibuja.
    this.registerDomEvent(document, "change", evt => {
      const caja = evt.target as HTMLInputElement;
      if (caja.type !== "checkbox") return;
      caja.removeClass("bq-marca");
      void caja.offsetWidth; // reinicia la animación si se marca dos veces seguidas
      caja.addClass("bq-marca");
      caja.addEventListener("animationend", () => caja.removeClass("bq-marca"), { once: true });
    }, { capture: true });
    this.registerBasesView(LISTA, {
      name: "Lista",
      icon: "list",
      factory: (controller, contenedor) => new Lista(controller, contenedor),
    });
    this.registerBasesView(HISTORIAL, {
      name: "Historial",
      icon: "history",
      factory: (controller, contenedor) => new Historial(controller, contenedor),
    });
    propiedadesLindas(this);
    variables(this);
    this.registerMarkdownCodeBlockProcessor("flujo-chat", (fuente, el) => flujo(fuente, el, true));
    this.registerMarkdownCodeBlockProcessor("flujo", (fuente, el) => flujo(fuente, el, false));
    this.addCommand({ id: "inicio", name: "Abrir inicio", callback: () => abrirInicio(this.app) });

    // Toda pestaña vacía pasa a ser el Inicio: al abrir la bóveda, al cerrar la última pestaña y con Cmd+T.
    const vaciasAInicio = () => this.app.workspace.iterateRootLeaves(leaf => {
      if (leaf.view.getViewType() === "empty") leaf.setViewState({ type: INICIO });
    });
    this.app.workspace.onLayoutReady(async () => {
      let nav = this.app.workspace.getLeavesOfType(NAV)[0];
      if (!nav) {
        nav = this.app.workspace.getLeftLeaf(false)!;
        await nav.setViewState({ type: NAV });
      }
      this.app.workspace.revealLeaf(nav);
      vaciasAInicio();
      this.registerEvent(this.app.workspace.on("layout-change", vaciasAInicio));
    });
  }

  // El papel de becuadro.cl: tema claro y Commissioner mientras el plugin esté activo.
  async vestir() {
    const body = document.body;
    const oscuro = body.hasClass("theme-dark");
    // ponytail: cambia las clases del tema sin tocar los ajustes; si Obsidian vuelve a poner theme-dark, pasarlo a un ajuste.
    body.removeClass("theme-dark");
    body.addClass("theme-light", "becuadro");
    const ruta = this.app.vault.adapter.getResourcePath(`${this.manifest.dir}/fonts/commissioner.woff2`);
    const fuente = new FontFace("Commissioner", `url("${ruta}")`, { weight: "100 900" });
    document.fonts.add(fuente);
    fuente.load().catch(() => {}); // sin la fuente, cae a la del sistema
    this.register(() => {
      document.fonts.delete(fuente);
      body.removeClass("becuadro");
      if (oscuro) { body.removeClass("theme-light"); body.addClass("theme-dark"); }
    });
  }

  // Sin esto, al recargar el plugin Obsidian devuelve el panel anterior después de crear uno nuevo y quedan dos.
  onunload() {
    this.app.workspace.detachLeavesOfType(NAV);
  }

  guardar() {
    return this.saveData({ abiertas: [...this.abiertas] });
  }
}

function abrirInicio(app: App) {
  app.workspace.getLeaf(false).setViewState({ type: INICIO, active: true });
}

function fila(padre: HTMLElement, icono: string, texto: string, alClic: (evt: MouseEvent) => void) {
  const el = padre.createDiv("bq-fila");
  setIcon(el.createSpan("bq-icono"), icono);
  el.createSpan({ cls: "bq-texto", text: texto });
  el.addEventListener("click", alClic);
  return el;
}

function filaArchivo(app: App, padre: HTMLElement, archivo: TFile) {
  const el = fila(padre, ICONOS[archivo.extension] ?? "file", archivo.basename, evt => {
    app.workspace.getLeaf(Keymap.isModEvent(evt)).openFile(archivo);
  });
  el.dataset.path = archivo.path;
  el.addEventListener("contextmenu", evt => menuArchivo(app, archivo, evt));
  return el;
}

// Clic derecho: las acciones que suman Obsidian y los plugins, más renombrar y eliminar, que el explorador pone por su cuenta.
function menuArchivo(app: App, archivo: TAbstractFile, evt: MouseEvent) {
  const menu = new Menu().setUseNativeMenu(false);
  const renombrar = (app.fileManager as any).promptForFileRename; // ponytail: API interna de Obsidian; si desaparece, el ítem no se muestra
  if (renombrar) menu.addItem(item => item.setTitle("Renombrar").setIcon("pencil").setSection("action").onClick(() => renombrar.call(app.fileManager, archivo)));
  app.workspace.trigger("file-menu", menu, archivo, "file-explorer-context-menu");
  menu.addItem(item => item.setTitle("Eliminar").setIcon("trash-2").setSection("danger").setWarning(true)
    .onClick(() => app.fileManager.promptForDeletion(archivo)));
  menu.showAtMouseEvent(evt);
}

const visible = (a: TFile | TFolder) => !a.name.startsWith(".") && (a instanceof TFolder || a.extension in ICONOS);
const ordenar = (a: TFile | TFolder, b: TFile | TFolder) =>
  Number(a instanceof TFile) - Number(b instanceof TFile) || a.name.localeCompare(b.name, "es", { numeric: true });
const titulo = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

class Nav extends ItemView {
  constructor(leaf: WorkspaceLeaf, private plugin: Becuadro) {
    super(leaf);
  }
  getViewType() { return NAV; }
  getDisplayText() { return "Navegación"; }
  getIcon() { return "compass"; }

  async onOpen() {
    const redibujar = debounce(() => this.dibujar(), 100, true);
    this.registerEvent(this.app.vault.on("create", redibujar));
    this.registerEvent(this.app.vault.on("delete", redibujar));
    this.registerEvent(this.app.vault.on("rename", redibujar));
    this.registerEvent(this.app.workspace.on("file-open", () => this.marcarActiva()));
    this.dibujar();
  }

  recien = ""; // carpeta recién abierta: sus filas entran con animación

  dibujar() {
    const el = this.contentEl;
    el.empty();
    el.addClass("bq-nav");
    fila(el, "home", "Inicio", () => abrirInicio(this.app));
    fila(el, "search", "Buscar", () => (this.app as any).commands.executeCommandById("switcher:open"));
    const raiz = this.app.vault.getFolderByPath(RAIZ) ?? this.app.vault.getRoot();
    this.rama(el.createDiv("bq-arbol"), raiz, 0);
    this.marcarActiva();
  }

  rama(padre: HTMLElement, carpeta: TFolder, nivel: number) {
    const entra = carpeta.path === this.recien;
    if (entra) this.recien = "";
    (carpeta.children as (TFile | TFolder)[]).filter(visible).sort(ordenar).forEach((hijo, i) => {
      const el = hijo instanceof TFile ? filaArchivo(this.app, padre, hijo) : this.carpeta(padre, hijo, nivel);
      el.style.setProperty("--nivel", String(nivel));
      el.dataset.nivel = String(nivel);
      if (entra) {
        el.addClass("bq-entra");
        el.style.setProperty("--i", String(Math.min(i, 8)));
      }
    });
  }

  carpeta(padre: HTMLElement, hijo: TFolder, nivel: number) {
    const abierta = this.plugin.abiertas.has(hijo.path);
    const el = fila(padre, CARPETAS[hijo.name.toLowerCase()] ?? (abierta ? "folder-open" : "folder"), titulo(hijo.name), () => {
      this.plugin.abiertas[abierta ? "delete" : "add"](hijo.path);
      this.plugin.guardar();
      if (abierta) return this.cerrar(el, nivel);
      this.recien = hijo.path;
      this.dibujar();
    });
    el.addClass("bq-carpeta");
    el.addEventListener("contextmenu", evt => menuArchivo(this.app, hijo, evt));
    // Como en Notion: el ícono cede su lugar a la flecha al pasar el cursor.
    setIcon(el.firstElementChild!.createSpan("bq-flecha"), "chevron-right");
    el.toggleClass("is-open", abierta);
    if (abierta) this.rama(padre, hijo, nivel + 1);
    return el;
  }

  // Las filas de la carpeta se pliegan antes de redibujar.
  cerrar(el: HTMLElement, nivel: number) {
    el.removeClass("is-open");
    let sig = el.nextElementSibling as HTMLElement | null;
    while (sig && Number(sig.dataset.nivel) > nivel) {
      sig.addClass("bq-sale");
      sig = sig.nextElementSibling as HTMLElement | null;
    }
    window.setTimeout(() => this.dibujar(), 120);
  }

  marcarActiva() {
    const ruta = this.app.workspace.getActiveFile()?.path;
    this.contentEl.querySelectorAll<HTMLElement>("[data-path]").forEach(el => el.toggleClass("is-active", el.dataset.path === ruta));
  }
}

class Inicio extends ItemView {
  navigation = true; // abrir una nota desde aquí la abre en esta misma pestaña

  getViewType() { return INICIO; }
  getDisplayText() { return "Inicio"; }
  getIcon() { return "home"; }

  async onOpen() {
    this.registerEvent(this.app.workspace.on("active-leaf-change", leaf => leaf === this.leaf && this.dibujar()));
    this.dibujar();
  }

  dibujar() {
    const el = this.contentEl;
    el.empty();
    el.addClass("bq-inicio");
    const cuerpo = el.createDiv("bq-inicio-cuerpo");
    cuerpo.createEl("h1", { text: "Inicio" });

    const vistas: TFile[] = [];
    const carpeta = this.app.vault.getFolderByPath(`${RAIZ}/vistas`);
    if (carpeta) Vault.recurseChildren(carpeta, a => { if (a instanceof TFile && visible(a)) vistas.push(a); });
    this.seccion(cuerpo, "Vistas", vistas.sort((a, b) => a.basename.localeCompare(b.basename, "es")));

    const recientes = this.app.workspace.getLastOpenFiles()
      .map(ruta => this.app.vault.getFileByPath(ruta))
      .filter((a): a is TFile => !!a && visible(a) && a.path.startsWith(`${RAIZ}/`))
      .slice(0, 8);
    this.seccion(cuerpo, "Recientes", recientes);
  }

  seccion(padre: HTMLElement, nombre: string, archivos: TFile[]) {
    if (!archivos.length) return;
    padre.createDiv({ cls: "bq-seccion", text: nombre });
    for (const archivo of archivos) {
      filaArchivo(this.app, padre, archivo).createSpan({ cls: "bq-lugar", text: titulo(archivo.parent?.name ?? "") });
    }
  }
}
