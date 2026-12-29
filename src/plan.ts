// Las cuentas de la vista «Sprints», sin Obsidian, para poder probarlas: node setup/prueba-sprints.js
// Los días son enteros desde 1970 en UTC: se suman y comparan sin horas ni cambios de hora.
const MS = 86400000;
export const LARGO = 14; // la metodología: un sprint dura dos semanas. Solo se anotan los que duraron otra cosa.

export type Sprint = { nombre: string; desde: number; hasta: number };
export type Tramo = { col: number; ancho: number; empieza: boolean; termina: boolean };
export type Tallas = Record<string, number>; // { S: 8, M: 16, L: 40 }

export function aDia(valor: unknown): number | null {
  const m = String(valor ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / MS : null;
}
export const aFecha = (dia: number) => new Date(dia * MS).toISOString().slice(0, 10);
export const diaDe = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / MS;
export const lunes = (dia: number) => dia - (dia + 3) % 7; // 1970-01-01 fue jueves

const formato = (o: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("es-CL", { ...o, timeZone: "UTC" });
  return (dia: number) => f.format(new Date(dia * MS)).replace(/[-.,]/g, " ").replace(/\s+/g, " ").trim();
};
export const corta = formato({ day: "numeric", month: "short" }); // 7 dic
export const conDia = formato({ weekday: "short", day: "numeric", month: "short" }); // lun 21 dic
export const numero = formato({ day: "numeric" });

// Los sprints van uno tras otro, sin huecos. `largos` trae los días de los que no duran dos semanas.
export function armarSprints(ciclos: string[], inicio: number, largos: unknown = {}): Sprint[] {
  let desde = inicio;
  return ciclos.map(nombre => {
    const largo = Number((largos as Record<string, unknown> | null)?.[nombre]);
    const sprint = { nombre, desde, hasta: desde + (Number.isInteger(largo) && largo > 0 ? largo : LARGO) - 1 };
    desde = sprint.hasta + 1;
    return sprint;
  });
}
export const largo = (s: Sprint) => s.hasta - s.desde + 1;
export const largosDe = (sprints: Sprint[]) => Object.fromEntries(sprints.filter(s => largo(s) !== LARGO).map(s => [s.nombre, largo(s)]));

// Lleva un borde de un sprint hasta ese día. El fin corre los sprints que siguen, que conservan su largo.
// El inicio mueve el límite con el sprint anterior y no cambia cuándo termina este. Ninguno baja de un día.
export function estirar(sprints: Sprint[], i: number, borde: "inicio" | "fin", dia: number): Sprint[] {
  const nuevos = sprints.map(s => ({ ...s }));
  const este = nuevos[i], anterior = nuevos[i - 1];
  if (borde === "fin") {
    const corre = Math.max(dia, este.desde) - este.hasta;
    este.hasta += corre;
    for (const s of nuevos.slice(i + 1)) { s.desde += corre; s.hasta += corre; }
  } else {
    este.desde = Math.min(Math.max(dia, anterior ? anterior.desde + 1 : dia), este.hasta);
    if (anterior) anterior.hasta = este.desde - 1;
  }
  return nuevos;
}

// Los pitches se miden en fracciones de día: 12,5 es la mitad de la jornada del día 12. El fin no se incluye.
// Los sábados y domingos no se trabaja. Se redondea a 1/24 de día, que es también la cuadrícula del calendario.
export const PARTES = 24;
const calzar = (t: number) => Math.round(t * PARTES) / PARTES;
const esFinde = (t: number) => (Math.floor(t) + 3) % 7 > 4;
const habil = (t: number) => esFinde(t) ? lunes(Math.floor(t)) + 7 : t;
export function avanzar(t: number, dias: number) {
  let queda = calzar(dias);
  while (queda > 0) {
    t = habil(t);
    const paso = Math.min(queda, Math.floor(t) + 1 - t);
    t = calzar(t + paso);
    queda = calzar(queda - paso);
  }
  return t;
}
// Los días de trabajo entre dos momentos. Negativo si van al revés.
export function habiles(a: number, b: number): number {
  if (b < a) return -habiles(b, a);
  let n = 0;
  for (let d = Math.floor(a); d < b; d++) if (!esFinde(d)) n += Math.min(b, d + 1) - Math.max(a, d);
  return n;
}
export const ultimoDia = (hasta: number) => Math.ceil(hasta) - 1;

// La parte de un rango que cae en la semana que parte ese lunes. Un pitch que sigue la otra semana se corta el viernes.
export function tramo(desde: number, hasta: number, semana: number, soloHabiles = false): Tramo | null {
  const a = Math.max(desde, semana);
  const b = soloHabiles && hasta > semana + 7 && a < semana + 5 ? semana + 5 : Math.min(hasta, semana + 7);
  return a >= b ? null : { col: a - semana, ancho: b - a, empieza: a === desde, termina: b === hasta };
}

// Pone los pitches en fila: cada uno empieza donde termina el anterior y dura lo que dicen sus horas.
// Los que están en curso van en paralelo: parten después de los listos, sin esperarse entre ellos, y los que faltan siguen después de todos.
// Va en el sprint de su `ciclo` o, si está vacío, en los que se comprometieron sus tareas: parte en el primero y debe cerrar en el último.
// Dentro de un sprint van primero los listos, después el que está en curso y al final los que faltan, en el orden de la vista.
// Mandan los hechos: uno listo termina el día en que se cerró, uno en curso llega por lo menos hasta hoy y uno sin empezar no parte antes de hoy.
// `inicio` y `fin` de la nota mandan sobre la cuenta, y corren a los que siguen. Lo que pasa de `plazo` es atraso.
export type Fechas = { ciclo: string; registros: string[]; inicio: number | null; fin: number | null; cierre: number | null; empezado: boolean; horas: number };
export type Lugar = { sprint: number; desde: number; hasta: number; plazo: number; atraso: number; normal: { inicio: number; fin: number } };
export function enFila(pitches: Fechas[], sprints: Sprint[], hoy: number, porDia: number) {
  const indice = (n: string) => sprints.findIndex(s => s.nombre === n);
  const finHoy = esFinde(hoy) ? lunes(hoy) + 5 : hoy + 1;
  const fila = pitches.map((p, i) => {
    const propio = indice(p.ciclo), todos = [propio, ...p.registros.map(indice)].filter(n => n >= 0);
    return { p, i, primero: Math.min(...todos), sprint: propio >= 0 ? propio : Math.max(...todos), turno: p.cierre !== null ? 0 : p.empezado ? 1 : 2 };
  }).sort((a, b) => a.turno - b.turno || (a.p.cierre ?? 0) - (b.p.cierre ?? 0));

  const lugares: (Lugar | null)[] = pitches.map(() => null);
  let t = -Infinity, cerrado = -Infinity; // hasta dónde llegan todos, y hasta dónde los listos
  // Las horas que le quedan a cada sprint después del último pitch. Negativas si se pasa.
  const libres = sprints.map((s, n) => {
    t = Math.max(t, s.desde);
    cerrado = Math.max(cerrado, s.desde);
    const suyos = fila.filter(x => x.primero === n);
    suyos.forEach(({ p, i, sprint }, k) => {
      const parte = habil(p.cierre === null && !p.empezado ? Math.max(t, hoy) : cerrado);
      let desde = p.inicio ?? parte, normal: number;
      if (p.cierre !== null) {
        // Los que se cerraron el mismo día se reparten ese tiempo según sus horas.
        const juntos = suyos.slice(k).filter(x => x.p.cierre === p.cierre).reduce((h, x) => h + x.p.horas, 0);
        const dias = habiles(desde, p.cierre + 1);
        normal = dias > 0 ? avanzar(desde, dias * p.horas / juntos) : p.cierre + 1;
      } else normal = Math.max(avanzar(desde, p.horas / porDia), p.empezado ? finHoy : 0);
      const hasta = p.fin === null ? normal : p.cierre !== null ? p.fin + 1 : Math.max(p.fin + 1, finHoy);
      if (desde >= hasta) desde = hasta - 1;
      const cierra = sprints[sprint].hasta + 1;
      const plazo = p.cierre === null && p.fin !== null ? Math.min(p.fin + 1, cierra) : cierra;
      lugares[i] = { sprint, desde, hasta, plazo, atraso: Math.max(0, Math.ceil(hasta - plazo)), normal: { inicio: Math.floor(parte), fin: ultimoDia(normal) } };
      t = Math.max(t, hasta);
      if (p.cierre !== null) cerrado = Math.max(cerrado, hasta);
    });
    return habiles(Math.max(t, hoy <= s.hasta ? hoy : t), s.hasta + 1) * porDia;
  });
  return { lugares, libres };
}

// Los pitches que coinciden en el tiempo van uno bajo el otro: cada uno toma el primer carril libre, por orden de inicio.
export function carriles(barras: { desde: number; hasta: number }[]): number[] {
  const fines: number[] = [], carril: number[] = [];
  for (const [i, b] of [...barras.entries()].sort((x, y) => x[1].desde - y[1].desde)) {
    const libre = fines.findIndex(f => f <= b.desde);
    carril[i] = libre < 0 ? fines.length : libre;
    fines[carril[i]] = b.hasta;
  }
  return carril;
}

// La demo interna, con QA, va antes de mostrar el sprint afuera: el jueves de la última semana, si no se elige otro día.
// `cierres` trae el día en que se cerró cada pitch, o null si sigue abierto: mientras quede uno, la demo está pendiente y no puede ir antes de hoy.
export const DEMO = 20; // minutos por pitch, como máximo
export const demoNormal = (s: Sprint) => Math.max(s.desde, Math.min(s.hasta, lunes(s.hasta) + 3));
export const diaDemo = (s: Sprint, elegido: number | null, cierres: (number | null)[], hoy: number) =>
  elegido ?? Math.max(demoNormal(s), ...cierres.map(c => c ?? hoy));
export const duracion = (min: number) => [min >= 60 && `${Math.floor(min / 60)} h`, min % 60 && `${min % 60} min`].filter(Boolean).join(" ");

// «8, 16, 40» → { S: 8, M: 16, L: 40 }. Si no son tres números que crecen, null.
export function leerTallas(v: unknown): Tallas | null {
  const [S, M, L, ...resto] = String(v ?? "").split(/[,;/\s]+/).filter(Boolean).map(Number);
  return !resto.length && S > 0 && M > S && L > M ? { S, M, L } : null;
}

// Un espacio dicho en tallas, de la más grande a la más chica: 48 → «1 L y 1 S».
function enTallas(horas: number, tallas: Tallas) {
  const partes: string[] = [];
  let cuantos = 0;
  for (const t of ["L", "M", "S"]) {
    const n = Math.floor(horas / tallas[t]);
    if (n) partes.push(`${n} ${t}`);
    cuantos += n;
    horas -= n * tallas[t];
  }
  return { texto: partes.join(", ").replace(/, ([^,]*)$/, " y $1"), cuantos };
}
// Las horas que quedan de un sprint, dichas en tallas.
export function espacio(libre: number, tallas: Tallas, ocupado: boolean) {
  if (libre < 0) return `Se pasa por ${enTallas(Math.max(-libre, tallas.S), tallas).texto}`;
  if (libre < tallas.S) return "Completo";
  const { texto, cuantos } = enTallas(libre, tallas);
  return `${cuantos > 1 ? "Caben" : "Cabe"} ${texto}${ocupado ? " más" : ""}`;
}
// Lo mismo, dicho mientras se arrastra un pitch: cómo quedaría el sprint si se suelta ahí.
export function alSoltar(libre: number, tallas: Tallas) {
  if (libre < 0) return `No cabe: se pasa por ${enTallas(Math.max(-libre, tallas.S), tallas).texto}`;
  return libre < tallas.S ? "Cabe justo" : `Cabe y queda para ${enTallas(libre, tallas).texto}`;
}
