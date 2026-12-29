import { BasesView, Keymap, Menu, QueryController, TAbstractFile, TFile, debounce, setIcon } from "obsidian";
import { desde as llegoA } from "./historial";
import { abrirAlLado, enCurso, frontmatter, iconoEstado, iconoPrioridad, rango, tareasPorPitch, texto as aTexto } from "./lista";
import { DEMO, LARGO, PARTES, aDia, aFecha, alSoltar, armarSprints, carriles, conDia, corta, demoNormal, diaDe, diaDemo, duracion, enFila, espacio, estirar, habiles, largo, largosDe, leerTallas, lunes, numero, tramo, ultimoDia, type Fechas, type Lugar, type Sprint, type Tallas } from "./plan";

export const SPRINTS = "becuadro-sprints";
const CATALOGO = "operacion/opciones.md"; // `ciclos`: los nombres de los sprints, en orden
const REUNIONES = "operacion/reuniones/";
const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const COLORES = 4; // --bq-sprint-1 a 4, en styles.css

// Valores de partida. Cada equipo pone los suyos en las opciones de la vista; en pantalla solo se habla de tallas.
const POR_DIA = "8", TALLAS = "8, 16, 40";
export const opcionesSprints = () => [
  { type: "text" as const, key: "inicio", displayName: "Inicio del primer sprint", placeholder: "AAAA-MM-DD" },
  { type: "text" as const, key: "por_dia", displayName: "Horas de trabajo al día, entre todos", default: POR_DIA },
  { type: "text" as const, key: "tallas", displayName: "Horas de S, M y L", default: TALLAS },
];

type Barra = { nota: TFile; cierre: number | null; carril: number } & Lugar;
type Ficha = Fechas & { nota: TFile; listo: boolean };
type Borde = "inicio" | "fin";
type Reunion = { nota: TFile; dia: number; nombre: string };

// Los sprints como un calendario que baja semana por semana: cada sprint es una franja de color y sus pitches van debajo, en fila. Los que se trabajan a la vez, uno bajo el otro.
export class Sprints extends BasesView {
  type = SPRINTS;
  private vuelta = 0;
  private sprints: Sprint[] = [];
  private fichas: Ficha[] = []; // lo leído de cada pitch; con los sprints, da las barras
  private barras: Barra[] = [];
  private libres: number[] = []; // las horas que le quedan a cada sprint
  private demos: Record<string, number> = {}; // los días de demo elegidos a mano, por sprint
  private estirando = false;
  private resaltado?: string; // la nota del pitch bajo el cursor
  private porDia = 0;
  private tallas: Tallas = { S: 0, M: 0, L: 0 };
  private arrastrado: TFile | null = null;
  private recien = ""; // pitch recién movido: su barra entra con animación
  private visto = false; // la primera vez, el calendario parte en la semana de hoy

  constructor(controller: QueryController, private contenedor: HTMLElement) {
    super(controller);
    this.register(() => { this.vuelta++; contenedor.removeClass("bq-sprints"); });
    const redibujar = debounce(() => this.onDataUpdated(), 200, true);
    this.register(() => redibujar.cancel()); // si no, dibuja encima de la vista que sigue
    const importa = (a: TAbstractFile) => a.path === CATALOGO || a.path.startsWith(REUNIONES);
    this.registerEvent(this.app.metadataCache.on("changed", (archivo, _datos, cache) => {
      if (importa(archivo) || cache.frontmatter?.tipo === "tarea") redibujar();
    }));
    // Un pitch largo se parte en varias semanas: al pasar por un tramo se iluminan todos, para ver hasta dónde llega.
    const encima = (evt: Event) => this.resaltar((evt.target as HTMLElement).closest<HTMLElement>("[data-nota]")?.dataset.nota);
    this.registerDomEvent(this.contenedor, "mouseover", encima);
    this.registerDomEvent(this.contenedor, "focusin", encima);
    this.registerDomEvent(this.contenedor, "mouseleave", () => this.resaltar());
    this.registerDomEvent(this.contenedor, "focusout", () => this.resaltar());
    this.registerInterval(window.setInterval(() => this.ahora(), 60000));
    this.registerEvent(this.app.vault.on("delete", a => { if (importa(a)) redibujar(); }));
  }

  async onDataUpdated() {
    if (this.estirando) return; // al soltar el borde se vuelve a leer todo
    const vuelta = ++this.vuelta;
    const catalogo = this.app.vault.getFileByPath(CATALOGO);
    const ciclos: string[] = [catalogo ? frontmatter(this.app, catalogo).ciclos ?? [] : []].flat().map(aTexto);
    const inicio = aDia(this.config.get("inicio"));
    this.porDia = Number(this.config.get("por_dia")) || Number(POR_DIA);
    this.tallas = leerTallas(this.config.get("tallas")) ?? leerTallas(TALLAS)!;
    if (!ciclos.length || inicio === null) return this.pedir(ciclos);

    const tareas = tareasPorPitch(this.app);
    const pitches = this.data.data.map(e => e.file).filter(f => {
      const fm = frontmatter(this.app, f);
      return fm.tipo === "pitch" && rango(aTexto(fm.estado)) < 3; // los deprecados no ocupan un sprint
    });
    // En el orden de la vista, que se elige en «Ordenar»: así quedan en la fila.
    const fichas = await Promise.all(pitches.map(async (nota): Promise<Ficha> => {
      const fm = frontmatter(this.app, nota);
      const listo = rango(aTexto(fm.estado)) === 2;
      const registros = (tareas.get(nota.path) ?? []).flatMap(t => {
        const h = frontmatter(this.app, t).historial_sprints;
        return Array.isArray(h) ? h.filter(r => r && !r.retirado).map(r => aTexto(r.sprint)) : [];
      });
      return {
        nota, listo, registros, empezado: enCurso(aTexto(fm.estado)), horas: this.horas(nota) || this.tallas.S, ciclo: aTexto(fm.ciclo), inicio: aDia(fm.inicio), fin: aDia(fm.fin),
        cierre: listo ? diaDe(await llegoA(this.app, nota, aTexto(fm.estado))) : null,
      };
    }));
    if (vuelta !== this.vuelta || this.estirando) return; // llegó otra actualización mientras se leía git
    this.fichas = fichas;
    this.sprints = armarSprints(ciclos, inicio, this.config.get("largos"));
    this.demos = {};
    for (const [sprint, fecha] of Object.entries(this.config.get("demos") ?? {})) {
      const dia = aDia(fecha);
      if (dia !== null) this.demos[sprint] = dia;
    }
    this.armar();
  }

  // Pone cada pitch en su lugar según los sprints y dibuja. Sin leer nada, para repetirlo mientras se estira un borde.
  armar() {
    const hoy = diaDe(new Date());
    this.barras = [];
    const sueltos: TFile[] = [];
    const { lugares, libres } = enFila(this.fichas, this.sprints, hoy, this.porDia);
    this.libres = libres;
    for (const [i, f] of this.fichas.entries()) {
      const lugar = lugares[i];
      if (lugar) this.barras.push({ nota: f.nota, cierre: f.cierre, carril: 0, ...lugar });
      else if (!f.listo) sueltos.push(f.nota);
    }
    this.barras.sort((a, b) => a.desde - b.desde);
    carriles(this.barras).forEach((c, i) => { this.barras[i].carril = c; });
    this.dibujar(sueltos, this.reuniones(), hoy);
  }

  // Falta configurar algo: se pide aquí mismo, sin mandar a los ajustes.
  pedir(ciclos: string[]) {
    const el = this.contenedor;
    el.empty();
    el.addClass("bq-sprints");
    const caja = el.createDiv("bq-sprints-pedir");
    if (!ciclos.length) return void caja.setText(`Agrega los nombres de los sprints en «ciclos», en ${CATALOGO}.`);
    const etiqueta = caja.createEl("label", { text: `¿Qué día empezó ${ciclos[0]}?` });
    const fecha = etiqueta.createEl("input", { type: "date" });
    fecha.addEventListener("change", () => {
      if (aDia(fecha.value) === null) return;
      this.config.set("inicio", fecha.value);
      this.onDataUpdated();
    });
  }

  // Las minutas, sin las transcripciones. El día sale del nombre del archivo.
  reuniones(): Reunion[] {
    return this.app.vault.getMarkdownFiles().flatMap(nota => {
      const dia = nota.path.startsWith(REUNIONES) && !nota.basename.includes("transcripcion") ? aDia(nota.basename) : null;
      if (dia === null) return [];
      const h1 = this.app.metadataCache.getFileCache(nota)?.headings?.[0]?.heading ?? nota.basename.slice(11).replace(/-/g, " ");
      return [{ nota, dia, nombre: h1.replace(/(,| ·) \d.*$/, "") }]; // el día ya lo dice el calendario
    });
  }

  dibujar(sueltos: TFile[], reuniones: Reunion[], hoy: number) {
    const marco = createDiv("bq-sprints-marco");
    const cal = marco.createDiv("bq-cal");
    const cabeza = cal.createDiv("bq-cal-cabeza");
    this.navegacion(cabeza.createDiv("bq-cal-nav"));
    const dias = cabeza.createDiv("bq-cal-dias");
    for (const d of DIAS) dias.createSpan({ text: d });

    const desde = Math.min(this.sprints[0].desde, ...this.barras.map(b => b.desde));
    // Una semana de más al final, para poder estirar el último sprint.
    const hasta = Math.max(this.sprints[this.sprints.length - 1].hasta + 7, ...this.barras.map(b => ultimoDia(b.hasta)));
    for (let semana = lunes(desde); semana <= hasta; semana += 7) this.semana(cal, semana, semana === lunes(desde), reuniones, hoy);
    this.bandeja(marco, sueltos);

    // De una vez, para no perder la posición del scroll.
    this.contenedor.addClass("bq-sprints");
    this.contenedor.replaceChildren(marco);
    this.ahora();
    this.recien = "";
    if (this.visto) return;
    this.visto = true;
    window.requestAnimationFrame(() => this.irA(hoy, "auto", "center")); // con el sprint anterior a la vista
  }

  // La línea de «ahora», como la de Google Calendar: avanza con la hora y, al cambiar el día, redibuja todo.
  ahora() {
    const linea = this.contenedor.querySelector<HTMLElement>(".bq-ahora");
    if (!linea) return;
    const d = new Date(), dia = diaDe(d);
    if (Number(linea.dataset.dia) !== dia) return void this.onDataUpdated();
    linea.style.left = `${((dia - lunes(dia) + (d.getHours() * 60 + d.getMinutes()) / 1440) / 7) * 100}%`;
  }

  resaltar(ruta?: string) {
    if (this.estirando || ruta === this.resaltado) return; // al estirar, sigue iluminado el que se estira
    this.resaltado = ruta;
    this.contenedor.querySelectorAll<HTMLElement>("[data-nota]").forEach(el => el.toggleClass("is-encima", el.dataset.nota === ruta));
  }

  // Un botón por sprint, con cuánto lleva ocupado. Sirve para saltar y también para soltar un pitch.
  navegacion(padre: HTMLElement) {
    this.sprints.forEach((s, i) => {
      const boton = padre.createEl("button", { cls: "bq-cal-ir", attr: { "data-sprint": i, "aria-label": `${corta(s.desde)} al ${corta(s.hasta)} · ${this.estado(i)}` } });
      this.pintar(boton, i);
      boton.createSpan({ text: s.nombre });
      const medida = boton.createSpan("bq-cal-carga");
      medida.toggleClass("is-pasada", this.libres[i] < 0);
      medida.createSpan().style.width = `${Math.min(100, (1 - this.libres[i] / this.total(i)) * 100)}%`;
      boton.addEventListener("click", () => this.irA(s.desde));
      this.recibir(boton, () => i);
    });
    // Dice la fecha, así se sabe en qué día estamos aunque el calendario esté en otra semana.
    const hoy = padre.createEl("button", { cls: "bq-cal-ir is-hoy" });
    hoy.createSpan({ cls: "bq-hoy", text: "Hoy" });
    hoy.createSpan({ text: conDia(diaDe(new Date())) });
    hoy.addEventListener("click", () => this.irA(diaDe(new Date())));
  }

  irA(dia: number, behavior: ScrollBehavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: ScrollLogicalPosition = "start") {
    const semanas = Array.from(this.contenedor.querySelectorAll<HTMLElement>(".bq-semana"));
    // Fuera del calendario (antes del primer sprint o después del último), la semana más cercana.
    const destino = semanas.filter(s => Number(s.dataset.lunes) <= dia).pop() ?? semanas[0];
    destino?.scrollIntoView({ block, behavior });
  }

  // El día bajo el cursor. Fuera del calendario, el más cercano.
  diaEn(x: number, y: number) {
    const semanas = Array.from(this.contenedor.querySelectorAll<HTMLElement>(".bq-semana"));
    const semana = semanas.find(s => y < s.getBoundingClientRect().bottom) ?? semanas[semanas.length - 1];
    const caja = semana.getBoundingClientRect();
    return Number(semana.dataset.lunes) + Math.min(6, Math.max(0, Math.floor(((x - caja.left) / caja.width) * 7)));
  }

  // Un borde que se arrastra para que un sprint o un pitch empiece o termine otro día. Con el teclado, las flechas lo mueven de a un día.
  borde(barra: HTMLElement, clave: string, cual: Borde, nombre: string, dia: number, mover: (dia: number) => void, guardar: () => void) {
    const el = barra.createDiv({ cls: `bq-borde is-${cual}`, attr: { "aria-label": `Arrastra para mover el ${cual} de ${nombre}` } });
    el.addEventListener("click", evt => evt.stopPropagation()); // no abre la nota
    // La barra de un pitch también se arrastra entera: desde el borde, no.
    el.draggable = true;
    el.addEventListener("dragstart", evt => { evt.preventDefault(); evt.stopPropagation(); });
    this.deslizar(el, `${clave}-${cual}`, dia, mover, guardar);
  }

  // Algo que se lleva de un día a otro. `mover` cambia los datos de la vista, y se repite mientras se arrastra;
  // `guardar` los escribe al soltar.
  deslizar(el: HTMLElement, id: string, dia: number, mover: (dia: number) => void, guardar: () => void) {
    for (const [k, v] of Object.entries({ role: "slider", tabindex: "0", "data-borde": id, "aria-valuenow": String(dia), "aria-valuetext": conDia(dia) })) el.setAttribute(k, v);
    el.addEventListener("keydown", evt => {
      const paso = evt.key === "ArrowRight" ? 1 : evt.key === "ArrowLeft" ? -1 : 0;
      if (!paso) return;
      evt.preventDefault();
      mover(dia + paso);
      this.armar();
      guardar();
      Array.from(this.contenedor.querySelectorAll<HTMLElement>("[data-borde]")).find(b => b.dataset.borde === id)?.focus();
    });
    el.addEventListener("pointerdown", evt => {
      if (evt.button !== 0) return;
      evt.preventDefault();
      evt.stopPropagation();
      // Se escucha en la ventana: cada redibujo cambia el borde que se está arrastrando por uno nuevo.
      const win = this.contenedor.win, oidos = new AbortController(), signal = oidos.signal;
      let ultimo = this.diaEn(evt.clientX, evt.clientY), movido = false;
      this.estirando = true;
      this.contenedor.addClass("is-estirando");
      this.contenedor.style.setProperty("--agarre", getComputedStyle(el).cursor);
      const terminar = (sirve: boolean) => {
        oidos.abort();
        this.estirando = false;
        this.contenedor.removeClass("is-estirando");
        if (sirve && movido) guardar();
        else if (movido) this.onDataUpdated(); // se arrepintió: vuelve a lo guardado
      };
      win.addEventListener("pointermove", e => {
        const nuevo = this.diaEn(e.clientX, e.clientY);
        if (nuevo === ultimo) return;
        ultimo = nuevo;
        movido = true;
        mover(nuevo);
        this.armar();
      }, { signal });
      win.addEventListener("pointerup", () => terminar(true), { signal });
      win.addEventListener("pointercancel", () => terminar(false), { signal });
      win.addEventListener("keydown", e => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        terminar(false);
      }, { signal, capture: true });
    });
  }

  bordeSprint(barra: HTMLElement, i: number, cual: Borde) {
    const base = this.sprints, s = base[i];
    this.borde(barra, s.nombre, cual, s.nombre, cual === "fin" ? s.hasta : s.desde, dia => { this.sprints = estirar(base, i, cual, dia); }, () => {
      // Quedan en la vista: el día en que parte el primero y el largo de los que no duran dos semanas.
      const largos = largosDe(this.sprints);
      this.config.set("inicio", aFecha(this.sprints[0].desde));
      this.config.set("largos", Object.keys(largos).length ? largos : null);
      this.onDataUpdated();
    });
  }

  bordePitch(barra: HTMLElement, b: Barra, cual: Borde) {
    const base = this.fichas;
    let elegido = 0;
    this.borde(barra, b.nota.path, cual, "este pitch", cual === "fin" ? ultimoDia(b.hasta) : Math.floor(b.desde), dia => {
      elegido = cual === "fin" ? Math.max(dia, Math.floor(b.desde)) : Math.min(dia, ultimoDia(b.hasta));
      this.fichas = base.map(f => f.nota === b.nota ? { ...f, [cual]: elegido } : f);
    }, () => {
      // Se escribe en la nota y Bases avisa cuando la vuelve a leer. En su lugar de siempre, no hace falta la fecha.
      const fecha = elegido === b.normal[cual] ? null : aFecha(elegido);
      this.app.fileManager.processFrontMatter(b.nota, fm => {
        if (fecha || cual === "inicio") fm[cual] = fecha; // `inicio` viene en la plantilla; `fin` solo está si hace falta
        else delete fm.fin;
      });
    });
  }

  semana(cal: HTMLElement, semana: number, primera: boolean, reuniones: Reunion[], hoy: number) {
    const el = cal.createDiv({ cls: "bq-semana", attr: { "data-lunes": semana } });
    const fondo = el.createDiv("bq-semana-fondo");
    for (let i = 0; i < 7; i++) {
      const dia = semana + i;
      const celda = fondo.createDiv("bq-dia");
      celda.toggleClass("is-finde", i > 4);
      const sprint = this.sprintDe(dia);
      if (sprint >= 0) {
        celda.dataset.sprint = String(sprint);
        this.pintar(celda, sprint);
      }
      const n = numero(dia);
      const fecha = n === "1" || (primera && i === 0) ? corta(dia) : n;
      celda.createSpan(dia === hoy ? { cls: "bq-dia-numero bq-hoy", text: `Hoy ${fecha}` } : { cls: "bq-dia-numero", text: fecha });
    }

    const barras = el.createDiv("bq-semana-barras");
    const poner = (cls: string, desde: number, hasta: number, soloHabiles = false) => {
      const t = tramo(desde, hasta, semana, soloHabiles);
      if (!t) return null;
      const item = barras.createDiv(cls);
      item.style.gridColumn = `${Math.round(t.col * PARTES) + 1} / span ${Math.max(1, Math.round(t.ancho * PARTES))}`;
      item.toggleClass("empieza", t.empieza);
      item.toggleClass("termina", t.termina);
      return { item, ...t };
    };
    this.sprints.forEach((s, i) => {
      const t = poner("bq-sprint", s.desde, s.hasta + 1);
      if (!t) return;
      this.pintar(t.item, i);
      t.item.createSpan({ cls: "bq-sprint-nombre", text: s.nombre });
      if (t.empieza) {
        t.item.createSpan({ cls: "bq-sprint-fechas", text: `${corta(s.desde)} al ${corta(s.hasta)}${hoy >= s.desde && hoy <= s.hasta ? ` · día ${hoy - s.desde + 1} de ${largo(s)}` : ""}` });
        t.item.createSpan({ cls: "bq-sprint-lado", text: this.estado(i), attr: { "data-espacio": i } });
        this.bordeSprint(t.item, i, "inicio");
      } else if (t.termina) {
        const sobra = largo(s) - LARGO, dias = Math.abs(sobra) === 1 ? "día" : "días";
        const cuando = s.hasta < hoy ? `Terminó el ${corta(s.hasta)}` : s.hasta === hoy ? "Termina hoy" : `Termina el ${corta(s.hasta)}`;
        t.item.createSpan({ cls: "bq-sprint-lado", text: sobra ? `${cuando} · ${Math.abs(sobra)} ${dias} ${sobra > 0 ? "más" : "menos"}` : cuando });
      }
      if (t.termina) this.bordeSprint(t.item, i, "fin");
    });
    // Solo ocupan una fila los carriles que se usan esta semana.
    const usados = [...new Set(this.barras.filter(b => tramo(b.desde, b.hasta, semana, true)).map(b => b.carril))].sort((a, b) => a - b);
    for (const b of this.barras) {
      const t = poner("bq-pitch", b.desde, b.hasta, true);
      if (!t) continue;
      t.item.style.gridRow = String(usados.indexOf(b.carril) + 2);
      const tarde = `${b.atraso} ${b.atraso === 1 ? "día" : "días"} de atraso`;
      this.pintar(t.item, b.sprint);
      t.item.dataset.nota = b.nota.path;
      t.item.toggleClass("is-encima", b.nota.path === this.resaltado);
      t.item.toggleClass("bq-entra", b.nota.path === this.recien);
      this.pitch(t.item, b.nota, `${b.nota.basename} · ${this.sprints[b.sprint].nombre} · ${corta(Math.floor(b.desde))} al ${corta(ultimoDia(b.hasta))}${b.atraso ? ` · ${tarde}` : ""}`);
      const arriba = t.item.createDiv("bq-pitch-arriba");
      arriba.createSpan("bq-estado").innerHTML = iconoEstado(aTexto(frontmatter(this.app, b.nota).estado));
      t.item.createDiv({ cls: "bq-pitch-titulo", text: b.nota.basename, attr: { lang: "es" } });
      // La misma línea, en rojo desde el día en que se pasó del plazo. Los días van donde termina.
      const sano = Math.min(t.ancho, Math.max(0, b.plazo - semana - t.col));
      if (sano) this.talla(arriba, b.nota);
      if (sano < t.ancho) {
        const parte = `${(sano / t.ancho) * 100}%`;
        t.item.addClass("is-atraso");
        t.item.toggleClass("is-todo-atraso", !sano);
        t.item.style.setProperty("--a-tiempo", parte);
        // En un solo día no caben el nombre y la frase entera.
        if (t.termina) t.item.createSpan({ cls: "bq-atraso", text: sano || t.ancho > 1 ? tarde : `+${tarde.replace(" de atraso", "")}` });
      }
      if (t.empieza) this.bordePitch(t.item, b, "inicio");
      if (t.termina) this.bordePitch(t.item, b, "fin");
    }
    const citas = el.createDiv("bq-semana-citas");
    this.sprints.forEach((_, i) => this.demo(citas, i, semana, hoy));
    for (const r of reuniones) {
      if (r.dia < semana || r.dia > semana + 6) continue;
      const item = citas.createDiv("bq-reunion");
      item.style.gridColumn = String(r.dia - semana + 1);
      item.createSpan({ text: r.nombre });
      this.abrible(item, r.nota, r.nombre);
    }
    if (hoy >= semana && hoy < semana + 7) el.createDiv({ cls: "bq-ahora", attr: { "data-dia": hoy } });
    this.recibir(el, evt => this.sprintDe(this.diaEn(evt.clientX, evt.clientY)));
  }

  // La demo con QA de cada sprint: un bloque de 20 minutos por pitch, lleno cuando el pitch ya se cerró. Se arrastra a otro día.
  demo(citas: HTMLElement, i: number, semana: number, hoy: number) {
    const s = this.sprints[i], antes = this.demos;
    const pitches = this.barras.filter(b => b.sprint === i);
    const dia = diaDemo(s, antes[s.nombre] ?? null, pitches.map(b => b.cierre), hoy);
    if (dia < semana || dia > semana + 6 || (!pitches.length && s.hasta < hoy)) return;
    const el = citas.createDiv({ cls: "bq-demo", attr: { "aria-label": `Demo interna de ${s.nombre}, hasta ${DEMO} minutos por pitch. Arrastra para cambiar el día` } });
    el.style.gridColumn = String(dia - semana + 1);
    this.pintar(el, i);
    const titulo = el.createDiv("bq-demo-titulo");
    setIcon(titulo.createSpan("bq-demo-icono"), "presentation");
    titulo.createSpan({ text: this.sprintDe(dia) === i ? "Demo y QA" : `Demo y QA, ${s.nombre}` });
    if (pitches.length) {
      const bloques = el.createDiv("bq-demo-bloques");
      for (const b of pitches) {
        const bloque = bloques.createSpan({ cls: "bq-demo-bloque", attr: { "data-nota": b.nota.path } });
        bloque.toggleClass("is-listo", b.cierre !== null);
        bloque.toggleClass("is-encima", b.nota.path === this.resaltado);
        this.abrible(bloque, b.nota, `${b.nota.basename} · ${b.cierre === null ? "por mostrar" : "listo"}`);
      }
    }
    el.createDiv({ cls: "bq-demo-tiempo", text: pitches.length ? `${pitches.length} ${pitches.length === 1 ? "pitch" : "pitches"} · ${duracion(pitches.length * DEMO)}` : "Sin pitches todavía" });
    this.deslizar(el, `${s.nombre}-demo`, dia, d => { this.demos = { ...antes, [s.nombre]: d }; }, () => {
      const fechas = Object.entries(this.demos).filter(([n, d]) => this.sprints.some(x => x.nombre === n && demoNormal(x) !== d));
      this.config.set("demos", fechas.length ? Object.fromEntries(fechas.map(([n, d]) => [n, aFecha(d)])) : null);
      this.onDataUpdated();
    });
  }

  // Los pitches que nadie ha puesto en un sprint. Se arrastran al calendario, y de vuelta aquí para sacarlos.
  bandeja(marco: HTMLElement, sueltos: TFile[]) {
    const el = marco.createDiv("bq-bandeja");
    const cab = el.createDiv("bq-bandeja-cabeza");
    cab.createSpan({ text: "Sin sprint" });
    cab.createSpan({ cls: "bq-cuenta", text: String(sueltos.length) });
    const lista = el.createDiv("bq-bandeja-lista");
    if (!sueltos.length) lista.createDiv({ cls: "bq-bandeja-vacia", text: "Todos los pitches abiertos tienen sprint." });
    for (const nota of sueltos) {
      const fm = frontmatter(this.app, nota);
      const ficha = lista.createDiv("bq-suelto");
      this.pitch(ficha, nota, nota.basename);
      ficha.toggleClass("bq-entra", nota.path === this.recien);
      ficha.createSpan("bq-estado").innerHTML = iconoEstado(aTexto(fm.estado));
      ficha.createSpan({ cls: "bq-suelto-titulo", text: nota.basename });
      const pie = ficha.createDiv("bq-suelto-pie");
      pie.createSpan({ cls: "bq-suelto-prioridad", attr: { "aria-label": `Prioridad ${aTexto(fm.prioridad) || "sin definir"}` } }).innerHTML = iconoPrioridad(aTexto(fm.prioridad));
      this.talla(pie, nota);
      const mover = pie.createEl("button", { cls: "bq-suelto-mover", attr: { "aria-label": "Poner en un sprint" } });
      setIcon(mover, "calendar-plus");
      mover.addEventListener("click", evt => {
        evt.stopPropagation();
        const caja = mover.getBoundingClientRect();
        this.menu(nota).showAtPosition({ x: caja.left, y: caja.bottom + 4 });
      });
    }
    this.recibir(el, () => -1);
  }

  pintar(el: HTMLElement, sprint: number) {
    el.style.setProperty("--c", `var(--bq-sprint-${(sprint % COLORES) + 1})`);
  }

  talla(padre: HTMLElement, nota: TFile) {
    const t = aTexto(frontmatter(this.app, nota)["tamaño"]).toUpperCase();
    padre.createSpan({ cls: "bq-tam", text: t || "?", attr: { "aria-label": t ? `Tamaño ${t}` : "Sin tamaño: se cuenta como S" } });
  }

  // Lo que hacen todas las fichas y barras: clic o Enter abren la nota al lado.
  abrible(el: HTMLElement, nota: TFile, etiqueta: string) {
    el.setAttrs({ role: "button", tabindex: "0", "aria-label": etiqueta });
    const abrir = (evt: MouseEvent | KeyboardEvent) => {
      if (Keymap.isModEvent(evt)) this.app.workspace.getLeaf(Keymap.isModEvent(evt)).openFile(nota);
      else abrirAlLado(this.app, nota, el);
    };
    el.addEventListener("click", abrir);
    el.addEventListener("keydown", evt => { if (evt.key === "Enter" && evt.target === el) abrir(evt); });
  }

  // Un pitch además se arrastra entre sprints, y el clic derecho ofrece lo mismo en un menú.
  pitch(el: HTMLElement, nota: TFile, etiqueta: string) {
    this.abrible(el, nota, etiqueta);
    el.addEventListener("contextmenu", evt => { evt.preventDefault(); this.menu(nota).showAtMouseEvent(evt); });
    el.draggable = true;
    el.addEventListener("dragstart", evt => {
      evt.stopPropagation(); // Obsidian también escucha los arrastres
      evt.dataTransfer!.effectAllowed = "move";
      evt.dataTransfer!.setData("text/plain", nota.basename);
      this.arrastrado = nota;
      this.contenedor.addClass("is-arrastrando");
    });
    el.addEventListener("dragend", () => {
      this.arrastrado = null;
      this.contenedor.removeClass("is-arrastrando");
      this.apuntar(-1);
    });
  }

  // Recibe un pitch arrastrado. `cual` dice sobre qué sprint va el cursor; -1 lo deja sin sprint.
  recibir(el: HTMLElement, cual: (evt: DragEvent) => number) {
    el.addEventListener("dragover", evt => {
      if (!this.arrastrado) return;
      evt.preventDefault();
      evt.stopPropagation();
      evt.dataTransfer!.dropEffect = "move";
      this.apuntar(cual(evt));
    });
    el.addEventListener("drop", evt => {
      if (!this.arrastrado) return;
      evt.preventDefault();
      evt.stopPropagation();
      const sprint = cual(evt);
      if (sprint >= 0 || el.hasClass("bq-bandeja")) this.mover(this.arrastrado, sprint);
    });
  }

  // Mientras se arrastra: ilumina el sprint bajo el cursor y dice si el pitch cabe antes de soltarlo.
  private apuntado = -1;
  apuntar(sprint: number) {
    if (sprint === this.apuntado) return;
    this.apuntado = sprint;
    this.contenedor.querySelectorAll<HTMLElement>("[data-sprint]").forEach(el => {
      el.toggleClass("is-destino", Number(el.dataset.sprint) === sprint);
      el.toggleClass("no-cabe", Number(el.dataset.sprint) === sprint && !!this.arrastrado && this.libreCon(this.arrastrado, sprint) < 0);
    });
    this.contenedor.querySelectorAll<HTMLElement>("[data-espacio]").forEach(el => {
      const i = Number(el.dataset.espacio);
      el.setText(i === sprint && this.arrastrado ? this.veredicto(this.arrastrado, i) : this.estado(i));
    });
  }

  menu(nota: TFile) {
    const actual = aTexto(frontmatter(this.app, nota).ciclo);
    const menu = new Menu().setUseNativeMenu(false);
    this.sprints.forEach((s, i) => {
      menu.addItem(item => item.setTitle(`${s.nombre} · ${this.veredicto(nota, i)}`).setChecked(s.nombre === actual).onClick(() => this.mover(nota, i)));
    });
    if (actual) menu.addItem(item => item.setTitle("Sacar del sprint").setIcon("calendar-minus").onClick(() => this.mover(nota, -1)));
    return menu;
  }

  mover(nota: TFile, sprint: number) {
    const ciclo = sprint < 0 ? null : this.sprints[sprint].nombre;
    if ((aTexto(frontmatter(this.app, nota).ciclo) || null) === ciclo) return;
    this.recien = nota.path;
    // Las fechas puestas a mano eran del sprint del que sale: en el nuevo parte completo.
    const antes = this.barras.find(b => b.nota === nota)?.sprint ?? -1;
    this.app.fileManager.processFrontMatter(nota, fm => {
      fm.ciclo = ciclo;
      if (antes < 0 || antes === sprint) return;
      if (fm.inicio) fm.inicio = null;
      delete fm.fin;
    });
  }

  sprintDe(dia: number) {
    return this.sprints.findIndex(s => dia >= s.desde && dia <= s.hasta);
  }
  horas(nota: TFile) {
    return this.tallas[aTexto(frontmatter(this.app, nota)["tamaño"]).toUpperCase()] ?? 0;
  }
  total(sprint: number) {
    return habiles(this.sprints[sprint].desde, this.sprints[sprint].hasta + 1) * this.porDia;
  }
  // Las horas que quedarían en el sprint con este pitch: se arma la fila como si ya estuviera ahí.
  // ponytail: cuenta solo pitches. Las tareas sueltas casi nunca tienen tamaño; sumarlas cuando lo tengan.
  libreCon(nota: TFile, sprint: number) {
    if (this.barras.some(b => b.nota === nota && b.sprint === sprint)) return this.libres[sprint];
    const fichas = this.fichas.map(f => f.nota === nota ? { ...f, ciclo: this.sprints[sprint].nombre, inicio: null, fin: null } : f);
    return enFila(fichas, this.sprints, diaDe(new Date()), this.porDia).libres[sprint];
  }
  // Un sprint que terminó ya no tiene espacio que ofrecer.
  termino(sprint: number) {
    return this.sprints[sprint].hasta < diaDe(new Date());
  }
  estado(sprint: number) {
    return this.termino(sprint) ? "Terminado" : espacio(this.libres[sprint], this.tallas, this.barras.some(b => b.sprint === sprint));
  }
  // Cómo quedaría el sprint con este pitch.
  veredicto(nota: TFile, sprint: number) {
    if (this.termino(sprint)) return "Terminado";
    if (!this.horas(nota)) return "Falta el tamaño del pitch";
    return alSoltar(this.libreCon(nota, sprint), this.tallas);
  }
}
