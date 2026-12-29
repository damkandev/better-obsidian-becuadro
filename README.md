# Becuadro Obsidian

Un plugin que convierte una bóveda de Obsidian en el lugar donde un equipo decide qué construir y sigue cómo va. Cada pitch y cada tarea es una nota en Markdown, guardada en git. El plugin les pone una lista, un calendario de sprints y a Claude o Codex para escribirlas y revisarlas.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/lista-oscuro.jpg">
  <img src="docs/lista-claro.jpg" alt="Los pitches de una bóveda agrupados por estado, con su ID, prioridad, shaper, tamaño y avance">
</picture>

## Para qué sirve

Un **pitch** describe un problema y cómo se va a resolver. Sale de lo que el cliente dijo en las reuniones, y ahí aparecen tres problemas:

| Lo que pasa | Lo que hace el plugin |
| --- | --- |
| Lo que dijo el cliente queda perdido en las transcripciones. | Las lee y propone pitches, cada uno con sus fuentes. |
| El pitch termina diciendo algo que el cliente no dijo, o que después cambió. | Lo contrasta con las fuentes y marca cada choque sobre el texto. |
| Nadie sabe qué está en curso, qué se atrasó ni qué cabe en el sprint. | Lo muestra en una lista y en un calendario que se actualizan solos. |

Todo queda en las notas. Quien no usa el plugin las abre y las edita igual.

## El recorrido de un pitch

### 1. Crearlo desde las reuniones

«Crear pitch», en el Inicio, lee las reuniones y propone problemas que ningún pitch cubre. Eliges uno, Claude escribe el borrador y te pregunta lo que falta. El borrador queda solo en tu computador hasta que aprietas «Subir».

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/crear-pitch-oscuro.jpg">
  <img src="docs/crear-pitch-claro.jpg" alt="Tres opciones de pitch, cada una con su evidencia y las reuniones de donde sale">
</picture>

### 2. Contrastarlo con sus fuentes

Cada afirmación se compara con lo que se dijo en las reuniones, con las reglas ya acordadas, con los otros pitches y con el código. La nota la destaca en **rojo** si no se sostiene, en **azul** si se sostiene en parte y en **verde** si se sostiene.

Al pasar el cursor ves las citas a favor y en contra, quién lo dijo, cuándo y un enlace a esa línea. El plugin busca cada cita en su archivo y avisa si no está, como en la primera de esta captura:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/contraste-oscuro.jpg">
  <img src="docs/contraste-claro.jpg" alt="Un fragmento en rojo y su ficha: dos citas en contra, una de ellas marcada porque no aparece en la nota, y cómo debería quedar">
</picture>

### 3. Resolver los choques

«Postular resolución» le pide a Claude su opinión y el cambio exacto que haría. Puedes resolver un punto o varios a la vez, o seguir la discusión en el chat. La nota no cambia hasta que aprietas «Resolver», y cada decisión queda anotada en su Log, con la fecha.

### 4. Llevarlo a un sprint

Los pitches se arrastran al calendario, que dice si caben antes de soltarlos. Los que se trabajan a la vez se ven uno bajo el otro, los atrasados quedan en rojo y los que faltan se corren solos.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/sprints-oscuro.jpg">
  <img src="docs/sprints-claro.jpg" alt="Calendario con un pitch atrasado en rojo, dos en curso en paralelo y uno que empieza la semana siguiente">
</picture>

## Qué más trae

- **Chat con Claude o Codex** al lado de la nota. Puedes citarle un fragmento para comentarlo.
- **Historial** de lo que pasó en los pitches y sus tareas, día por día.
- **Los cambios del equipo llegan solos.** El plugin revisa el repositorio cada minuto y te avisa qué notas cambiaron, sin pisar las que estás editando.
- **Notas más fáciles de leer:** propiedades con ícono, flujos dibujados como pasos y tema claro u oscuro.

El detalle de cada función está en la [guía](docs/guia.md).

## Instalación

```console
npx github:damkandev/better-obsidian-becuadro
```

El mismo comando sirve para actualizar.

| Necesitas | Para |
| --- | --- |
| Obsidian 1.10 o superior | Todo |
| Node.js 24 o superior | El instalador |
| La bóveda en un repositorio de git | Subir, traer cambios y el Historial |
| [Claude Code](https://claude.com/claude-code) o [Codex](https://github.com/openai/codex), con tu sesión iniciada | El chat, «Crear pitch» y el contraste |

El chat, «Crear pitch» y el contraste funcionan solo en escritorio y usan tu suscripción de Claude o Codex.

El instalador pregunta en la misma terminal:

```
♮ Becuadro Obsidian 2.3.0

✔ ¿En qué bóveda lo instalo? ~/Documentos/operacion
✔ Compilar el plugin · ya venía compilado
✔ Copiar el plugin · de 2.2.0 a 2.3.0
✔ Activar el plugin · ya estaba activado
✔ Buscar las personas del equipo · 4 en operacion/opciones.md
✔ Revisar git · el historial usa los commits

  Si Obsidian ya la tenía abierta, reinícialo. Si no aparece, desactiva el modo
  restringido en Configuración → Complementos de la comunidad.

✔ ¿Abro la bóveda en Obsidian? Sí
```

Busca las bóvedas que Obsidian conoce en tu computador, o te deja escribir otra ruta. Copia el plugin en `.obsidian/plugins/becuadro-linear/`, lo activa y avisa si a la bóveda le falta `operacion/opciones.md` (de ahí salen las personas) o git (de ahí salen las fechas del historial).

Desde una copia del repositorio, `npm install` y `npm run setup` hacen lo mismo con el código local.

## Qué puede hacer Claude en tu bóveda

Lo eliges en los ajustes del plugin: solo leer y editar notas, todo menos commit y push, o todo. **Viene en «todo»**, así que puede correr comandos, usar internet y hacer commit y push sin preguntarte. Si prefieres revisar antes, cámbialo después de instalar.

## Desarrollo

```console
npm install
npm run dev     # recompila main.js al guardar
npm run build   # revisa tipos y compila
npm test        # prueba el instalador en bóvedas temporales, cómo se leen las CLIs del chat y las cuentas de los sprints
npm run fotos   # fotografía cada pantalla en claro y en oscuro y avisa qué cambió
npm run oculto  # maneja un Obsidian sin ventana, para mirar y probar algo puntual
```

`fotos` y `oculto` (solo macOS) abren una copia de Obsidian que no aparece en pantalla ni en el Dock, con una bóveda de demostración y sin tocar el Obsidian que tengas abierto. Las fotos aprobadas quedan en tu computador: si un cambio es a propósito, `npm run fotos aprobar`. Los demás usos están al inicio de `visual/oculto.js` y `visual/fotos.js`.

Para probarlo, enlaza el repo como `.obsidian/plugins/becuadro-linear/` de una bóveda y activa «Becuadro Obsidian» en Configuración → Complementos de la comunidad.

## Licencia

Uso exclusivo del equipo de becuadro. Ver [LICENSE](LICENSE).
