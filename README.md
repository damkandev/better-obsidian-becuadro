# better-obsidian-becuadro

Plugin de Obsidian de becuadro. En reconstrucción desde la versión 2.0.0; la versión anterior (1.4.0) está en la historia de git.

## Instalación

Requiere Node.js 24 o superior.

```console
npx github:damkandev/better-obsidian-becuadro
```

El instalador busca las bóvedas que Obsidian conoce en tu computador y te deja elegir una o escribir otra ruta. Después compila el plugin, lo copia en `.obsidian/plugins/becuadro-linear/` y lo activa. También revisa que la bóveda tenga `operacion/opciones.md` con las personas y que use git. Al final puede abrir la bóveda en Obsidian.

Desde una copia del repositorio, `npm install` y `npm run setup` hacen lo mismo con el código local.

## Desarrollo

Requiere Node.js 24 o superior y Obsidian 1.10 o superior.

```console
npm install
npm run dev     # recompila main.js al guardar
npm run build   # revisa tipos y compila
```

Para probarlo, enlaza el repo como `.obsidian/plugins/becuadro-linear/` de una bóveda y activa «Estilo Linear de becuadro» en Configuración → Complementos de la comunidad.

## Licencia

Uso exclusivo del equipo de becuadro. Ver [LICENSE](LICENSE).
