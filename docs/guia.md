# Guía de Becuadro Obsidian

El detalle de cada función. Para saber qué es el plugin y cómo instalarlo, parte por el [README](../README.md).

- [Cómo se organiza la bóveda](#cómo-se-organiza-la-bóveda)
- [Lista](#lista)
- [Sprints](#sprints)
- [Historial](#historial)
- [Crear pitch](#crear-pitch)
- [Contraste con las fuentes](#contraste-con-las-fuentes)
- [Resolver los choques](#resolver-los-choques)
- [Chat](#chat)
- [Subir y traer cambios](#subir-y-traer-cambios)
- [Notas y navegación](#notas-y-navegación)

## Cómo se organiza la bóveda

El plugin trabaja sobre la carpeta `operacion/`:

| Carpeta o archivo | Qué tiene |
| --- | --- |
| `pitches/` | Un pitch por nota, con `tipo: pitch` en sus propiedades |
| `tareas/` | Las tareas, con `tipo: tarea` y el enlace a su pitch |
| `reuniones/` | Las minutas y transcripciones |
| `plantillas/` | Las plantillas de pitch y de tarea |
| `opciones.md` | Las personas del equipo (`personas`) y los nombres de los sprints (`ciclos`) |

Las decisiones y los avances van al final de cada nota, bajo `## Log`, con fecha, autor y fuente.

## Lista

Una vista de Bases que agrupa los pitches por estado.

- La flecha de cada pitch muestra sus tareas.
- El estado, la prioridad, el tamaño y las personas se cambian con un clic.
- Un clic en la fila abre la nota a la derecha, sin perder la vista.
- Si la nota tiene la propiedad `id`, como ABC-7, se ve antes del nombre. Ese número lo asigna el repositorio de la bóveda, no el plugin.

## Sprints

Un calendario que baja semana por semana. Cada sprint es una franja de color, con sus pitches debajo.

**Dónde va cada pitch**

- En el sprint de su propiedad `ciclo`. Si está vacía, en el que se comprometieron sus tareas.
- Dura lo que dice su tamaño, sin contar los fines de semana.
- Primero van los listos, después los que están en curso y al final los que faltan, uno tras otro.
- Los que están en curso a la vez se ven uno bajo el otro.
- Si uno se atrasa, corre a los que faltan. Si se pasa del sprint, el bloque sigue en rojo y dice los días de atraso.

**Qué puedes mover**

- **Un pitch sin sprint:** arrástralo desde el lado. Antes de soltarlo dice si cabe.
- **Los bordes de un pitch:** cambian su `inicio` y su `fin`.
- **Los bordes de un sprint:** si cambia el fin, se corren los que siguen.
- **«Demo y QA»:** cuenta 20 minutos por pitch y se arrastra a otro día.

La fecha de inicio, las horas de trabajo al día y las horas de S, M y L se cambian en las opciones de la vista.

## Historial

Una línea de tiempo con lo que pasó en los pitches y sus tareas. Sale de las líneas del Log y de los cambios de estado en git.

![Historial de los pitches por día: cambios de etapa, tareas cerradas y acuerdos](historial.jpg)

## Crear pitch

1. Aprieta «Crear pitch» en el Inicio. Claude lee las reuniones y propone al menos tres problemas que ningún pitch cubre. Mientras trabaja, ves qué archivos abre.
2. Elige una opción. El borrador se escribe en `operacion/pitches/` y se abre al lado.
3. Responde las preguntas del formulario, con las respuestas sugeridas o las tuyas. También puedes comentar un fragmento de la nota.
4. Al terminar, el borrador se contrasta con sus fuentes.

## Contraste con las fuentes

Corre al terminar un borrador de «Crear pitch». Para un pitch que ya existe, usa el botón «Contrastar» de la nota o el comando «Contrastar el pitch con sus fuentes».

- **Qué revisa:** reuniones, fuentes, reglas acordadas, otros pitches y código. Busca lo que choca y también lo que el cliente dijo a favor.
- **Cómo se comprueba una cita:** el plugin la busca en su archivo, sea una nota o código del mismo repositorio, y avisa si no está. Lo que está afuera, como una web o un documento, lo comprueba Claude con las herramientas que tengas conectadas.
- **Qué pesa más:** cada cita dice de cuándo es y las más recientes van primero.
- **La barra sobre la nota:** lleva a cada punto y dice qué fuentes no se pudieron leer.
- **Dónde se guarda:** en `.git/becuadro-contraste.json`. Queda solo en tu computador y no se sube con la nota.

## Resolver los choques

![Lista para resolver varios puntos: una propuesta con el texto que saca y el que pone, y el botón «Resolver 3»](resolver-varios.jpg)

- **«Postular resolución»:** Claude dice si conservaría el pitch, seguiría a las fuentes o tomaría una parte de cada uno, con el cambio exacto. Si dos citas se contradicen, pesa más la más reciente. Se puede detener.
- **«Resolver»:** aplica el cambio y anota la decisión en el Log. Cmd+Z deshace las dos cosas.
- **«Resolver varios»:** eliges los puntos y los postulas o apruebas juntos. Un solo agente ve el lote completo, para que las propuestas no se contradigan. Si un cambio deja a otro sin calzar, ese no se aplica y se propone de nuevo.
- **«Seguir en el chat»:** lleva el punto a la conversación para discutirlo.
- **Reabrir:** lo resuelto deja de destacarse, y se puede reabrir desde la barra.

Las propuestas corren aparte del chat, hasta tres a la vez.

## Chat

Se abre con el ícono de la barra o el comando «Abrir chat». La nota abierta va como contexto.

Para comentar un fragmento, selecciónalo y elige «Comentar con Claude» en el clic derecho. Queda citado con su nota y sus líneas.

En los ajustes eliges si conversa con Claude o con Codex, y qué puede hacer sin preguntar:

| Acceso | Qué puede hacer |
| --- | --- |
| Solo leer y editar notas | Cambia notas. Lo que pide permiso, como usar internet, queda bloqueado |
| Todo, menos commit y push | Correr comandos y usar internet y tus herramientas |
| Todo, sin preguntar | Lo anterior, más commit y push |

Más abajo aparecen las integraciones que ve el chat y cuáles necesitan que inicies sesión.

![Ajustes del plugin: chat con Claude, accesos del chat e integraciones agrupadas](ajustes.jpg)

## Subir y traer cambios

**Subir.** Un pitch nuevo aparece como «Borrador» en la Lista y en la nota. «Subir» hace commit solo de esa nota y la manda al repositorio; lo demás que tengas sin commit no se toca. Si es nuevo, el plugin espera su ID y lo trae. Mientras es borrador queda anotado en `.git/info/exclude`, así un `git add -A` no lo sube por error.

**Traer.** Al volver a Obsidian, y cada minuto mientras lo tienes a la vista, el plugin trae lo que subieron otras personas y muestra qué notas cambiaron. No interrumpe mientras escribes.

| Si pasa esto | El plugin |
| --- | --- |
| Tienes commits sin subir | No mezcla nada. Usa «Traer cambios», en el Inicio, para unirlos. |
| Cambió una nota que estás editando | No la toca y te avisa una vez. |
| Los cambios chocan | Dice en qué notas y deja todo como estaba. |

Trae todo lo nuevo de la rama, no solo las notas. Se apaga en los ajustes, en «Traer cambios solo».

## Notas y navegación

- Las propiedades llevan ícono, y las variables de plantilla como `[EMPRESA]` se ven resaltadas.
- Los bloques de código `flujo` y `flujo-chat` se dibujan como pasos y conversaciones.
- La barra lateral muestra solo `operacion/`.
- Las pestañas vacías abren el Inicio, con las vistas y las notas recientes.
- El tema sigue el claro u oscuro de Obsidian, con la tipografía Commissioner.
