// Habla con las CLIs de Claude Code y Codex, que usan la suscripción con la que la persona inició sesión.
// Sin imports de Obsidian, para probarlo con node: setup/prueba-agentes.js

export type Proveedor = "claude" | "codex";

export type Evento =
  | { tipo: "sesion"; id: string }
  | { tipo: "texto"; texto: string; nuevo?: boolean }
  | { tipo: "herramienta"; texto: string }
  | { tipo: "error"; texto: string };

// Un fragmento de una nota que la persona seleccionó para comentarlo en el chat.
// `contexto` acompaña al mensaje sin mostrarse: lo que el agente necesita para responder sobre ese fragmento.
export type Cita = { ruta: string; desde: number; hasta: number; texto: string; contexto?: string };

export const lineas = (c: Cita) => (c.desde === c.hasta ? `línea ${c.desde}` : `líneas ${c.desde}-${c.hasta}`);

// Cada fragmento va citado con su nota y sus líneas, antes del comentario.
export function conCitas(comentario: string, citas: Cita[]): string {
  const bloques = citas.map(c => `Sobre ${c.ruta}, ${lineas(c)}:\n${c.texto.split("\n").map(l => `> ${l}`).join("\n")}`);
  return [...bloques, comentario, ...new Set(citas.flatMap(c => c.contexto ?? []))].join("\n\n");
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

// El contraste de un pitch con sus fuentes, que el chat escribe en un bloque ```contraste (JSON): por cada choque, las citas
// en contra y a favor, un veredicto y cómo queda el pitch.
export type Veredicto = "si" | "parte" | "no";
export type CitaFuente = { cita: string; quien: string; hora: string; fuente: string; fecha?: string; comprobada?: boolean };
export type Punto = {
  texto: string; veredicto: Veredicto; choca: string; contra: CitaFuente[]; favor: CitaFuente[]; queda: string;
  resolucion?: Propuesta; resuelto?: boolean; cuando?: string; // cuándo se aprobó
};
// Cómo resolvería un punto el agente. Los cambios se aplican solo si la persona los aprueba.
export type Conserva = "pitch" | "fuentes" | "ambas";
export type Cambio = { antes: string; despues: string };
export type Propuesta = { conserva: Conserva; opinion: string; cambios: Cambio[]; log?: string };
// Una cita de fuera de la bóveda que el agente buscó en su fuente con sus herramientas.
export type Fuera = { fuente: string; cita: string; comprobada: boolean; fecha?: string };
export type Resolucion = Propuesta & { nota: string; texto: string; fuera?: Fuera[] };
export type Contraste = { nota: string; sinLeer: string[]; puntos: Punto[] };

// Mientras llega incompleto, null.
export function leerContraste(fuente: string): Contraste | null {
  let d: any;
  try { d = JSON.parse(fuente); } catch { return null; }
  if (!Array.isArray(d?.puntos)) return null;
  const citas = (lista: any): CitaFuente[] => (Array.isArray(lista) ? lista : []).filter(c => c?.cita)
    .map(c => ({ cita: String(c.cita), quien: String(c.quien ?? ""), hora: String(c.hora ?? ""), fuente: String(c.fuente ?? ""), ...(c.fecha ? { fecha: String(c.fecha) } : {}), ...(typeof c.comprobada === "boolean" ? { comprobada: c.comprobada } : {}) }));
  return {
    nota: String(d.nota ?? ""),
    sinLeer: Array.isArray(d.sin_leer) ? d.sin_leer.map(String) : [],
    puntos: d.puntos.filter((p: any) => p?.texto).map((p: any): Punto => ({
      texto: String(p.texto),
      veredicto: p.veredicto === "si" || p.veredicto === "no" ? p.veredicto : "parte",
      choca: String(p.choca ?? ""),
      contra: citas(p.contra),
      favor: citas(p.favor),
      queda: String(p.queda ?? ""),
      ...(p.resolucion ? { resolucion: propuesta(p.resolucion) } : {}),
      ...(p.resuelto ? { resuelto: true } : {}),
      ...(p.cuando ? { cuando: String(p.cuando) } : {}),
    })),
  };
}

// La ruta de una fuente que está en el mismo repositorio que la bóveda, como el código. Sin archivos ocultos ni salidas de la carpeta.
export function enElRepo(fuente: string): string | null {
  const web = fuente.match(/^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[^/]+\/([^#?]+)/);
  if (!web && /^\w+:\/\//.test(fuente)) return null;
  const ruta = web ? decodeURIComponent(web[1]) : fuente.replace(/:\d+(-\d+)?$/, "");
  return /\.\w+$/.test(ruta) && !ruta.startsWith("/") && !ruta.split("/").some(p => p.startsWith(".")) ? ruta : null;
}

// De cuándo es una cita, como AAAA-MM-DD. En un Log, cada línea trae la suya; si no, la del archivo. Fuera de la bóveda, la que dio el agente.
export function fechaDe(cita: CitaFuente, documento: string | null, linea: number | null): string | null {
  const dos = (n: string) => n.padStart(2, "0");
  if (documento !== null) {
    const log = linea ? documento.split("\n")[linea - 1]?.match(/^\s*[-*] (\d{1,2})\/(\d{1,2})\/(\d{4})\b/) : null;
    if (log) return `${log[3]}-${dos(log[2])}-${dos(log[1])}`;
    const deArchivo = cita.fuente.match(/\d{4}-\d{2}-\d{2}/g)?.pop() ?? documento.match(/^---\n[\s\S]*?^fecha: *["']?(\d{4}-\d{2}-\d{2})[\s\S]*?\n---\n/m)?.[1];
    if (deArchivo) return deArchivo;
  }
  return cita.fecha?.match(/^\d{4}-\d{2}-\d{2}$/)?.[0] ?? null;
}

// Días de calendario, no de 24 horas: lo de anoche es «ayer».
export function haceCuanto(fecha: string, hoy: Date): string {
  const [a, m, d] = fecha.split("-").map(Number);
  const dias = Math.round((Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()) - Date.UTC(a, m - 1, d)) / 864e5);
  if (dias < 0) return "";
  if (dias < 2) return dias ? "ayer" : "hoy";
  if (dias < 30) return `hace ${dias} días`; // en días: dos citas de un mismo mes se distinguen
  return dias < 60 ? `hace ${Math.floor(dias / 7)} semanas` : `hace ${Math.floor(dias / 30)} meses`;
}

type Momento = { fecha: string | null; hora: string };
export const masReciente = (a: Momento, b: Momento) =>
  (b.fecha ?? "").localeCompare(a.fecha ?? "") || b.hora.localeCompare(a.hora, "es", { numeric: true });

const propuesta = (d: any): Propuesta => ({
  conserva: d.conserva === "pitch" || d.conserva === "fuentes" ? d.conserva : "ambas",
  opinion: String(d.opinion ?? ""),
  cambios: (Array.isArray(d.cambios) ? d.cambios : []).filter((c: any) => c?.antes && typeof c.despues === "string").map((c: any) => ({ antes: String(c.antes), despues: c.despues })),
  ...(d.log ? { log: String(d.log) } : {}),
});

// La resolución llega en un bloque ```resolucion (JSON). Dice de qué punto es con su mismo fragmento: el número puede cambiar.
export function leerResolucion(fuente: string): Resolucion | null {
  let d: any;
  try { d = JSON.parse(fuente); } catch { return null; }
  if (!d?.texto) return null;
  const fuera: Fuera[] = (Array.isArray(d.fuera) ? d.fuera : []).filter((f: any) => f?.fuente && f.cita && typeof f.comprobada === "boolean")
    .map((f: any) => ({ fuente: String(f.fuente), cita: String(f.cita), comprobada: f.comprobada, ...(f.fecha ? { fecha: String(f.fecha) } : {}) }));
  return { nota: String(d.nota ?? ""), texto: String(d.texto), ...propuesta(d), ...(fuera.length ? { fuera } : {}) };
}

// Las citas de un punto con lo que el agente comprobó afuera.
export const comprobar = (citas: CitaFuente[], fuera: Fuera[] = []): CitaFuente[] => citas.map(c => {
  const f = fuera.find(f => f.fuente === c.fuente && f.cita === c.cita);
  return f ? { ...c, comprobada: f.comprobada, ...(f.fecha ? { fecha: f.fecha } : {}) } : c;
});

// Los bloques terminados y bien escritos de una respuesta.
const bloques = <T>(respuesta: string, lenguaje: string, leer: (fuente: string) => T | null): T[] =>
  [...respuesta.matchAll(new RegExp(`^\`\`\`${lenguaje}\\n([\\s\\S]*?)\\n\`\`\``, "gm"))].map(m => leer(m[1])).filter(b => b !== null);
export const contrastes = (respuesta: string) => bloques(respuesta, "contraste", leerContraste);
export const resoluciones = (respuesta: string) => bloques(respuesta, "resolucion", leerResolucion);

// Un texto sin marcas de Markdown, en minúsculas y con espacios simples, y de dónde viene cada letra.
function plano(texto: string) {
  let letras = "";
  const origen: number[] = [];
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if ("*_`>".includes(c)) continue;
    const letra = /\s/.test(c) ? " " : c.toLowerCase();
    if (letra === " " && (!letras || letras.endsWith(" "))) continue;
    letras += letra;
    for (let j = 0; j < letra.length; j++) origen.push(i);
  }
  return { letras, origen };
}

// Dónde está un fragmento en un documento, en posiciones del original.
export function buscar(documento: string, fragmento: string, desde = 0): [number, number] | null {
  const aguja = plano(fragmento).letras.trim();
  if (!aguja) return null;
  const { letras, origen } = plano(documento);
  const inicio = desde ? origen.findIndex(o => o >= desde) : 0;
  const i = inicio < 0 ? -1 : letras.indexOf(aguja, inicio);
  return i < 0 ? null : [origen[i], origen[i + aguja.length - 1] + 1];
}

// El cuerpo de un pitch: entre las propiedades y el Log, que repiten sus frases.
function cuerpo(nota: string): [number, number] {
  const log = nota.search(/^#+ Log\s*$/m);
  return [nota.match(/^---\n[\s\S]*?\n---\n/)?.[0].length ?? 0, log < 0 ? nota.length : log];
}

// Dónde está un fragmento en el cuerpo de un pitch.
export function enNota(nota: string, fragmento: string): [number, number] | null {
  const [desde, hasta] = cuerpo(nota);
  return buscar(nota.slice(0, hasta), fragmento, desde);
}

// Qué tramos de la nota cambia una resolución, en orden. Cada cambio reemplaza un texto exacto que aparece una sola vez en el
// cuerpo; si alguno no calza o se cruza con otro, null: no se aplica ninguno. La línea del Log va después de la última.
export type Tramo = { desde: number; hasta: number; texto: string };
export function tramos(nota: string, cambios: Cambio[], log?: string): Tramo[] | null {
  const [inicio, final] = cuerpo(nota), zona = nota.slice(inicio, final), lista: Tramo[] = [];
  let fin = 0;
  for (const { antes, despues, i } of cambios.map(c => ({ ...c, i: zona.indexOf(c.antes) })).sort((a, b) => a.i - b.i)) {
    if (i < fin || zona.indexOf(antes, i + 1) >= 0) return null;
    fin = i + antes.length;
    lista.push({ desde: inicio + i, hasta: inicio + fin, texto: despues });
  }
  if (!log) return lista;
  const titulo = nota.match(/^(#+) Log[ \t]*$/m);
  if (!titulo) return [...lista, { desde: nota.length, hasta: nota.length, texto: `${nota.endsWith("\n") ? "" : "\n"}\n# Log\n\n${log}\n` }];
  const desde = titulo.index! + titulo[0].length, resto = nota.slice(desde), otra = resto.search(new RegExp(`^#{1,${titulo[1].length}} `, "m"));
  const lineas = (otra < 0 ? resto : resto.slice(0, otra)).trimEnd(), aqui = desde + lineas.length;
  return [...lista, { desde: aqui, hasta: aqui, texto: `${lineas ? "\n" : "\n\n"}${log}` }];
}

export function aplicar(nota: string, cambios: Cambio[], log?: string): string | null {
  const lista = tramos(nota, cambios, log);
  if (!lista) return null;
  let nueva = "", fin = 0;
  for (const { desde, hasta, texto } of lista) {
    nueva += nota.slice(fin, desde) + texto;
    fin = hasta;
  }
  return nueva + nota.slice(fin);
}

// Una línea del Log con la fecha del día en que se aprobó, no la del día en que se propuso.
export function lineaDeLog(texto: string, hoy: Date): string {
  const limpio = texto.replace(/\s+/g, " ").trim().replace(/^[-*] /, "").replace(/^\d{1,2}\/\d{1,2}\/\d{4}\s*[·—-]?\s*/, "");
  const dos = (n: number) => String(n).padStart(2, "0");
  return `- ${dos(hoy.getDate())}/${dos(hoy.getMonth() + 1)}/${hoy.getFullYear()} · ${limpio}`;
}

// La línea de una cita literal, desde 1. Si la cita tiene cortes («…» o «[…]»), cada parte tiene que estar, en orden.
export function lineaDe(documento: string, cita: string): number | null {
  let primera: number | null = null, desde = 0;
  for (const parte of cita.split(/\[?(?:…|\.\.\.)\]?/).filter(p => p.trim())) {
    const lugar = buscar(documento, parte, desde);
    if (!lugar) return null;
    primera ??= documento.slice(0, lugar[0]).split("\n").length;
    desde = lugar[1];
  }
  return primera;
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
