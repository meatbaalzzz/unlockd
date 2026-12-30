---
title: Notificaciones
description: Cambia el estilo, la esquina, el tamaño, el fondo y el sonido de las notificaciones, sigue los desafíos en curso, y qué esperar en tu escritorio.
---
Abre **Ajustes**, **Notificaciones**. La vista previa cambia a la vez que tú, y **Mostrarla en mi pantalla** envía una de verdad a tu escritorio. Las opciones están en un panel a la derecha: **Ocultar opciones** deja sola la vista previa.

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
| Sonido | Activado o no, y a qué volumen. Cada estilo tiene el suyo |
| Sonido adaptativo | Baja el juego más o menos a la mitad mientras suena el logro, y luego lo devuelve |

Los cambios se aplican al momento, incluso con un juego abierto.

El sonido adaptativo necesita PipeWire con sus herramientas, `pw-dump` y `pw-cli`. En Arch vienen con el paquete `pipewire`. Solo toca el juego: tu música se queda como está.

## Desafíos en curso

Algunos logros se pueden fallar: vencer al jefe sin que te toque, llegar a la salida a tiempo. Mientras lo intentas, su insignia se queda en una esquina. Se va cuando lo consigues o cuando pierdes la oportunidad.

En la pestaña **Desafíos** eliges la esquina, el estilo, el fondo, el tamaño y qué mostrar: solo la insignia, su nombre o todo.

Unlockd muestra los que su autor marcó así en RetroAchievements, igual que los emuladores. Muchos sets no tienen ninguno, y los que ya has conseguido no aparecen. En GNOME y X11 no se muestran.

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
