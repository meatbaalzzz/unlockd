---
title: Instalar Unlockd
description: Cómo compilar e instalar Unlockd en Arch Linux y otras distribuciones, actualizarlo y quitarlo.
---
Todavía no se ha publicado ninguna versión. Hasta entonces, la única forma de probar Unlockd es compilarlo tú.

> **No conectes todavía tu cuenta a una versión compilada por ti.** Antes, RetroAchievements tiene que reconocer a Unlockd. Todo lo demás se puede ver sin cuenta: pulsa **Omitir** en la primera pantalla.

## Arch Linux, CachyOS, Manjaro

El repositorio tiene una receta que crea un paquete normal, así que pacman puede actualizarlo y quitarlo.

1. Instala las herramientas de compilación:

   ```sh
   sudo pacman -S --needed base-devel git
   ```

2. Descarga la receta en una carpeta vacía:

   ```sh
   mkdir unlockd-git && cd unlockd-git
   curl -O https://raw.githubusercontent.com/meatbaalzzz/unlockd/main/packaging/aur/unlockd-git/PKGBUILD
   ```

3. Compila e instala. Tarda unos minutos y descarga lo que necesita:

   ```sh
   makepkg -si
   ```

Unlockd ya está en tu menú de aplicaciones. Para actualizarlo, vuelve a ejecutar `makepkg -si` en la misma carpeta.

## Otras distribuciones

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
sudo pacman -R unlockd-git
```

Tus ajustes y tu biblioteca se quedan en `~/.config/unlockd` y `~/.local/share/unlockd`. Borra las dos carpetas si no las quieres. Tus logros están en tu cuenta de RetroAchievements, así que no se pierden.
