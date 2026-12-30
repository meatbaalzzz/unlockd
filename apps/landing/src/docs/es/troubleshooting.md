---
title: Solución de problemas
description: Qué revisar cuando Unlockd no ve un juego, un logro no llega o no aparecen las notificaciones.
---
Empieza por la luz de abajo a la izquierda de la app. A su lado, una línea dice qué está haciendo Unlockd. En una terminal, `unlockctl status` te cuenta lo mismo.

## Unlockd no ve mi juego

- Mira qué pone debajo de su carátula. Si dice **El port aún no está listo**, el port no comparte su memoria y no se desbloqueará nada. Es lo más habitual.
- Comprueba que el servicio está en marcha. Si no lo está, la app muestra **Arrancar Unlockd**.
- Arranca Unlockd con el mismo usuario que abre el juego.

## Dice que el juego no tiene logros

RetroAchievements reconoce los juegos por la huella de su ROM. Un hack, una traducción u otra región tienen una distinta. Vincula la versión para la que se hizo el set, que puedes ver en la página del juego en retroachievements.org.

## Un logro no se ha desbloqueado

- **Has cargado un estado guardado, o abriste Unlockd a mitad de partida.** El progreso de los logros que piden varios pasos empieza de nuevo. Unlockd prefiere perder uno a darte uno que no has conseguido.
- **La app muestra fotogramas perdidos.** El ordenador iba demasiado ocupado para leerlos todos, y el progreso empieza de nuevo por el mismo motivo.
- **Ya lo tenías.** Mira la página del juego en tu perfil.

## Lo he conseguido, pero no está en mi perfil

Unlockd sigue intentándolo mientras RetroAchievements no responde. Deja el juego abierto hasta que vuelva la conexión: un logro pendiente no se guarda en el disco, así que cerrar el juego puede perderlo.

## No aparecen las notificaciones

1. Abre **Ajustes**, **Notificaciones** y comprueba que están activadas.
2. Pulsa **Mostrarla en mi pantalla**.
3. Si no sale nada, comprueba que `gtk-layer-shell` está instalado. En GNOME o X11, comprueba que `notify-send` funciona:

   ```sh
   notify-send "Hola"
   ```

## El servicio en segundo plano no arranca

Ejecútalo en una terminal para leer el motivo:

```sh
unlockd
```

Si arranca con tu sesión, sus mensajes también están aquí:

```sh
journalctl --user -u unlockd -e
```

## Sigue sin funcionar

[Abre una incidencia](https://github.com/meatbaalzzz/unlockd/issues) y di qué juego y qué port usas, tu escritorio y qué responde `unlockctl status`. No incluyas tu contraseña ni el archivo `credentials.json`.
