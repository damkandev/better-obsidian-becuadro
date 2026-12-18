# better-obsidian-becuadro

Plugin de Obsidian con el que becuadro lleva pitches y tareas, con el orden y la densidad de Linear.

![Los pitches de una bóveda en la vista Lista, agrupados por estado, con prioridad, shaper, tamaño y avance](docs/despues-pitches.jpg)

```console
npx github:damkandev/better-obsidian-becuadro
```

## Antes y después

La misma bóveda, sin el plugin y con él. Los datos son de una bóveda de demostración.

| Sin el plugin | Con el plugin |
| --- | --- |
| ![Tabla de Bases con los pitches como enlaces y texto plano](docs/antes-pitches.jpg) | ![Vista Lista con íconos de estado, prioridad, iniciales del shaper y avance](docs/despues-pitches.jpg) |
| ![Nota de un pitch con propiedades en texto y el flujo en monoespaciado](docs/antes-pitch.jpg) | ![La misma nota con propiedades con ícono y el flujo dibujado en fichas](docs/despues-pitch.jpg) |

## Qué hace

- **Lista de pitches.** Una vista de Bases que agrupa los pitches por estado, con un ícono de avance como el de Linear. Cada pitch se despliega para mostrar sus tareas, y el estado, la prioridad, el tamaño y las personas se cambian con un clic.
- **Panel lateral.** Un clic en una fila abre la nota a la derecha, sin perder la vista.
- **Historial.** Una línea de tiempo con lo que pasó en los pitches y sus tareas. Sale de las líneas del `## Log` y de los cambios de estado en git.
- **Notas de pitch más legibles.** Las propiedades llevan ícono y los bloques `flujo` y `flujo-chat` se dibujan como pasos y fichas.
- **Navegación e Inicio.** La barra lateral muestra solo la carpeta `operacion/`, y las pestañas vacías abren un Inicio con las vistas y las notas recientes.
- **El papel de becuadro.** Tema claro, tipografía Commissioner y variables de plantilla como `[EMPRESA]` resaltadas.

![Historial de los pitches por día: cambios de etapa, tareas cerradas y acuerdos](docs/despues-historial.jpg)

## Instalación

Requiere Node.js 24 o superior y Obsidian 1.10 o superior.

```console
npx github:damkandev/better-obsidian-becuadro
```

El instalador pregunta en la misma terminal:

```
♮ becuadro plugin de Obsidian 2.0.0

✔ ¿En qué bóveda lo instalo? ~/Documentos/operacion
✔ Compilar el plugin · ya venía compilado
✔ Copiar el plugin · de 1.4.0 a 2.0.0
✔ Activar el plugin · ya estaba activado
✔ Buscar las personas del equipo · 4 en operacion/opciones.md
✔ Revisar git · el historial usa los commits

  Si Obsidian ya la tenía abierta, reinícialo. Si no aparece, desactiva el modo
  restringido en Configuración → Complementos de la comunidad.

✔ ¿Abro la bóveda en Obsidian? Sí
```

Busca las bóvedas que Obsidian conoce en tu computador, o te deja escribir otra ruta. Copia el plugin en `.obsidian/plugins/becuadro-linear/`, lo activa y avisa si a la bóveda le falta `operacion/opciones.md` (de ahí salen las personas) o git (de ahí salen las fechas del historial).

Desde una copia del repositorio, `npm install` y `npm run setup` hacen lo mismo con el código local.

## Desarrollo

```console
npm install
npm run dev     # recompila main.js al guardar
npm run build   # revisa tipos y compila
npm test        # prueba el instalador en bóvedas temporales
```

Para probarlo, enlaza el repo como `.obsidian/plugins/becuadro-linear/` de una bóveda y activa «Estilo Linear de becuadro» en Configuración → Complementos de la comunidad.

## Licencia

Uso exclusivo del equipo de becuadro. Ver [LICENSE](LICENSE).
