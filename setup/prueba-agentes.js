// Traduce líneas reales de las CLIs a eventos del chat: node setup/prueba-agentes.js
import assert from "node:assert/strict"
import { argumentos, conBorradores, leerIntegraciones, conCitas, leer, leerBorradores, leerOpciones, leerPreguntas, paso, respuestas } from "../src/agentes.ts"

const claude = (o) => leer("claude", JSON.stringify(o))
const codex = (o) => leer("codex", JSON.stringify(o))

assert.deepEqual(claude({ type: "system", subtype: "init", session_id: "s1" }), [{ tipo: "sesion", id: "s1" }])
assert.deepEqual(claude({ type: "stream_event", event: { type: "content_block_start", content_block: { type: "text", text: "" } } }), [{ tipo: "texto", texto: "", nuevo: true }])
assert.deepEqual(claude({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Hola" } } }), [{ tipo: "texto", texto: "Hola" }])
assert.deepEqual(claude({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "…" } } }), [])
assert.deepEqual(claude({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: "/b/nota.md" } }] } }), [{ tipo: "herramienta", texto: "Read /b/nota.md" }])
assert.deepEqual(claude({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command: "ls" } }] } }), [{ tipo: "herramienta", texto: "Bash $ ls" }])
assert.deepEqual(claude({ type: "result", is_error: true, result: "Not logged in" }), [{ tipo: "error", texto: "Not logged in" }])
assert.deepEqual(claude({ type: "result", is_error: false, result: "listo" }), [])
assert.deepEqual(leer("claude", "no es json"), [])

assert.deepEqual(codex({ type: "thread.started", thread_id: "t1" }), [{ tipo: "sesion", id: "t1" }])
assert.deepEqual(codex({ type: "item.completed", item: { type: "agent_message", text: "Listo." } }), [{ tipo: "texto", texto: "Listo.", nuevo: true }])
assert.deepEqual(codex({ type: "item.completed", item: { type: "command_execution", command: "/bin/zsh -lc 'cat nota.md'" } }), [{ tipo: "herramienta", texto: "$ cat nota.md" }])
assert.deepEqual(codex({ type: "item.completed", item: { type: "command_execution", command: `/bin/zsh -lc "printf '%s' chao > b.md"` } }), [{ tipo: "herramienta", texto: "$ printf '%s' chao > b.md" }])
assert.deepEqual(codex({ type: "item.completed", item: { type: "file_change", changes: [{ path: "a.md", kind: "add" }] } }), [{ tipo: "herramienta", texto: "Edit a.md" }])
assert.deepEqual(codex({ type: "item.started", item: { type: "command_execution", command: "ls" } }), [])
assert.deepEqual(codex({ type: "turn.failed", error: { message: "usage limit" } }), [{ tipo: "error", texto: "usage limit" }])

// El mensaje va después de «--»: uno que empiece con guion no se lee como opción.
assert.deepEqual(argumentos("claude", "-hola", "s1").slice(-4), ["--resume", "s1", "--", "-hola"])
assert.deepEqual(argumentos("codex", "hola", "t1").slice(0, 3), ["exec", "resume", "t1"])
// Cada acceso pide sus permisos, también al retomar; el mensaje sigue al final.
assert.ok(argumentos("claude", "hola", "s1").join(" ").includes("--permission-mode bypassPermissions --resume"))
assert.ok(argumentos("claude", "hola", undefined, "notas").includes("acceptEdits"))
const sinGit = argumentos("claude", "-hola", "s1", "sin-git")
assert.ok(sinGit.includes("Bash(git * push*)") && sinGit.slice(-4).join(" ") === "--resume s1 -- -hola")
assert.ok(argumentos("codex", "hola", "t1").includes("--dangerously-bypass-approvals-and-sandbox"))
assert.ok(argumentos("codex", "hola", "t1", "sin-git").includes("sandbox_workspace_write.network_access=true"))
assert.ok(!argumentos("codex", "hola", undefined, "notas").join(" ").includes("network"))

// Los fragmentos seleccionados van citados, con su nota y líneas, antes del comentario.
assert.equal(conCitas("ojo", [{ ruta: "a/b.md", desde: 3, hasta: 4, texto: "uno\ndos" }]), "Sobre a/b.md, líneas 3-4:\n> uno\n> dos\n\nojo")
assert.equal(conCitas("ojo", [{ ruta: "b.md", desde: 7, hasta: 7, texto: "x" }]), "Sobre b.md, línea 7:\n> x\n\nojo")
assert.equal(conCitas("solo", []), "solo")

// Las preguntas del bloque ```preguntas: una por línea, con sugerencias tras « | »; viñetas y números se quitan.
assert.deepEqual(leerPreguntas("1. ¿Quién agenda? | El cliente | Nosotros\n\n- ¿Cuántas a la semana?\n"), [
  { pregunta: "¿Quién agenda?", opciones: ["El cliente", "Nosotros"] },
  { pregunta: "¿Cuántas a la semana?", opciones: [] },
])
assert.deepEqual(leerPreguntas("¿Qué café pides? Espresso | Cortado"), [{ pregunta: "¿Qué café pides?", opciones: ["Espresso", "Cortado"] }])
assert.equal(respuestas([["¿Quién agenda?", "Nosotros"], ["¿Cuántas?", "20"]]), "¿Quién agenda?\n→ Nosotros\n\n¿Cuántas?\n→ 20")

// Las opciones llegan como JSON; mientras el bloque está a medias no hay fichas.
assert.equal(leerOpciones('[{"titulo": "A", "fuen'), null)
assert.deepEqual(leerOpciones('[{"titulo": "A", "problema": "p", "fuentes": ["r/x.md"]}, {"problema": "sin título"}]'), [
  { titulo: "A", problema: "p", evidencia: "", fuentes: ["r/x.md"] },
])

// Cada herramienta se lee como un paso de la animación.
assert.deepEqual(paso("Read operacion/reuniones/a.md"), { tipo: "leer", archivos: ["operacion/reuniones/a.md"], detalle: "" })
assert.deepEqual(paso("Grep agend|recordat"), { tipo: "buscar", archivos: [], detalle: "agend|recordat" })
assert.deepEqual(paso("Bash $ cd operacion && ls -la pitches/ && find reuniones -type f | sort -r"),
  { tipo: "listar", archivos: ["operacion/pitches", "operacion/reuniones"], detalle: "" })
assert.deepEqual(paso("$ head -n 1 README.md && head -n 1 operacion/README.md"), { tipo: "leer", archivos: ["README.md", "operacion/README.md"], detalle: "" })
assert.deepEqual(paso('Bash $ grep -n -i "agenda" operacion/x.md | cut -c1-400'), { tipo: "buscar", archivos: ["operacion/x.md"], detalle: "agenda" })
assert.deepEqual(paso("Skill"), { tipo: "otro", archivos: [], detalle: "Skill" })
assert.deepEqual(paso("Bash $ wc -c a.md"), { tipo: "otro", archivos: [], detalle: "comando" })

// Los borradores entran y salen de su sección de .git/info/exclude sin tocar lo demás.
const base = "/.obsidian/plugins/*\n# nota\n"
const raro = "operacion/pitches/¿Quién [agenda]? #1 *ya*.md"
const con = conBorradores(base, ["operacion/pitches/B.md", raro])
assert.ok(con.startsWith(base))
assert.deepEqual(leerBorradores(con), [raro, "operacion/pitches/B.md"].sort())
assert.equal(conBorradores(conBorradores(con, ["operacion/pitches/B.md"]), []), base)
assert.deepEqual(leerBorradores(base), [])

// Integraciones: se limpia el prefijo, se juntan duplicados con el mejor estado y se omiten las no configuradas.
const lista = [
  "Checking MCP server health…", "",
  "claude.ai Google Sheets: https://sheetsmcp.googleapis.com/mcp/v1 - ✔ Connected",
  "claude.ai Linear: https://mcp.linear.app/mcp - ✔ Connected",
  "claude.ai Slack: https://mcp.slack.com/mcp - ! Needs authentication",
  "plugin:design:linear: https://mcp.linear.app/mcp (HTTP) - ! Needs authentication",
  "plugin:design:gmail:  (HTTP) - - Not configured",
  "blender: uv --directory /x run blender-mcp - - Not checked (folder not trusted; run `claude` here)",
].join("\n")
assert.deepEqual(leerIntegraciones("claude", lista), [
  { nombre: "blender", estado: "local" }, { nombre: "Google Sheets", estado: "lista" },
  { nombre: "Linear", estado: "lista" }, { nombre: "Slack", estado: "falta-sesion" },
])
assert.deepEqual(leerIntegraciones("codex", '[{"name":"hilo","enabled":true,"auth_status":"unsupported"},{"name":"x","enabled":false}]'), [{ nombre: "hilo", estado: "lista" }])

console.log("agentes: ok")
