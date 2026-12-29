// Un Obsidian que nadie ve: sin ventana, sin ícono en el Dock y aparte del que esté abierto. Solo macOS.
//   npm run oculto abrir            compila y abre la bóveda de demostración
//   npm run oculto abrir <bóveda>   abre una copia de esa bóveda, sin remotos de git; la original no se toca
//   npm run oculto cerrar
//   npm run oculto <comando>        cualquier comando del CLI de Obsidian: dev:screenshot path=/tmp/x.png, eval code=…, dev:errors
// Con OCULTO_HOY=2027-01-05T10:00 parte en otro día, y con OCULTO=/otra/carpeta corren dos a la vez.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { constants, cpSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { createConnection } from "node:net"
import { homedir } from "node:os"
import { basename, join, resolve } from "node:path"
import { setTimeout as esperar } from "node:timers/promises"
import { fileURLToPath } from "node:url"

const AQUI = import.meta.dirname, REPO = join(AQUI, "..")
const CACHE = join(homedir(), "Library/Caches/becuadro-oculto")
export const BASE = process.env.OCULTO ? resolve(process.env.OCULTO) : CACHE
// Una sola app para todas las bases: macOS revisa cada app nueva al abrirla y, si se demora, muestra «Verificando "Oculto"…».
const APP = join(CACHE, "Oculto.app"), CASA = join(BASE, "casa"), DATOS = join(BASE, "datos"), CLI = join(APP, "Contents/MacOS/obsidian-cli")
const OBSIDIAN = "/Applications/Obsidian.app", PLUGIN = "becuadro-linear", ID = "0c0170b0feda0000"
const correr = (cmd, args, opciones) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opciones })
const json = (ruta, datos) => writeFileSync(ruta, JSON.stringify(datos, null, 2))

// El CLI busca su socket en HOME: con otro HOME habla con esta instancia y nunca con la de la persona.
const cli = args => spawnSync(CLI, args, { stdio: "inherit", env: { ...process.env, HOME: CASA } }).status ?? 1

// Lo mismo que el CLI, directo al socket y con un tope: si Obsidian se pega, se sabe.
export function pedir(...argv) {
  writeFileSync(join(BASE, "uso"), "") // mientras se use, no se cierra sola
  return new Promise((ok, falla) => {
    let salida = ""
    const s = createConnection(join(CASA, ".obsidian-cli.sock")).setEncoding("utf8")
    s.setTimeout(15000, () => s.destroy(new Error(`Obsidian no respondió a ${argv[0]}`)))
    s.on("error", falla).on("data", d => { salida += d }).on("end", () => { s.end(); ok(salida.trim()) })
    s.write(JSON.stringify({ argv, tty: false, cwd: "/" }) + "\n")
  })
}

// Corre código en Obsidian y devuelve su valor. Acepta await.
export async function evaluar(codigo) {
  const salida = await pedir("eval", `code=(async()=>JSON.stringify({ok:await(async()=>{${codigo}})()}))()`)
  const fin = salida.split("\n").at(-1) // antes viene lo que se haya escrito en la consola
  if (!fin.startsWith("=> {")) throw new Error(salida)
  return JSON.parse(fin.slice(3)).ok
}

const PROCESO = `^${APP}/Contents/MacOS/Obsidian .*--oculto=${BASE}$`
const abierto = () => spawnSync("pgrep", ["-f", PROCESO]).status === 0
export function cerrar() {
  spawnSync("pkill", ["-f", PROCESO])
  for (let i = 0; abierto(); i++) {
    if (i === 50) spawnSync("pkill", ["-9", "-f", PROCESO]) // pegado: 5 segundos bastan
    spawnSync("sleep", ["0.1"])
  }
}

// Un clon de la app (en APFS no ocupa disco) con otro id, sin Dock, sin obsidian:// y con arranque.cjs como entrada.
// Se rehace solo si cambió Obsidian o esta función. ponytail: si se corta a medias, borrar Oculto.txt; al tocar esto, que lo borre al partir.
export function clonarApp() {
  const marca = join(CACHE, "Oculto.txt"), hecha = [statSync(join(OBSIDIAN, "Contents/Info.plist")).mtimeMs, clonarApp].join("\n")
  if (existsSync(APP) && existsSync(marca) && readFileSync(marca, "utf8") === hecha) return
  rmSync(APP, { recursive: true, force: true })
  mkdirSync(CACHE, { recursive: true })
  correr("cp", ["-cR", OBSIDIAN, APP])
  const contents = join(APP, "Contents"), recursos = join(contents, "Resources"), info = join(contents, "Info.plist")
  for (const f of ["PlugIns", "_CodeSignature", "CodeResources"]) rmSync(join(contents, f), { recursive: true, force: true })
  mkdirSync(join(recursos, "original"))
  mkdirSync(join(recursos, "app"))
  correr("mv", [...["app.asar", "app.asar.unpacked", "obsidian.asar"].map(f => join(recursos, f)), join(recursos, "original")])
  writeFileSync(join(recursos, "app/main.js"), "require(process.env.OCULTO_ARRANQUE)\n")
  json(join(recursos, "app/package.json"), { name: "obsidian", version: correr("plutil", ["-extract", "CFBundleShortVersionString", "raw", info]).trim(), main: "main.js" })
  correr("plutil", ["-replace", "CFBundleIdentifier", "-string", "cl.becuadro.obsidian-oculto", info])
  correr("plutil", ["-replace", "LSUIElement", "-bool", "true", info])
  for (const clave of ["CFBundleURLTypes", "CFBundleDocumentTypes"]) correr("plutil", ["-remove", clave, info])
  correr("codesign", ["--force", "--deep", "-s", "-", APP])
  writeFileSync(marca, hecha)
}

// Un HOME propio: git con un nombre inventado y CLIs falsas, para que el chat no gaste suscripción ni corra comandos de verdad.
function armarCasa() {
  mkdirSync(join(CASA, "bin"), { recursive: true })
  writeFileSync(join(CASA, ".zshrc"), 'export PATH="$HOME/bin:$PATH"\n')
  writeFileSync(join(CASA, ".gitconfig"), "[user]\n\tname = Demo\n\temail = demo@example.com\n")
  const falso = (nombre, cuerpo) => writeFileSync(join(CASA, "bin", nombre), `#!/bin/sh\n${cuerpo}\n`, { mode: 0o755 })
  falso("claude", `exec "${process.execPath}" "${join(AQUI, "claude.js")}" "$@"`)
  falso("codex", 'echo "Codex no está en el Obsidian oculto" >&2; exit 1')
  falso("aside", "echo 1.0.0")
  falso("osascript", "exit 1") // con él, Obsidian pide la contraseña para instalar su CLI
}

// La demo queda con dos commits de días fijos, así el Historial sabe cuándo cambió cada estado, y con un pitch sin subir.
function armarDemo(boveda) {
  cpSync(join(AQUI, "boveda"), boveda, { recursive: true })
  const git = (dia, ...args) => correr("git", ["-C", boveda, ...args],
    { env: { ...process.env, HOME: CASA, GIT_CONFIG_GLOBAL: join(CASA, ".gitconfig"), GIT_AUTHOR_DATE: `${dia}T12:00`, GIT_COMMITTER_DATE: `${dia}T12:00` } })
  const notas = ["pitches", "tareas"].flatMap(c => readdirSync(join(boveda, "operacion", c)).map(f => join(boveda, "operacion", c, f)))
  const finales = notas.map(n => readFileSync(n, "utf8"))
  notas.forEach((n, i) => writeFileSync(n, finales[i].replace(/^estado: .*$/m, "estado: backlog")))
  const remoto = join(BASE, "remoto.git"), excluir = ":!operacion/pitches/Guía del primer día para voluntarios.md"
  correr("git", ["init", "-q", "--bare", "-b", "main", remoto])
  git("2026-12-07", "init", "-q", "-b", "main")
  git("2026-12-07", "add", "--", "operacion", excluir)
  git("2026-12-07", "commit", "-qm", "Bóveda de demostración")
  notas.forEach((n, i) => writeFileSync(n, finales[i]))
  git("2026-12-18", "commit", "-qam", "Actualizar estados")
  git("2026-12-18", "remote", "add", "origin", remoto)
  git("2026-12-18", "push", "-qu", "origin", "main")
}

function copiarBoveda(origen, boveda) {
  // Los enlaces se copian como carpetas: un enlace seguiría escribiendo en la original. El plugin se instala aparte.
  cpSync(origen, boveda, { recursive: true, dereference: true, mode: constants.COPYFILE_FICLONE, filter: f => existsSync(f) && !f.endsWith(`/plugins/${PLUGIN}`) })
  // Sin remotos, «Subir» no puede publicar nada. Un .git que es archivo apunta al repo original: se saca.
  const git = join(boveda, ".git")
  if (!existsSync(git)) return
  if (!statSync(git).isDirectory()) return rmSync(git)
  for (const r of correr("git", ["-C", boveda, "remote"]).split("\n").filter(Boolean)) correr("git", ["-C", boveda, "remote", "remove", r])
}

// El código es el del repo, así plugin:reload toma lo recién compilado. Los ajustes (data.json) son propios.
function instalarPlugin(boveda) {
  const conf = join(boveda, ".obsidian"), carpeta = join(conf, "plugins", PLUGIN)
  const leer = f => { try { return JSON.parse(readFileSync(join(conf, f), "utf8")) } catch { return undefined } }
  rmSync(carpeta, { recursive: true, force: true })
  mkdirSync(carpeta, { recursive: true })
  for (const f of ["main.js", "manifest.json", "styles.css", "fonts"]) symlinkSync(join(REPO, f), join(carpeta, f))
  json(join(conf, "community-plugins.json"), [...new Set([...leer("community-plugins.json") ?? [], PLUGIN])])
  // Los menús nativos y los ajustes en otra ventana no salen en las capturas.
  json(join(conf, "app.json"), { ...leer("app.json"), settingsPopoutWindow: false })
  json(join(conf, "appearance.json"), { theme: "moonstone", ...leer("appearance.json"), nativeMenus: false })
}

export async function abrir(origen) {
  if (process.platform !== "darwin" || !existsSync(OBSIDIAN)) throw new Error(`Necesita macOS y ${OBSIDIAN}.`)
  if (origen && !existsSync(join(origen, ".obsidian"))) throw new Error(`«${origen}» no es una bóveda de Obsidian.`)
  correr("npm", ["run", "build"], { cwd: REPO, stdio: ["ignore", "ignore", "inherit"] })
  cerrar()
  for (const f of ["casa", "datos", "boveda", "remoto.git"]) rmSync(join(BASE, f), { recursive: true, force: true })
  mkdirSync(DATOS, { recursive: true })
  mkdirSync(join(BASE, "boveda"))
  clonarApp()
  armarCasa()
  const boveda = join(BASE, "boveda", origen ? basename(resolve(origen)) : "Red de huertas")
  origen ? copiarBoveda(resolve(origen), boveda) : armarDemo(boveda)
  instalarPlugin(boveda)
  // La misma versión que usa la persona: Obsidian se actualiza en su carpeta de datos, no en la app.
  const datosReales = join(homedir(), "Library/Application Support/obsidian")
  if (existsSync(datosReales)) for (const f of readdirSync(datosReales)) if (/^obsidian-.*\.asar$/.test(f)) correr("cp", ["-c", join(datosReales, f), DATOS])
  json(join(DATOS, "obsidian.json"), { vaults: { [ID]: { path: boveda, ts: 1, open: true } }, cli: true, updateDisabled: true, language: "es" })
  json(join(DATOS, `${ID}.json`), { x: 0, y: 0, width: 1440, height: 900, isMaximized: false, devTools: false, zoom: 0 })
  writeFileSync(join(BASE, "uso"), "")

  const registro = join(BASE, "registro.txt"), log = openSync(registro, "w")
  const { USER, LOGNAME, TMPDIR, LANG } = process.env
  spawn(join(APP, "Contents/MacOS/Obsidian"), ["--use-mock-keychain", "--force-device-scale-factor=2", `--oculto=${BASE}`], {
    detached: true, stdio: ["ignore", log, log], cwd: BASE,
    env: { USER, LOGNAME, TMPDIR, LANG, PATH: `${join(CASA, "bin")}:/usr/bin:/bin:/usr/sbin:/sbin`, GIT_ALLOW_PROTOCOL: "file", SHELL: "/bin/zsh", HOME: CASA, OCULTO_ARRANQUE: join(AQUI, "arranque.cjs"), OCULTO_BASE: BASE, OCULTO_ID: ID,
      OCULTO_HOY: process.env.OCULTO_HOY ?? (origen ? "" : "2026-12-22T10:00") },
  }).unref()
  for (let i = 0; i < 100; i++) {
    await esperar(200)
    try {
      if (!await evaluar(`return app.workspace.layoutReady && !!app.plugins.plugins["${PLUGIN}"]`)) continue
      // Sin foco, Obsidian se dibuja apagado y no aplica :focus.
      await pedir("dev:cdp", "method=Emulation.setFocusEmulationEnabled", 'params={"enabled":true}')
      return boveda
    } catch {}
  }
  throw new Error(`Obsidian no terminó de abrir. Registro: ${registro}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [comando, ...resto] = process.argv.slice(2)
  try {
    if (comando === "abrir") console.log(`Abierto, sin ventana: ${await abrir(resto[0])}`)
    else if (comando === "cerrar") cerrar()
    else if (!abierto()) throw new Error("No hay un Obsidian oculto abierto. Primero: npm run oculto abrir")
    else {
      writeFileSync(join(BASE, "uso"), "")
      process.exitCode = cli([comando, ...resto].filter(Boolean))
    }
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
