#!/usr/bin/env node
// Instalador de better-obsidian-becuadro, hecho con TUI SDK (https://tui-sdk.dev).
// Uso exclusivo del equipo de becuadro: ver LICENSE.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir, platform } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { defaultTheme, Input, Listbox, paint, runApp, text } from "tui"

// Colores de becuadro.cl
const INK = "#0A1020"
const PAPER = "#F5F4F0"
const SKY = "#8FB8FF"
const QUIET = "#1C2436"
const LIFT = "#46506A"
const MIST = "#C6CBD4"

const ICON = ["###############....", "################...", "#################..", "#################..", "#####..##########..", "#####..##########..", "#####..#########...", "#####..########....", "#####......####....", "#####......######..", "#####..###.#######.", "##########.#######.", "#########..########", "#######....########", "#####......########", "#####...###########", "#####..############", "#####..###########.", "#####..##########..", "#####..#########..."]
const WORD = ["##..........................................##.............", "##..........................................##.............", "#####.....###.....###........#...###.....#####.#..#...###..", "######..######..######.##...##..#####..#######.####.######.", "##...##.##...##.##..##.##...##..#...##.##...##.##...##...##", "##...##.#########......##...##...#####.#....##.##...##...##", "##...##.######.##......##...##.#######.#....##.##...#....##", "##...##.##......##...#.##...##.##...##.##...##.##...##...##", "######..######..######.#######.##..###.#######.##...######.", "#####....####....####...######..###.##..#####..##....####.."]

const PLUGIN_ID = "becuadro-linear"
const FILES = ["main.js", "manifest.json", "styles.css"]
const ROOT = fileURLToPath(new URL("..", import.meta.url))
const VERSION = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8")).version

const base = { bg: INK }
const S = {
  paper: { ...base, fg: PAPER },
  strong: { ...base, fg: PAPER, bold: true },
  sky: { ...base, fg: SKY },
  skyBold: { ...base, fg: SKY, bold: true },
  mist: { ...base, fg: MIST },
  lift: { ...base, fg: LIFT },
  ok: { ...base, fg: "#7FD6A4" },
  warn: { ...base, fg: "#F2C76E" },
  err: { ...base, fg: "#FF8F8F" },
}
const theme = {
  ...defaultTheme,
  primary: S.sky,
  muted: S.lift,
  heading: S.strong,
  highlight: { bg: SKY, fg: INK, bold: true },
  selected: S.paper,
  border: S.lift,
  focusBorder: S.sky,
  success: S.ok,
  warning: S.warn,
  destructive: S.err,
}

// Bóvedas que Obsidian conoce en esta máquina.
function vaults() {
  const home = homedir()
  const config =
    platform() === "darwin"
      ? join(home, "Library/Application Support/obsidian/obsidian.json")
      : platform() === "win32"
        ? join(process.env.APPDATA ?? home, "obsidian/obsidian.json")
        : join(home, ".config/obsidian/obsidian.json")
  try {
    const list = Object.values(JSON.parse(readFileSync(config, "utf8")).vaults ?? {})
    return list
      .filter((v) => v?.path && existsSync(join(v.path, ".obsidian")))
      .sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0))
      .map((v) => v.path)
  } catch {
    return []
  }
}

const short = (path) => path.replace(homedir(), "~")

const state = {
  step: "welcome", // welcome · vault · custom · review · installing · done · error
  vaults: vaults(),
  vault: "",
  draft: "",
  problem: "",
  results: [],
  startedAt: 0,
}

function install(vault) {
  const results = []
  const dir = join(vault, ".obsidian/plugins", PLUGIN_ID)
  mkdirSync(dir, { recursive: true })
  for (const f of FILES) copyFileSync(join(ROOT, f), join(dir, f))
  results.push({ label: `Copiar el plugin a .obsidian/plugins/${PLUGIN_ID}`, ok: true })

  const listPath = join(vault, ".obsidian/community-plugins.json")
  let enabled = []
  try {
    enabled = JSON.parse(readFileSync(listPath, "utf8"))
  } catch {}
  const already = enabled.includes(PLUGIN_ID)
  if (!already) writeFileSync(listPath, JSON.stringify([...enabled, PLUGIN_ID], null, 2) + "\n")
  results.push({ label: already ? "El plugin ya estaba activado" : "Activar el plugin en la bóveda", ok: true })

  const hasOptions = existsSync(join(vault, "operacion/opciones.md"))
  results.push({
    label: hasOptions
      ? "Encontrar las personas del equipo en operacion/opciones.md"
      : "Falta operacion/opciones.md: sin él no hay lista de personas",
    ok: hasOptions,
  })
  return results
}

function go(step) {
  state.step = step
  app.redraw()
}

// Fondo: el patrón de ♮ de becuadro.cl, con una ola que lo recorre.
function pattern(frame) {
  const t = frame.time / 1000
  paint(frame, frame.rect, base)
  for (let y = 0; y < frame.rect.rows; y += 2) {
    for (let x = (y / 2) % 2 ? 3 : 0; x < frame.rect.columns; x += 6) {
      const crest = Math.sin(x * 0.07 + y * 0.18 - t * 1.6)
      text(frame, x, y, "♮", crest > 0.82 ? S.lift : { ...base, fg: QUIET })
    }
  }
}

// Dibuja una grilla de píxeles con medios bloques: dos píxeles por celda.
function pixels(frame, x, y, rows, style) {
  for (let r = 0; r < rows.length; r += 2) {
    const top = rows[r] ?? ""
    const bottom = rows[r + 1] ?? ""
    let line = ""
    for (let i = 0; i < top.length; i++) {
      const a = top[i] === "#"
      const b = bottom[i] === "#"
      line += a && b ? "█" : a ? "▀" : b ? "▄" : " "
    }
    text(frame, x, y + r / 2, line, style)
  }
}

function card(frame) {
  const columns = Math.min(92, frame.rect.columns - 4)
  const rows = Math.min(26, frame.rect.rows - 2)
  const x = Math.floor((frame.rect.columns - columns) / 2)
  const y = Math.floor((frame.rect.rows - rows) / 2)
  paint(frame, { x, y, columns, rows }, base)
  text(frame, x, y, "╭" + "─".repeat(columns - 2) + "╮", S.lift)
  for (let r = 1; r < rows - 1; r++) {
    text(frame, x, y + r, "│", S.lift)
    text(frame, x + columns - 1, y + r, "│", S.lift)
  }
  text(frame, x, y + rows - 1, "╰" + "─".repeat(columns - 2) + "╯", S.lift)
  return { x: x + 4, y: y + 2, columns: columns - 8, rows: rows - 4 }
}

const STEPS = ["welcome", "vault", "review", "done"]
function progress(frame, box) {
  const at = Math.max(0, STEPS.indexOf(state.step === "custom" ? "vault" : state.step === "installing" ? "review" : state.step))
  let x = box.x
  STEPS.forEach((_, i) => {
    text(frame, x, box.y + box.rows - 1, i <= at ? "━━━━" : "────", i <= at ? S.sky : S.lift)
    x += 5
  })
  text(frame, x + 1, box.y + box.rows - 1, `paso ${at + 1} de ${STEPS.length}`, S.lift)
}

function menu(frame, id, items, rect, onPick) {
  Listbox.Root(frame, { id, label: id, items, onValueChange: onPick, autoFocus: true }, (root) =>
    Listbox.Content(root, { x: rect.x, y: rect.y, columns: rect.columns, rows: items.length }),
  )
}

function view(frame) {
  pattern(frame)
  const box = card(frame)
  const { x } = box
  let y = box.y

  if (state.step === "welcome") {
    pixels(frame, x, y, ICON, S.paper)
    if (box.columns >= ICON[0].length + 4 + WORD[0].length) {
      pixels(frame, x + ICON[0].length + 4, y + 3, WORD, S.paper)
    } else {
      text(frame, x + ICON[0].length + 3, y + 5, "becuadro", S.strong)
    }
    y += 12
    text(frame, x, y, `better-obsidian-becuadro  v${VERSION}`, S.skyBold)
    text(frame, x, y + 1, "Pitches y tareas en Obsidian, con el estilo de Linear.", S.mist, box)
    text(frame, x, y + 3, "Uso exclusivo del equipo de becuadro.", S.paper)
    menu(
      frame,
      "welcome",
      [
        { value: "go", label: "Soy parte de becuadro, instalar" },
        { value: "exit", label: "Salir" },
      ],
      { x, y: y + 5, columns: 40 },
      (v) => (v === "go" ? go("vault") : process.exit(0)),
    )
  } else if (state.step === "vault" || state.step === "custom") {
    text(frame, x, y, "¿En qué bóveda lo instalo?", S.strong)
    text(frame, x, y + 1, "Estas son las bóvedas que Obsidian conoce en este computador.", S.mist)
    if (state.step === "vault") {
      const items = state.vaults.slice(0, 9).map((p) => ({ value: p, label: short(p) }))
      items.push({ value: "__custom", label: "Otra ruta…" })
      menu(frame, "vault", items, { x, y: y + 3, columns: box.columns }, (v) => {
        if (v === "__custom") return go("custom")
        state.vault = v
        go("review")
      })
    } else {
      text(frame, x, y + 3, "Ruta de la bóveda:", S.paper)
      Input.Root(
        frame,
        {
          id: "path",
          label: "Ruta",
          value: state.draft,
          placeholder: "~/Documentos/mi-boveda",
          autoFocus: true,
          onValueChange: (v) => (state.draft = v),
          onSubmit: (v) => {
            const path = resolve(v.trim().replace(/^~(?=\/|$)/, homedir()))
            if (!existsSync(join(path, ".obsidian"))) {
              state.problem = "Esa carpeta no es una bóveda de Obsidian (no tiene .obsidian)."
              return app.redraw()
            }
            state.problem = ""
            state.vault = path
            go("review")
          },
        },
        (root) => Input.Field(root, { x, y: y + 4, columns: box.columns, rows: 1 }),
      )
      if (state.problem) text(frame, x, y + 6, state.problem, S.err)
      text(frame, x, y + 8, "esc vuelve a la lista", S.lift)
    }
  } else if (state.step === "review") {
    text(frame, x, y, "Esto es lo que voy a hacer", S.strong)
    text(frame, x, y + 2, "Bóveda", S.lift)
    text(frame, x + 10, y + 2, short(state.vault), S.sky)
    const lines = [
      `Copiar ${FILES.join(", ")} a .obsidian/plugins/${PLUGIN_ID}/`,
      "Activar el plugin en community-plugins.json",
      "Revisar que exista operacion/opciones.md",
    ]
    lines.forEach((l, i) => {
      text(frame, x, y + 4 + i, "♮", S.sky)
      text(frame, x + 2, y + 4 + i, l, S.paper)
    })
    menu(
      frame,
      "review",
      [
        { value: "go", label: "Instalar" },
        { value: "back", label: "Elegir otra bóveda" },
      ],
      { x, y: y + 8, columns: 40 },
      (v) => {
        if (v === "back") return go("vault")
        try {
          state.results = install(state.vault)
          state.startedAt = -1
          go("installing")
        } catch (e) {
          state.problem = String(e?.message ?? e)
          go("error")
        }
      },
    )
  } else if (state.step === "installing" || state.step === "done") {
    if (state.startedAt < 0) state.startedAt = frame.time
    const elapsed = frame.time - state.startedAt
    text(frame, x, y, state.step === "done" ? "Listo" : "Instalando…", S.strong)
    state.results.forEach((r, i) => {
      const shown = elapsed > 450 * (i + 1)
      if (!shown) {
        const spin = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"[Math.floor(frame.time / 80) % 10]
        if (elapsed > 450 * i) text(frame, x, y + 2 + i, spin, S.sky)
        return
      }
      text(frame, x, y + 2 + i, r.ok ? "✓" : "!", r.ok ? S.ok : S.warn)
      text(frame, x + 2, y + 2 + i, r.label, S.paper)
    })
    if (elapsed > 450 * (state.results.length + 1)) {
      if (state.step !== "done") state.step = "done"
      const ny = y + 3 + state.results.length
      text(frame, x, ny, "Abre la bóveda en Obsidian. Si ya estaba abierta, recarga los complementos", S.mist)
      text(frame, x, ny + 1, "o reinicia Obsidian. Si está en modo restringido, actívalo en", S.mist)
      text(frame, x, ny + 2, "Configuración → Complementos de la comunidad.", S.mist)
      text(frame, x, ny + 4, "enter para salir", S.lift)
    }
  } else if (state.step === "error") {
    text(frame, x, y, "No pude instalarlo", S.err)
    text(frame, x, y + 2, state.problem, S.paper, box)
    text(frame, x, y + 4, "esc vuelve · ctrl+c sale", S.lift)
  }

  progress(frame, box)
}

const app = process.env.TUI_TEST ? { redraw() {} } : runApp({
  view,
  theme,
  fps: 30,
  keys: (key) => {
    if (key.name === "escape") {
      if (state.step === "custom" || state.step === "review" || state.step === "error") return go("vault"), true
      if (state.step === "vault") return go("welcome"), true
    }
    if (key.name === "enter" && state.step === "done") process.exit(0)
    return false
  },
})
export { view, state, install }
