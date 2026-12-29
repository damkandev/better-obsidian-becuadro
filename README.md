# Becuadro Obsidian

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
- **Sprints.** Un calendario que baja semana por semana, con cada sprint como una franja de color y sus pitches debajo, en fila: cada uno empieza donde termina el anterior y dura lo que dice su tamaño, sin contar los fines de semana. Van primero los listos, después los que están en curso y al final los que faltan, en el orden de la vista; si uno se atrasa, corre a los que siguen. Los que se trabajan a la vez se ven uno bajo el otro. Un pitch va en el sprint de su `ciclo` o, si está vacío, en el que se comprometieron sus tareas; si se pasa del sprint, el bloque sigue en rojo y dice los días de atraso. Los pitches sin sprint quedan al lado: al arrastrar uno al calendario, dice si cabe antes de soltarlo, y al soltarlo se guarda en `ciclo`. Los sprints y los pitches se alargan o acortan desde sus bordes: el fin de un sprint corre los que siguen, y las fechas de un pitch se guardan en `inicio` y `fin`. Cada sprint lleva una marca «Demo y QA», con un bloque de 20 minutos por pitch, que se arrastra a otro día. También muestra las reuniones y el día de hoy. Los nombres de los sprints salen de `ciclos`, en `operacion/opciones.md`; la fecha de inicio, las horas de trabajo al día y las de S, M y L se cambian en las opciones de la vista.
- **Panel lateral.** Un clic en una fila abre la nota a la derecha, sin perder la vista.
- **Historial.** Una línea de tiempo con lo que pasó en los pitches y sus tareas. Sale de las líneas del `## Log` y de los cambios de estado en git.
- **Notas de pitch más legibles.** Las propiedades llevan ícono y los bloques `flujo` y `flujo-chat` se dibujan como pasos y fichas.
- **Navegación e Inicio.** La barra lateral muestra solo la carpeta `operacion/`, y las pestañas vacías abren un Inicio con las vistas y las notas recientes.
- **Chat con Claude o Codex.** Un panel a la derecha (comando «Abrir chat» o el ícono de la barra) para conversar con Claude Code o Codex sobre la bóveda. Usa la suscripción con la que iniciaste sesión en esas CLIs, así que deben estar instaladas y con sesión iniciada. Qué pueden hacer depende de sus accesos (abajo), y la nota abierta va como contexto. Para comentar un fragmento, selecciónalo y elige «Comentar con Claude» en el clic derecho (o el comando «Comentar la selección en el chat»): queda citado con su nota y sus líneas sobre el campo de texto. Solo en escritorio.
- **Accesos del chat.** En los ajustes del plugin se elige con qué suscripción conversa el chat (Claude o Codex) y qué puede hacer sin preguntar: solo leer y editar notas, todo menos commit y push, o todo. Con «todo» el chat corre comandos, usa internet y tus herramientas, y puede hacer commit y push sin preguntarte. Abajo muestra las integraciones que ve el chat (Google Sheets, Aside, Linear…), agrupadas en conectadas, en tu computador y falta iniciar sesión, con un botón a los conectores de claude.ai.
- **Crear pitch.** Un botón en el Inicio abre, en la misma pestaña, una página donde Claude lee las reuniones y propone al menos tres pitches para problemas que ningún pitch cubre, cada uno con su evidencia y sus fuentes como adjuntos. Mientras trabaja, la página muestra cada paso: qué carpetas lista, qué reuniones lee y qué busca. Eliges una opción y escribe el borrador en `operacion/pitches/`. El borrador se abre al lado para comentarlo, y los comentarios vuelven a esa página. Las preguntas pendientes llegan como formulario: cada una con respuestas sugeridas para elegir con un clic y un campo libre, y «Responder» las manda juntas. También puedes comentar fragmentos de la nota; con cada respuesta el chat la va editando y pregunta lo que siga faltando.
- **Contraste del pitch con sus fuentes.** Al terminar un borrador, «Crear pitch» lo compara con las reuniones, las fuentes, las reglas ya acordadas, los otros pitches y el código. Busca lo que choca y también lo que el cliente dijo a favor. La nota muestra cada fragmento en rojo si no se sostiene, en azul si se sostiene en parte y en verde si se sostiene. Al pasar el cursor aparecen las citas de los dos lados, quién lo dijo, a qué hora, un enlace que abre la fuente en esa línea y cómo debería quedar. El plugin busca cada cita en su archivo, sea una nota o código del mismo repositorio, y avisa si no está. Lo que está afuera, como un documento o una web, lo comprueba Claude con sus herramientas. Cada cita dice de cuándo es, y las más recientes van primero. La barra sobre la nota lleva a cada punto y dice qué fuentes no se pudieron leer. En la misma ficha, «Postular resolución» le pide a Claude su opinión: conservar lo que dice el pitch, seguir a las fuentes o quedarse con una parte de cada uno, con el cambio exacto que haría. Si dos citas se contradicen, pesa más la más reciente. Mientras lo piensa, la ficha dice qué está haciendo y qué archivos abrió, y se puede detener. «Resolver» lo aplica a la nota y deja la decisión en su Log, con la fecha; Cmd+Z deshace las dos cosas. Con «Resolver varios», en la barra, se eligen puntos para postularlos o aprobarlos juntos: un solo agente ve el lote completo, y si un cambio deja a otro sin calzar, ese no se aplica y se propone de nuevo. Las propuestas corren aparte del chat, hasta tres a la vez. «Seguir en el chat» lleva el punto a la conversación para discutirlo. Lo resuelto deja de destacarse y se puede reabrir desde la barra. Para un pitch que ya existe, o que creó otro agente, usa el botón «Contrastar» de la barra o el comando «Contrastar el pitch con sus fuentes». El resultado se guarda en `.git/becuadro-contraste.json`: queda solo en tu computador y no se sube con la nota. Solo en escritorio.
- **Borradores y «Subir».** Un pitch que git aún no conoce aparece como «Borrador» en la Lista y con una barra en la nota. «Subir» hace commit solo de esa nota y push; lo demás que tengas sin commit no se toca. Si la nota ya estaba subida y tiene cambios, la barra dice «Cambios sin subir». Mientras son borradores, el plugin los anota en `.git/info/exclude`, así un `git add -A` no los sube por error; ese archivo es local y no se sube al repo.
- **ID de cada pitch.** Si la nota tiene la propiedad `id`, como ABC-7, se ve antes del nombre en la Lista. El plugin no la asigna: eso lo hace el repo de la bóveda, para que valga también en las notas de quien no usa el plugin. Al subir un pitch nuevo, el plugin espera su ID y lo trae.
- **Los cambios llegan solos.** Al volver a Obsidian y cada minuto, el plugin trae lo que subieron otras personas y muestra qué notas cambiaron, con un clic para abrirlas. No mezcla commits que no has subido ni pisa notas con cambios. Se apaga en los ajustes.
- **Traer cambios.** Un botón en el Inicio (y el comando «Traer cambios») baja lo que subieron otras personas y lo une con lo tuyo, sin tocar las notas que tengas sin commit. Si algo choca, dice qué notas son y deja todo como estaba. También cuida los borradores y lo que git ignora, que un `git pull` reemplaza sin avisar.
- **El papel de becuadro.** Claro u oscuro según el tema de Obsidian, tipografía Commissioner y variables de plantilla como `[EMPRESA]` resaltadas.

![Historial de los pitches por día: cambios de etapa, tareas cerradas y acuerdos](docs/despues-historial.jpg)

## Cómo se ve

Todo sale de la misma bóveda de demostración. En las grabaciones, las respuestas de Claude están guardadas de antes y se repiten más rápido, así que en tu bóveda va a tardar más.

**Crear pitch: lee las reuniones y propone opciones.** Cada paso muestra los archivos que lee, y cada opción lleva su evidencia y sus fuentes.

![Crear pitch: Claude lista archivos, lee los pitches y las reuniones, busca y propone seis opciones con sus fuentes](docs/crear-pitch-opciones.gif)

**Elegir una opción y responder las preguntas.** El borrador se abre al lado con la barra «Borrador» y el botón «Subir». Las preguntas llegan como formulario, y con las respuestas Claude edita la nota.

![Se elige una opción, el borrador se abre al lado y se responde el formulario de preguntas](docs/crear-pitch-borrador.gif)

**Comentar un fragmento.** El texto seleccionado queda citado con su nota y su línea sobre el campo del chat.

![Una línea del borrador citada en el chat, debajo del formulario de preguntas](docs/comentar.jpg)

**Chat al lado de la Lista.** El chat busca en las tareas y responde con enlaces a las notas. En la Lista, el pitch nuevo aparece como «Borrador».

![Pregunta en el chat lateral sobre las tareas que faltan, junto a la Lista de pitches](docs/chat.gif)

**Ajustes.** Con qué suscripción conversa el chat, qué puede hacer sin preguntar y qué integraciones ve.

![Ajustes del plugin: chat con Claude, accesos del chat e integraciones agrupadas](docs/ajustes.jpg)

## Instalación

Requiere Node.js 24 o superior y Obsidian 1.10 o superior. Para el chat y «Crear pitch» hace falta además [Claude Code](https://claude.com/claude-code) o [Codex](https://github.com/openai/codex) instalado, con la sesión de tu suscripción iniciada en la terminal.

```console
npx github:damkandev/better-obsidian-becuadro
```

El instalador pregunta en la misma terminal:

```
♮ Becuadro Obsidian 2.2.0

✔ ¿En qué bóveda lo instalo? ~/Documentos/operacion
✔ Compilar el plugin · ya venía compilado
✔ Copiar el plugin · de 2.1.0 a 2.2.0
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
npm test        # prueba el instalador en bóvedas temporales, cómo se leen las CLIs del chat y las cuentas de los sprints
npm run fotos   # fotografía cada pantalla en claro y en oscuro y avisa qué cambió
npm run oculto  # maneja un Obsidian sin ventana, para mirar y probar algo puntual
```

`fotos` y `oculto` (solo macOS) abren una copia de Obsidian que no aparece en pantalla ni en el Dock, con una bóveda de demostración y sin tocar el Obsidian que tengas abierto. Las fotos aprobadas quedan en tu computador: si un cambio es a propósito, `npm run fotos aprobar`. Los demás usos están al inicio de `visual/oculto.js` y `visual/fotos.js`.

Para probarlo, enlaza el repo como `.obsidian/plugins/becuadro-linear/` de una bóveda y activa «Becuadro Obsidian» en Configuración → Complementos de la comunidad.

## Licencia

Uso exclusivo del equipo de becuadro. Ver [LICENSE](LICENSE).
