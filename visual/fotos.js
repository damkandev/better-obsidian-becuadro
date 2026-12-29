// Fotos de cada pantalla del plugin, en claro y en oscuro, comparadas con las últimas aprobadas. Nada aparece en pantalla,
// salvo quizás «Verificando "Oculto"…», de macOS, la primera vez después de actualizar Obsidian.
//   npm run fotos                   todas; falla si alguna cambió o si Obsidian mostró un error
//   npm run fotos lista sprints     solo esas
//   npm run fotos aprobar           las de la última corrida pasan a ser la referencia
// Las fotos quedan en ~/Library/Caches/becuadro-oculto/fotos: actual/, referencia/ y diferencia/ (lo que cambió, en magenta).
// ponytail: la referencia es de este computador, porque cada Mac dibuja distinto la letra. Subirlas al repo si algún día corren en un solo lugar fijo.
import { spawn } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { BASE, abrir, cerrar, clonarApp, evaluar, pedir } from "./oculto.js"

const PITCHES = "operacion/vistas/Pitches/Todos los pitches.base"
const vista = nombre => `await ver("bases", { file: "${PITCHES}", viewName: "${nombre}" });`
const nota = nombre => `await ver("markdown", { file: "operacion/pitches/${nombre}.md", mode: "source", source: false });`

// Cada escena es código que corre en Obsidian y deja la pantalla lista para la foto. Parte de cero: no importa cuáles corrieron antes.
const ESCENAS = {
  lista: `${vista("Lista")} await hay(".bq-lista-fila", 5);`,
  "lista-panel": `${vista("Lista")} await hay(".bq-lista-fila", 5); const fila = () => [...document.querySelectorAll(".bq-lista-fila")].find(f => f.innerText.includes("Los vecinos")); fila().querySelector(".bq-desplegar").click(); await hay(".bq-lista-tarea", 5); fila().click(); await hay(".metadata-property", 5);`,
  historial: vista("Historial"),
  sprints: vista("Sprints"),
  tabla: `await ver("bases", { file: "operacion/vistas/Tareas/Este sprint.base", viewName: "Este sprint" }); await hay(".bases-tr", 3);`,
  pitch: `${nota("Los vecinos reservan su parcela desde el celular")} await hay(".metadata-property", 5);`,
  borrador: `${nota("Guía del primer día para voluntarios")} await hay(".bq-borrador");`,
  contraste: `${nota("Guía del primer día para voluntarios")} (await hay(".bq-contraste-hacer")).click(); (await hay(".bq-contraste-barra .is-no")).click(); await hay(".bq-contraste-ficha[style*=visible]");`,
  resolucion: `${nota("Guía del primer día para voluntarios")} (await hay(".bq-contraste-hacer")).click(); (await hay(".bq-contraste-barra .is-no")).click(); await hay(".bq-contraste-ficha[style*=visible]"); document.querySelector(".bq-contraste-acciones button").click(); await hay(".bq-contraste-ficha .bq-contraste-propuesta");`,
  "resolver-varios": `${nota("Guía del primer día para voluntarios")} (await hay(".bq-contraste-hacer")).click(); (await hay(".bq-contraste-varios")).click(); (await hay(".bq-contraste-varios-botones button")).click(); await hay(".bq-contraste-varios-fila details", 3); document.querySelector(".bq-contraste-varios-fila summary").click();`,
  elementos: `await ver("markdown", { file: "operacion/plantillas/Bienvenida.md", mode: "source", source: false }); await hay(".bq-burbuja", 3); await hay(".cm-table-widget table");`,
  menu: `${vista("Lista")} (await hay(".bq-lista-fila .is-editable")).click(); await hay(".menu .menu-item", 3);`,
  "crear-pitch": `await ver("becuadro-inicio"); (await hay(".bq-accion")).click(); await hay(".bq-propuesta", 3);`,
  preguntas: `await ver("becuadro-inicio"); (await hay(".bq-accion")).click(); (await hay(".bq-propuesta-elegir", 3)).click(); await hay(".bq-pregunta", 3); (await hay(".bq-opcion")).click();`,
  chat: `${vista("Lista")} const chat = await app.plugins.plugins["becuadro-linear"].abrirChat(); chat.responder("¿Qué falta para cerrar las reservas?"); await hay(".mod-right-split table"); while (document.querySelector(".is-flashing")) await sleep(50);`,
  ajustes: `app.setting.open(); app.setting.openTabById("becuadro-linear"); await hay(".bq-integracion", 4);`,
  inicio: `await ver("becuadro-inicio");`,
}

const PREPARAR = `
  const hay = async (selector, n = 1) => {
    for (let i = 0; i < 100; i++) { const e = document.querySelectorAll(selector); if (e.length >= n) return e[0]; await sleep(50); }
    throw new Error("No apareció " + selector);
  };
  const ver = (type, state = {}) => app.workspace.getLeaf(false).setViewState({ type, state, active: true });
  // Recargar el plugin borra lo que recuerda, como los pitches desplegados.
  await app.plugins.disablePlugin("becuadro-linear"); await app.plugins.enablePlugin("becuadro-linear");
  app.setting.close();
  document.querySelectorAll(".menu, .notice").forEach(e => e.remove());
  app.workspace.rightSplit.collapse();
  app.workspace.detachLeavesOfType("becuadro-chat");
  const hojas = []; app.workspace.iterateRootLeaves(h => { hojas.push(h); });
  await app.workspace.getLeaf("tab").setViewState({ type: "becuadro-inicio", active: true });
  hojas.forEach(h => h.detach());
  app.workspace.recentFileTracker.load(["operacion/pitches/Registro de voluntarios.md", "${PITCHES}"]);
  const creada = app.vault.getFileByPath("operacion/pitches/Guía de la segunda semana.md"); if (creada) await app.vault.delete(creada);
`
const QUIETO = "*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition: none !important; caret-color: transparent !important }"

// La foto y la comparación las hace el proceso principal (arranque.cjs).
const enPrincipal = (canal, ...args) => evaluar(`return await window.require("electron").ipcRenderer.invoke("oculto-${canal}", ...${JSON.stringify(args)})`)

const FOTOS = process.env.FOTOS ?? join(BASE, "fotos"), carpeta = c => join(FOTOS, c)
const pedidas = process.argv.slice(2)
if (pedidas[0] === "aprobar") {
  mkdirSync(carpeta("referencia"), { recursive: true })
  const fotos = existsSync(carpeta("actual")) ? readdirSync(carpeta("actual")) : []
  for (const f of fotos) copyFileSync(join(carpeta("actual"), f), join(carpeta("referencia"), f))
  console.log(`${fotos.length} fotos aprobadas`)
  process.exit()
}
const raras = pedidas.filter(p => !(p in ESCENAS))
if (raras.length) {
  console.error(`No existe ${raras.join(", ")}. Hay: ${Object.keys(ESCENAS).join(", ")}`)
  process.exit(1)
}

const escenas = pedidas.length ? pedidas : Object.keys(ESCENAS)
if (!process.env.FOTOS) {
  for (const c of ["actual", "diferencia"]) rmSync(carpeta(c), { recursive: true, force: true })
  for (const c of ["actual", "diferencia", "referencia"]) mkdirSync(carpeta(c), { recursive: true })
  // Dos Obsidian a la vez, cada uno con la mitad: tarda la mitad.
  clonarApp()
  const mitades = [0, 1].map(m => escenas.filter((_, i) => i % 2 === m)).filter(m => m.length)
  const salidas = await Promise.all(mitades.map((mitad, i) => new Promise(ok =>
    spawn(process.execPath, [import.meta.filename, ...mitad], { stdio: "inherit", env: { ...process.env, FOTOS, OCULTO: i ? `${BASE}-2` : BASE } }).on("close", ok))))
  console.log(`Fotos en ${carpeta("actual")}`)
  process.exit(salidas.some(s => s !== 0) ? 1 : 0)
}
process.on("exit", cerrar) // también con Ctrl-C
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(1))
await abrir()
await evaluar(`document.head.createEl("style", { text: ${JSON.stringify(QUIETO)} })`)
let malas = 0
for (const escena of escenas) {
  for (const tema of ["claro", "oscuro"]) {
    const archivo = `${escena}-${tema}.png`, [actual, referencia, diferencia] = ["actual", "referencia", "diferencia"].map(c => join(carpeta(c), archivo))
    let estado
    try {
      // Las clases que pone Obsidian al cambiar de tema. Con app.changeTheme, a veces relee la configuración vieja y vuelve atrás.
      await evaluar(`document.body.classList.toggle("theme-dark", ${tema === "oscuro"}); document.body.classList.toggle("theme-light", ${tema === "claro"}); app.workspace.trigger("css-change");`)
      if (tema === "claro") await evaluar(PREPARAR + ESCENAS[escena])
      await enPrincipal("foto", actual)
      if (!existsSync(referencia)) { copyFileSync(actual, referencia); estado = "nueva" }
      else {
        const n = await enPrincipal("comparar", referencia, actual, diferencia)
        estado = n ? `CAMBIÓ ${n} píxeles → ${diferencia}` : "igual"
        if (n) malas++
      }
    } catch (e) { estado = `FALLÓ: ${e.message}`; malas++ }
    console.log(`${archivo.padEnd(26)} ${estado}`)
    if (estado.startsWith("FALLÓ")) break // la oscura saldría de otra pantalla
  }
}
const errores = await pedir("dev:errors")
if (errores !== "No errors captured.") { console.log(errores); malas++ }
process.exit(malas ? 1 : 0)
