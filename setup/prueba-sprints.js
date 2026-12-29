// Prueba las cuentas de la vista «Sprints»: node setup/prueba-sprints.js
import assert from "node:assert/strict"
import { aDia, aFecha, alSoltar, armarSprints, avanzar, carriles, conDia, corta, demoNormal, diaDe, diaDemo, duracion, enFila, espacio, estirar, habiles, largosDe, leerTallas, lunes, tramo, ultimoDia } from "../src/plan.ts"

const d = aDia
assert.equal(d(""), null)
assert.equal(d(null), null)
assert.equal(diaDe(new Date(2026, 11, 21, 23, 59)), d("2026-12-21")) // de noche en Chile sigue siendo el mismo día
assert.equal(lunes(d("2026-12-20")), d("2026-12-14"))
assert.equal(lunes(d("2026-12-21")), d("2026-12-21"))
assert.equal(corta(d("2026-12-07")), "7 dic")
assert.equal(conDia(d("2026-12-21")), "lun 21 dic")

const s = armarSprints(["Sprint 1", "Sprint 2", "Sprint 3", "Sprint 4"], d("2026-12-07"))
assert.deepEqual([s[0].hasta, s[1].desde, s[1].hasta, s[3].hasta], ["2026-12-20", "2026-12-21", "2027-01-03", "2027-01-31"].map(d))

// El fin alarga el sprint y corre los que siguen, que conservan sus dos semanas.
const fechas = (x) => x.map((y) => `${corta(y.desde)}-${corta(y.hasta)}`)
const largo = estirar(s, 0, "fin", d("2026-12-23"))
assert.deepEqual(fechas(largo), ["7 dic-23 dic", "24 dic-6 ene", "7 ene-20 ene", "21 ene-3 feb"])
assert.equal(s[0].hasta, d("2026-12-20")) // no toca los originales
// Solo se guarda el que cambió, y leerlo de vuelta da lo mismo.
assert.deepEqual(largosDe(largo), { "Sprint 1": 17 })
assert.deepEqual(armarSprints(s.map((x) => x.nombre), d("2026-12-07"), { "Sprint 1": 17 }), largo)
assert.deepEqual(largosDe(estirar(largo, 0, "fin", d("2026-12-20"))), {})
for (const malos of [null, undefined, "x", { "Sprint 1": "x" }, { "Sprint 1": 0 }, { "Sprint 1": -3 }]) assert.deepEqual(armarSprints(s.map((x) => x.nombre), d("2026-12-07"), malos), s)
// El inicio mueve el límite con el anterior; el resto queda igual.
assert.deepEqual(fechas(estirar(s, 1, "inicio", d("2026-12-23"))), ["7 dic-22 dic", "23 dic-3 ene", "4 ene-17 ene", "18 ene-31 ene"])
assert.deepEqual(fechas(estirar(s, 0, "inicio", d("2026-12-09"))).slice(0, 2), ["9 dic-20 dic", "21 dic-3 ene"])
// Ningún sprint baja de un día.
assert.equal(corta(estirar(s, 1, "fin", d("2026-12-01"))[1].hasta), "21 dic")
assert.deepEqual(fechas(estirar(s, 1, "inicio", d("2026-12-01"))).slice(0, 2), ["7 dic-7 dic", "8 dic-3 ene"])
assert.equal(corta(estirar(s, 1, "inicio", d("2027-02-01"))[1].desde), "3 ene")

// Un sprint se parte en dos semanas: empieza en la primera y termina en la segunda.
const [lun7, lun14, lun21] = ["2026-12-07", "2026-12-14", "2026-12-21"].map(d)
assert.deepEqual(tramo(s[0].desde, s[0].hasta + 1, lun7), { col: 0, ancho: 7, empieza: true, termina: false })
assert.deepEqual(tramo(d("2026-12-16"), d("2026-12-18") + 1, lun14), { col: 2, ancho: 3, empieza: true, termina: true })
assert.equal(tramo(s[0].desde, s[0].hasta + 1, lun21), null)
// Un pitch que sigue la otra semana se corta el viernes. Si termina en fin de semana, llega hasta ahí.
assert.deepEqual(tramo(lun7 + 4.5, lun14 + 1, lun7, true), { col: 4.5, ancho: 0.5, empieza: true, termina: false })
assert.equal(tramo(lun7 + 4.5, lun7 + 6, lun7, true).ancho, 1.5)

// Media jornada el viernes y el resto el lunes.
assert.equal(avanzar(lun7 + 4.5, 1), lun14 + 0.5)
assert.equal(avanzar(lun7 + 5, 1), lun14 + 1)
assert.equal(avanzar(avanzar(avanzar(lun7, 1 / 3), 1 / 3), 1 / 3), lun7 + 1) // tres tercios son un día justo
assert.equal(habiles(lun7, lun21), 10)
assert.equal(habiles(lun14 + 0.5, lun7 + 4), -1.5)
assert.equal(ultimoDia(lun7 + 1), lun7)
assert.equal(ultimoDia(lun7 + 1.5), lun7 + 1)

// En fila: con 12 horas de trabajo al día, 16 ocupan un día y un tercio.
const hoy = lun21
const base = { ciclo: "", registros: [], inicio: null, fin: null, cierre: null, empezado: false, horas: 12 }
const fila = (pitches, dia = hoy) => enFila(pitches.map((p) => ({ ...base, ...p })), s, dia, 12)
const lugar = (p, dia) => fila([p], dia).lugares[0]
const rangos = (r) => r.lugares.map((x) => [x.desde - lun21, x.hasta - lun21].map((n) => +n.toFixed(2)))
assert.equal(lugar({}), null)
assert.equal(lugar({ ciclo: "Sprint 9" }), null)
const dos = { ciclo: "Sprint 2" }
const cuatro = [{ ...dos, horas: 16 }, { ...dos, horas: 16 }, { ...dos, horas: 8 }, { ...dos, horas: 8 }]
assert.deepEqual(rangos(fila(cuatro)), [[0, 1.33], [1.33, 2.67], [2.67, 3.33], [3.33, 4]])
assert.equal(fila(cuatro).libres[1], 72) // quedan 6 de los 10 días
// Uno atrasado del sprint anterior ocupa el día de hoy y corre a todos los que siguen.
const atrasado = { registros: ["Sprint 1"], empezado: true, horas: 32 }
assert.deepEqual(rangos(fila([...cuatro, atrasado])), [[1, 2.33], [2.33, 3.67], [3.67, 4.33], [4.33, 5], [-14, 1]])
assert.equal(fila([...cuatro, atrasado]).libres[1], 60)
assert.deepEqual([lugar(atrasado).plazo, lugar(atrasado).atraso], [s[0].hasta + 1, 1])
// Lo que no se empezó no parte antes de hoy. Lo que está en curso va primero, parte con el sprint y llega hasta hoy.
assert.deepEqual(rangos(fila([dos, { ...dos, empezado: true }], lun21 + 2)), [[3, 4], [0, 3]])
assert.equal(fila([], lun21 + 2).libres[1], 96)
// En sábado todavía no hay un día más de atraso.
assert.equal(lugar({ ...dos, empezado: true }, lun21 + 5).hasta, lun21 + 5)
// Si no caben, lo que pasa del cierre es atraso y le quita espacio al sprint que sigue.
const pasado = fila([{ ...dos, horas: 144 }])
assert.deepEqual([pasado.lugares[0].atraso, pasado.libres[1], pasado.libres[2]], [2, -24, 96])
// Retomado en otro sprint: parte en el primero y su plazo es el del nuevo.
const retomado = lugar({ ciclo: "Sprint 2", registros: ["Sprint 1"], empezado: true })
assert.deepEqual([retomado.sprint, retomado.desde, retomado.plazo, retomado.atraso], [1, s[0].desde, s[1].hasta + 1, 0])

// Los que están en curso van en paralelo: ninguno espera a otro, tampoco a uno atrasado del sprint anterior. Los que faltan parten después de todos.
const curso = { ...dos, empezado: true }
const juntos = fila([atrasado, { ...curso, inicio: lun21 + 1 }, { ...curso, inicio: lun21 + 6 }, curso, dos], lun21 + 8)
assert.deepEqual(rangos(juntos), [[-14, 9], [1, 9], [6, 9], [0, 9], [9, 10]])
assert.equal(juntos.libres[1], 24)
// Cada uno en su carril, el mismo todas las semanas. El que sigue a otro usa el suyo.
assert.deepEqual(carriles(juntos.lugares), [0, 2, 3, 1, 0])
assert.deepEqual(carriles(fila(cuatro).lugares), [0, 0, 0, 0])

// Listos: terminan el día en que se cerraron. Los del mismo día se reparten el tiempo según sus horas.
const uno = { ciclo: "Sprint 1" }
assert.equal(lugar({ ...uno, cierre: lun14 + 4 }).hasta, lun14 + 5)
assert.deepEqual(rangos(fila([{ ...uno, cierre: lun14 + 1, horas: 24 }, { ...uno, cierre: lun7 + 3, horas: 24 }, { ...uno, cierre: lun7 + 3, horas: 8 }])), [[-10, -5], [-14, -11], [-11, -10]])
assert.equal(lugar({ ...uno, cierre: hoy }).atraso, 1)
const raro = lugar({ ...dos, cierre: d("2026-12-18") }) // cerrado antes de que partiera su sprint
assert.ok(raro.desde < raro.hasta)

// Estirado a mano: manda la nota y corre a los que siguen.
assert.deepEqual(rangos(fila([{ ...dos, fin: lun21 + 2 }, dos])), [[0, 3], [3, 4]])
assert.deepEqual(rangos(fila([{ ...dos, inicio: lun21 + 1 }, dos])), [[1, 2], [2, 3]])
assert.deepEqual(lugar({ ...dos, fin: lun21 + 2 }).normal, { inicio: lun21, fin: lun21 })
assert.equal(lugar({ ...uno, empezado: true, fin: d("2026-12-23") }).atraso, 3)
// Se propuso terminar antes, ya pasó y sigue abierto: el atraso cuenta desde ahí.
const propuesto = lugar({ ...uno, empezado: true, fin: d("2026-12-18") })
assert.deepEqual([propuesto.hasta, propuesto.plazo, propuesto.atraso], [hoy + 1, d("2026-12-19"), 3])
assert.equal(aFecha(d("2026-12-23")), "2026-12-23")

// La demo: el jueves de la última semana, sin salirse del sprint.
assert.equal(corta(demoNormal(s[1])), "31 dic")
assert.equal(corta(demoNormal({ ...s[0], hasta: d("2026-12-22") })), "22 dic")
// Sprint terminado con un pitch abierto: sigue pendiente, va hoy. Cerrado tarde: el día del cierre. Elegido a mano: ese.
assert.equal(diaDemo(s[0], null, [d("2026-12-16"), null], hoy), hoy)
assert.equal(corta(diaDemo(s[0], null, [d("2026-12-19")], hoy)), "19 dic")
assert.equal(corta(diaDemo(s[0], null, [d("2026-12-10")], hoy)), "17 dic")
assert.equal(corta(diaDemo(s[1], d("2026-12-30"), [null], hoy)), "30 dic")
assert.deepEqual([20, 60, 100].map(duracion), ["20 min", "1 h", "1 h 40 min"])

const t = leerTallas("1, 2, 4")
assert.deepEqual(t, { S: 1, M: 2, L: 4 })
for (const mala of ["", "1, 2", "2, 1, 4", "a, b, c", "1, 2, 4, 8"]) assert.equal(leerTallas(mala), null)
assert.equal(espacio(14, t, false), "Caben 3 L y 1 M")
assert.equal(espacio(2, t, true), "Cabe 1 M más")
assert.equal(espacio(7, t, true), "Caben 1 L, 1 M y 1 S más")
assert.equal(espacio(0.5, t, true), "Completo")
assert.equal(espacio(0, t, true), "Completo")
assert.equal(espacio(-0.5, t, true), "Se pasa por 1 S")
assert.equal(espacio(-2, t, true), "Se pasa por 1 M")
assert.equal(alSoltar(2, t), "Cabe y queda para 1 M")
assert.equal(alSoltar(0, t), "Cabe justo")
assert.equal(alSoltar(-2, t), "No cabe: se pasa por 1 M")

console.log("sprints: ok")
