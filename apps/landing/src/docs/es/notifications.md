---
title: Notificaciones
description: Cambia el estilo, la esquina, el tamaño, el fondo y el sonido de las notificaciones, y qué esperar en tu escritorio.
---
Abre **Ajustes**, **Notificaciones**. La vista previa de arriba cambia a la vez que tú, y **Mostrarla en mi pantalla** envía una de verdad a tu escritorio.

![Ajustes de notificaciones, con una vista previa sobre un nivel pixelado](../../assets/docs/es/notifications.webp)

## Qué puedes cambiar

| Ajuste | Qué hace |
|---|---|
| Mostrar notificaciones sobre el juego | Las activa o desactiva. Los logros se consiguen igual |
| Estilo | Hay seis, cada uno con su aspecto, su movimiento y su sonido |
| Posición | Uno de seis sitios de la pantalla |
| Fondo | Lo sólido que es. Solo se aclara el fondo, así que el texto se sigue leyendo |
| Tamaño | Del 75 % al 150 % |
| Tiempo en pantalla | De 2 a 10 segundos |
| Sonido | Activado o no. Cada estilo tiene el suyo |

Los cambios se aplican al momento, incluso con un juego abierto.

## Los seis estilos

| Estilo | A qué recuerda |
|---|---|
| Unlockd | El nuestro. La insignia se llena de color |
| Living room '08 | Una píldora fina que se abre desde el icono |
| Super 16 | Una ventana azul que escribe letra a letra |
| Pocket | Cuatro tonos de verde y nada más |
| Cartridge | Cae y encaja en la ranura |
| Arcade | El tubo se enciende y el texto parpadea |

Puedes probarlos todos en [la portada](../../#notifications).

## En qué escritorios salen sobre un juego a pantalla completa

- **Hyprland, Sway y KDE Plasma en Wayland:** sobre el juego, sin quitarle clics ni teclas. Hace falta la biblioteca `gtk-layer-shell`, que el paquete de Arch ya instala.
- **GNOME y las sesiones X11:** como notificaciones normales del escritorio. El sistema decide dónde salen y si un juego a pantalla completa las tapa. Hace falta el programa `notify-send`.
