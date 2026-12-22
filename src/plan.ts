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

// La parte de un rango de días que cae en la semana que parte ese lunes.
export function tramo(desde: number, hasta: number, semana: number): Tramo | null {
  const a = Math.max(desde, semana), b = Math.min(hasta, semana + 6);
  return a > b ? null : { col: a - semana, ancho: b - a + 1, empieza: a === desde, termina: b === hasta };
}

// Dónde va un pitch. Manda su `ciclo`; si está vacío, valen los sprints donde se comprometieron sus tareas.
// Parte en el primero de esos sprints y llega al cierre del último, salvo que la nota diga otra cosa en `inicio` y `fin`.
// `cierre` es el día en que quedó listo: ahí termina, si no tiene `fin`. Si sigue abierto, llega por lo menos hasta hoy.
// Todo lo que pasa de `plazo` es atraso. El plazo es el cierre del sprint, o antes si el pitch se propuso terminar antes.
export type Fechas = { ciclo: string; registros: string[]; inicio: number | null; fin: number | null; cierre: number | null };
export function ubicar(p: Fechas, sprints: Sprint[], hoy: number) {
  const indice = (n: string) => sprints.findIndex(s => s.nombre === n);
  const propio = indice(p.ciclo);
  const todos = [propio, ...p.registros.map(indice)].filter(i => i >= 0);
  if (!todos.length) return null;
  const sprint = propio >= 0 ? propio : Math.max(...todos);
  // Lo que duraría sin tocarlo. Al devolver un borde a su lugar no hace falta guardar la fecha.
  const normal = { inicio: sprints[Math.min(...todos)].desde, fin: sprints[sprint].hasta };
  const listo = p.cierre !== null;
  const plazo = listo ? normal.fin : Math.min(p.fin ?? normal.fin, normal.fin);
  const hasta = listo ? p.fin ?? p.cierre! : Math.max(p.fin ?? normal.fin, hoy);
  return { sprint, desde: Math.min(p.inicio ?? normal.inicio, hasta), hasta, plazo, atraso: Math.max(0, hasta - plazo), normal };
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
// Lo que queda de un sprint, dicho en tallas y no en horas.
export function espacio(usadas: number, capacidad: number, tallas: Tallas) {
  const libre = capacidad - usadas;
  if (libre < 0) return `Se pasa por ${enTallas(Math.max(-libre, tallas.S), tallas).texto}`;
  if (libre < tallas.S) return "Completo";
  const { texto, cuantos } = enTallas(libre, tallas);
  return `${cuantos > 1 ? "Caben" : "Cabe"} ${texto}${usadas ? " más" : ""}`;
}
// Lo mismo, dicho mientras se arrastra un pitch: cómo quedaría el sprint si se suelta ahí.
export function alSoltar(usadas: number, capacidad: number, tallas: Tallas) {
  const libre = capacidad - usadas;
  if (libre < 0) return `No cabe: se pasa por ${enTallas(Math.max(-libre, tallas.S), tallas).texto}`;
  return libre < tallas.S ? "Cabe justo" : `Cabe y queda para ${enTallas(libre, tallas).texto}`;
}
