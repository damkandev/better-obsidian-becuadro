// Traduce líneas reales de las CLIs a eventos del chat: node setup/prueba-agentes.js
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { aplicar, argumentos, buscar, comprobar, conBorradores, contrastes, enElRepo, enNota, fechaDe, haceCuanto, leerContraste, masReciente, lineaDe, lineaDeLog, leerIntegraciones, conCitas, leer, leerBorradores, leerOpciones, leerPreguntas, leerResolucion, resoluciones, paso, respuestas, traer } from "../src/agentes.ts"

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

// El contraste llega como JSON; mientras el bloque está a medias no hay nada que mostrar.
assert.equal(leerContraste('{"nota": "p.md", "pun'), null)
assert.equal(leerContraste('[1]'), null)
const punto = { texto: "un cartel", veredicto: "no", choca: "c", contra: [{ cita: "x", quien: "Marta", hora: "10:00", fuente: "r.md", fecha: "2026-12-14" }], favor: [], queda: "q" }
assert.deepEqual(leerContraste(JSON.stringify({ nota: "p.md", sin_leer: ["Chat: sin acceso"], puntos: [punto, { choca: "sin texto" }, { texto: "raro", veredicto: "quizás", favor: [{ quien: "sin cita" }] }] })), {
  nota: "p.md", sinLeer: ["Chat: sin acceso"],
  puntos: [punto, { texto: "raro", veredicto: "parte", choca: "", contra: [], favor: [], queda: "" }],
})
// De una respuesta completa salen solo los bloques terminados y bien escritos.
const respuesta = 'Listo.\n\n```contraste\n{"nota": "a.md", "puntos": []}\n```\n\n```preguntas\n¿Sí?\n```\n```contraste\n{"nota": "b.md"'
assert.deepEqual(contrastes(respuesta), [{ nota: "a.md", sinLeer: [], puntos: [] }])

// De cuándo es cada cita: la línea del Log manda, después el nombre del archivo, su propiedad «fecha» y, si no hay archivo, lo que dijo el agente.
const de = (fuente, fecha) => ({ cita: "x", quien: "", hora: "", fuente, ...(fecha ? { fecha } : {}) })
const conLog = "---\nfecha: 2026-12-01\n---\n\nx\n\n# Log\n\n- 15/12/2026 · Ana — x\n- 3/1/2027 — y\n"
assert.equal(fechaDe(de("r/2026-12-14/2026-12-18_reunion.md"), "x", 1), "2026-12-18")
assert.equal(fechaDe(de("r/2026-12-14/nota.md"), "x", 1), "2026-12-14")
assert.equal(fechaDe(de("p/2026-12-08.md"), conLog, 9), "2026-12-15")
assert.equal(fechaDe(de("p/a.md"), conLog, 10), "2027-01-03")
assert.equal(fechaDe(de("p/a.md"), conLog, 5), "2026-12-01")
assert.equal(fechaDe(de("p/a.md"), "sin fecha", 1), null)
assert.equal(fechaDe(de("https://x.cl", "2026-12-20"), null, null), "2026-12-20")
assert.equal(fechaDe(de("https://x.cl/2026-12-20", "ayer"), null, null), null)
const hoy = new Date(2027, 0, 2, 1, 0)
assert.deepEqual(["2027-01-02", "2027-01-01", "2026-12-28", "2026-12-19", "2026-12-04", "2026-10-30", "2027-01-05"].map(f => haceCuanto(f, hoy)),
  ["hoy", "ayer", "hace 5 días", "hace 14 días", "hace 29 días", "hace 2 meses", ""])
// Lo más reciente primero; en el mismo día manda la hora, y lo que no tiene fecha va al final.
assert.deepEqual([["", "9:00", null], ["", "9:05", "2026-12-15"], ["", "", "2026-12-01"], ["", "18:00", "2026-12-15"]].map(([, hora, fecha]) => ({ hora, fecha })).sort(masReciente).map(c => c.hora || c.fecha),
  ["18:00", "9:05", "2026-12-01", "9:00"])

// El código del mismo repositorio se lee aquí, venga como ruta o como enlace de GitHub. Nada oculto ni fuera de la carpeta.
assert.equal(enElRepo("https://github.com/a/b/blob/main/app/src/lista%20uno.tsx#L10-L12"), "app/src/lista uno.tsx")
assert.equal(enElRepo("app/src/lista.tsx:10"), "app/src/lista.tsx")
for (const no of ["https://github.com/a/b/issues/1", "https://x.cl/a.html", "../otro/a.ts", "/etc/hosts", "app/.env", "https://github.com/a/b/blob/main/.env", "Discord", ""]) assert.equal(enElRepo(no), null, no)

// La resolución que postula el agente: qué conserva, su opinión y los cambios exactos.
const resolucion = { nota: "p.md", texto: "un cartel", conserva: "ambas", opinion: "o", cambios: [{ antes: "un cartel", despues: "" }] }
assert.equal(leerResolucion('{"nota": "p.md"'), null)
assert.equal(leerResolucion('{"nota": "p.md", "opinion": "sin texto"}'), null)
assert.deepEqual(leerResolucion(JSON.stringify({ ...resolucion, cambios: [...resolucion.cambios, { despues: "sin antes" }, { antes: "a" }] })), resolucion)
assert.equal(leerResolucion(JSON.stringify({ ...resolucion, conserva: "otra" })).conserva, "ambas")
assert.deepEqual(resoluciones("```resolucion\n" + JSON.stringify(resolucion) + "\n```\n```resolucion\n{"), [resolucion])
// Guardada en su punto, sobrevive a cerrar Obsidian, igual que la aprobación.
const { nota: _n, texto: _t, ...propuesta } = resolucion
const resuelto = { ...punto, resolucion: propuesta, resuelto: true }
assert.deepEqual(leerContraste(JSON.stringify({ nota: "p.md", puntos: [resuelto] })).puntos, [resuelto])

// Al aprobar, la decisión queda en el Log: con la fecha de hoy, en una línea, después de la última.
const el29 = new Date(2026, 11, 29, 23, 30)
assert.equal(lineaDeLog("Claude (Ana) — Decidí\n  esto.", el29), "- 29/12/2026 · Claude (Ana) — Decidí esto.")
assert.equal(lineaDeLog("- 1/1/2020 · Claude — x", el29), "- 29/12/2026 · Claude — x")
assert.equal(aplicar("# A\n\nuno\n\n# Log\n\n- a\n- b\n\n", [{ antes: "uno", despues: "dos" }], "- c"), "# A\n\ndos\n\n# Log\n\n- a\n- b\n- c\n\n")
assert.equal(aplicar("uno\n\n## Log\n\n- a\n\n## Otra\n\nx\n", [], "- c"), "uno\n\n## Log\n\n- a\n- c\n\n## Otra\n\nx\n")
assert.equal(aplicar("uno\n\n# Log\n", [], "- c"), "uno\n\n# Log\n\n- c\n")
assert.equal(aplicar("uno", [{ antes: "uno", despues: "dos" }], "- c"), "dos\n\n# Log\n\n- c\n")
assert.equal(aplicar("uno\n\n# Log\n\n- a\n", [{ antes: "no está", despues: "" }], "- c"), null)
assert.equal(leerResolucion(JSON.stringify({ ...resolucion, log: "Claude — x" })).log, "Claude — x")
assert.equal(leerContraste(JSON.stringify({ puntos: [{ ...resuelto, cuando: "2026-12-29T14:05:00" }] })).puntos[0].cuando, "2026-12-29T14:05:00")

// Un comentario puede llevar contexto que la persona no ve; va una vez, al final.
assert.equal(conCitas("ojo", [{ ruta: "b.md", desde: 7, hasta: 7, texto: "x", contexto: "C" }, { ruta: "b.md", desde: 8, hasta: 8, texto: "y", contexto: "C" }]), "Sobre b.md, línea 7:\n> x\n\nSobre b.md, línea 8:\n> y\n\nojo\n\nC")

// Lo que está fuera de la bóveda lo comprueba el agente con sus herramientas; al resolver, actualiza sus citas y no toca las demás.
const web = { cita: "x", quien: "", hora: "", fuente: "https://x.cl" }
assert.deepEqual(leerContraste(JSON.stringify({ puntos: [{ texto: "t", contra: [{ ...web, comprobada: true }, { ...web, comprobada: false }, { ...web, comprobada: "sí" }] }] })).puntos[0].contra,
  [{ ...web, comprobada: true }, { ...web, comprobada: false }, web])
const conFuera = leerResolucion(JSON.stringify({ ...resolucion, fuera: [{ fuente: "https://x.cl", cita: "x", comprobada: true, fecha: "2026-12-20" }, { cita: "sin fuente", comprobada: true }, { fuente: "https://x.cl", cita: "y" }] }))
assert.deepEqual(conFuera.fuera, [{ fuente: "https://x.cl", cita: "x", comprobada: true, fecha: "2026-12-20" }])
assert.deepEqual(comprobar([web, { ...web, cita: "z" }, { ...web, fuente: "r.md" }], conFuera.fuera), [{ ...web, comprobada: true, fecha: "2026-12-20" }, { ...web, cita: "z" }, { ...web, fuente: "r.md" }])
assert.deepEqual(comprobar([web]), [web])

// Los cambios se aplican tal cual y todos juntos; si uno no calza, está repetido, se cruza con otro o cae en las propiedades o el Log, ninguno.
const nota = "---\nproblema: uno\n---\n\n- **Dos:** tres.\n- cuatro cuatro\n\n# Log\n\n- cinco\n"
assert.equal(aplicar(nota, [{ antes: "- **Dos:** tres.", despues: "- **Dos:** seis." }]), nota.replace("tres", "seis"))
assert.equal(aplicar(nota, [{ antes: "- cuatro cuatro\n", despues: "" }, { antes: "tres", despues: "$& ocho" }]), nota.replace("- cuatro cuatro\n", "").replace("tres", () => "$& ocho"))
assert.equal(aplicar(nota, []), nota)
for (const antes of ["no está", "cuatro", "problema: uno", "- cinco"]) assert.equal(aplicar(nota, [{ antes: "tres", despues: "x" }, { antes, despues: "x" }]), null)
assert.equal(aplicar(nota, [{ antes: "**Dos:** tres", despues: "x" }, { antes: "tres.", despues: "x" }]), null)

// Un fragmento se encuentra aunque cambien los espacios, los saltos, las mayúsculas o las marcas de Markdown; las posiciones son del original.
const doc = "# T\n\n- **La guía** va en un\n  cartel y en el celular.\n> Otra línea"
const [desde, hasta] = buscar(doc, "la guía va en un cartel")
assert.equal(doc.slice(desde, hasta), "La guía** va en un\n  cartel")
assert.equal(buscar(doc, "no está"), null)
assert.equal(buscar(doc, " ** "), null)
// En una nota se busca entre las propiedades y el Log, que repiten frases del pitch.
const pitch = "---\nproblema: Nadie sabe regar\n---\n\n# Problema\n\nNadie sabe regar.\n\n# Log\n\n- Marta queda a cargo.\n"
assert.equal(enNota(pitch, "nadie sabe regar")[0], pitch.lastIndexOf("Nadie"))
assert.equal(enNota(pitch, "Marta queda a cargo"), null)
assert.equal(enNota("Nadie sabe regar", "sabe")[0], 6)
// La cita da su línea; los cortes «[…]» exigen cada parte, en orden.
assert.equal(lineaDe(doc, "Otra línea"), 5)
assert.equal(lineaDe(doc, "La guía […] en el celular"), 3)
assert.equal(lineaDe(doc, "en el celular … La guía"), null)
assert.equal(lineaDe(doc, "La guía va en un poste"), null)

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

// «Subir» con el repositorio adelantado: trae lo ajeno sin tocar lo que está sin commit, y si choca deja todo igual.
{
  const base = mkdtempSync(join(tmpdir(), "bq-traer-"))
  const en = (quien) => (args) => execFileSync("git", ["-c", "user.name=x", "-c", "user.email=x@x", ...args], { cwd: join(base, quien), encoding: "utf8", stdio: "pipe" })
  const escribir = (quien, nota, texto) => writeFileSync(join(base, quien, nota), texto)
  const guardar = (quien, nota, texto) => { escribir(quien, nota, texto); en(quien)(["add", nota]); en(quien)(["commit", "-qm", nota]) }
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(base, "repo")])
  execFileSync("git", ["clone", "-q", join(base, "repo"), join(base, "yo")], { stdio: "pipe" })
  en("yo")(["checkout", "-qB", "main"])
  guardar("yo", "a.md", "a\n"); guardar("yo", "b.md", "b\n"); en("yo")(["push", "-qu", "origin", "main"])
  execFileSync("git", ["clone", "-q", join(base, "repo"), join(base, "otra")])
  const git = async (args) => en("yo")(args), existe = (ruta) => existsSync(join(base, "yo", ruta))

  guardar("otra", "c.md", "c\n"); en("otra")(["push", "-q"])
  guardar("yo", "a.md", "a2\n"); escribir("yo", "b.md", "sin commit\n")
  assert.throws(() => en("yo")(["push", "-q"])) // el caso que fallaba
  assert.equal(await traer(git, existe), true); en("yo")(["push", "-q"])
  assert.equal(await traer(git, existe), false) // ya está al día
  assert.equal(readFileSync(join(base, "yo", "c.md"), "utf8"), "c\n")
  assert.equal(readFileSync(join(base, "yo", "b.md"), "utf8"), "sin commit\n")

  en("otra")(["pull", "-q"]); guardar("otra", "a.md", "de otra\n"); en("otra")(["push", "-q"])
  guardar("yo", "a.md", "mío\n")
  await assert.rejects(traer(git, existe), /choca .* en «a»\./)
  assert.equal(readFileSync(join(base, "yo", "a.md"), "utf8"), "mío\n")
  assert.equal(readFileSync(join(base, "yo", "b.md"), "utf8"), "sin commit\n")
  assert.equal(en("yo")(["status", "--porcelain"]), " M b.md\n")

  // Una unión empezada en la terminal no se deshace.
  assert.throws(() => en("yo")(["merge", "-q", "@{u}"]))
  escribir("yo", "a.md", "resuelto a mano\n")
  await assert.rejects(traer(git, existe), /a medias/)
  assert.equal(readFileSync(join(base, "yo", "a.md"), "utf8"), "resuelto a mano\n")
  en("yo")(["merge", "--abort"])

  // Un archivo ignorado con el mismo nombre que uno que llega: git lo pisaría sin avisar.
  en("yo")(["reset", "-q", "--hard", "HEAD~1"]); en("yo")(["merge", "-q", "@{u}"])
  guardar("otra", "ñandú.md", "de otra\n"); en("otra")(["push", "-q"])
  writeFileSync(join(base, "yo", ".git/info/exclude"), "ñandú.md\n"); escribir("yo", "ñandú.md", "borrador\n")
  await assert.rejects(traer(git, existe), /en «ñandú»/)
  assert.equal(readFileSync(join(base, "yo", "ñandú.md"), "utf8"), "borrador\n")
  rmSync(join(base, "yo", "ñandú.md")); assert.equal(await traer(git, existe), true)

  // Una nota sin commit que también cambió en el repositorio: git se niega antes de unir y el aviso la nombra.
  guardar("otra", "ñandú.md", "de otra 2\n"); en("otra")(["push", "-q"]); escribir("yo", "ñandú.md", "mío\n")
  await assert.rejects(traer(git, existe), /en «ñandú»/)
  assert.equal(readFileSync(join(base, "yo", "ñandú.md"), "utf8"), "mío\n")
  en("yo")(["checkout", "-q", "--", "ñandú.md"]); assert.equal(await traer(git, existe), true); en("yo")(["push", "-q"])

  // Solo avanzar, como lo hace el plugin por su cuenta: trae lo nuevo, pero si hay commits sin subir no mezcla nada.
  en("otra")(["pull", "-q"]); guardar("otra", "d.md", "d\n"); en("otra")(["push", "-q"]); escribir("yo", "b.md", "sin commit\n")
  assert.equal(await traer(git, existe, true), true)
  assert.equal(readFileSync(join(base, "yo", "d.md"), "utf8"), "d\n"); assert.equal(readFileSync(join(base, "yo", "b.md"), "utf8"), "sin commit\n")
  guardar("otra", "e.md", "e\n"); en("otra")(["push", "-q"]); guardar("yo", "a.md", "sin subir\n")
  const mio = en("yo")(["rev-parse", "HEAD"])
  assert.equal(await traer(git, existe, true), false)
  assert.equal(en("yo")(["rev-parse", "HEAD"]), mio); assert.equal(existe("e.md"), false)
  // Y una nota con cambios sin commit que también cambió allá no se pisa.
  assert.equal(await traer(git, existe), true); en("yo")(["push", "-q"]); en("otra")(["pull", "-q"])
  guardar("otra", "b.md", "de otra\n"); en("otra")(["push", "-q"])
  await assert.rejects(traer(git, existe, true), /en «b»/)
  assert.equal(readFileSync(join(base, "yo", "b.md"), "utf8"), "sin commit\n")
  rmSync(base, { recursive: true, force: true })
}

console.log("agentes: ok")
