import { App, BasesView, FileSystemAdapter, Keymap, MarkdownRenderer, QueryController, TFile, debounce, setIcon } from "obsidian";
import { abrirAlLado, frontmatter, iconoEstado, iniciales, rango, tareasPorPitch, texto as aTexto, titulo } from "./lista";

export const HISTORIAL = "becuadro-historial";

// Línea de tiempo de los pitches de la vista y sus tareas, armada con las líneas del Log:
// «- DD/MM/AAAA · Agente (Persona) — hecho» (también con «·» en vez de «—»).
const LINEA = /^- (\d{2})\/(\d{2})\/(\d{4}) · (.+?) [—·] (.+)$/;

// ponytail: altas y acuerdos se adivinan por el verbo. Si el Log llega a tener etiquetas, leerlas en vez de esto.
// Los cierres no: salen del estado de la tarea y de git, para no confundir «quedó cerrada la decisión» con una tarea cerrada.
const TIPOS: [RegExp, string, string][] = [
  [/\b(cre[éeó]|agregu[ée]|registr[ée] (la|una) tarea|nueva tarea)/i, "alta", "plus"],
  [/\b(acord|decidi|defini[óo]|aprob|confirm[óo])/i, "acuerdo", "handshake"],
];

type Hecho = { fecha: Date; quien: string; texto: string; nota: TFile; orden: number; tipo?: string; estado?: string };

const FILTROS = [
  { nombre: "Todo", tipos: null },
  { nombre: "Cierres", tipos: ["cierre", "descarte"] },
  { nombre: "Etapas", tipos: ["etapa"] },
  { nombre: "Acuerdos", tipos: ["acuerdo"] },
];
let filtro = 0;

// Cuándo llegó una nota a su estado actual: el último commit que cambió la línea «estado: X».
// Si ese cambio aún no está en git, vale la fecha de la última edición del archivo.
// ponytail: un `git log` por nota. Con cientos de notas, pedirlos todos en una sola llamada.
export function desde(app: App, nota: TFile, estado: string): Promise<Date> {
  const adapter = app.vault.adapter;
  const respaldo = new Date(nota.stat.mtime);
  if (!(adapter instanceof FileSystemAdapter)) return Promise.resolve(respaldo);
  const { execFile } = (window as any).require("child_process");
  return new Promise(resolve => {
    execFile("git", ["log", "-1", "--format=%as", `-S${"estado: " + estado}`, "--", nota.path], { cwd: adapter.getBasePath() },
      (error: unknown, salida: string) => {
        const [a, m, d] = (error ? "" : salida.trim()).split("-").map(Number);
        resolve(a ? new Date(a, m - 1, d) : respaldo);
      });
  });
}

const DIA = new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long" });

export class Historial extends BasesView {
  type = HISTORIAL;
  private vuelta = 0;

  constructor(controller: QueryController, private contenedor: HTMLElement) {
    super(controller);
    // Bases reusa el contenedor en la vista que sigue: si queda la clase, el ancho del Historial angosta a las demás.
    this.register(() => { this.vuelta++; contenedor.removeClass("bq-historial"); });
    // Bases solo avisa cuando cambian los pitches; un Log de tarea nuevo también debe aparecer.
    const redibujar = debounce(() => this.onDataUpdated(), 300, true);
    this.register(() => redibujar.cancel()); // si no, dibuja encima de la vista que sigue
    this.registerEvent(this.app.metadataCache.on("changed", (_archivo, _datos, cache) => {
      if (cache.frontmatter?.tipo === "tarea") redibujar();
    }));
  }

  async onDataUpdated() {
    const vuelta = ++this.vuelta;
    const pitches = this.data.data.map(e => e.file).filter(f => frontmatter(this.app, f).tipo === "pitch");
    const tareas = tareasPorPitch(this.app);
    const notas = [...pitches, ...pitches.flatMap(p => tareas.get(p.path) ?? [])];

    const hechos: Hecho[] = [];
    const vistos = new Set<string>();
    for (const nota of notas) {
      const lineas = (await this.app.vault.cachedRead(nota)).split("\n");
      lineas.forEach((linea, i) => {
        const m = linea.trim().match(LINEA);
        if (!m) return;
        const [, d, mes, a, quien, texto] = m;
        const clave = `${d}${mes}${a}${texto}`;
        if (vistos.has(clave)) return; // el mismo hecho anotado en el pitch y en la tarea
        vistos.add(clave);
        hechos.push({ fecha: new Date(+a, +mes - 1, +d), quien, texto, nota, orden: i });
      });
    }
    // Cierres de tareas y etapa actual de cada pitch, fechados con git.
    await Promise.all(notas.map(async nota => {
      const fm = frontmatter(this.app, nota);
      const estado = aTexto(fm.estado).toLowerCase();
      if (!estado) return;
      const pitch = fm.tipo === "pitch";
      const r = rango(estado);
      if (!pitch && r < 2) return;
      const tipo = pitch ? "etapa" : r === 3 ? "descarte" : "cierre";
      const texto = pitch ? `Pasó a **${titulo(estado)}**` : r === 3 ? "Se descartó la tarea" : `Tarea cerrada como **${estado}**`;
      const quien = aTexto(pitch ? fm.shaper : fm.encargado);
      hechos.push({ fecha: await desde(this.app, nota, aTexto(fm.estado)), quien, texto, nota, orden: 1e6, tipo, estado });
    }));
    if (vuelta !== this.vuelta) return; // llegó otra actualización mientras se leían las notas
    // Los de git llegan en cualquier orden: a igual fecha, por nota, para que la lista no baile entre una apertura y otra.
    hechos.sort((x, y) => y.fecha.getTime() - x.fecha.getTime() || y.orden - x.orden || x.nota.path.localeCompare(y.nota.path));
    this.dibujar(hechos);
  }

  dibujar(todos: Hecho[]) {
    let hechos = todos;
    const el = this.contenedor;
    el.empty();
    el.addClass("bq-historial");
    const barra = el.createDiv("bq-historial-filtros");
    FILTROS.forEach((f, i) => {
      const cuantos = f.tipos ? hechos.filter(h => f.tipos!.includes(this.tipo(h)[0])).length : hechos.length;
      const boton = barra.createEl("button", { cls: "bq-filtro", text: f.nombre });
      boton.createSpan({ cls: "bq-cuenta", text: String(cuantos) });
      boton.toggleClass("is-activo", i === filtro);
      boton.addEventListener("click", () => {
        filtro = i;
        this.dibujar(todos);
      });
    });
    const tipos = FILTROS[filtro].tipos;
    if (tipos) hechos = hechos.filter(h => tipos.includes(this.tipo(h)[0]));
    if (!hechos.length) {
      el.createDiv({ cls: "bq-historial-vacio", text: "Todavía no hay líneas de Log en estos pitches ni en sus tareas." });
      return;
    }
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    let dia = "";
    let lista: HTMLElement | null = null;
    for (const hecho of hechos) {
      const clave = hecho.fecha.toDateString();
      if (clave !== dia) {
        dia = clave;
        const dias = Math.round((hoy.getTime() - hecho.fecha.getTime()) / 86400000);
        const nombre = dias === 0 ? "Hoy" : dias === 1 ? "Ayer" : DIA.format(hecho.fecha);
        const cab = el.createDiv("bq-historial-dia");
        cab.createSpan({ text: nombre.charAt(0).toUpperCase() + nombre.slice(1) });
        lista = el.createDiv("bq-historial-lista");
      }
      this.hecho(lista!, hecho);
    }
  }

  tipo(hecho: Hecho): [string, string] {
    if (hecho.tipo === "cierre") return ["cierre", "check"];
    if (hecho.tipo === "descarte") return ["descarte", "x"];
    if (hecho.tipo) return [hecho.tipo, ""];
    const [, tipo, icono] = TIPOS.find(([re]) => re.test(hecho.texto)) ?? [null, "nota", ""];
    return [tipo, icono];
  }

  hecho(padre: HTMLElement, hecho: Hecho) {
    const [tipo, icono] = this.tipo(hecho);
    const fila = padre.createDiv(`bq-hecho is-${tipo}`);
    const marca = fila.createDiv("bq-hecho-marca");
    if (tipo === "etapa") marca.innerHTML = iconoEstado(hecho.estado ?? "");
    else if (icono) setIcon(marca, icono);

    const cuerpo = fila.createDiv("bq-hecho-cuerpo");
    const texto = cuerpo.createDiv("bq-hecho-texto");
    MarkdownRenderer.render(this.app, hecho.texto, texto, hecho.nota.path, this);

    const meta = cuerpo.createDiv("bq-hecho-meta");
    const esPitch = frontmatter(this.app, hecho.nota).tipo === "pitch";
    const nota = meta.createSpan({ cls: "bq-hecho-nota", attr: { "aria-label": hecho.nota.basename } });
    setIcon(nota.createSpan("bq-hecho-nota-icono"), esPitch ? "target" : "list-checks");
    nota.createSpan({ text: hecho.nota.basename });
    nota.addEventListener("click", evt => {
      if (Keymap.isModEvent(evt)) this.app.workspace.getLeaf(true).openFile(hecho.nota);
      else abrirAlLado(this.app, hecho.nota, nota);
    });
    if (!hecho.quien) return;
    const persona = hecho.quien.match(/\(([^)]+)\)/)?.[1] ?? hecho.quien;
    const autor = meta.createSpan({ cls: "bq-hecho-autor", attr: { "aria-label": hecho.quien } });
    autor.createSpan({ cls: "bq-avatar", text: iniciales(persona) });
    autor.createSpan({ text: hecho.quien });
  }
}
