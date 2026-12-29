import type { Evento } from "./agentes";
import { lanzar, pathDelShell } from "./chat";
import type Becuadro from "./main";

// Encargos al agente que corren aparte del chat: varios a la vez, sin ocupar la conversación. Los que no caben esperan su turno.
const A_LA_VEZ = 3;
let corriendo = 0;
const cola: (() => void)[] = [];
const vivos = new Set<{ kill(): void }>();

type Oyentes = { alPartir(): void; alPaso(texto: string): void; alTexto(escrito: string): void; alFin(aviso?: string): void };

// Devuelve cómo detenerlo. `alFin` llega siempre y una sola vez.
export function consultar(plugin: Becuadro, base: string, mensaje: string, oye: Oyentes): () => void {
  let hijo: { kill(): void } | undefined, escrito = "", detenido = false;
  const soltar = () => {
    corriendo--;
    cola.shift()?.();
  };
  const oir = (ev: Evento) => {
    if (ev.tipo === "herramienta") oye.alPaso(ev.texto.split(`${base}/`).join(""));
    else if (ev.tipo === "error") {
      soltarHijo();
      oye.alFin(ev.texto);
    } else if (ev.tipo === "texto") {
      escrito += (ev.nuevo ? "\n\n" : "") + ev.texto;
      oye.alTexto(escrito);
    }
    return true;
  };
  let fin = false;
  const soltarHijo = () => {
    if (fin) return false;
    fin = true;
    if (hijo) vivos.delete(hijo);
    soltar();
    return true;
  };
  const partir = async () => {
    corriendo++;
    oye.alPartir();
    const path = await pathDelShell();
    if (detenido) return void (soltarHijo() && oye.alFin());
    const h = hijo = lanzar(path, base, plugin.chat, mensaje, undefined, plugin.acceso, ev => !fin && oir(ev), aviso => { if (soltarHijo()) oye.alFin(aviso); });
    vivos.add(h);
  };
  if (corriendo < A_LA_VEZ) partir();
  else cola.push(partir);
  return () => {
    if (detenido || fin) return;
    detenido = true;
    if (hijo) return hijo.kill();
    const espera = cola.indexOf(partir);
    if (espera < 0) return; // está partiendo: se corta apenas tenga el PATH
    cola.splice(espera, 1);
    fin = true;
    oye.alFin();
  };
}

export function detenerConsultas() {
  cola.length = 0;
  for (const h of vivos) h.kill();
}
