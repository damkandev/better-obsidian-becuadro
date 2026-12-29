import { LISTA, Lista, abrirAlLado } from "./lista";
import { propiedadesLindas } from "./propiedades";
import { flujo } from "./flujo";
import { variables } from "./variables";
import { HISTORIAL, Historial } from "./historial";
import { SPRINTS, Sprints, opcionesSprints } from "./sprints";
import { CHAT, Chat, NOMBRES, pathDelShell, PITCH, PaginaPitch, formularioOpciones, formularioPreguntas } from "./chat";
import { borradores, traerCambios } from "./git";
import { type PuntoConFechas, contrastar, marcarContraste, resumenContraste, resumenResolucion, yaResueltos } from "./contraste";
import { ACCESOS, leerIntegraciones, type Acceso, type Integracion, type Proveedor, type Punto } from "./agentes";
import { App, Editor, ItemView, Platform, PluginSettingTab, Setting, TAbstractFile, Keymap, Menu, Notice, Plugin, TFile, TFolder, Vault, WorkspaceLeaf, debounce, setIcon } from "obsidian";

const NAV = "becuadro-nav";
const INICIO = "becuadro-inicio";
// ponytail: carpeta fija de la bóveda de operación; si falta, se usa la raíz. Hacerla ajuste si otra bóveda lo pide.
const RAIZ = "operacion";
const ICONOS: Record<string, string> = { md: "file", base: "table-2", canvas: "layout-dashboard" };
const CARPETAS: Record<string, string> = {
  fuentes: "library",
  pitches: "target",
  plantillas: "layout-template",
  preguntas: "message-circle-question",
  reuniones: "calendar",
  tareas: "list-checks",
  vistas: "layout-grid",
};

export default class Becuadro extends Plugin {
  abiertas = new Set<string>();
  chat: Proveedor = "claude";
  acceso: Acceso = "todo";
  traeSolo = true;

  async onload() {
    await this.vestir();
    const datos = await this.loadData();
    this.abiertas = new Set(datos?.abiertas ?? []);
    this.chat = datos?.chat ?? "claude";
    this.acceso = datos?.acceso ?? "todo";
    this.traeSolo = datos?.traeSolo ?? true;
    if (Platform.isDesktopApp) this.addSettingTab(new Ajustes(this.app, this));
    this.registerView(NAV, leaf => new Nav(leaf, this));
    this.registerView(INICIO, leaf => new Inicio(leaf, this));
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
    this.registerBasesView(SPRINTS, {
      name: "Sprints",
      icon: "calendar-range",
      factory: (controller, contenedor) => new Sprints(controller, contenedor),
      options: opcionesSprints,
    });
    propiedadesLindas(this);
    borradores(this, RAIZ);
    variables(this);
    this.registerMarkdownCodeBlockProcessor("flujo-chat", (fuente, el) => flujo(fuente, el, true));
    this.registerMarkdownCodeBlockProcessor("flujo", (fuente, el) => flujo(fuente, el, false));
    this.addCommand({ id: "inicio", name: "Abrir inicio", callback: () => abrirInicio(this.app) });
    // El chat corre las CLIs de Claude Code o Codex en el computador: solo en escritorio.
    if (Platform.isDesktopApp) {
      this.registerView(CHAT, leaf => new Chat(leaf, this));
      this.registerView(PITCH, leaf => new PaginaPitch(leaf, this));
      this.addRibbonIcon("message-square", "Abrir chat", () => this.abrirChat());
      this.addCommand({ id: "traer", name: "Traer cambios", callback: () => traerCambios(this.app, RAIZ) });
      this.addCommand({ id: "chat", name: "Abrir chat", callback: () => this.abrirChat() });
      // Las respuestas vuelven a la conversación donde está el formulario: el panel o la página.
      this.registerMarkdownCodeBlockProcessor("preguntas", (fuente, el) => formularioPreguntas(fuente, el, texto => {
        const vista = this.conversaciones().find(v => v.contentEl.contains(el));
        return !!vista?.responder(texto);
      }));
      this.registerMarkdownCodeBlockProcessor("opciones", (fuente, el) => formularioOpciones(this.app, fuente, el, texto => {
        const vista = this.conversaciones().find(v => v.contentEl.contains(el));
        return !!vista?.responder(texto);
      }));
      this.registerMarkdownCodeBlockProcessor("contraste", resumenContraste);
      this.registerMarkdownCodeBlockProcessor("resolucion", (fuente, el) => resumenResolucion(this.app, fuente, el));
      contrastar(this);
      this.addCommand({
        id: "contrastar",
        name: "Contrastar el pitch con sus fuentes",
        checkCallback: revisando => {
          const archivo = this.app.workspace.getActiveFile();
          if (!archivo || this.app.metadataCache.getFileCache(archivo)?.frontmatter?.tipo !== "pitch") return false;
          if (!revisando) this.contrastar(archivo);
          return true;
        },
      });
      // Seleccionar texto en una nota y mandarlo al chat para comentarlo.
      this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor, info) => {
        const archivo = info.file;
        if (!editor.somethingSelected() || !archivo) return;
        menu.addItem(item => item.setTitle(`Comentar con ${NOMBRES[this.chat]}`).setIcon("message-square-quote").setSection("selection")
          .onClick(() => this.comentar(editor, archivo)));
      }));
      this.addCommand({
        id: "comentar",
        name: "Comentar la selección en el chat",
        editorCheckCallback: (revisando, editor, info) => {
          const archivo = info.file;
          if (!editor.somethingSelected() || !archivo) return false;
          if (!revisando) this.comentar(editor, archivo);
          return true;
        },
      });
    }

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

  // El papel de becuadro.cl, claro u oscuro según el tema de Obsidian, y Commissioner mientras el plugin esté activo.
  async vestir() {
    document.body.addClass("becuadro");
    const ruta = this.app.vault.adapter.getResourcePath(`${this.manifest.dir}/fonts/commissioner.woff2`);
    const fuente = new FontFace("Commissioner", `url("${ruta}")`, { weight: "100 900" });
    document.fonts.add(fuente);
    fuente.load().catch(() => {}); // sin la fuente, cae a la del sistema
    this.register(() => {
      document.fonts.delete(fuente);
      document.body.removeClass("becuadro");
    });
  }

  // Sin esto, al recargar el plugin Obsidian devuelve el panel anterior después de crear uno nuevo y quedan dos.
  onunload() {
    this.app.workspace.detachLeavesOfType(NAV);
  }

  guardar() {
    return this.saveData({ abiertas: [...this.abiertas], chat: this.chat, acceso: this.acceso, traeSolo: this.traeSolo });
  }

  // El chat vive en el panel derecho. Aquí queda listo aunque el panel esté cerrado, sin mostrarlo.
  async panelChat() {
    let leaf = this.app.workspace.getLeavesOfType(CHAT)[0];
    if (!leaf) {
      leaf = this.app.workspace.getRightLeaf(false)!;
      await leaf.setViewState({ type: CHAT });
    }
    await leaf.loadIfDeferred();
    return leaf.view as Chat;
  }

  async abrirChat() {
    const vista = await this.panelChat();
    await this.app.workspace.revealLeaf(vista.leaf);
    vista.contentEl.querySelector("textarea")?.focus();
    return vista;
  }

  conversaciones() {
    return [...this.app.workspace.getLeavesOfType(PITCH), ...this.app.workspace.getLeavesOfType(CHAT)]
      .map(l => l.view).filter((v): v is Chat => v instanceof Chat);
  }

  // El contraste también va a la conversación que está armando esa nota, para que siga corrigiéndola.
  async contrastar(archivo: TFile) {
    const vista = await this.conversacionDe(archivo);
    if (!vista.responder(`Contrastar «${archivo.basename}»`, CONTRASTAR(archivo.path, yaResueltos(archivo.path)))) return void new Notice("Espera a que termine la respuesta.");
    marcarContraste(this.app, archivo.path, true);
    vista.alTerminar = () => marcarContraste(this.app, archivo.path, false);
  }

  // La conversación que está armando esa nota; si no hay, el chat del panel. Queda a la vista.
  async conversacionDe(archivo: TFile) {
    const duena = this.conversaciones().find(v => v.nota?.path === archivo.path);
    if (duena) await this.app.workspace.revealLeaf(duena.leaf);
    return duena ?? await this.abrirChat();
  }

  encargoPostular(ruta: string, puntos: PuntoConFechas[], decididos: Punto[]) {
    return POSTULAR(ruta, puntos, decididos);
  }

  // El comentario va a la conversación que está armando esa nota; si no hay, al chat del panel.
  async comentar(editor: Editor, archivo: TFile) {
    const cita = { ruta: archivo.path, desde: editor.getCursor("from").line + 1, hasta: editor.getCursor("to").line + 1, texto: editor.getSelection() };
    (await this.conversacionDe(archivo)).citar(cita);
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

// Lo que el botón «Crear pitch» le pide al chat. La nota queda en backlog y se termina comentándola.
// Ajustes del plugin: con qué suscripción conversa el chat y qué puede hacer.
class Ajustes extends PluginSettingTab {
  constructor(app: App, private plugin: Becuadro) {
    super(app, plugin);
  }

  display() {
    const el = this.containerEl;
    el.empty();
    new Setting(el).setName("Chat con").setDesc("La suscripción que usa el chat. Hay que haber iniciado sesión en la terminal.")
      .addDropdown(d => d.addOptions(NOMBRES).setValue(this.plugin.chat).onChange(v => {
        this.plugin.chat = v as Proveedor;
        this.plugin.guardar();
        this.integraciones(caja);
      }));
    new Setting(el).setName("Accesos del chat")
      .setDesc("Qué puede hacer el chat sin preguntarte. Con «Todo» corre comandos, usa internet y tus herramientas, como Aside, y puede hacer commit y push. Vale desde el próximo mensaje.")
      .addDropdown(d => d.addOptions(ACCESOS).setValue(this.plugin.acceso).onChange(v => {
        this.plugin.acceso = v as Acceso;
        this.plugin.guardar();
      }));
    new Setting(el).setName("Traer cambios solo")
      .setDesc("Trae lo que suben otras personas al volver a Obsidian y cada minuto. No toca las notas que tengas con cambios ni mezcla commits que no has subido.")
      .addToggle(t => t.setValue(this.plugin.traeSolo).onChange(v => {
        this.plugin.traeSolo = v;
        this.plugin.guardar();
      }));
    new Setting(el).setName("Integraciones").setHeading();
    const caja = el.createDiv("bq-integraciones");
    this.integraciones(caja);
  }

  // Las integraciones que ve la CLI elegida, agrupadas por estado. Revisarlas toma unos segundos.
  async integraciones(caja: HTMLElement) {
    const proveedor = this.plugin.chat;
    caja.empty();
    new Setting(caja).setDesc(proveedor === "claude"
      ? "Las mismas de tu Claude Code. Las que faltan se conectan en claude.ai, en Ajustes → Conectores, y el chat las toma en la próxima conversación."
      : "Las mismas de tu Codex. Se agregan con «codex mcp add» en la terminal.")
      .addButton(b => b.setButtonText("Revisar de nuevo").onClick(() => this.integraciones(caja)))
      .addButton(b => proveedor === "claude" ? b.setButtonText("Abrir conectores").setCta().onClick(() => window.open("https://claude.ai/settings/connectors")) : b.buttonEl.remove());
    const grupos = caja.createDiv({ cls: "bq-integraciones-grupos", text: "Revisando…" });
    const { execFile } = (window as any).require("child_process");
    const base = (this.app.vault.adapter as any).getBasePath();
    const env = { ...(window as any).process.env, PATH: await pathDelShell() };
    const correr = (cmd: string, args: string[]) => new Promise<string>(ok =>
      execFile(cmd, args, { cwd: base, env, timeout: 60000 }, (_e: unknown, salida = "") => ok(salida)));
    const [salida, aside] = await Promise.all([
      correr(proveedor, proveedor === "claude" ? ["mcp", "list"] : ["mcp", "list", "--json"]),
      correr("aside", ["--version"]),
    ]);
    if (this.plugin.chat !== proveedor || !grupos.isConnected) return; // cambió de CLI o se cerró mientras revisaba
    const todas: Integracion[] = leerIntegraciones(proveedor, salida);
    // Aside no es MCP: es un comando que el chat corre por la terminal.
    if (aside.trim()) todas.push({ nombre: "Aside", estado: "lista" });
    grupos.empty();
    if (!todas.length) return grupos.setText(`No pude leer las integraciones. Revisa que «${proveedor}» esté instalado.`);
    const nombres = { lista: "Conectadas", local: "En tu computador", "falta-sesion": "Falta iniciar sesión", error: "Con error" };
    for (const [estado, titulo] of Object.entries(nombres)) {
      const estas = todas.filter(i => i.estado === estado).sort((a, b) => a.nombre.localeCompare(b.nombre));
      if (!estas.length) continue;
      const grupo = grupos.createDiv({ cls: `bq-integraciones-grupo is-${estado}` });
      grupo.createDiv({ cls: "bq-integraciones-titulo", text: `${titulo} · ${estas.length}` });
      const chips = grupo.createDiv("bq-integraciones-chips");
      for (const i of estas) chips.createSpan({ cls: "bq-integracion", text: i.nombre });
    }
  }
}

const AFUERA = `Para lo que está fuera de la bóveda usa las herramientas que tengas: conectores, MCP, el navegador con la sesión de la persona o la terminal. Solo para leer: no edites ni mandes nada. Si una no puede abrir la fuente, prueba con otra antes de darla por no leída`;

// Cómo se contrasta un pitch con sus fuentes. Lo usan «Crear pitch», al terminar el borrador, y «Contrastar», sobre cualquier pitch.
const CONTRASTE = `Primero búscale errores y después defiéndelo. No cambies la nota en este paso.

- **Lee las fuentes completas, no solo lo que citaste.** Parte por la bóveda: las transcripciones de ${RAIZ}/reuniones/, ${RAIZ}/fuentes/ y ${RAIZ}/preguntas/ si existen, los otros pitches y las tareas relacionadas. Sigue los enlaces de la nota. Lee también los documentos, planillas y chats que la bóveda enlaza. ${AFUERA}, y anota en «sin_leer» con qué probaste. Si el repositorio tiene código, comprueba lo que el pitch da por hecho.
- **Busca los choques** del pitch consigo mismo (solución, fuera de alcance y prueba), con lo que dijo el cliente, con reglas y definiciones ya acordadas, con otros pitches y con el código. Incluye lo que se presenta como pedido del cliente y es propuesta nuestra.
- **Por cada choque, busca también lo que el cliente dijo a favor del pitch.** Lo que dijo en una reunión vale tanto como un documento. Con las dos caras a la vista, da tu veredicto: si se contradicen, pesa más lo más reciente.
- **Las citas son literales.** Cópialas del archivo tal como están, con sus errores de transcripción, y usa «[…]» si cortas. Cada una se busca en su archivo y se me avisa si no aparece. Si no hay una cita, deja la lista vacía y no la inventes.
- Si no hay choques, deja «puntos» vacío. No agregues puntos menores para llenar.

Entrega el resultado en un bloque de código con el lenguaje «contraste», un objeto JSON:
\`\`\`contraste
{"nota": "${RAIZ}/pitches/Nombre.md", "sin_leer": ["Qué fuente no pudiste leer y por qué"], "puntos": [{"texto": "Fragmento corto copiado tal cual de la nota, de una sola línea", "veredicto": "si, parte o no: si lo que dice el pitch se sostiene", "choca": "Una o dos líneas: qué choca", "contra": [{"cita": "…", "quien": "Nombre", "hora": "17:08:33", "fuente": "${RAIZ}/reuniones/AAAA-MM-DD/archivo.md"}], "favor": [], "queda": "Cómo debería quedar el pitch"}]}
\`\`\`
En «fuente» va la ruta exacta, sea una nota o un archivo de código de este repositorio; la dirección web, solo para lo que está afuera. Las citas de la bóveda las comprueba el plugin, que también calcula su fecha. A las que tienen dirección web agrégales "comprobada": true si abriste la fuente y la cita está tal cual, o false si no está, y "fecha": "AAAA-MM-DD" con el día en que se escribió o cambió, si aparece. Si no pudiste abrirla, no pongas «comprobada». El bloque se me muestra destacado sobre la nota, así que no repitas su contenido en la respuesta.`;

const CONTRASTAR = (ruta: string, resueltos: Punto[]) => `Contrasta el pitch «${ruta}» con sus fuentes. ${CONTRASTE}
${resueltos.length ? `\nEstos puntos ya los resolví. No los repitas, salvo que una fuente nueva los contradiga:\n${resueltos.map(p => `- «${p.texto}»: ${p.resolucion?.opinion}`).join("\n")}\n` : ""}
Después dime en dos o tres líneas qué puntos necesitan mi decisión.`;

const VARIOS = `- **Se aprueban juntos.** Tus cambios no pueden contradecirse ni tocar la misma frase. Si un cambio resuelve dos puntos, ponlo en uno y en el otro deja «cambios» vacío y dilo en «opinion».
- Entrega el bloque de cada punto apenas lo tengas, sin esperar a los demás.
`;

// Lo que pide «Postular resolución», para un punto o para varios juntos.
const POSTULAR = (ruta: string, puntos: PuntoConFechas[], decididos: Punto[]) => `Dime cómo resolverías ${puntos.length > 1 ? `estos ${puntos.length} choques` : "este choque"} entre el pitch «${ruta}» y sus fuentes:

${JSON.stringify(puntos.length > 1 ? puntos : puntos[0], null, 2)}
${decididos.length ? `\nEsto ya está decidido o propuesto en el mismo pitch. No lo contradigas:\n${decididos.map(p => `- «${p.texto}»: ${p.resolucion!.opinion}`).join("\n")}\n` : ""}
Lee la nota completa y, alrededor de cada cita, lo que se estaba conversando. Después da tu opinión:
- Puedes conservar lo que dice el pitch, lo que dicen las fuentes o una parte de cada uno. Elige lo que mejor resuelva el problema del cliente, no un punto medio por cortesía. El veredicto y «queda» son un punto de partida: si no te convencen, dilo.
- **Lo más reciente pesa más.** Cada cita trae su fecha y hace cuánto fue, de la más nueva a la más antigua. Si dos se contradicen, manda la última, y con más razón cuanto más tiempo pasó entre ellas: lo que el cliente dice hoy reemplaza lo que dijo o acordó hace semanas. Eso vale también entre un documento y una reunión.
- La fecha no basta si la cita nueva habla de otra cosa o es un comentario al pasar frente a un acuerdo explícito. En ese caso explica por qué no la sigues. Si una cita no tiene fecha, búscala en su fuente; si no aparece, no asumas que es reciente.
- **Comprueba las citas de afuera.** Las que dicen "comprobada": "falta" no las ha revisado nadie: abre su fuente y busca la frase tal cual, con su fecha. ${AFUERA}. Una cita que no aparece en su fuente no cuenta. Informa el resultado en «fuera», con la fuente y la cita copiadas igual; deja afuera las que no pudiste abrir y dilo en «opinion».
- Revisa si después de la última cita se dijo algo más sobre este tema en las reuniones. Si lo encuentras, pesa más que las citas de arriba.
- Si falta algo que solo el cliente puede responder, no decidas por él: el cambio lo deja escrito como pendiente de validar, con la pregunta.
- Cambia lo mínimo, e incluye las otras frases de la nota que quedarían contradiciendo la resolución. No toques las propiedades ni el Log.
${puntos.length > 1 ? VARIOS : ""}
No edites la nota: el cambio se aplica si yo lo apruebo, y ahí se agrega la línea del Log. Responde solo con ${puntos.length > 1 ? "un bloque de código por punto" : "un bloque de código"} con el lenguaje «resolucion», un objeto JSON:
\`\`\`resolucion
{"nota": "${ruta}", "texto": ${puntos.length > 1 ? '"El «texto» del punto, copiado igual"' : JSON.stringify(puntos[0].texto)}, "conserva": "pitch, fuentes o ambas", "opinion": "Dos a cuatro líneas: qué conservarías y por qué, con la fecha de lo que mandó", "cambios": [{"antes": "Texto copiado tal cual de la nota, con sus marcas de Markdown, tan largo como haga falta para que aparezca una sola vez", "despues": "Cómo queda; vacío si se borra"}], "fuera": [{"fuente": "https://…", "cita": "La misma cita de arriba", "comprobada": true, "fecha": "AAAA-MM-DD, si aparece"}], "log": "La línea para el Log de la nota, con el formato de las que ya tiene y su fuente enlazada: quién — qué se decidió y por qué. Sin guion ni fecha"}
\`\`\`
Si el pitch queda igual, deja «cambios» vacío. Si después conversamos este punto y cambia tu propuesta, entrega el bloque de nuevo, completo.`;

const CREAR_PITCH = `Vamos a armar un pitch nuevo para esta bóveda, conversando conmigo. Va en dos pasos: primero me propones opciones y yo elijo; recién ahí escribes.

1. Lee ${RAIZ}/README.md y ${RAIZ}/plantillas/Pitch.md para saber cómo se escribe un pitch aquí. Lee los pitches de ${RAIZ}/pitches/: sirven de ejemplo y no hay que repetir lo que ya cubren.
2. Lee las reuniones de ${RAIZ}/reuniones/, de la más reciente a la más antigua. Las transcripciones son la fuente principal.
3. Propón al menos 3 pitches para problemas que ningún pitch cubre. No elijas ni crees nada todavía. Responde con una línea de introducción y un bloque de código con el lenguaje «opciones»: un arreglo JSON, una opción por problema, ordenadas de más a menos evidencia:
\`\`\`opciones
[{"titulo": "Nombre como los pitches existentes", "problema": "Una línea: a quién afecta y qué pasa hoy", "evidencia": "Una o dos líneas: qué se dijo y quién lo pidió", "fuentes": ["${RAIZ}/reuniones/AAAA-MM-DD/archivo.md"]}]
\`\`\`
En «fuentes» van las rutas exactas de las reuniones que sostienen la opción. El bloque se me muestra como fichas para elegir.
4. Cuando elija, crea la nota en ${RAIZ}/pitches/ a partir de la plantilla, con estado backlog aunque la plantilla traiga otro. Llena solo lo que las reuniones sostienen y enlaza la reunión de donde sale cada dato. Donde falte información, deja la pregunta en la sección en vez de inventar. Agrega la primera línea del Log. Deja \`id\` vacío: se numera al subirlo. No hagas commit: la nota queda como borrador hasta que yo la suba con el botón «Subir».
5. Contrasta el borrador con sus fuentes. ${CONTRASTE}
6. Después responde corto y termina con 2 a 4 preguntas para completar el pitch, en un bloque de código con el lenguaje «preguntas»: una pregunta por línea, sin numerar. Parte por lo que el contraste dejó sin resolver. Si hay respuestas probables, agrégalas en la misma línea separadas por « | », por ejemplo:
\`\`\`preguntas
¿Quién fija la hora de la entrevista? | El cliente | Nosotros | El candidato elige entre horarios
¿Cuántas entrevistas agendan a la semana?
\`\`\`
El bloque se me muestra como formulario.

Después te voy a responder o comentar fragmentos de la nota. Con cada respuesta, edita la nota y pregunta lo que siga faltando, en el mismo formato, hasta que el pitch quede completo. Si el cambio resuelve o crea un choque, entrega de nuevo el bloque «contraste» completo, solo con los puntos que siguen vigentes. No cambies otras notas.`;

class Inicio extends ItemView {
  navigation = true; // abrir una nota desde aquí la abre en esta misma pestaña

  constructor(leaf: WorkspaceLeaf, private plugin: Becuadro) {
    super(leaf);
  }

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

    if (Platform.isDesktopApp) {
      const acciones = cuerpo.createDiv("bq-acciones");
      const pitch = acciones.createEl("button", { cls: "bq-accion" });
      setIcon(pitch.createSpan(), "target");
      pitch.createSpan({ text: "Crear pitch" });
      // La página de Crear pitch toma esta misma pestaña.
      pitch.addEventListener("click", async () => {
        const leaf = this.leaf;
        await leaf.setViewState({ type: PITCH, active: true });
        if (leaf.view instanceof PaginaPitch) leaf.view.encargar("Crear pitch", CREAR_PITCH);
      });
      const traer = acciones.createEl("button", { cls: "bq-accion" });
      setIcon(traer.createSpan(), "download");
      traer.createSpan({ text: "Traer cambios" });
      traer.addEventListener("click", () => traerCambios(this.app, RAIZ));
    }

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
