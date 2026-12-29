import { App, FileSystemAdapter, MarkdownView, Notice, Plugin, TFile, debounce, setIcon } from "obsidian";
import { frontmatter } from "./lista";
import { conBorradores, leerBorradores, traer } from "./agentes";

// Un pitch es borrador mientras git no lo conoce: lo creó el chat o una persona y aún no se sube.
// Los borradores se anotan en .git/info/exclude, así git los ignora (git add -A, otros agentes) sin tocar el .gitignore del repo.
// Con «Subir» sale de esa lista y se hace commit solo de esa nota y push.
// ponytail: asume que la bóveda es la raíz del repo (las rutas de git status y de Obsidian coinciden). Si no, usar `git rev-parse --show-prefix`.

export const AVISO_GIT = "becuadro-git";

// Ruta → "nueva" (sin seguimiento: borrador) o "cambios" (con cambios sin commit).
export const pendientes = new Map<string, "nueva" | "cambios">();

function git(app: App, args: string[]): Promise<string> {
  const base = (app.vault.adapter as FileSystemAdapter).getBasePath();
  const { execFile } = (window as any).require("child_process");
  return new Promise((ok, falla) => execFile("git", args, { cwd: base }, (error: any, salida: string, errores: string) =>
    error ? falla(Object.assign(new Error((errores || error.message).trim().split("\n").slice(-4).join("\n")), { stderr: errores })) : ok(salida)));
}

const exclude = (app: App) => `${(app.vault.adapter as FileSystemAdapter).getBasePath()}/.git/info/exclude`;
export const fs = () => (window as any).require("fs");
const leerExclude = (app: App): string => { try { return fs().readFileSync(exclude(app), "utf8"); } catch { return ""; } };

function guardarBorradores(app: App, rutas: string[]) {
  const antes = leerExclude(app), despues = conBorradores(antes, rutas);
  if (despues !== antes) fs().writeFileSync(exclude(app), despues);
}

export async function revisar(app: App, carpeta: string) {
  let salida: string, seguidos: string;
  try {
    salida = await git(app, ["status", "--porcelain", "-z", "--untracked-files=all", "--", carpeta]);
    seguidos = await git(app, ["ls-files", "-z", "--", carpeta]);
  } catch { return; } // sin git: no hay borradores
  // Siguen siendo borradores los anotados que existen y git no conoce; se suman los pitches nuevos sin seguimiento.
  const conocidos = new Set(seguidos.split("\0"));
  const borradores = new Set(leerBorradores(leerExclude(app)).filter(r => app.vault.getFileByPath(r) && !conocidos.has(r)));
  pendientes.clear();
  // -z: «XY ruta\0»; un renombre agrega la ruta anterior como otra entrada, que se salta.
  const partes = salida.split("\0");
  for (let i = 0; i < partes.length; i++) {
    const p = partes[i];
    if (p.length < 4) continue;
    const ruta = p.slice(3);
    if (p.startsWith("??") && ruta.startsWith(`${carpeta}/pitches/`) && ruta.endsWith(".md")) borradores.add(ruta);
    pendientes.set(ruta, p.startsWith("??") ? "nueva" : "cambios");
    if (p[0] === "R" || p[0] === "C") i++;
  }
  for (const ruta of borradores) pendientes.set(ruta, "nueva");
  guardarBorradores(app, [...borradores]);
  app.workspace.trigger(AVISO_GIT);
}

const unir = (app: App, soloAvanzar = false) => traer(args => git(app, args), ruta => fs().existsSync((app.vault.adapter as FileSystemAdapter).getFullPath(ruta)), soloAvanzar);

// De a uno: git no deja que dos operaciones toquen el repositorio a la vez.
let turno: Promise<unknown> = Promise.resolve();
const enTurno = <T>(hacer: () => Promise<T>): Promise<T> => {
  const este = turno.then(hacer, hacer);
  turno = este.catch(() => {});
  return este;
};

// Lo nuevo del repositorio llega solo: al volver a Obsidian y cada minuto. En silencio si no hay nada o no hay red.
// No mezcla commits sin subir ni pisa notas con cambios; un choque se avisa una vez.
let ultimaVez = 0, ultimaTecla = 0, avisado = "";
export async function traerSolo(app: App, carpeta: string) {
  const ahora = Date.now();
  if (document.hidden || ahora - ultimaVez < 20000 || ahora - ultimaTecla < 5000) return;
  ultimaVez = ahora;
  try {
    const notas = await enTurno(async () => {
      const antes = (await git(app, ["rev-parse", "HEAD"])).trim();
      if (!await unir(app, true)) return null;
      return (await git(app, ["diff", "--name-only", "-z", "--diff-filter=AMR", antes, "HEAD", "--", carpeta])).split("\0").filter(r => r.endsWith(".md"));
    });
    if (!notas) return;
    if (notas.length) anunciar(app, notas);
    await revisar(app, carpeta);
  } catch (e) {
    const mensaje = (e as Error).message;
    if (!/^choca /.test(mensaje) || mensaje === avisado) return;
    avisado = mensaje;
    new Notice(`Hay cambios nuevos en el repositorio que no traje: ${mensaje}`, 10000);
  }
}

// Qué notas llegaron, con un clic para abrirlas.
function anunciar(app: App, notas: string[]) {
  const texto = document.createDocumentFragment();
  texto.createDiv({ text: notas.length === 1 ? "Llegó un cambio:" : `Llegaron cambios en ${notas.length} notas:` });
  for (const ruta of notas.slice(0, 4)) {
    const nombre = ruta.split("/").pop()!.replace(/\.md$/, "");
    texto.createEl("a", { cls: "bq-llego", text: nombre }).addEventListener("click", () => app.workspace.openLinkText(ruta, "", "tab"));
  }
  if (notas.length > 4) texto.createDiv({ text: `y ${notas.length - 4} más` });
  new Notice(texto, 8000);
}

let trayendo = false;
export async function traerCambios(app: App, carpeta: string) {
  if (trayendo) return;
  trayendo = true;
  const aviso = new Notice("Trayendo los cambios…", 0);
  try {
    aviso.setMessage(await enTurno(() => unir(app)) ? "Cambios traídos." : "Ya estabas al día.");
    window.setTimeout(() => aviso.hide(), 3000);
  } catch (e) {
    aviso.hide();
    new Notice(`No pude traer los cambios: ${(e as Error).message}`, 10000);
  }
  trayendo = false;
  return revisar(app, carpeta);
}

const idDe = async (app: App, archivo: TFile) => (await app.vault.adapter.read(archivo.path)).match(/^---\r?\n[\s\S]*?^id:[ \t]*(\S+)[\s\S]*?^---/m)?.[1];

// Trae el ID apenas el repositorio lo asigna: toma unos 30 segundos. Si no llega en 3 minutos, queda para «Traer cambios».
async function traerId(app: App, archivo: TFile, carpeta: string, aviso: Notice) {
  aviso.setMessage("Pitch subido. Esperando su ID…");
  let mensaje = "Pitch subido, pero su ID todavía no llega. Usa «Traer cambios» en un rato.";
  for (const hasta = Date.now() + 180000; Date.now() < hasta;) {
    await sleep(10000);
    try {
      await enTurno(() => unir(app));
    } catch (e) {
      if (!/^choca /.test((e as Error).message)) continue; // sin red, o git ocupado: se intenta de nuevo
      mensaje = "Pitch subido. Su ID ya está en el repositorio y llega cuando subas los cambios que tienes en la nota.";
      break;
    }
    const id = await idDe(app, archivo).catch(() => undefined);
    if (!id) continue;
    mensaje = `Pitch subido como ${id}.`;
    break;
  }
  aviso.setMessage(mensaje);
  window.setTimeout(() => aviso.hide(), 6000);
  revisar(app, carpeta);
}

export async function subir(app: App, archivo: TFile, carpeta: string) {
  const nueva = pendientes.get(archivo.path) === "nueva";
  const aviso = new Notice("Subiendo el pitch…", 0);
  try {
    // Deja de estar ignorado; si el commit falla, revisar() lo vuelve a anotar.
    if (nueva) guardarBorradores(app, leerBorradores(leerExclude(app)).filter(r => r !== archivo.path));
    await enTurno(async () => {
      await git(app, ["add", "--", archivo.path]);
      await git(app, ["commit", "-m", `${nueva ? "Agregar" : "Actualizar"} el pitch «${archivo.basename}»`, "--", archivo.path]);
    });
  } catch (e) {
    aviso.hide();
    new Notice(`No pude hacer el commit: ${(e as Error).message}`, 10000);
    return revisar(app, carpeta);
  }
  try {
    await enTurno(async () => {
      await unir(app);
      await git(app, ["push"]);
    });
    aviso.setMessage("Pitch subido.");
    // El ID lo pone el repositorio después de recibirlo. No se espera aquí: el botón ya cumplió.
    if (nueva && !await idDe(app, archivo) && app.vault.getMarkdownFiles().some(f => f.path.startsWith(`${carpeta}/pitches/`) && frontmatter(app, f).id)) traerId(app, archivo, carpeta, aviso);
    else window.setTimeout(() => aviso.hide(), 3000);
  } catch (e) {
    aviso.hide();
    new Notice(`El commit quedó en tu computador, pero no se pudo subir: ${(e as Error).message}`, 15000);
  }
  return revisar(app, carpeta);
}

// Barra sobre la nota de un pitch con cambios sin subir: qué le pasa y el botón «Subir».
function barras(app: App, carpeta: string) {
  app.workspace.iterateRootLeaves(leaf => {
    const vista = leaf.view;
    if (!(vista instanceof MarkdownView)) return;
    const vieja = vista.containerEl.querySelector(":scope > .bq-borrador");
    const archivo = vista.file;
    const estado = archivo && frontmatter(app, archivo).tipo === "pitch" ? pendientes.get(archivo.path) : undefined;
    if (!archivo || !estado) return vieja?.remove();
    if (vieja?.getAttribute("data-estado") === `${archivo.path}:${estado}`) return;
    vieja?.remove();
    const barra = createDiv({ cls: "bq-borrador", attr: { "data-estado": `${archivo.path}:${estado}` } });
    barra.createSpan({ cls: "bq-borrador-marca", text: estado === "nueva" ? "Borrador" : "Cambios sin subir" });
    barra.createSpan({ cls: "bq-borrador-texto", text: estado === "nueva" ? "Solo está en tu computador." : "El repositorio tiene la versión anterior." });
    const boton = barra.createEl("button", { cls: "bq-borrador-subir" });
    setIcon(boton.createSpan(), "upload");
    boton.createSpan({ text: "Subir" });
    boton.addEventListener("click", async () => {
      boton.disabled = true;
      await subir(app, archivo, carpeta);
      boton.disabled = false;
    });
    // Va primero: la del contraste, si está, queda debajo.
    (vista.containerEl.querySelector(":scope > .bq-contraste-barra") ?? vista.contentEl).before(barra);
  });
}

export function borradores(plugin: Plugin & { traeSolo: boolean }, carpeta: string) {
  const app = plugin.app;
  const solo = () => { if (plugin.traeSolo) traerSolo(app, carpeta); };
  plugin.registerDomEvent(window, "focus", solo);
  plugin.registerDomEvent(document, "visibilitychange", solo); // reaparece sin foco, como al cambiar de escritorio
  plugin.registerInterval(window.setInterval(solo, 60000));
  plugin.registerEvent(app.workspace.on("editor-change", () => { ultimaTecla = Date.now(); }));
  app.workspace.onLayoutReady(solo);
  const ahora = () => revisar(app, carpeta);
  const luego = debounce(ahora, 1000, true);
  for (const evento of ["create", "modify", "delete", "rename"] as const) plugin.registerEvent(app.vault.on(evento as "create", luego));
  plugin.registerDomEvent(window, "focus", luego); // un commit hecho en la terminal
  const pintar = () => barras(app, carpeta);
  plugin.registerEvent((app.workspace as any).on(AVISO_GIT, pintar));
  plugin.registerEvent(app.workspace.on("layout-change", pintar));
  plugin.registerEvent(app.workspace.on("file-open", pintar));
  plugin.registerEvent(app.metadataCache.on("changed", pintar)); // la nota pasa a ser pitch cuando se lee su frontmatter
  plugin.register(() => document.querySelectorAll(".bq-borrador").forEach(el => el.remove()));
  app.workspace.onLayoutReady(ahora);
}
