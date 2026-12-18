// Corre los pasos del instalador sobre bóvedas temporales: node setup/prueba.js
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PASOS } from "./app.js"

const correr = async (boveda) => {
  const res = []
  for (const paso of PASOS) res.push(await paso.hacer(boveda))
  return res
}

// Bóveda completa: con opciones.md, git y otro plugin activo.
const boveda = mkdtempSync(join(tmpdir(), "boveda-"))
mkdirSync(join(boveda, ".obsidian"))
mkdirSync(join(boveda, "operacion"))
writeFileSync(join(boveda, ".obsidian/community-plugins.json"), '["otro"]')
writeFileSync(join(boveda, "operacion/opciones.md"), "---\npersonas:\n  - Ana\n  - Beto\nciclos:\n  - Sprint 1\n---\n")
execFileSync("git", ["init", "-q", boveda])

let res = await correr(boveda)
assert.ok(res.every((r) => !r.aviso), JSON.stringify(res))
assert.equal(res[3].detalle, "2 en operacion/opciones.md")
const plugin = join(boveda, ".obsidian/plugins/becuadro-linear")
for (const f of ["main.js", "manifest.json", "styles.css", "fonts/commissioner.woff2"]) assert.ok(existsSync(join(plugin, f)), f)
assert.deepEqual(JSON.parse(readFileSync(join(boveda, ".obsidian/community-plugins.json"), "utf8")), ["otro", "becuadro-linear"])

// Instalarlo de nuevo no lo duplica.
res = await correr(boveda)
assert.equal(res[2].detalle, "ya estaba activado")
rmSync(boveda, { recursive: true })

// Bóveda vacía: se instala igual, con avisos por opciones.md y git.
const vacia = mkdtempSync(join(tmpdir(), "boveda-"))
mkdirSync(join(vacia, ".obsidian"))
res = await correr(vacia)
assert.ok(res[3].aviso && res[4].aviso, JSON.stringify(res))
assert.deepEqual(JSON.parse(readFileSync(join(vacia, ".obsidian/community-plugins.json"), "utf8")), ["becuadro-linear"])
rmSync(vacia, { recursive: true })

console.log("ok")
