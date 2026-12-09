const { Plugin, Menu, ItemView, Notice, debounce, setIcon } = require("obsidian");
const { ViewPlugin, Decoration, MatchDecorator } = require("@codemirror/view");

// El plugin copia cada valor a data-bl y cada aviso a data-bl-nuevo. El dibujo vive en styles.css.
const marcables = ["estado", "prioridad", "tamaño"].flatMap(clave => [
  `.bases-tbody .bases-td[data-property="note.${clave}"]`,
  `.metadata-property[data-property-key="${clave}"]`
]).concat(".bases-group-value", ".becuadro-vista td:not(:first-child)").join(",");
const avisables = ".nav-file-title, .nav-folder-title, .bases-tbody .internal-link, .becuadro-vista .internal-link, .bl-avance .internal-link";
const VISTA = "becuadro-avance";
// Acciones de la bóveda en la pestaña vacía: [texto, ícono, destino, carpeta donde se copia la plantilla].
const acciones = [
  ["Nueva tarea", "square-plus", "operacion/plantillas/Tarea.md", "operacion/tareas"],
  ["Nuevo pitch", "lightbulb", "operacion/plantillas/Pitch.md", "operacion/pitches"],
  ["Este sprint", "list-checks", "operacion/vistas/Tareas/Este sprint.base"],
  ["Backlog sin pitch", "layers", "operacion/vistas/Tareas/Backlog sin pitch.base"],
  ["Pitches", "table", "operacion/vistas/Pitches/Todos los pitches.base"],
  ["Weekly con el cliente", "users", "operacion/vistas/Weekly con el cliente.md"],
  ["Avance", "bar-chart-2", VISTA]
];
const catalogo = "operacion/opciones.md";

module.exports = class Linear extends Plugin {
  onload() {
    const { workspace, vault } = this.app;
    const raiz = workspace.containerEl;

    // Panel lateral: la nota se abre a la derecha y la vista queda donde estaba.
    let ver = () => {};
    // Se recuerda cuál es el panel para reutilizarlo después de reiniciar Obsidian.
    const abrir = file => {
      let panel = workspace.getLeafById(this.app.loadLocalStorage("becuadro-panel"));
      if (!panel) this.app.saveLocalStorage("becuadro-panel", (panel = workspace.getLeaf("split", "vertical")).id);
      panel.openFile(file);
      ver(file); // Si la nota ya estaba abierta en el panel, Obsidian no avisa que se abrió.
      // La animación vive en styles.css; aquí solo se pone y se quita la clase.
      panel.containerEl.addClass("bl-entra");
      window.setTimeout(() => panel.containerEl.removeClass("bl-entra"), 300);
    };
    // Con Cmd, Ctrl, Shift o Alt se conserva el comportamiento de Obsidian.
    this.registerDomEvent(document, "click", evt => {
      if (evt.button || evt.metaKey || evt.ctrlKey || evt.shiftKey || evt.altKey) return;
      const enlace = evt.target.closest?.(".bases-view .internal-link, .becuadro-vista .internal-link, .bl-avance .internal-link");
      const file = enlace && vault.getFileByPath(enlace.dataset.href || "");
      if (!file) return;
      evt.preventDefault();
      evt.stopPropagation();
      abrir(file);
    }, true);

    // Avance: zona de gráficos, en una pestaña propia.
    this.registerView(VISTA, leaf => new Avance(leaf));
    const verAvance = async () => {
      const leaf = workspace.getLeavesOfType(VISTA)[0] || workspace.getLeaf("tab");
      await leaf.setViewState({ type: VISTA, active: true });
      workspace.revealLeaf(leaf);
    };
    this.addRibbonIcon("bar-chart-2", "Avance", verAvance);
    this.addCommand({ id: "avance", name: "Abrir avance", callback: verAvance });

    // Reuniones: en las transcripciones (- `18:05:43` **Nombre** — texto) cada hablante lleva
    // su color, como en un chat. El color de cada nombre se recuerda en este equipo.
    const voces = this.app.loadLocalStorage("becuadro-voces") || {};
    const voz = nombre => {
      if (!(nombre in voces)) {
        voces[nombre] = Object.keys(voces).length % 7;
        this.app.saveLocalStorage("becuadro-voces", voces);
      }
      return String(voces[nombre]);
    };
    // Vista de lectura.
    this.registerMarkdownPostProcessor(el => {
      for (const nombre of el.querySelectorAll("li code + strong")) {
        const resto = nombre.nextSibling;
        if (resto?.nodeType !== 3 || !resto.textContent.startsWith(" — ") ||
          !/^\d\d:\d\d/.test(nombre.previousElementSibling.textContent)) continue;
        resto.textContent = resto.textContent.slice(3);
        nombre.addClass("bl-voz");
        nombre.dataset.blVoz = voz(nombre.textContent);
      }
    });
    // Vista de edición: solo agrega clases para el CSS; el texto de la nota no cambia.
    const decorador = new MatchDecorator({
      regexp: /`\d\d:\d\d(?::\d\d)?` \*\*([^*\n]+)\*\* — /g,
      decorate: (add, from, to, match) => {
        const inicio = from + match[0].indexOf("**") + 2;
        const fin = inicio + match[1].length;
        add(inicio, fin, Decoration.mark({ class: "bl-voz", attributes: { "data-bl-voz": voz(match[1]) } }));
        add(fin + 2, to, Decoration.mark({ class: "bl-voz-raya" }));
      }
    });
    this.registerEditorExtension(ViewPlugin.fromClass(class {
      constructor(view) { this.decorations = decorador.createDeco(view); }
      update(cambio) { this.decorations = decorador.updateDeco(cambio, this.decorations); }
    }, { decorations: plugin => plugin.decorations }));

    // Pestaña vacía: las acciones de la bóveda van antes que las de Obsidian y se abren en esa pestaña.
    const ejecutar = async ([texto, , destino, carpeta], lista) => {
      const leaf = workspace.getLeavesOfType("empty").find(l => l.view.containerEl.contains(lista)) || workspace.getLeaf();
      if (destino === VISTA) return leaf.setViewState({ type: VISTA, active: true });
      const file = vault.getFileByPath(destino);
      if (!file) return new Notice("No existe " + destino);
      if (!carpeta) return leaf.openFile(file);
      // Como dice el README: copiar la plantilla a su carpeta y cambiarle el nombre.
      let n = 1;
      let ruta = `${carpeta}/${texto}.md`;
      while (vault.getAbstractFileByPath(ruta)) ruta = `${carpeta}/${texto} ${++n}.md`;
      return leaf.openFile(await vault.create(ruta, await vault.read(file)), { eState: { rename: "all" } });
    };
    const pintarAcciones = lista => {
      const grupo = createFragment();
      for (const accion of acciones) {
        const boton = grupo.createDiv({ cls: "text-icon-button tappable mod-pill empty-state-action bl-accion", attr: { role: "button", tabindex: "0" } });
        setIcon(boton.createSpan({ cls: "text-button-icon" }), accion[1]);
        boton.createSpan({ cls: "text-button-label", text: accion[0] });
        boton.onclick = () => ejecutar(accion, lista);
        boton.onkeydown = evt => { if (evt.key === "Enter" || evt.key === " ") { evt.preventDefault(); boton.click(); } };
      }
      grupo.createDiv({ cls: "bl-accion bl-separador" });
      lista.prepend(grupo);
    };

    let cuadro = 0;
    let aviso = () => null;
    // Pulso: marca por 400 ms un elemento cuyo valor acaba de cambiar, para que el CSS anime su ícono.
    // Solo si el elemento ya estaba y sigue mostrando la misma nota: al hacer scroll o redibujar no hay pulso.
    const origen = new WeakMap();
    const pulso = el => {
      el.dataset.blCambio = "";
      window.setTimeout(() => delete el.dataset.blCambio, 400);
    };
    const marcar = () => {
      cuadro = 0;
      for (const el of raiz.querySelectorAll(marcables)) {
        let valor = (el.querySelector(".metadata-input-longtext") || el).textContent.trim().toLowerCase();
        if (valor.length > 20) valor = ""; // Texto libre, como el problema de un pitch.
        if (el.dataset.bl === valor) continue;
        const nota = el.closest(".bases-tr")?.querySelector("[data-href]")?.dataset.href ??
          el.closest(".workspace-leaf-content")?.querySelector(".view-header-title")?.textContent;
        if (el.dataset.bl && valor && origen.get(el) === nota) pulso(el);
        origen.set(el, nota);
        el.dataset.bl = valor;
      }
      for (const lista of raiz.querySelectorAll(".empty-state-action-list:not(:has(.bl-accion))")) pintarAcciones(lista);
      for (const el of raiz.querySelectorAll(avisables)) {
        const valor = aviso(el.dataset.path ?? el.dataset.href, el.classList.contains("nav-folder-title"));
        if (valor == null) delete el.dataset.blNuevo;
        else if (el.dataset.blNuevo !== valor) {
          if (el.dataset.blNuevo == null && origen.has(el)) pulso(el);
          el.dataset.blNuevo = valor;
        }
        origen.set(el, true);
      }
    };
    const programar = () => { cuadro ||= requestAnimationFrame(marcar); };
    ({ aviso, ver } = instalarVistos(this, abrir, programar));
    // No observa atributos: escribir data-bl no vuelve a disparar el observador.
    const observador = new MutationObserver(programar);
    // ponytail: solo la ventana principal. Para ventanas emergentes, repetir en workspace.on("window-open").
    document.body.classList.add("becuadro-linear");
    observador.observe(raiz, { childList: true, subtree: true, characterData: true });
    marcar();
    this.register(() => {
      observador.disconnect();
      cancelAnimationFrame(cuadro);
      document.body.classList.remove("becuadro-linear");
      for (const el of raiz.querySelectorAll("[data-bl]")) delete el.dataset.bl;
      for (const el of raiz.querySelectorAll("[data-bl-nuevo]")) delete el.dataset.blNuevo;
      for (const el of raiz.querySelectorAll(".bl-accion")) el.remove();
    });
  }
};

// Visto / sin ver. Una nota queda sin ver cuando cambia sin que la persona haya tocado Obsidian
// (un git pull, un agente) y vuelve a vista al abrirla. El estado es de cada persona y equipo:
// vive en el almacenamiento local de la bóveda, fuera de git.
// ponytail: decide por fecha de modificación y por el último gesto en la app, no por autoría.
// Si hace falta precisión, comparar con `git log` (solo escritorio).
function instalarVistos(plugin, abrir, repintar) {
  const { app } = plugin;
  const { vault, workspace } = app;
  let estado = app.loadLocalStorage("becuadro-vistos");
  // La primera vez todo parte como visto.
  if (!estado) app.saveLocalStorage("becuadro-vistos", estado = { base: Date.now(), visto: {} });
  let yo = app.loadLocalStorage("becuadro-yo") || "";
  let nuevos = new Map(); // ruta → 1 si la nota me nombra, 0 si no
  let gesto = 0;
  let reloj;
  const guardar = () => app.saveLocalStorage("becuadro-vistos", estado);
  const sinVer = f => f.stat.mtime > (estado.visto[f.path] ?? estado.base);

  const boton = plugin.addRibbonIcon("inbox", "Todo visto", evt => {
    const menu = new Menu();
    const lista = [...nuevos].sort((a, b) => b[1] - a[1]);
    for (const [ruta, mencion] of lista.slice(0, 15)) {
      const f = vault.getFileByPath(ruta);
      if (f) menu.addItem(i => i.setTitle(f.basename).setIcon(mencion ? "at-sign" : "dot").onClick(() => abrir(f)));
    }
    if (lista.length > 15) menu.addItem(i => i.setTitle(`y ${lista.length - 15} más`).setDisabled(true));
    menu.addItem(i => i.setTitle(lista.length ? "Marcar todo como visto" : "Todo visto").setIcon("check-check")
      .setDisabled(!lista.length).onClick(() => { estado = { base: Date.now(), visto: {} }; guardar(); recalcular(); }));
    menu.addSeparator();
    // Quién soy: decide qué notas cuentan como mención.
    const personas = app.metadataCache.getCache(catalogo)?.frontmatter?.personas;
    for (const p of Array.isArray(personas) ? personas : []) {
      menu.addItem(i => i.setTitle("Soy " + p).setChecked(p === yo)
        .onClick(() => { app.saveLocalStorage("becuadro-yo", yo = p); recalcular(); }));
    }
    menu.showAtMouseEvent(evt);
  });

  const recalcular = async () => {
    // ponytail: mención = la nota contiene mi primer nombre. Afinar con @nombre si sobran avisos.
    const nombre = yo.split(" ")[0].toLowerCase();
    const mapa = new Map();
    for (const f of vault.getMarkdownFiles()) {
      if (sinVer(f)) mapa.set(f.path, +(!!nombre && (await vault.cachedRead(f)).toLowerCase().includes(nombre)));
    }
    nuevos = mapa;
    const menciones = [...mapa.values()].reduce((a, b) => a + b, 0);
    if (mapa.size) boton.dataset.blNuevo = menciones; else delete boton.dataset.blNuevo;
    boton.setAttribute("aria-label", mapa.size ? `${mapa.size} sin ver · ${menciones} con mención` : "Todo visto");
    repintar();
  };
  const programar = () => { clearTimeout(reloj); reloj = setTimeout(recalcular, 200); };
  const ver = f => {
    if (!f?.stat || !sinVer(f)) return;
    estado.visto[f.path] = f.stat.mtime;
    guardar();
    programar();
  };
  // Un cambio justo después de un gesto en Obsidian es de la propia persona: queda visto.
  const cambio = f => Date.now() - gesto < 4000 ? ver(f) : programar();

  // Después de cargar: al abrir la bóveda, Obsidian emite "create" por cada archivo.
  workspace.onLayoutReady(() => {
    plugin.registerEvent(workspace.on("file-open", ver));
    plugin.registerEvent(vault.on("modify", cambio));
    plugin.registerEvent(vault.on("create", cambio));
    plugin.registerEvent(vault.on("delete", programar));
    plugin.registerEvent(vault.on("rename", (f, antes) => {
      if (antes in estado.visto) {
        estado.visto[f.path] = estado.visto[antes];
        delete estado.visto[antes];
        guardar();
      }
      programar();
    }));
    plugin.registerDomEvent(window, "focus", () => ver(workspace.getActiveFile()));
    for (const tipo of ["keydown", "pointerdown"]) {
      plugin.registerDomEvent(document, tipo, () => { gesto = Date.now(); }, true);
    }
    ver(workspace.getActiveFile());
    recalcular();
  });
  plugin.register(() => clearTimeout(reloj));

  // Sin aviso: null. Con aviso: la cantidad de notas que me nombran ("0" es solo el punto).
  const aviso = (ruta, carpeta) => {
    if (!carpeta) return nuevos.has(ruta) ? String(nuevos.get(ruta)) : null;
    let hay = false;
    let menciones = 0;
    for (const [r, m] of nuevos) if (r.startsWith(ruta + "/")) { hay = true; menciones += m; }
    return hay ? String(menciones) : null;
  };
  return { aviso, ver };
}

// ── Avance ────────────────────────────────────────────────────────────────────
// Gráficos del sprint, los pitches y el backlog. Cuenta tareas, no horas: hoy casi ninguna
// tarea tiene tamaño. Una tarea está lista en "listo" o "deployed"; el recuento del equipo
// usa "entregada", que es más estricto (no acredita lo que ya estaba listo al entrar al sprint).
const estadosTarea = ["listo", "deployed", "staged", "cooking", "no comenzado", "descartado"];
const horas = { s: 4, m: 8, l: 16 };
const lista = valor => Array.isArray(valor) ? valor : [];
const estaLista = estado => estado === "listo" || estado === "deployed";

class Avance extends ItemView {
  getViewType() { return VISTA; }
  getDisplayText() { return "Avance"; }
  getIcon() { return "bar-chart-2"; }

  async onOpen() {
    const redibujar = debounce(() => this.dibujar(), 300, true);
    for (const evento of ["changed", "resolved"]) this.registerEvent(this.app.metadataCache.on(evento, redibujar));
    for (const evento of ["delete", "rename"]) this.registerEvent(this.app.vault.on(evento, redibujar));
    this.estrenar();
  }

  // Las barras crecen solo al abrir la vista o cambiar de sprint, no cada vez que cambia una nota.
  estrenar() {
    this.contentEl.addClass("bl-estreno");
    window.setTimeout(() => this.contentEl.removeClass("bl-estreno"), 600);
    this.dibujar();
  }

  dibujar() {
    const { metadataCache: meta, vault } = this.app;
    const opciones = meta.getCache(catalogo)?.frontmatter || {};
    const ciclos = lista(opciones.ciclos);
    const tareas = [];
    const pitches = [];
    for (const file of vault.getMarkdownFiles()) {
      const fm = meta.getFileCache(file)?.frontmatter;
      if (fm?.tipo === "tarea" && file.path.startsWith("operacion/tareas/")) tareas.push({ file, fm });
      else if (fm?.tipo === "pitch" && file.path.startsWith("operacion/pitches/")) pitches.push({ file, fm });
    }
    const sprint = ciclos.includes(this.sprint) ? this.sprint : opciones.sprint_actual || ciclos[0];
    // El registro de una tarea en un sprint queda congelado cuando el sprint termina.
    const registros = s => tareas.map(t => lista(t.fm.historial_sprints).find(r => r?.sprint === s && !r.retirado)).filter(Boolean);
    const cuenta = (items, clave) => items.reduce((mapa, item) => mapa.set(clave(item), (mapa.get(clave(item)) || 0) + 1), new Map());

    const el = this.contentEl;
    el.empty();
    el.addClass("bl-avance");
    const cabecera = el.createDiv({ cls: "bl-cabecera" });
    cabecera.createEl("h1", { text: "Avance" });
    if (!sprint) {
      el.createEl("p", { text: "Agrega los sprints del proyecto en operacion/opciones.md." });
      return;
    }
    const select = cabecera.createEl("select", { cls: "dropdown", attr: { "aria-label": "Sprint" } });
    for (const ciclo of ciclos) select.createEl("option", { text: ciclo, value: ciclo });
    select.value = sprint;
    select.onchange = () => { this.sprint = select.value; this.estrenar(); };

    // Cifras del sprint.
    const actual = registros(sprint);
    const listas = actual.filter(r => estaLista(r.estado)).length;
    const abiertas = actual.filter(r => !estaLista(r.estado) && r.estado !== "descartado").length;
    const conTamaño = actual.filter(r => horas[String(r.tamaño).toLowerCase()]);
    const cifras = el.createDiv({ cls: "bl-cifras" });
    const cifra = (nombre, valor, nota) => {
      const caja = cifras.createDiv({ cls: "bl-cifra" });
      caja.createDiv({ cls: "bl-cifra-nombre", text: nombre });
      caja.createDiv({ cls: "bl-cifra-valor", text: String(valor) });
      caja.createDiv({ cls: "bl-cifra-nota", text: nota });
    };
    cifra("Comprometidas", actual.length, "tareas en " + sprint);
    cifra("Listas", listas, actual.length ? Math.round(listas / actual.length * 100) + " % del sprint" : "sin tareas");
    cifra("Por terminar", abiertas, "sin contar descartadas");
    cifra("Sin tamaño", actual.length - conTamaño.length,
      conTamaño.reduce((suma, r) => suma + horas[String(r.tamaño).toLowerCase()], 0) + " h con tamaño");

    const rejilla = el.createDiv({ cls: "bl-rejilla" });
    const tarjeta = (titulo, vacio) => {
      const caja = rejilla.createDiv({ cls: "bl-tarjeta" });
      caja.createEl("h2", { text: titulo });
      if (vacio) caja.createEl("p", { cls: "bl-vacio", text: vacio });
      return caja;
    };
    // Fila con nombre, barra y cifra. Las barras de una tarjeta comparten escala (max).
    const fila = (caja, nombre, hecho, total, max, clave) => {
      const f = caja.createDiv({ cls: "bl-fila", attr: { "aria-label": `${hecho} de ${total} listas` } });
      const n = f.createDiv({ cls: "bl-fila-nombre bl-icono" });
      if (clave) n.dataset.bl = clave;
      if (typeof nombre === "string") n.createSpan({ text: nombre });
      else n.createEl("a", { cls: "internal-link", text: nombre.basename, href: nombre.path, attr: { "data-href": nombre.path } });
      const pista = f.createDiv({ cls: "bl-pista" });
      pista.style.width = (max ? total / max * 100 : 0) + "%";
      pista.createDiv({ cls: "bl-hecho" }).style.width = (total ? hecho / total * 100 : 0) + "%";
      f.createDiv({ cls: "bl-fila-cifra", text: total ? `${hecho}/${total}` : "—" });
    };

    // Estado del sprint: una barra partida y su leyenda con las cantidades.
    const porEstado = cuenta(actual, r => r.estado || "no comenzado");
    const estado = tarjeta("Estado del sprint", actual.length ? "" : "Sin tareas comprometidas en este sprint.");
    if (actual.length) {
      const barra = estado.createDiv({ cls: "bl-segmentos" });
      const leyenda = estado.createDiv({ cls: "bl-leyenda" });
      for (const e of [...new Set([...estadosTarea, ...porEstado.keys()])]) {
        const n = porEstado.get(e);
        if (!n) continue;
        const segmento = barra.createDiv({ cls: "bl-segmento", attr: { "aria-label": `${e}: ${n} de ${actual.length}` } });
        segmento.dataset.bl = e;
        segmento.style.flexGrow = n;
        const item = leyenda.createDiv({ cls: "bl-icono" });
        item.dataset.bl = e;
        item.createSpan({ text: e });
        item.createSpan({ cls: "bl-fila-cifra", text: String(n) });
      }
    }

    // Carga por persona en el sprint.
    const personas = cuenta(actual, r => r.encargado || "Sin encargado");
    const carga = tarjeta("Carga por persona", personas.size ? "" : "Sin tareas comprometidas en este sprint.");
    for (const [persona, total] of [...personas].sort((a, b) => b[1] - a[1])) {
      fila(carga, persona, actual.filter(r => (r.encargado || "Sin encargado") === persona && estaLista(r.estado)).length,
        total, Math.max(...personas.values()));
    }

    // Pitches: tareas listas sobre tareas vinculadas, sin las descartadas.
    const porPitch = new Map();
    for (const t of tareas) {
      const nombre = String(t.fm.pitch || "").replace(/^\[\[|\]\]$/g, "").split("|")[0];
      const destino = nombre && meta.getFirstLinkpathDest(nombre, t.file.path)?.path;
      if (destino && t.fm.estado !== "descartado") porPitch.set(destino, [...(porPitch.get(destino) || []), t]);
    }
    const tarjetaPitches = tarjeta("Pitches", pitches.length ? "" : "Sin pitches todavía.");
    const maxPitch = Math.max(1, ...[...porPitch.values()].map(v => v.length));
    for (const p of pitches.sort((a, b) => a.file.basename.localeCompare(b.file.basename, "es"))) {
      const suyas = porPitch.get(p.file.path) || [];
      fila(tarjetaPitches, p.file, suyas.filter(t => estaLista(t.fm.estado)).length, suyas.length, maxPitch, p.fm.estado);
    }

    // Sprints: lo comprometido y lo que quedó listo en cada uno.
    const tarjetaSprints = tarjeta("Sprints");
    const porSprint = ciclos.map(c => [c, registros(c)]);
    const maxSprint = Math.max(1, ...porSprint.map(([, r]) => r.length));
    for (const [c, r] of porSprint) fila(tarjetaSprints, c, r.filter(x => estaLista(x.estado)).length, r.length, maxSprint);

    // Backlog: tareas abiertas fuera del sprint actual, por prioridad.
    const backlog = tareas.filter(t => t.fm.sprint_asignado !== opciones.sprint_actual &&
      !estaLista(t.fm.estado) && t.fm.estado !== "descartado");
    const prioridades = cuenta(backlog, t => t.fm.prioridad || "sin prioridad");
    const tarjetaBacklog = tarjeta("Backlog por prioridad", backlog.length ? "" : "Sin tareas abiertas fuera del sprint.");
    for (const prioridad of ["alta", "media", "baja", "sin prioridad"]) {
      const n = prioridades.get(prioridad);
      if (!n) continue;
      const f = tarjetaBacklog.createDiv({ cls: "bl-fila", attr: { "aria-label": `${n} de ${backlog.length} tareas` } });
      const nombre = f.createDiv({ cls: "bl-fila-nombre bl-icono", text: prioridad });
      nombre.dataset.bl = prioridad;
      f.createDiv({ cls: "bl-pista bl-llena" }).style.width = n / Math.max(...prioridades.values()) * 100 + "%";
      f.createDiv({ cls: "bl-fila-cifra", text: String(n) });
    }
  }
}
