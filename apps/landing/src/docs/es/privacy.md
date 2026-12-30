---
title: Privacidad
description: Qué envía Unlockd, qué guarda en tu ordenador y qué no hace nunca con tu cuenta ni con tus juegos.
---
Unlockd no tiene servidores ni estadísticas propias. Habla con RetroAchievements, y solo para hacer lo que ves en la app.

## Qué envía

| A quién | Qué | Cuándo |
|---|---|---|
| RetroAchievements | Tu usuario y tu contraseña | Una vez, al conectar tu cuenta |
| RetroAchievements | Tu token de sesión, la huella de la ROM y los logros que consigues | Mientras juegas o miras un juego |
| RetroAchievements | Tu clave de la API web, si pones una | Cuando miras tu perfil, un juego o un logro |
| La web que aloja una carátula | Una petición para ver la imagen | Cuando Quiver da una para un juego |

Nunca envía tus ROM, tus archivos ni la memoria del juego.

## Qué guarda en tu ordenador

| Archivo | Qué contiene |
|---|---|
| `~/.config/unlockd/settings.json` | Tus ajustes |
| `~/.local/share/unlockd/library.json` | Tus juegos y dónde están |
| `~/.local/share/unlockd/credentials.json` | Tu usuario, tu token de sesión y tu clave de la API web. Solo tu usuario del sistema puede leerlo |

Tu contraseña nunca se escribe en el disco. **Ajustes**, **Cuenta**, **Desconectar** borra el token y la clave.

## Qué no hace

- No guarda las reglas que deciden cuándo salta un logro. Las descarga cada vez que juegas y las olvida cuando cierras el juego.
- No abre la memoria de otros programas. Cada port decide qué comparte.
- No cambia tus juegos ni tus ROM.

Todo se puede comprobar en [el código fuente](https://github.com/meatbaalzzz/unlockd).
