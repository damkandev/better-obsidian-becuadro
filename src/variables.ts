import { Plugin } from "obsidian";
import { Decoration, EditorView, MatchDecorator, ViewPlugin, ViewUpdate } from "@codemirror/view";

// Variables de plantilla como [EMPRESA] o [CATEGORIA_VACANTE]: mayúsculas, dígitos y _ entre corchetes.
const VARIABLE = /\[([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9_]*)\]/g;

const marcador = new MatchDecorator({ regexp: VARIABLE, decoration: Decoration.mark({ class: "bq-variable" }) });
const editor = ViewPlugin.fromClass(
  class {
    decorations;
    constructor(view: EditorView) {
      this.decorations = marcador.createDeco(view);
    }
    update(u: ViewUpdate) {
      this.decorations = marcador.updateDeco(u, this.decorations);
    }
  },
  { decorations: v => v.decorations },
);

// En lectura, y en las celdas de las tablas del modo edición (que Obsidian dibuja sin post-procesadores), se envuelve el texto.
export function lectura(el: HTMLElement) {
  const caminante = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodos: Text[] = [];
  while (caminante.nextNode()) {
    const n = caminante.currentNode as Text;
    if (n.data.search(VARIABLE) >= 0 && !n.parentElement?.closest("code, pre, .bq-variable")) nodos.push(n);
  }
  for (const n of nodos) {
    const trozo = document.createDocumentFragment();
    let desde = 0;
    for (const m of n.data.matchAll(new RegExp(VARIABLE))) {
      trozo.append(n.data.slice(desde, m.index));
      trozo.createSpan({ cls: "bq-variable", text: m[0] });
      desde = m.index! + m[0].length;
    }
    trozo.append(n.data.slice(desde));
    n.replaceWith(trozo);
  }
}

export function variables(plugin: Plugin) {
  plugin.registerEditorExtension(editor);
  plugin.registerMarkdownPostProcessor(lectura);
}
