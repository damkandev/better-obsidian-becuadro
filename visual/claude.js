// CLI falso de Claude para el Obsidian oculto: responde lo mismo siempre, sin gastar suscripción ni tocar nada fuera de la bóveda.
import { copyFileSync } from "node:fs"
import { join } from "node:path"

const args = process.argv.slice(2), mensaje = args.at(-1) ?? ""
const out = o => process.stdout.write(JSON.stringify(o) + "\n")
const usar = (name, input) => out({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } })
const leer = ruta => usar("Read", { file_path: join(process.cwd(), ruta) })
const texto = text => {
  out({ type: "stream_event", event: { type: "content_block_start", content_block: { type: "text" } } })
  out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } })
}

if (args[0] === "mcp") {
  console.log(`claude.ai Google Sheets: https://ejemplo.com/mcp - ✔ Connected
claude.ai Linear: https://ejemplo.com/mcp - ✔ Connected
claude.ai Slack: https://ejemplo.com/mcp - ! Needs authentication
blender: uv run blender-mcp - - Not checked (folder not trusted)
roto: https://ejemplo.com/mcp - ✘ Failed to connect`)
  process.exit()
}

const VOLUNTARIOS = "operacion/reuniones/2026-12-18/2026-12-18_transcripcion-reunion-voluntarios.md"
const COORDINADORA = "operacion/reuniones/2026-12-14/2026-12-14_transcripcion-reunion-coordinadora.md"

out({ type: "system", subtype: "init", session_id: "demo" })
if (/Vamos a armar un pitch/.test(mensaje)) {
  usar("Glob", { pattern: "operacion/**/*.md" })
  leer("operacion/README.md")
  leer("operacion/plantillas/Pitch.md")
  texto("Leí la plantilla y los pitches. Ahora reviso las reuniones, de la más reciente a la más antigua.")
  leer(VOLUNTARIOS)
  leer(COORDINADORA)
  usar("Grep", { pattern: "herramienta|llave|galpón" })
  texto("Encontré tres problemas que ningún pitch cubre, de más a menos evidencia; elige uno y escribo la nota.\n\n```opciones\n" + JSON.stringify([
    { titulo: "Guía de la segunda semana", problema: "Los voluntarios nuevos se van después de la segunda semana y nadie sabe por qué.", evidencia: "Ocho de los doce voluntarios con los que habló Valentina no sabían qué hacer. Tomás explica lo mismo cada sábado.", fuentes: [VOLUNTARIOS, COORDINADORA] },
    { titulo: "Préstamo de herramientas con registro", problema: "Las palas y carretillas se prestan sin anotar quién se las llevó.", evidencia: "La carretilla grande se perdió tres veces en el mes.", fuentes: [COORDINADORA] },
    { titulo: "Acceso al galpón sin depender de una sola llave", problema: "Una sola persona tiene la llave y, si no está, la huerta no abre.", evidencia: "El jueves la huerta La Florida no abrió por eso.", fuentes: [VOLUNTARIOS] },
  ], null, 2) + "\n```")
} else if (/^Dime cómo resolverías/.test(mensaje)) {
  leer(COORDINADORA)
  const nota = "operacion/pitches/Guía del primer día para voluntarios.md", fuente = "([[2026-12-14_transcripcion-reunion-coordinadora|reunión del 14/12]])"
  const propuestas = [{
    texto: "Un encargado por huerta",
    conserva: "ambas",
    opinion: "Mantendría la idea de una persona a cargo, porque sin ella la lista se desactualiza. Pero hoy solo Marta conoce las tareas, así que partiría con ella y una huerta.",
    cambios: [{ antes: "Un encargado por huerta mantiene al día la lista de tareas.", despues: "Marta mantiene al día la lista de tareas de la primera huerta. Falta validar con ella quién la reemplaza en las demás." }],
    log: `Claude (Valentina Soto) — La lista parte con Marta en una huerta, porque hoy solo ella conoce las tareas ${fuente}.`,
  }, {
    texto: "en el celular y en un cartel en la huerta",
    conserva: "fuentes",
    opinion: "Partiría solo con el cartel. Marta habló de una lista por huerta, no de una copia en el celular.",
    cambios: [{ antes: "en el celular y en un cartel en la huerta", despues: "en un cartel en la huerta" }],
    log: `Claude (Valentina Soto) — La guía parte solo en un cartel, porque nadie pidió la copia en el celular ${fuente}.`,
  }, {
    texto: "varios se van después de la segunda semana",
    conserva: "pitch",
    opinion: "Dejaría el texto igual: Diego lo contó en la reunión del 18/12.",
    cambios: [],
    log: "Claude (Valentina Soto) — Se mantiene que varios se van después de la segunda semana, aunque la cifra no esté medida.",
  }]
  for (const p of propuestas) if (mensaje.split("Esto ya está decidido")[0].includes(p.texto)) texto("```resolucion\n" + JSON.stringify({ nota, ...p }, null, 2) + "\n```")
} else if (/^Contrasta el pitch/.test(mensaje)) {
  leer(VOLUNTARIOS)
  leer(COORDINADORA)
  usar("Grep", { pattern: "cartel|celular|lista" })
  const marta = (cita, hora) => ({ cita, quien: "Marta", hora, fuente: COORDINADORA })
  texto("```contraste\n" + JSON.stringify({
    nota: "operacion/pitches/Guía del primer día para voluntarios.md",
    sin_leer: ["Grupo de WhatsApp de la huerta: sin acceso"],
    puntos: [
      { texto: "en el celular y en un cartel en la huerta", veredicto: "parte", choca: "Nadie pidió dos lugares. Es una propuesta nuestra.", contra: [], favor: [marta("una lista de tareas por huerta ayudaría", "10:06:02")], queda: "Decir que el lugar es propuesta y preguntarle a Marta." },
      { texto: "Un encargado por huerta", veredicto: "no", choca: "Hoy solo Marta sabe las tareas, y no consta que haya encargados.", contra: [marta("Hoy está todo en mi cabeza.", "10:06:02"), marta("Cada huerta tiene su encargado.", "10:07:00")], favor: [], queda: "Partir con una huerta, con Marta a cargo de la lista." },
      { texto: "varios se van después de la segunda semana", veredicto: "si", choca: "La cifra no está medida.", contra: [], favor: [{ cita: "Y varios se fueron después de la segunda semana. […] nadie les explicó cómo funciona el turno.", quien: "Diego", hora: "18:02:20", fuente: VOLUNTARIOS }], queda: "Se mantiene." },
    ],
  }, null, 2) + "\n```\n\nNecesito que decidas dónde va la guía y quién mantiene la lista.")
} else if (/Elijo la opción/.test(mensaje)) {
  const nota = "operacion/pitches/Guía de la segunda semana.md"
  usar("Write", { file_path: join(process.cwd(), nota) })
  copyFileSync("operacion/plantillas/Pitch.md", nota)
  texto(`Creé el borrador en \`${nota}\`, en estado shaping y sin commit. La solución es un bosquejo, y las dudas quedaron como preguntas.

\`\`\`preguntas
¿Dónde ve la guía el voluntario nuevo? | En el celular | En un cartel en la huerta | En ambos
¿Quién mantiene al día la lista de tareas de cada huerta? | Marta | Un encargado por huerta
¿Cómo funciona hoy un turno, desde que el voluntario llega hasta que se va?
\`\`\``)
} else {
  usar("Glob", { pattern: "operacion/tareas/*.md" })
  usar("Grep", { pattern: "estado: (cooking|no comenzado)" })
  texto(`Para que **Los vecinos reservan su parcela desde el celular** quede listo faltan dos tareas:

- [[Pantalla para elegir huerta y parcela]]: Valentina Soto, en curso.
- [[Aprobar reservas desde el panel]]: Tomás Fuentes, en revisión.

La prueba usa \`operacion/tareas\` y va al final:

| Tarea | Estado |
| --- | --- |
| Avisar por correo | sin comenzar |
| Probar con tres vecinos | sin comenzar |

> La más atrasada es el aviso por correo.`)
}
out({ type: "result", is_error: false })
