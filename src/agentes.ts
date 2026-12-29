// Habla con las CLIs de Claude Code y Codex, que usan la suscripción con la que la persona inició sesión.
// Sin imports de Obsidian, para probarlo con node: setup/prueba-agentes.js

export type Proveedor = "claude" | "codex";

export type Evento =
  | { tipo: "sesion"; id: string }
  | { tipo: "texto"; texto: string; nuevo?: boolean }
  | { tipo: "herramienta"; texto: string }
  | { tipo: "error"; texto: string };

// Un fragmento de una nota que la persona seleccionó para comentarlo en el chat.
export type Cita = { ruta: string; desde: number; hasta: number; texto: string };

export const lineas = (c: Cita) => (c.desde === c.hasta ? `línea ${c.desde}` : `líneas ${c.desde}-${c.hasta}`);

// Cada fragmento va citado con su nota y sus líneas, antes del comentario.
export function conCitas(comentario: string, citas: Cita[]): string {
  const bloques = citas.map(c => `Sobre ${c.ruta}, ${lineas(c)}:\n${c.texto.split("\n").map(l => `> ${l}`).join("\n")}`);
  return [...bloques, comentario].join("\n\n");
}

// Preguntas que el chat escribe en un bloque ```preguntas: una por línea, con respuestas sugeridas tras « | ».
export type Pregunta = { pregunta: string; opciones: string[] };

export const leerPreguntas = (fuente: string): Pregunta[] =>
  fuente.split("\n").map(l => l.replace(/^\s*(?:[-*]|\d+[.)])\s+/, "").trim()).filter(Boolean).map(l => {
    let [pregunta, ...opciones] = l.split("|").map(t => t.trim());
    // Si falta el « | » tras la pregunta, lo que sigue al «?» es la primera sugerencia.
    const pegada = opciones.length ? pregunta.match(/^(.*\?)\s+(.+)$/) : null;
    if (pegada) [pregunta, opciones] = [pegada[1], [pegada[2], ...opciones]];
    return { pregunta, opciones: opciones.filter(Boolean) };
  });

// Las respuestas vuelven al chat como pares de pregunta y respuesta.
export const respuestas = (pares: [string, string][]) => pares.map(([p, r]) => `${p}\n→ ${r}`).join("\n\n");

// Opciones de pitch que el chat propone en un bloque ```opciones (JSON). Mientras llega incompleto, null.
export type Opcion = { titulo: string; problema: string; evidencia: string; fuentes: string[] };

export function leerOpciones(fuente: string): Opcion[] | null {
  let datos: any;
  try { datos = JSON.parse(fuente); } catch { return null; }
  if (!Array.isArray(datos)) return null;
  return datos.filter(o => o?.titulo).map(o => ({
    titulo: String(o.titulo),
    problema: String(o.problema ?? ""),
    evidencia: String(o.evidencia ?? ""),
    fuentes: Array.isArray(o.fuentes) ? o.fuentes.map(String) : [],
  }));
}

// Qué hace una herramienta, para la animación de la página: leer, listar, buscar o escribir, y sobre qué archivos.
export type Paso = { tipo: "leer" | "listar" | "buscar" | "escribir" | "otro"; archivos: string[]; detalle: string };

const LEEN = ["cat", "head", "tail", "sed", "less", "nl"];
const LISTAN = ["ls", "find", "tree"];
const BUSCAN = ["grep", "rg"];

export function paso(texto: string): Paso {
  const [nombre = "", ...resto] = texto.trim().split(" ");
  const arg = resto.join(" ");
  if (nombre === "Read") return { tipo: "leer", archivos: [arg], detalle: "" };
  if (nombre === "Write" || nombre === "Edit") return { tipo: "escribir", archivos: [arg], detalle: "" };
  if (nombre === "Grep") return { tipo: "buscar", archivos: [], detalle: arg };
  if (nombre === "Glob") return { tipo: "listar", archivos: [], detalle: arg };
  const comando = texto.trim().replace(/^(Bash )?\$ /, "");
  if (comando === texto.trim()) return { tipo: "otro", archivos: [], detalle: nombre };
  // ponytail: entiende los comandos comunes de lectura, listado y búsqueda; uno raro queda como «otro».
  let tipo: Paso["tipo"] = "otro", detalle = "", carpeta = "";
  const archivos: string[] = [];
  for (const parte of comando.split(/&&|\|\||;|\|/)) {
    const [cmd, ...args] = (parte.trim().match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map(w => w.replace(/^['"]|['"]$/g, ""));
    const libres = args.filter(a => !a.startsWith("-") && !/^\d+$/.test(a) && !a.includes("*"));
    const ruta = (a: string) => (carpeta + a).replace(/\/$/, "");
    if (cmd === "cd") { carpeta = libres[0] ? `${libres[0].replace(/\/$/, "")}/` : ""; continue; }
    const este = LEEN.includes(cmd) ? "leer" : LISTAN.includes(cmd) ? "listar" : BUSCAN.includes(cmd) ? "buscar" : null;
    if (!este || (tipo !== "otro" && tipo !== este)) continue;
    tipo = este;
    if (este === "buscar") { detalle ||= libres[0] ?? ""; archivos.push(...libres.slice(1).map(ruta)); }
    else if (cmd === "find") archivos.push(...args.slice(0, args.findIndex(a => a.startsWith("-")) >>> 0).map(ruta));
    else archivos.push(...(este === "leer" ? libres.filter(a => /[./]/.test(a) && !a.startsWith("'")) : libres).map(ruta));
  }
  return { tipo, archivos, detalle: tipo === "otro" ? "comando" : detalle };
}

// Los borradores de pitch van en una sección de .git/info/exclude: git los ignora hasta «Subir».
export const INICIO_BORRADORES = "# Borradores de pitch: solo en este computador hasta «Subir»";
const FIN_BORRADORES = "# Fin de los borradores";

// Una ruta como patrón exacto de gitignore, y de vuelta.
const patron = (ruta: string) => "/" + ruta.replace(/[\\[\]*?!#]/g, "\\$&").replace(/ $/, "\\ ");
const ruta = (linea: string) => linea.slice(1).replace(/\\(.)/g, "$1");

export function leerBorradores(exclude: string): string[] {
  const lineas = exclude.split("\n");
  const desde = lineas.indexOf(INICIO_BORRADORES), hasta = lineas.indexOf(FIN_BORRADORES);
  return desde < 0 || hasta < desde ? [] : lineas.slice(desde + 1, hasta).filter(l => l.startsWith("/")).map(ruta);
}

export function conBorradores(exclude: string, rutas: string[]): string {
  const lineas = exclude.replace(/\n+$/, "").split("\n");
  const desde = lineas.indexOf(INICIO_BORRADORES), hasta = lineas.indexOf(FIN_BORRADORES);
  if (desde >= 0 && hasta > desde) lineas.splice(desde, hasta - desde + 1);
  if (rutas.length) lineas.push(INICIO_BORRADORES, ...[...rutas].sort().map(patron), FIN_BORRADORES);
  return lineas.join("\n") + "\n";
}

// Integraciones (MCP) que ve la CLI, con su estado, para los ajustes.
export type Estado = "lista" | "local" | "falta-sesion" | "error";
export type Integracion = { nombre: string; estado: Estado };
const ORDEN: Estado[] = ["lista", "local", "falta-sesion", "error"];

// claude mcp list: «nombre: comando - ✔ Connected». Codex: codex mcp list --json.
export function leerIntegraciones(proveedor: Proveedor, salida: string): Integracion[] {
  const todas: Integracion[] = [];
  if (proveedor === "claude") {
    for (const linea of salida.split("\n")) {
      const corte = linea.indexOf(": "), estado = linea.slice(linea.lastIndexOf(" - ") + 3);
      if (corte < 0 || !linea.includes(" - ") || estado.includes("Not configured")) continue;
      todas.push({
        nombre: linea.slice(0, corte).replace(/^claude\.ai /, "").replace(/^plugin:[^:]+:/, ""),
        estado: estado.includes("Connected") ? "lista" : estado.includes("Needs auth") ? "falta-sesion" : estado.includes("Not checked") ? "local" : "error",
      });
    }
  } else {
    let datos: any[] = [];
    try { datos = JSON.parse(salida); } catch {}
    for (const s of datos) if (s?.enabled) todas.push({ nombre: String(s.name), estado: s.auth_status === "not_logged_in" ? "falta-sesion" : "lista" });
  }
  // Un mismo servicio puede venir dos veces (conector de claude.ai y plugin): vale el mejor estado.
  const mejor = new Map<string, Integracion>();
  for (const i of todas) {
    const clave = i.nombre.toLowerCase(), otra = mejor.get(clave);
    if (!otra || ORDEN.indexOf(i.estado) < ORDEN.indexOf(otra.estado)) mejor.set(clave, i);
  }
  return [...mejor.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
}

// Qué puede hacer el chat. Se elige en los ajustes del plugin.
export type Acceso = "notas" | "sin-git" | "todo";
export const ACCESOS: Record<Acceso, string> = {
  notas: "Solo leer y editar notas",
  "sin-git": "Todo, menos commit y push",
  todo: "Todo, sin preguntar",
};

// Claude aplica las reglas de bloqueo aun sin pedir permisos; los «*» cubren «git -c … commit» y «git -C . push».
const SIN_GIT = ["Bash(git commit*)", "Bash(git push*)", "Bash(git * commit*)", "Bash(git * push*)"];

// En -p no hay a quién pedir permiso: lo que el acceso no permite se niega solo.
// Codex en workspace-write deja .git de solo lectura, así que tampoco puede hacer commit.
export function argumentos(proveedor: Proveedor, mensaje: string, sesion?: string, acceso: Acceso = "todo"): string[] {
  if (proveedor === "claude") {
    const permisos = acceso === "notas" ? ["--permission-mode", "acceptEdits"]
      : ["--permission-mode", "bypassPermissions", ...(acceso === "sin-git" ? ["--disallowedTools", ...SIN_GIT] : [])];
    return ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
      ...permisos, ...(sesion ? ["--resume", sesion] : []), "--", mensaje];
  }
  // Al retomar, Codex vuelve a solo lectura si no se le repite el sandbox.
  const permisos = acceso === "todo" ? ["--dangerously-bypass-approvals-and-sandbox"]
    : ["-c", 'sandbox_mode="workspace-write"', ...(acceso === "sin-git" ? ["-c", "sandbox_workspace_write.network_access=true"] : [])];
  return ["exec", ...(sesion ? ["resume", sesion] : []), ...permisos, "--json", "--skip-git-repo-check", "--", mensaje];
}

// El primer dato que sirve para mostrar qué hace la herramienta.
const detalle = (entrada: any) =>
  entrada?.command ? `$ ${entrada.command}` : entrada?.file_path ?? entrada?.path ?? entrada?.pattern ?? entrada?.url ?? entrada?.query ?? "";

// Codex envuelve cada comando en «/bin/zsh -lc '…'».
const sinShell = (comando: string) => comando.match(/^\S+ -l?c (['"])([\s\S]*)\1$/)?.[2] ?? comando;

export function leer(proveedor: Proveedor, linea: string): Evento[] {
  let d: any;
  try { d = JSON.parse(linea); } catch { return []; }
  if (proveedor === "claude") {
    if (d.type === "system" && d.subtype === "init") return [{ tipo: "sesion", id: d.session_id }];
    const ev = d.type === "stream_event" ? d.event : null;
    if (ev?.type === "content_block_start" && ev.content_block?.type === "text") return [{ tipo: "texto", texto: "", nuevo: true }];
    if (ev?.delta?.type === "text_delta") return [{ tipo: "texto", texto: ev.delta.text }];
    if (d.type === "assistant") {
      return (d.message?.content ?? []).filter((b: any) => b.type === "tool_use")
        .map((b: any): Evento => ({ tipo: "herramienta", texto: `${b.name} ${detalle(b.input)}`.trim() }));
    }
    if (d.type === "result" && d.is_error) return [{ tipo: "error", texto: String(d.result ?? d.errors?.join("\n") ?? d.subtype) }];
    return [];
  }
  if (d.type === "thread.started") return [{ tipo: "sesion", id: d.thread_id }];
  if (d.type === "turn.failed") return [{ tipo: "error", texto: d.error?.message ?? "Codex no terminó el turno." }];
  if (d.type === "error") return [{ tipo: "error", texto: d.message }];
  if (d.type !== "item.completed") return [];
  const item = d.item;
  switch (item.type) {
    case "agent_message": return [{ tipo: "texto", texto: item.text, nuevo: true }];
    case "command_execution": return [{ tipo: "herramienta", texto: `$ ${sinShell(item.command)}` }];
    case "file_change": return (item.changes ?? []).map((c: any): Evento => ({ tipo: "herramienta", texto: `Edit ${c.path}` }));
    case "mcp_tool_call": return [{ tipo: "herramienta", texto: `${item.server}.${item.tool}` }];
    case "web_search": return [{ tipo: "herramienta", texto: `Buscar ${item.query}` }];
    case "error": return [{ tipo: "error", texto: item.message }];
    default: return [];
  }
}

const choque = (rutas: string[]) => {
  const nombres = rutas.map(r => `«${r.endsWith(".md") ? r.split("/").pop()!.slice(0, -3) : r}»`);
  const resto = nombres.length - 3;
  return new Error(`choca con cambios que subió otra persona en ${nombres.slice(0, 3).join(", ")}${resto > 0 ? ` y ${resto} más` : ""}. Tus notas no se tocaron.`);
};

// Trae lo que subieron otras personas y dice si había algo nuevo. Une en vez de rebasar: así no toca las notas con cambios sin commit.
// Si chocan, deshace la unión y todo queda como estaba. Con `soloAvanzar`, si hay commits sin subir no hace nada: mezclar lo decide la persona.
export async function traer(git: (args: string[]) => Promise<string>, existe: (ruta: string) => boolean, soloAvanzar = false): Promise<boolean> {
  const lista = async (...args: string[]) => (await git([...args, "-z"])).split("\0").filter(Boolean);
  // Una unión a medias, empezada en la terminal, es de la persona: el --abort de abajo la borraría.
  if (await git(["rev-parse", "-q", "--verify", "MERGE_HEAD"]).then(() => true, () => false)) {
    throw new Error("hay una unión a medias en el repositorio. Termínala en la terminal.");
  }
  await git(["fetch"]);
  if ((await git(["rev-list", "--count", "HEAD..@{u}"])).trim() === "0") return false;
  if (soloAvanzar && (await git(["rev-list", "--count", "@{u}..HEAD"])).trim() !== "0") return false;
  // git pisa sin avisar los archivos ignorados, como los borradores o lo que solo está en este computador: lo que llega y ya existe aquí sin seguimiento, choca.
  // En minúsculas: en macOS, una nota que solo cambió de mayúsculas es la misma.
  const seguidos = new Set((await lista("ls-files")).map(r => r.toLowerCase()));
  const pisados = (await lista("diff", "--name-only", "--no-renames", "--diff-filter=A", "HEAD", "@{u}")).filter(r => !seguidos.has(r.toLowerCase()) && existe(r));
  if (pisados.length) throw choque(pisados);
  try {
    await git(soloAvanzar ? ["merge", "--ff-only", "@{u}"] : ["merge", "-m", "Traer los cambios del repositorio", "@{u}"]);
  } catch (e) {
    // Las que chocan quedan marcadas; si git se niega antes de empezar, las nombra con sangría y no hay nada que deshacer.
    const marcadas = await lista("diff", "--name-only", "--diff-filter=U").catch(() => []);
    await git(["merge", "--abort"]).catch(() => {});
    const rutas = [...marcadas, ...[...String((e as any).stderr).matchAll(/^\t(.+)$/gm)].map(m => m[1])];
    throw rutas.length ? choque(rutas) : e;
  }
  return true;
}
