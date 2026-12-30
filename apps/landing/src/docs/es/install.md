---
title: Instalar Unlockd
description: Cómo instalar Unlockd en Arch Linux y otras distribuciones, compilarlo tú, actualizarlo y quitarlo.
---
Unlockd funciona en Linux de 64 bits. Es una versión alfa: RetroAchievements aún no lo tiene en su lista de clientes reconocidos y, de momento, ningún port publicado funciona con él.

## Arch Linux, CachyOS, Manjaro

Cada versión trae un `PKGBUILD`, la receta de un paquete normal. Descarga la versión, la comprueba y se la entrega a pacman.

1. Instala las herramientas de empaquetado si no las tienes:

   ```sh
   sudo pacman -S --needed base-devel
   ```

2. Descarga la receta en una carpeta vacía e instala:

   ```sh
   mkdir unlockd && cd unlockd
   curl -LO https://github.com/meatbaalzzz/unlockd/releases/latest/download/PKGBUILD
   makepkg -si
   ```

Unlockd ya está en tu menú de aplicaciones. Para actualizarlo, repite las dos últimas órdenes en la misma carpeta.

Todavía no está en el AUR, porque ahora mismo el AUR no acepta cuentas nuevas. Si ves allí un paquete con este nombre, no es nuestro.

## Otras distribuciones: AppImage

1. Descarga el archivo que termina en `.AppImage` de la [última versión](https://github.com/meatbaalzzz/unlockd/releases/latest).
2. Dale permiso para ejecutarse. En casi todos los gestores de archivos está en **Propiedades**. En una terminal:

   ```sh
   chmod +x Unlockd-*.AppImage
   ```

3. Ábrelo. Para actualizar, descarga el archivo nuevo, sustituye el anterior y ejecuta una vez `./Unlockd-*.AppImage ctl shutdown`.

Necesita un sistema más o menos tan reciente como Ubuntu 24.04.

## Compilarlo tú

Necesitas Rust estable, un compilador de C, Node.js 22 o posterior y los archivos de desarrollo de WebKitGTK 4.1 y gtk-layer-shell.

1. Descarga el código:

   ```sh
   git clone https://github.com/meatbaalzzz/unlockd.git
   cd unlockd
   ```

2. Compila los cuatro programas en una carpeta y ordénalos como los espera tu sistema:

   ```sh
   packaging/build.sh out/bin
   packaging/install.sh out/bin out/root
   ```

3. En `out/root/usr` está todo lo que instala Unlockd. Para probarlo sin instalar nada, ejecuta `out/bin/unlockd-app`.

## Qué se instala

| Programa | Qué hace |
|---|---|
| `unlockd` | El servicio que espera a los juegos. Mientras espera no gasta procesador |
| `unlockd-app` | La app que abres desde el menú |
| `unlockd-overlay` | Dibuja los avisos sobre el juego. Solo funciona mientras hay uno abierto |
| `unlockctl` | Hace lo mismo desde una terminal. Mira [Línea de comandos](../command-line/) |

## Quitarlo

```sh
unlockctl autostart off
unlockctl shutdown
sudo pacman -R unlockd-bin
```

Con la AppImage, pon su archivo delante, como en `./Unlockd-*.AppImage ctl shutdown`, y después bórrala.

Tus ajustes y tu biblioteca se quedan en `~/.config/unlockd` y `~/.local/share/unlockd`. Borra las dos carpetas si no las quieres. Tus logros están en tu cuenta de RetroAchievements, así que no se pierden.
