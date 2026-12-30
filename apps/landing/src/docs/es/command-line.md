---
title: Línea de comandos
description: Usa Unlockd desde una terminal con unlockctl, desde añadir un juego hasta ver los logros según se desbloquean.
---
`unlockctl` hace lo mismo que la app desde una terminal. El servicio tiene que estar en marcha: abre la app una vez o ejecuta `unlockd`.

## Lo de cada día

```sh
unlockctl status                 # cuenta, juegos abiertos y servidor
unlockctl games                  # tu biblioteca
unlockctl achievements "mario"   # el set de un juego
unlockctl watch                  # lo que pasa, según pasa
```

Cuando un comando pide un juego, basta con parte de su nombre.

## Tu cuenta

```sh
unlockctl login tu_usuario       # pide la contraseña sin mostrarla
unlockctl web-key                # pide tu clave de la API web, para el perfil
unlockctl profile                # tus puntos y tus juegos
unlockctl logout                 # olvida la sesión y la clave
```

## Tu biblioteca

```sh
unlockctl add "Mi juego" --rom ~/roms/juego.sfc --exe ~/juegos/mi-juego
unlockctl link "Mi juego" ~/roms/otra.sfc
unlockctl launch "Mi juego"
unlockctl unlink "Mi juego"      # sus archivos se quedan

unlockctl quiver                 # lo que tiene Quiver
unlockctl quiver import all
```

## Ajustes

Sin nada más, `settings` los muestra todos. Con un nombre y un valor, cambia uno:

```sh
unlockctl settings
unlockctl settings overlay.theme super16
unlockctl settings overlay.position bottom-left
unlockctl preview                # un aviso de ejemplo
unlockctl autostart on
```

Los estilos son `unlockd`, `trophy`, `super16`, `dmg`, `cart64` y `arcade`.

## Para scripts

Pon `--json` delante para recibir la respuesta en JSON:

```sh
unlockctl --json status
```

Para detener el servicio, usa `unlockctl shutdown`. Los mensajes de `unlockctl` están en inglés.
