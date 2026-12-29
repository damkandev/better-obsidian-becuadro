// Arranque del Obsidian oculto: es lo primero que carga el clon de la app que hace oculto.js.
// Anula todo lo que se vería en la pantalla de la persona y después carga el Obsidian de siempre.
// El mismo archivo corre dos veces: en el proceso principal y, antes de cada página, como preload.
const { app, session } = require("electron")

if (process.type === "browser") {
  const { BrowserWindow, dialog, ipcMain, Menu, nativeImage, shell } = require("electron")
  const { statSync, writeFileSync } = require("node:fs")
  const { join } = require("node:path")
  const anular = (objeto, metodos, valor) => {
    for (const m of metodos) objeto[m] = (...args) => (console.log("[oculto]", m, ...args.filter(a => typeof a === "string")), valor)
  }

  anular(BrowserWindow.prototype, ["show", "showInactive", "focus", "restore", "minimize", "maximize", "moveTop", "setFullScreen", "setSimpleFullScreen", "setAlwaysOnTop"])
  anular(Menu.prototype, ["popup"])
  anular(app, ["focus", "show", "setAsDefaultProtocolClient"], true)
  anular(shell, ["openExternal", "openPath", "trashItem"], Promise.resolve(""))
  anular(shell, ["showItemInFolder", "beep"])
  anular(dialog, ["showErrorBox"])
  anular(dialog, ["showMessageBox", "showOpenDialog", "showSaveDialog"], Promise.resolve({ canceled: true, response: 1, filePaths: [] }))
  anular(dialog, ["showMessageBoxSync"], 1)
  anular(dialog, ["showOpenDialogSync", "showSaveDialogSync"])
  app.on("web-contents-created", (_evt, wc) => {
    anular(wc, ["openDevTools", "toggleDevTools"])
    // Una ventana nueva (mover una pestaña a otra ventana) también nace escondida.
    const original = wc.setWindowOpenHandler.bind(wc)
    wc.setWindowOpenHandler = manejar => original(datos => {
      const r = manejar(datos)
      if (r.action === "allow") r.overrideBrowserWindowOptions = { ...r.overrideBrowserWindowOptions, show: false }
      return r
    })
  })
  app.whenReady().then(() => session.defaultSession.registerPreloadScript({ type: "frame", filePath: __filename }))

  // La foto sirve cuando la pantalla lleva un rato igual: así no hay que adivinar cuánto esperar.
  ipcMain.handle("oculto-foto", async (evt, ruta) => {
    let antes, iguales = 0
    for (let i = 0; i < 60; i++) {
      const imagen = await evt.sender.capturePage(), ahora = imagen.toBitmap()
      iguales = antes?.equals(ahora) ? iguales + 1 : 0
      if (iguales === 3) return writeFileSync(ruta, imagen.toPNG())
      antes = ahora
      await new Promise(r => setTimeout(r, 80))
    }
    throw new Error("la pantalla no se queda quieta")
  })

  // Compara dos fotos píxel a píxel y pinta en magenta lo que cambió. Devuelve cuántos.
  ipcMain.handle("oculto-comparar", (_evt, referencia, actual, diferencia) => {
    const a = nativeImage.createFromPath(referencia).toBitmap(), foto = nativeImage.createFromPath(actual), b = foto.toBitmap()
    if (a.length !== b.length) return b.length / 4
    let n = 0, mayor = 0
    for (let i = 0; i < b.length; i += 4) {
      const cuanto = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]))
      mayor = Math.max(mayor, cuanto)
      if (cuanto > 6) { n++; b[i] = b[i + 2] = 255; b[i + 1] = 0 }
      else for (let c = 0; c < 3; c++) b[i + c] = 200 + b[i + c] / 5
    }
    if (mayor <= 24 && n < 200) return 0 // unos pocos píxeles apenas distintos: ruido del suavizado
    if (n) writeFileSync(diferencia, nativeImage.createFromBitmap(b, foto.getSize()).toPNG())
    return n
  })

  // Nadie la ve, así que nadie se acordaría de cerrarla: se cierra sola a la media hora sin uso.
  const { OCULTO_BASE } = process.env
  setInterval(() => {
    let uso = 0
    try { uso = statSync(join(OCULTO_BASE, "uso")).mtimeMs } catch {} // borraron la carpeta
    if (Date.now() - uso > 30 * 60e3) app.exit()
  }, 60e3)

  app.setPath("userData", join(OCULTO_BASE, "datos"))
  const original = join(process.resourcesPath, "original", "app.asar")
  app.setAppPath(original)
  require(join(original, "main.js"))
} else {
  // Elegir un archivo abre la ventana de macOS sin pasar por `dialog`.
  const { click } = HTMLElement.prototype
  HTMLElement.prototype.click = function () { if (this.type !== "file") click.call(this) }
}
if (process.type !== "browser" && location.protocol === "app:") {
  // La bóveda es de confianza: sin esto, Obsidian pregunta antes de activar los plugins.
  localStorage.setItem(`enable-plugin-${process.env.OCULTO_ID}`, "true")
  // El reloj parte en un día fijo y sigue corriendo: la vista Sprints y el Historial dependen de hoy.
  if (process.env.OCULTO_HOY) {
    const desfase = Date.parse(process.env.OCULTO_HOY) - Date.now()
    globalThis.Date = new Proxy(Date, {
      construct: (D, args, nuevo) => Reflect.construct(D, args.length ? args : [D.now() + desfase], nuevo),
      apply: () => new Date().toString(),
      get: (D, clave) => clave === "now" ? () => D.now() + desfase : Reflect.get(D, clave),
    })
  }
}
