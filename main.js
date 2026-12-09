const { Plugin, Menu } = require("obsidian");

// El plugin copia cada valor a data-bl y cada aviso a data-bl-nuevo. El dibujo vive en styles.css.
const marcables = ["estado", "prioridad", "tamaño"].flatMap(clave => [
  `.bases-tbody .bases-td[data-property="note.${clave}"]`,
  `.metadata-property[data-property-key="${clave}"]`
]).concat(".bases-group-value", ".becuadro-vista td:not(:first-child)").join(",");
const avisables = ".nav-file-title, .nav-folder-title, .bases-tbody .internal-link, .becuadro-vista .internal-link";
const catalogo = "operacion/opciones.md";

module.exports = class Linear extends Plugin {
  onload() {
    const { workspace, vault } = this.app;
    const raiz = workspace.containerEl;

    // Panel lateral: la nota se abre a la derecha y la vista queda donde estaba.
    let panel;
    const abrir = file => {
      if (!panel || workspace.getLeafById(panel.id) !== panel) panel = workspace.getLeaf("split", "vertical");
      panel.openFile(file);
    };
    // Con Cmd, Ctrl, Shift o Alt se conserva el comportamiento de Obsidian.
    this.registerDomEvent(document, "click", evt => {
      if (evt.button || evt.metaKey || evt.ctrlKey || evt.shiftKey || evt.altKey) return;
      const enlace = evt.target.closest?.(".bases-view .internal-link, .becuadro-vista .internal-link");
      const file = enlace && vault.getFileByPath(enlace.dataset.href || "");
      if (!file) return;
      evt.preventDefault();
      evt.stopPropagation();
      abrir(file);
    }, true);

    let cuadro = 0;
    let aviso = () => null;
    const marcar = () => {
      cuadro = 0;
      for (const el of raiz.querySelectorAll(marcables)) {
        let valor = (el.querySelector(".metadata-input-longtext") || el).textContent.trim().toLowerCase();
        if (valor.length > 20) valor = ""; // Texto libre, como el problema de un pitch.
        if (el.dataset.bl !== valor) el.dataset.bl = valor;
      }
      for (const el of raiz.querySelectorAll(avisables)) {
        const valor = aviso(el.dataset.path ?? el.dataset.href, el.classList.contains("nav-folder-title"));
        if (valor == null) delete el.dataset.blNuevo;
        else if (el.dataset.blNuevo !== valor) el.dataset.blNuevo = valor;
      }
    };
    const programar = () => { cuadro ||= requestAnimationFrame(marcar); };
    aviso = instalarVistos(this, abrir, programar);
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
  return (ruta, carpeta) => {
    if (!carpeta) return nuevos.has(ruta) ? String(nuevos.get(ruta)) : null;
    let hay = false;
    let menciones = 0;
    for (const [r, m] of nuevos) if (r.startsWith(ruta + "/")) { hay = true; menciones += m; }
    return hay ? String(menciones) : null;
  };
}
