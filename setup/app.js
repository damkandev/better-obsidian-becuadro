#!/usr/bin/env node
// Instalador de better-obsidian-becuadro, hecho con TUI SDK (https://tui-sdk.dev).
// Pregunta en la misma terminal, compila el plugin, lo copia en una bóveda y lo activa.
// Uso exclusivo del equipo de becuadro: ver LICENSE.
import { execFile } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir, platform } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { defaultTheme } from "tui"
import { confirm, select, spinner, text } from "tui/prompt"

const ID = "becuadro-linear"
const ARCHIVOS = ["main.js", "manifest.json", "styles.css", "fonts/commissioner.woff2"]
const RAIZ = fileURLToPath(new URL("..", import.meta.url))
const VERSION = JSON.parse(readFileSync(join(RAIZ, "manifest.json"), "utf8")).version
const WINDOWS = platform() === "win32"

// Colores de becuadro.cl
const theme = { ...defaultTheme, primary: { fg: "#8FB8FF", bold: true }, success: { fg: "#7FD6A4", bold: true }, destructive: { fg: "#FF8F8F", bold: true } }
const pintar = (color, s) => (process.stdout.isTTY ? `\x1b[${color}m${s}\x1b[0m` : s)
const gris = (s) => pintar("2", s)
const amarillo = (s) => pintar("33", s)

const corto = (ruta) => ruta.replace(homedir(), "~")
const correr = (cmd, args, cwd) =>
  new Promise((ok, falla) =>
    execFile(cmd, args, { cwd, shell: WINDOWS }, (error, salida, errores) =>
      error ? falla(new Error((errores || salida || error.message).trim().split("\n").slice(-6).join("\n"))) : ok(salida),
    ),
  )
const leerJson = (ruta, siFalta) => {
  try {
    return JSON.parse(readFileSync(ruta, "utf8"))
  } catch {
    return siFalta
  }
}

// Las bóvedas que Obsidian conoce en este computador, la última abierta primero.
function bovedas() {
  const config = WINDOWS
    ? join(process.env.APPDATA ?? homedir(), "obsidian")
    : platform() === "darwin"
      ? join(homedir(), "Library/Application Support/obsidian")
      : join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "obsidian")
  return Object.values(leerJson(join(config, "obsidian.json"), {}).vaults ?? {})
    .filter((v) => v?.path && existsSync(join(v.path, ".obsidian")))
    .sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0))
    .map((v) => v.path)
}

const carpeta = (boveda) => join(boveda, ".obsidian/plugins", ID)

// Cada paso devuelve lo que hizo, o { aviso } si la bóveda queda a medias. Si falla, lanza.
export const PASOS = [
  {
    nombre: "Compilar el plugin",
    async hacer() {
      // Desde una copia del repo hay fuentes y esbuild: se compila fresco. Desde npx ya viene compilado.
      if (existsSync(join(RAIZ, "src")) && existsSync(join(RAIZ, "node_modules/.bin/esbuild"))) {
        await correr("npm", ["run", "build"], RAIZ)
        return { detalle: "main.js al día con src/" }
      }
      if (!existsSync(join(RAIZ, "main.js"))) throw new Error("Falta main.js. Corre npm install y vuelve a intentarlo.")
      return { detalle: "ya venía compilado" }
    },
  },
  {
    nombre: "Copiar el plugin",
    async hacer(boveda) {
      const antes = leerJson(join(carpeta(boveda), "manifest.json"), null)?.version
      for (const archivo of ARCHIVOS) {
        const destino = join(carpeta(boveda), archivo)
        mkdirSync(dirname(destino), { recursive: true })
        copyFileSync(join(RAIZ, archivo), destino)
      }
      return { detalle: antes && antes !== VERSION ? `de ${antes} a ${VERSION}` : `versión ${VERSION}` }
    },
  },
  {
    nombre: "Activar el plugin",
    async hacer(boveda) {
      const ruta = join(boveda, ".obsidian/community-plugins.json")
      const activos = leerJson(ruta, [])
      if (activos.includes(ID)) return { detalle: "ya estaba activado" }
      writeFileSync(ruta, JSON.stringify([...activos, ID], null, 2) + "\n")
      return { detalle: "" }
    },
  },
  {
    nombre: "Buscar las personas del equipo",
    async hacer(boveda) {
      const ruta = join(boveda, "operacion/opciones.md")
      if (!existsSync(ruta)) return { aviso: "Falta operacion/opciones.md: sin él no hay personas para asignar." }
      const personas = readFileSync(ruta, "utf8").match(/^personas:\s*\n((?:\s+-.*\n?)+)/m)?.[1].trim().split("\n").length
      return personas ? { detalle: `${personas} en operacion/opciones.md` } : { aviso: "operacion/opciones.md no tiene la propiedad personas." }
    },
  },
  {
    nombre: "Revisar git",
    async hacer(boveda) {
      try {
        await correr("git", ["-C", boveda, "rev-parse", "--is-inside-work-tree"])
        return { detalle: "el historial usa los commits" }
      } catch {
        return { aviso: "La bóveda no usa git: el historial usará la fecha de la última edición." }
      }
    },
  },
]

const esBoveda = (ruta) => existsSync(join(ruta, ".obsidian"))
const expandir = (ruta) => resolve(ruta.trim().replace(/^~(?=[/\\]|$)/, homedir()))
const cancelar = () => process.exit(130)

async function main() {
  console.log(`\n${pintar("1", "♮ becuadro")} ${gris(`plugin de Obsidian ${VERSION}`)}\n`)

  const conocidas = bovedas()
  let boveda = conocidas.length
    ? await select({
        theme,
        message: "¿En qué bóveda lo instalo?",
        items: [...conocidas.slice(0, 9).map((p) => ({ value: p, label: corto(p) })), { value: "otra", label: "Otra ruta…" }],
      })
    : "otra"
  if (boveda === null) cancelar()
  if (boveda === "otra") {
    const ruta = await text({
      theme,
      message: "Ruta de la bóveda",
      placeholder: "~/Documentos/operacion",
      validate: (v) => (esBoveda(expandir(v)) ? null : "No es una bóveda de Obsidian: no tiene .obsidian"),
    })
    if (ruta === null) cancelar()
    boveda = expandir(ruta)
  }

  for (const paso of PASOS) {
    const linea = spinner({ theme, message: paso.nombre })
    try {
      const { detalle, aviso } = await paso.hacer(boveda)
      linea.stop(detalle ? `${paso.nombre} · ${detalle}` : paso.nombre)
      if (aviso) console.log(`  ${amarillo(aviso)}`)
    } catch (e) {
      linea.fail(paso.nombre)
      console.log(`  ${e?.message ?? e}`)
      process.exit(1)
    }
  }

  console.log(gris("\n  Si Obsidian ya la tenía abierta, reinícialo. Si no aparece, desactiva el modo\n  restringido en Configuración → Complementos de la comunidad.\n"))
  if (await confirm({ theme, message: "¿Abro la bóveda en Obsidian?", defaultValue: true })) {
    const uri = `obsidian://open?path=${encodeURIComponent(boveda)}`
    execFile(WINDOWS ? "cmd" : platform() === "darwin" ? "open" : "xdg-open", WINDOWS ? ["/c", "start", "", uri] : [uri])
  }
}

if (import.meta.main) await main()
