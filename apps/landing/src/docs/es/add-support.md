---
title: Conectar un port
description: Para quien desarrolla un port. Incluye una cabecera, publica la RAM de la consola una vez por frame y pruébalo sin el servicio real.
---
Esta guía es para quien desarrolla un recomp o un decomp. Incluyes una cabecera de C y haces cuatro llamadas. Tu port no necesita código de red, ni cuentas, ni lógica de logros.

La cabecera es `unlockd_port.h`: licencia MIT, C99 y C++, sin dependencias. Fuera de Linux sus funciones no hacen nada.

## 1. Inclúyela

[Descarga la cabecera](https://github.com/meatbaalzzz/unlockd/tree/main/port-sdk). En un solo archivo, antes de cualquier otro include:

```c
#define UNLOCKD_PORT_IMPLEMENTATION
#include "unlockd_port.h"
```

## 2. Ábrela cuando exista la RAM

```c
static const unlockd_port_region regions[] = {
    { 0x000000, 0x20000, wram },   /* RAM de trabajo de la SNES */
    { 0x020000, 0x02000, sram },   /* RAM del cartucho */
};
unlockd_port_config config = {0};
config.console_id   = 3;                /* id de consola en RetroAchievements */
config.port_id      = "my-game-recomp"; /* no lo cambies una vez publicado */
config.port_name    = "My Game Recompiled";
config.port_version = "1.2.0";
config.rom_hash     = NULL;             /* hash de RetroAchievements, si lo sabes */
config.regions      = regions;
config.region_count = 2;

unlockd_port *unlockd = unlockd_port_open(&config);
```

Si falla, recibes `NULL`. Todas las funciones lo aceptan, así que no hace falta comprobarlo. `unlockd_port_error()` dice el motivo.

## 3. Publica cada frame

| Cuándo | Llamada |
|---|---|
| Al final de cada frame emulado | `unlockd_port_publish(unlockd)` |
| Después de cargar un estado guardado o reiniciar | `unlockd_port_notify_reset(unlockd)` |
| Al salir | `unlockd_port_close(unlockd)` |

## 4. Revisa lo que suele fallar

- **Direcciones.** Son las de RetroAchievements para cada consola, no las del bus de la consola. Los mapas están en [`consoleinfo.c`](https://github.com/RetroAchievements/rcheevos/blob/master/src/rcheevos/consoleinfo.c).
- **Orden de los bytes.** Usa el de los emuladores compatibles con RetroAchievements. Compara un valor conocido con un emulador antes de publicar.
- **Frames emulados, no dibujados.** Si interpolas a 144 Hz, publica igualmente 60 veces por segundo. Sáltate los frames de run-ahead o de rebobinado.
- **El momento justo.** Publica donde el juego espera el blanqueo vertical, no a mitad de su actualización.
- **Decomps.** No tienen RAM de consola. En cada frame, construye la disposición original a partir de tus estructuras y publica eso.

## 5. Pruébalo sin el servicio real

El repositorio trae un servidor de RetroAchievements simulado y un juego falso. Necesitas Rust y un compilador de C.

1. Arranca el servidor:

   ```sh
   cargo run -p unlockd-engine --example mock-ra -- 8099
   ```

2. En otra terminal, arranca el servicio contra él. Las demás variables lo mantienen lejos de tus ajustes reales:

   ```sh
   export UNLOCKD_RA_HOST=http://127.0.0.1:8099
   export UNLOCKD_RUNTIME_DIR=/tmp/unlockd-test/run
   export UNLOCKD_CONFIG_DIR=/tmp/unlockd-test/config
   export UNLOCKD_DATA_DIR=/tmp/unlockd-test/data
   mkdir -p /tmp/unlockd-test
   cargo run -p unlockd --bin unlockd
   ```

3. En una tercera, con las mismas variables, entra como `demo` con la contraseña `demo` y mira lo que pasa:

   ```sh
   cargo run -p unlockd --bin unlockctl -- login demo
   cargo run -p unlockd --bin unlockctl -- watch
   ```

4. Arranca el juego falso, o tu port, con las mismas variables:

   ```sh
   make -C port-sdk/demo
   port-sdk/demo/demo_port --wait 30
   ```

## Qué cuesta

Mientras Unlockd no está leyendo, publicar es una sola escritura atómica y no ocupa memoria. Cuando lee, es una copia de tus regiones y una llamada al sistema. Nunca espera.

## Cuéntanoslo

[Abre una incidencia](https://github.com/meatbaalzzz/unlockd/issues) cuando tu port funcione, o si algo de esta guía no va. El formato exacto está en [el contrato de memoria](https://github.com/meatbaalzzz/unlockd/blob/main/docs/CONTRACT.md).
