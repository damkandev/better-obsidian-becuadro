// Prueba las cuentas de la vista «Sprints»: node setup/prueba-sprints.js
import assert from "node:assert/strict"
import { aDia, aFecha, alSoltar, armarSprints, conDia, corta, demoNormal, diaDe, diaDemo, duracion, espacio, estirar, largosDe, leerTallas, lunes, tramo, ubicar } from "../src/plan.ts"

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
assert.deepEqual(tramo(s[0].desde, s[0].hasta, d("2026-12-07")), { col: 0, ancho: 7, empieza: true, termina: false })
assert.deepEqual(tramo(d("2026-12-16"), d("2026-12-18"), d("2026-12-14")), { col: 2, ancho: 3, empieza: true, termina: true })
assert.equal(tramo(s[0].desde, s[0].hasta, d("2026-12-21")), null)

const hoy = d("2026-12-21")
const pitch = { ciclo: "", registros: [], inicio: null, fin: null, cierre: null }
const lugar = (p) => { const { normal, ...resto } = ubicar({ ...pitch, ...p }, s, hoy); return resto }
assert.equal(ubicar(pitch, s, hoy), null)
assert.equal(ubicar({ ...pitch, ciclo: "Sprint 9" }, s, hoy), null)
assert.deepEqual(lugar({ ciclo: "Sprint 2" }), { sprint: 1, desde: s[1].desde, hasta: s[1].hasta, plazo: s[1].hasta, atraso: 0 })
// Sin ciclo, por sus tareas; el sprint terminó y sigue abierto: llega hasta hoy.
assert.deepEqual(lugar({ registros: ["Sprint 1"] }), { sprint: 0, desde: s[0].desde, hasta: hoy, plazo: s[0].hasta, atraso: 1 })
// Retomado en otro sprint: parte donde empezó y cuenta en el nuevo.
assert.deepEqual(lugar({ ciclo: "Sprint 2", registros: ["Sprint 1"] }), { sprint: 1, desde: s[0].desde, hasta: s[1].hasta, plazo: s[1].hasta, atraso: 0 })
// Cerrado antes: termina el día del cierre. Un cierre anterior al inicio no deja un rango al revés.
assert.equal(ubicar({ ...pitch, ciclo: "Sprint 1", cierre: d("2026-12-18") }, s, hoy).hasta, d("2026-12-18"))
const raro = ubicar({ ...pitch, ciclo: "Sprint 2", cierre: d("2026-12-18") }, s, hoy)
assert.ok(raro.desde <= raro.hasta)

// Estirado a mano: lo que pasa del cierre del sprint es atraso.
assert.deepEqual(lugar({ ciclo: "Sprint 1", fin: d("2026-12-23") }), { sprint: 0, desde: s[0].desde, hasta: d("2026-12-23"), plazo: s[0].hasta, atraso: 3 })
// Se propuso terminar antes, ya pasó y sigue abierto: el atraso cuenta desde ahí.
assert.deepEqual(lugar({ ciclo: "Sprint 1", fin: d("2026-12-18") }), { sprint: 0, desde: s[0].desde, hasta: hoy, plazo: d("2026-12-18"), atraso: 3 })
// Listo: termina en `fin` si lo tiene, y si no el día del cierre. Si cerró después del sprint, el atraso queda a la vista.
assert.equal(lugar({ ciclo: "Sprint 1", fin: d("2026-12-16"), cierre: d("2026-12-18") }).hasta, d("2026-12-16"))
const tarde = lugar({ ciclo: "Sprint 1", cierre: hoy })
assert.ok(tarde.hasta === hoy && tarde.atraso === 1)
assert.equal(lugar({ ciclo: "Sprint 1", cierre: d("2026-12-18") }).atraso, 0)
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
assert.equal(espacio(0, 14, t), "Caben 3 L y 1 M")
assert.equal(espacio(12, 14, t), "Cabe 1 M más")
assert.equal(espacio(7, 14, t), "Caben 1 L, 1 M y 1 S más")
assert.equal(espacio(13.5, 14, t), "Completo")
assert.equal(espacio(14, 14, t), "Completo")
assert.equal(espacio(14.5, 14, t), "Se pasa por 1 S")
assert.equal(espacio(16, 14, t), "Se pasa por 1 M")
assert.equal(alSoltar(12, 14, t), "Cabe y queda para 1 M")
assert.equal(alSoltar(14, 14, t), "Cabe justo")
assert.equal(alSoltar(16, 14, t), "No cabe: se pasa por 1 M")

console.log("sprints: ok")
