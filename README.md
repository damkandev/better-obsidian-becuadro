# better-obsidian-becuadro

Plugin de Obsidian que le da a la bóveda un aspecto sobrio y denso, al estilo de Linear. Lo usamos en becuadro para llevar pitches y tareas en Obsidian.

## Qué hace

- Tablas compactas en las vistas de Bases, con íconos de estado y prioridad.
- Panel lateral para abrir una nota sin perder la vista.
- Avisos de notas sin ver.
- Gráficos de avance.
- Accesos de la bóveda en la pestaña vacía.
- Transcripciones de reuniones mostradas como chat.

Lee las personas desde `operacion/opciones.md` (propiedad `personas` del frontmatter).

## Instalación

Requiere Node.js 24 o superior y Obsidian 1.10 o superior.

```console
npx github:damkandev/better-obsidian-becuadro
```

El instalador busca las bóvedas que Obsidian conoce en tu computador, te deja elegir una (u otra ruta), copia el plugin en `.obsidian/plugins/becuadro-linear/` y lo activa. Después abre la bóveda en Obsidian o recarga los complementos.

Desde una copia del repositorio también sirve:

```console
npm install
npm run setup
```

Para instalarlo a mano, copia `main.js`, `manifest.json` y `styles.css` en `.obsidian/plugins/becuadro-linear/` y activa «Estilo Linear de becuadro» en Configuración → Complementos de la comunidad.

## Licencia

Uso exclusivo del equipo de becuadro. Ver [LICENSE](LICENSE).
