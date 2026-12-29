import { App, FileSystemAdapter, FileView, Notice, TFile, ItemView, Keymap, MarkdownRenderer, Menu, Platform, WorkspaceLeaf, debounce, setIcon } from "obsidian";
import { Acceso, Cita, Evento, Paso, Proveedor, argumentos, conCitas, contrastes, leer, leerOpciones, leerPreguntas, lineas, paso, resoluciones, respuestas } from "./agentes";
import { guardarContraste, guardarResolucion } from "./contraste";
import type Becuadro from "./main";

export const CHAT = "becuadro-chat";
export const PITCH = "becuadro-pitch";
export const NOMBRES: Record<Proveedor, string> = { claude: "Claude", codex: "Codex" };
const { require: requerir, process: proceso } = window as any;

// Obsidian abierto desde el Dock no ve el PATH de la terminal (~/.local/bin, Homebrew): se le pide al shell de login, una vez.
let ruta: Promise<string> | undefined;
export const pathDelShell = () => ruta ??= new Promise<string>(resolve => {
  if (Platform.isWin) return resolve(proceso.env.PATH ?? "");
  requerir("child_process").execFile(proceso.env.SHELL || "/bin/zsh", ["-ilc", 'printf "__PATH__%s" "$PATH"'], { timeout: 5000 },
    (_error: unknown, salida = "") => resolve(salida.includes("__PATH__") ? salida.split("__PATH__").pop()! : proceso.env.PATH ?? ""));
});

// Corre la CLI una vez. `alEvento` devuelve si mostró algo; `alFin` recibe un aviso si falló sin responder.
export function lanzar(path: string, base: string, proveedor: Proveedor, mensaje: string, sesion: string | undefined, acceso: Acceso, alEvento: (ev: Evento) => boolean, alFin: (aviso?: string) => void) {
  const hijo = requerir("child_process").spawn(proveedor, argumentos(proveedor, mensaje, sesion, acceso), {
    cwd: base,
    env: { ...proceso.env, PATH: path },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let resto = "", errores = "", respondio = false;
  hijo.stdout.setEncoding("utf8");
  hijo.stdout.on("data", (trozo: string) => {
    const lineas = (resto + trozo).split("\n");
    resto = lineas.pop()!;
    for (const linea of lineas) for (const ev of leer(proveedor, linea)) respondio = alEvento(ev) || respondio;
  });
  hijo.stderr.setEncoding("utf8");
  hijo.stderr.on("data", (trozo: string) => (errores = (errores + trozo).slice(-2000)));
  hijo.on("error", (e: any) => alFin(e.code === "ENOENT"
    ? `No encontré el comando «${proveedor}». Instala ${NOMBRES[proveedor]} e inicia sesión con tu suscripción desde la terminal.`
    : String(e.message)));
  hijo.on("close", (codigo: number | null, senal: string | null) =>
    alFin(senal ? undefined : codigo && !respondio ? errores.trim().split("\n").slice(-6).join("\n") || `${NOMBRES[proveedor]} salió con código ${codigo}.` : undefined));
  return hijo;
}

type Bloque = { el: HTMLElement; md: string; vuelta: number; pintar: () => void };
// Un tramo de pasos entre dos textos de la respuesta: se despliega mientras trabaja y se pliega al terminar.
type Grupo = { el: HTMLDetailsElement; resumen: HTMLElement; archivos: Set<string>; ultimo?: { etiqueta: string; el: HTMLElement; adjuntos: HTMLElement } };

const ICONOS_PASO: Record<Paso["tipo"], string> = { leer: "file-text", listar: "folder-search", buscar: "search", escribir: "pencil-line", otro: "sparkle" };

export function etiqueta(p: Paso) {
  const todos = (f: (a: string) => boolean) => p.archivos.length > 0 && p.archivos.every(f);
  if (p.tipo === "leer") {
    return todos(a => a.includes("/reuniones/")) ? "Leyendo reuniones y transcripciones" : todos(a => a.includes("/pitches/")) ? "Leyendo pitches" : "Leyendo notas";
  }
  if (p.tipo === "listar") return "Listando archivos";
  if (p.tipo === "buscar") return `Buscando «${p.detalle.length > 40 ? p.detalle.slice(0, 40) + "…" : p.detalle}»`;
  if (p.tipo === "escribir") return todos(a => a.includes("/pitches/")) ? "Escribiendo el borrador" : "Editando notas";
  return p.detalle === "comando" ? "Revisando archivos" : p.detalle ? "Preparando" : "Pensando";
}

// Un archivo o carpeta de la bóveda como adjunto: ícono y nombre; un clic lo abre si es nota.
export function adjunto(app: App, padre: HTMLElement, ruta: string) {
  const archivo = app.vault.getFileByPath(ruta) ?? app.metadataCache.getFirstLinkpathDest(ruta, "");
  const carpeta = !archivo && app.vault.getFolderByPath(ruta.replace(/\/$/, ""));
  const el = padre.createDiv("bq-adjunto");
  setIcon(el.createSpan("bq-adjunto-icono"), carpeta ? "folder" : "file-text");
  el.createSpan({ text: (archivo?.basename ?? ruta.replace(/\/$/, "").split("/").pop()!).replace(/\.md$/, "") });
  el.setAttr("aria-label", archivo?.path ?? ruta);
  if (archivo) el.dataset.nota = archivo.path;
  return el;
}

export class Chat extends ItemView {
  private sesion?: string;
  private hijo?: any; // ChildProcess
  private bloque?: Bloque;
  private lista!: HTMLElement;
  private campo!: HTMLTextAreaElement;
  private boton!: HTMLButtonElement;
  private quien!: HTMLElement;
  private pegado = true; // la lista está abajo del todo
  private citas: Cita[] = []; // fragmentos seleccionados que van con el próximo mensaje
  private cajaCitas!: HTMLElement;
  private abrio = false; // ya se abrió la nota que creó esta respuesta
  nota?: TFile; // la nota que creó esta conversación
  alTerminar?: () => void; // quien hizo el encargo espera el fin de la respuesta
  pagina = false; // en la pestaña principal, como página, en vez del panel derecho
  private escrito = ""; // el texto completo de esta respuesta
  private grupo?: Grupo; // en la página: el tramo de pasos en curso
  private grupos: Grupo[] = []; // los tramos de esta respuesta, que se pliegan al terminar

  constructor(leaf: WorkspaceLeaf, private plugin: Becuadro) {
    super(leaf);
  }
  getViewType() { return CHAT; }
  getDisplayText() { return "Chat"; }
  getIcon() { return "message-square"; }

  get base() {
    return (this.app.vault.adapter as FileSystemAdapter).getBasePath();
  }

  async onOpen() {
    const el = this.contentEl;
    el.empty();
    el.addClass("bq-chat");
    el.toggleClass("bq-pagina", this.pagina);

    const cabeza = this.pagina ? createDiv() : el.createDiv("bq-chat-cabeza");
    this.quien = cabeza.createEl("button", { cls: "bq-chat-quien" });
    this.quien.addEventListener("click", evt => {
      const menu = new Menu().setUseNativeMenu(false);
      for (const p of Object.keys(NOMBRES) as Proveedor[]) {
        menu.addItem(item => item.setTitle(NOMBRES[p]).setChecked(p === this.plugin.chat).onClick(() => {
          if (p === this.plugin.chat) return;
          this.plugin.chat = p;
          this.plugin.guardar();
          this.nueva();
        }));
      }
      menu.showAtMouseEvent(evt);
    });
    const nueva = cabeza.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Nueva conversación" } });
    setIcon(nueva, "square-pen");
    nueva.addEventListener("click", () => this.nueva());

    // La primera nota que crea una respuesta se abre al lado, para leerla y comentarla mientras se arma.
    this.registerEvent(this.app.vault.on("create", archivo => {
      if (!this.hijo || this.abrio || !(archivo instanceof TFile) || archivo.extension !== "md") return;
      this.abrio = true;
      this.nota = archivo;
      // La página ocupa la pestaña principal: la nota se abre en una división a su derecha.
      const hoja = this.pagina ? this.app.workspace.createLeafBySplit(this.leaf, "vertical") : this.app.workspace.getMostRecentLeaf() ?? this.app.workspace.getLeaf(true);
      hoja.openFile(archivo, { active: false });
      if (this.pagina) {
        this.bloque = undefined;
        const ficha = this.lista.createDiv({ cls: "bq-pagina-nota", attr: { "data-nota": archivo.path } });
        setIcon(ficha.createSpan(), "file-text");
        ficha.createSpan({ text: archivo.basename });
        ficha.createSpan({ cls: "bq-lista-borrador", text: "Borrador" });
      }
    }));

    this.lista = el.createDiv("bq-chat-lista");
    this.registerDomEvent(this.lista, "scroll", () => {
      const l = this.lista;
      this.pegado = l.scrollHeight - l.scrollTop - l.clientHeight < 40;
    });
    // Los enlaces [[...]] de las respuestas y las notas que tocan las herramientas se abren como cualquier enlace.
    this.registerDomEvent(this.lista, "click", evt => {
      const enlace = (evt.target as HTMLElement).closest<HTMLElement>(".internal-link, [data-nota]");
      if (!enlace) return;
      evt.preventDefault();
      this.app.workspace.openLinkText(enlace.dataset.href ?? enlace.dataset.nota ?? "", "", Keymap.isModEvent(evt));
    });

    const pie = el.createDiv("bq-chat-pie");
    this.cajaCitas = pie.createDiv("bq-chat-citas");
    const entrada = pie.createDiv("bq-chat-entrada");
    this.campo = entrada.createEl("textarea", { attr: { rows: "1", placeholder: this.pagina ? "Responde o pide un cambio" : "" } });
    this.campo.addEventListener("keydown", evt => {
      if (evt.key !== "Enter" || evt.shiftKey || evt.isComposing) return;
      evt.preventDefault();
      this.enviar();
    });
    this.boton = entrada.createEl("button", { cls: "bq-chat-boton" });
    this.boton.addEventListener("click", () => (this.hijo ? this.hijo.kill() : this.enviar()));
    this.nueva();
  }

  async onClose() {
    this.hijo?.kill();
  }

  nueva() {
    this.hijo?.kill();
    this.sesion = undefined;
    this.bloque = undefined;
    this.nota = undefined;
    this.lista.empty();
    if (this.pagina) this.lista.createEl("h1", { text: this.getDisplayText() });
    else this.lista.createDiv({ cls: "bq-chat-vacio", text: `Lee y edita las notas de la bóveda con tu sesión de ${NOMBRES[this.plugin.chat]}.` });
    this.quien.setText(NOMBRES[this.plugin.chat]);
    setIcon(this.quien.createSpan(), "chevron-down");
    this.estado(false);
    this.campo.focus();
  }

  estado(ocupado: boolean) {
    this.boton.empty();
    setIcon(this.boton, ocupado ? "square" : "arrow-up");
    this.boton.setAttr("aria-label", ocupado ? "Detener" : "Enviar");
    this.contentEl.toggleClass("is-ocupado", ocupado);
    if (!ocupado) this.plegar();
  }

  // Empieza una conversación nueva con un encargo armado: se muestra corto y se envía completo.
  encargar(visible: string, mensaje: string) {
    this.nueva();
    return this.enviar({ visible, mensaje }, this.pagina); // en la página, el título ya dice qué se pidió
  }

  // Respuestas del formulario de preguntas, o un encargo que se muestra corto y se envía completo. Devuelve false si el chat aún está respondiendo.
  responder(texto: string, mensaje = texto) {
    if (this.hijo) return false;
    this.enviar({ visible: texto, mensaje });
    return true;
  }

  async enviar(encargo?: { visible: string; mensaje: string }, sinBurbuja = false) {
    const texto = encargo?.visible ?? this.campo.value.trim();
    if (!texto || this.hijo) return;
    const citas = encargo ? [] : this.citas;
    if (!encargo) {
      this.citas = [];
      this.pintarCitas();
      this.campo.value = "";
    }
    this.lista.querySelector(".bq-chat-vacio")?.remove();
    if (!sinBurbuja) {
      const yo = this.lista.createDiv("bq-chat-yo");
      for (const cita of citas) this.dibujarCita(yo, cita);
      yo.createDiv({ text: texto });
    }
    this.bajar(true);

    // La nota abierta va como contexto, para que «esta nota» se entienda. En la página, la nota es la que se está armando.
    const vista = this.app.workspace.getMostRecentLeaf()?.view;
    const nota = this.pagina ? this.nota : vista instanceof FileView ? vista.file : null;
    const comentario = encargo?.mensaje ?? conCitas(texto, citas);
    const mensaje = nota ? `${comentario}\n\n(Nota abierta en Obsidian: ${nota.path})` : comentario;

    const proveedor = this.plugin.chat;
    const sesion = this.sesion;
    this.estado(true);
    const hijo = lanzar(await pathDelShell(), this.base, proveedor, mensaje, sesion, this.plugin.acceso, ev => this.aplicar(ev), aviso => {
      if (this.hijo !== hijo) return;
      this.hijo = undefined;
      if (aviso) this.aviso(aviso);
      for (const c of contrastes(this.escrito)) guardarContraste(this.app, c, this.nota);
      for (const r of resoluciones(this.escrito)) guardarResolucion(this.app, r);
      const listo = this.alTerminar;
      this.alTerminar = undefined;
      listo?.();
      this.estado(false);
    });
    this.hijo = hijo;
    this.bloque = undefined;
    this.abrio = false;
    this.escrito = "";
    if (this.pagina) this.paso(""); // la animación parte de inmediato, con «Pensando»
  }

  citar(cita: Cita) {
    this.citas.push(cita);
    this.pintarCitas();
    this.campo.focus();
  }

  pintarCitas() {
    this.cajaCitas.empty();
    this.citas.forEach((cita, i) => {
      const quitar = this.dibujarCita(this.cajaCitas, cita).createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Quitar" } });
      setIcon(quitar, "x");
      quitar.addEventListener("click", () => {
        this.citas.splice(i, 1);
        this.pintarCitas();
      });
    });
  }

  // La nota y las líneas, y debajo el texto citado; un clic en la nota la abre.
  dibujarCita(padre: HTMLElement, cita: Cita) {
    const el = padre.createDiv("bq-chat-cita");
    const cabeza = el.createDiv("bq-chat-cita-cabeza");
    cabeza.createSpan({ cls: "bq-chat-cita-nota", text: `${cita.ruta.split("/").pop()!.replace(/\.md$/, "")} · ${lineas(cita)}` }).dataset.nota = cita.ruta;
    el.createDiv({ cls: "bq-chat-cita-texto", text: cita.texto });
    return cabeza;
  }

  // Devuelve true si el evento muestra algo de la respuesta.
  aplicar(ev: Evento): boolean {
    if (ev.tipo === "sesion") {
      this.sesion = ev.id;
      return false;
    }
    if (ev.tipo === "error") {
      this.aviso(ev.texto);
      return true;
    }
    if (ev.tipo === "herramienta") {
      this.bloque = undefined;
      const texto = ev.texto.split(`${this.base}/`).join("");
      if (this.pagina) {
        this.paso(texto);
        return true;
      }
      const fila = this.lista.createDiv({ cls: "bq-chat-herramienta", text: texto });
      const ruta = texto.match(/^\w+ (\S+\.\w+)$/)?.[1];
      if (ruta && this.app.vault.getFileByPath(ruta)) fila.dataset.nota = ruta;
      this.bajar();
      return true;
    }
    this.escrito += (ev.nuevo ? "\n\n" : "") + ev.texto;
    if (ev.nuevo || !this.bloque) {
      this.cortar();
      this.bloque = this.nuevoBloque();
    }
    this.bloque.md += ev.texto;
    this.bloque.pintar();
    return true;
  }

  // Suma un paso a la animación. Lecturas seguidas del mismo tipo se juntan en una fila y sus archivos entran uno a uno.
  paso(texto: string) {
    const p = paso(texto);
    let g = this.grupo;
    if (!g) {
      const el = this.lista.createEl("details", { cls: "bq-pasos is-activo", attr: { open: "" } });
      g = this.grupo = { el, resumen: el.createEl("summary"), archivos: new Set() };
      this.grupos.push(g);
    }
    const nombre = etiqueta(p);
    if (g.ultimo?.etiqueta !== nombre || p.tipo === "buscar") {
      g.ultimo?.el.removeClass("is-activo");
      if (g.ultimo?.etiqueta === "Pensando") g.ultimo.el.remove(); // solo estaba mientras llegaba el primer paso
      const fila = g.el.createDiv("bq-paso is-activo");
      setIcon(fila.createSpan("bq-paso-icono"), ICONOS_PASO[p.tipo]);
      const cuerpo = fila.createDiv("bq-paso-cuerpo");
      cuerpo.createSpan({ cls: "bq-paso-texto", text: nombre });
      g.ultimo = { etiqueta: nombre, el: fila, adjuntos: cuerpo.createDiv("bq-adjuntos") };
    }
    for (const ruta of p.archivos) {
      // Lo que queda fuera de la bóveda (archivos temporales de la CLI) no se muestra.
      if (!ruta || ruta.startsWith("/") || ruta.startsWith("~") || Array.from(g.ultimo!.adjuntos.children).some(c => c.getAttr("aria-label") === ruta || (c as HTMLElement).dataset.nota === ruta)) continue;
      adjunto(this.app, g.ultimo!.adjuntos, ruta);
      if (p.tipo === "leer") g.archivos.add(ruta);
    }
    g.resumen.setText(g.archivos.size ? `Revisando · ${g.archivos.size} ${g.archivos.size === 1 ? "archivo" : "archivos"}` : "Revisando");
    this.bajar();
  }

  // Un texto de la respuesta corta el tramo: los pasos siguientes van en uno nuevo, debajo del texto.
  cortar() {
    this.grupo?.ultimo?.el.removeClass("is-activo");
    if (this.grupo?.ultimo?.etiqueta === "Pensando" && this.grupo.el.querySelectorAll(".bq-paso").length === 1) {
      this.grupo.el.remove();
      this.grupos.remove(this.grupo);
    }
    this.grupo = undefined;
  }

  // Al terminar, cada tramo se pliega en su resumen: «Revisó 12 archivos».
  plegar() {
    this.cortar();
    for (const g of this.grupos) {
      g.el.removeClass("is-activo");
      g.el.open = false;
      const n = g.archivos.size, pasos = g.el.querySelectorAll(".bq-paso").length;
      g.resumen.setText(n ? `Revisó ${n} ${n === 1 ? "archivo" : "archivos"}` : `${pasos} ${pasos === 1 ? "paso" : "pasos"}`);
    }
    this.grupos = [];
  }

  nuevoBloque(): Bloque {
    const el = this.lista.createDiv("bq-chat-respuesta markdown-rendered");
    const b: Bloque = { el, md: "", vuelta: 0, pintar: () => {} };
    // Se pinta a lo más cada 60 ms; cada pintada reemplaza a la anterior.
    b.pintar = debounce(async () => {
      const vuelta = ++b.vuelta;
      const borrador = createDiv();
      await MarkdownRenderer.render(this.app, b.md, borrador, "", this);
      if (vuelta !== b.vuelta) return;
      el.replaceChildren(...Array.from(borrador.childNodes));
      this.bajar();
    }, 60);
    return b;
  }

  aviso(texto: string) {
    this.bloque = undefined;
    this.lista.createDiv({ cls: "bq-chat-error", text: texto });
    this.bajar(true);
  }

  // Sigue la respuesta solo si la persona no subió a leer algo anterior.
  bajar(siempre = false) {
    if (siempre || this.pegado) this.lista.scrollTop = this.lista.scrollHeight;
  }
}

// El bloque ```preguntas se dibuja como formulario: cada pregunta con sus sugerencias y un campo libre.
// «Responder» manda las respondidas juntas; las que quedan en blanco el chat las vuelve a preguntar.
export function formularioPreguntas(fuente: string, el: HTMLElement, responder: (texto: string) => boolean) {
  const lista = leerPreguntas(fuente);
  const form = el.createEl("form", { cls: "bq-preguntas" });
  const lecturas = lista.map(({ pregunta, opciones }) => {
    const caja = form.createDiv("bq-pregunta");
    caja.createDiv({ cls: "bq-pregunta-texto", text: pregunta });
    const fila = caja.createDiv("bq-opciones");
    for (const opcion of opciones) {
      const boton = fila.createEl("button", { cls: "bq-opcion", text: opcion, attr: { type: "button" } });
      boton.addEventListener("click", () => {
        const elegida = boton.hasClass("is-elegida");
        fila.querySelectorAll(".is-elegida").forEach(b => b.removeClass("is-elegida"));
        boton.toggleClass("is-elegida", !elegida);
      });
    }
    const libre = caja.createEl("input", { type: "text", attr: { placeholder: opciones.length ? "Otra respuesta o un detalle" : "Respuesta" } });
    return () => [fila.querySelector(".is-elegida")?.textContent, libre.value.trim()].filter(Boolean).join(". ");
  });
  const enviar = form.createEl("button", { cls: "bq-preguntas-enviar", text: "Responder", attr: { type: "submit" } });
  form.addEventListener("submit", evt => {
    evt.preventDefault();
    const pares = lista.map((p, i): [string, string] => [p.pregunta, lecturas[i]()]).filter(([, r]) => r);
    if (!pares.length) return new Notice("Responde al menos una pregunta.");
    if (!responder(respuestas(pares))) return new Notice("Espera a que termine la respuesta.");
    form.addClass("is-respondido");
    form.querySelectorAll("button, input").forEach(c => c.setAttribute("disabled", ""));
    enviar.setText("Respondido");
  });
}

// El bloque ```opciones se dibuja como fichas: el pitch propuesto, por qué y sus fuentes como adjuntos.
// «Elegir» le pide al chat que escriba ese borrador.
export function formularioOpciones(app: App, fuente: string, el: HTMLElement, responder: (texto: string) => boolean) {
  const opciones = leerOpciones(fuente);
  if (!opciones) {
    el.createDiv({ cls: "bq-opciones-cargando", text: "Armando las opciones…" });
    return;
  }
  const caja = el.createDiv("bq-propuestas");
  opciones.forEach((opcion, i) => {
    const ficha = caja.createDiv("bq-propuesta");
    ficha.createDiv({ cls: "bq-propuesta-titulo", text: opcion.titulo });
    if (opcion.problema) ficha.createDiv({ cls: "bq-propuesta-problema", text: opcion.problema });
    if (opcion.evidencia) ficha.createDiv({ cls: "bq-propuesta-evidencia", text: opcion.evidencia });
    const adjuntos = ficha.createDiv("bq-adjuntos");
    for (const ruta of opcion.fuentes) adjunto(app, adjuntos, ruta);
    const elegir = ficha.createEl("button", { cls: "bq-propuesta-elegir", text: "Armar este pitch" });
    elegir.addEventListener("click", () => {
      if (!responder(`Elijo la opción ${i + 1}: «${opcion.titulo}». Escribe el borrador y hazme las preguntas.`)) return new Notice("Espera a que termine la respuesta.");
      caja.addClass("is-elegido");
      ficha.addClass("is-elegida");
      caja.querySelectorAll("button").forEach(b => b.setAttribute("disabled", ""));
      elegir.setText("Elegido");
    });
  });
}

export class PaginaPitch extends Chat {
  pagina = true;
  getViewType() { return PITCH; }
  getDisplayText() { return "Crear pitch"; }
  getIcon() { return "target"; }
}
