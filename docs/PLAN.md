# Unlockd: plan maestro

Unlockd (antes RAC) conecta una cuenta de RetroAchievements con recomps y decomps
nativos de PC. Un solo inicio de sesión, una sola biblioteca y un proceso en segundo
plano que no consume nada hasta que se abre un juego.

## 1. Decisiones cerradas

| Tema | Decisión | Por qué |
|---|---|---|
| Permiso de RA | Concedido por RAdmin para un cliente externo en modo casual | Era la condición que bloqueaba el proyecto |
| Acceso a memoria | El port publica su RAM en memoria compartida ([CONTRACT.md](CONTRACT.md)) | Es exactamente lo que RA aprobó. Evita `ptrace`, funciona se lance desde donde se lance y va sincronizado por frame |
| Lectura de procesos ajenos | **Fuera de alcance** | A RA se le dijo explícitamente que no se haría. Requiere preguntar otra vez |
| Proceso siempre activo | Daemon `unlockd` aparte de la interfaz, dormido en `inotify` | Cumple "siempre listo" sin sondear procesos: 0 % de CPU en reposo |
| Interfaz | Tauri 2 + React + TypeScript + GSAP; se cierra del todo | El navegador embebido no queda en memoria en segundo plano |
| Overlay | Proceso aparte con `wlr-layer-shell`, solo mientras hay partida | Se ve sobre pantalla completa en Hyprland, Sway y KDE. En GNOME, notificación del sistema |
| Primer runtime | `snesrecomp` | Una integración sirve para decenas de ports de SNES |

### Condiciones de RetroAchievements (obligatorias)

1. **Solo casual.** Hardcore desactivado en el código, sin opción para activarlo.
2. **La lógica de los logros no se guarda ni se redistribuye.** Vive en memoria durante
   la sesión. Nunca llega a disco, logs, IPC ni interfaz.
3. **Los cambios de lógica se recogen.** El set se descarga de nuevo en cada sesión.
4. **User-Agent propio** (`Unlockd/<versión>`). Solicitado a RAdmin. Mientras no lo reconozca, RetroAchievements acepta los logros casuales y rechaza los hardcore, que Unlockd no usa.
5. **Set original sin modificar** y sin condiciones escritas a mano.
6. **Contraseña nunca almacenada.** Solo el token y, si el usuario la da, su clave de la API web,
   con permisos `0600`. La clave es secreta: nunca sale del daemon.

## 2. Arquitectura

```
 port (recomp/decomp)                 unlockd (daemon, Rust + rcheevos)
 +------------------+   memoria       +----------------------------------+
 | unlockd_port.h   |  compartida     | inotify -> sesión -> rc_client   |---> RetroAchievements
 | publica la RAM   |---------------->| biblioteca, cuenta, ajustes      |
 | en cada frame    |                 +----------------+-----------------+
 +------------------+                                  | socket Unix (JSON)
                                      +----------------+-----------------+
                                      | app (se cierra)  | overlay (solo |
                                      | Tauri + React    | en partida)   |
                                      +------------------+---------------+
```

```
crates/rcheevos-sys     rcheevos fijado + capa C mínima
crates/unlockd-core     contrato, biblioteca, Quiver, cuenta, sesión
crates/unlockd          daemon `unlockd` y CLI `unlockctl`
port-sdk/               unlockd_port.h (MIT) y port de demostración
packages/ui             tokens, temas de notificación, insignias propias
apps/desktop            aplicación y overlay
apps/landing            página web
integrations/           guías y parches por runtime
packaging/              PKGBUILD, unidad systemd, AppImage
```

## 3. Subagentes

El orquestador define contratos, revisa cada entrega, integra y abre los PR. Cada
subagente trabaja en su propia rama y **solo toca sus carpetas**.

| Rol | Responsabilidad | Carpetas | Entrada |
|---|---|---|---|
| Programador de lógica | rcheevos, contrato de memoria, sesión, hash | `crates/`, `port-sdk/` | CONTRACT.md |
| Backend | Daemon, IPC, biblioteca, importador de Quiver, cuenta | `crates/` | IPC.md |
| UI/UX | Tokens, temas de notificación, movimiento, insignias | `packages/ui` | DESIGN.md |
| Frontend | App de escritorio, overlay, i18n | `apps/desktop` | DESIGN.md, IPC.md |
| Marketing y web | Landing, texto, SEO | `apps/landing` | DESIGN.md |
| Tester | Pruebas adversariales de lo que otros escribieron | tests | Todos |

**Estándares:** `cargo fmt` y `clippy -D warnings`; TypeScript estricto; Conventional
Commits; accesibilidad AA y `prefers-reduced-motion`; textos solo mediante i18n (ES/EN).
Las pruebas usan un servidor de RA simulado y **nunca** el servicio real.

## 4. Fases

Cada fase termina con sus pruebas en verde y un PR. Los PR están apilados: cada uno
parte del anterior y se fusionan en orden.

| Fase | Contenido | Criterio de salida |
|---|---|---|
| **0. Cimientos** | Plan, contratos, diseño, CI | Un subagente puede empezar sin preguntar |
| **1. Núcleo** | Daemon, CLI, contrato, SDK, port de demostración | El port de demostración desbloquea un logro de extremo a extremo contra el servidor simulado, y en reposo el daemon no consume CPU |
| **2. Aplicación (MVP)** | Onboarding, biblioteca, modal de logros, ajustes, overlay con temas | El recorrido completo funciona con el daemon real |
| **3. Landing** | Página ES/EN con demo interactiva de temas | Se lee bien en móvil y escritorio, sin afirmaciones falsas |
| **4. Primer juego real y paquete** | Integración con `snesrecomp`, PKGBUILD, AppImage | Un juego real desbloquea un logro real; instalable en Arch |
| **4b. Experiencia** | Perfil, página de juego, detalle de logros, rareza y movimiento | Todo lo que un jugador consulta a diario en la web de RA se ve mejor en Unlockd, con datos de la API web y su propia clave |
| **5a. Alfa pública** | GitHub Releases, con AppImage y receta para Arch | Se instala, conecta una cuenta y muestra su perfil. Los textos dicen qué falta |
| 5b. Beta pública | User-Agent reconocido, primer juego real, medición de fiabilidad | Misma partida en emulador y en Unlockd, mismos logros |
| 6. Expansión | N64ModernRuntime, psxrecomp, ports de Windows con Proton, extensión de GNOME, Flatpak | Por definir según adopción |

## 5. Publicación y gobierno

Coste total: 0. Todo sale del propio repositorio, sin constructores web, anuncios ni rastreadores.

| Qué | Dónde | Cuándo |
|---|---|---|
| Landing | GitHub Pages, `meatbaalzzz.github.io/unlockd`, publicada por GitHub Actions desde `main` | Fase 3 |
| Descargas (AppImage y sumas SHA-256) | GitHub Releases, generadas al crear una etiqueta `v*` | Fase 4 |
| Arch Linux | `PKGBUILD` en cada versión. AUR (`unlockd-bin`) cuando vuelva a aceptar cuentas nuevas. `unlockd-git` no se publica: convertiría cada fusión en una versión | Fase 5a |
| Flatpak | Flathub | Fase 6 |

Un dominio propio es lo único que costaría dinero. Es opcional y se puede añadir después.

**Jerarquía.** Cualquiera puede abrir issues, hacer un fork y proponer un PR. Solo el
mantenedor aprueba y fusiona en `main`. `CODEOWNERS` le asigna todas las revisiones, y más
adelante permite delegar carpetas concretas en colaboradores de confianza. Nadie, tampoco
el mantenedor, escribe directamente en `main`: todo entra por PR con la CI en verde.

## 6. Riesgos vivos

| Riesgo | Respuesta |
|---|---|
| Ningún port adopta el contrato | Integrar el runtime común y ofrecer el parche hecho. Es el riesgo principal del proyecto |
| Un port integra RA por su cuenta | Es buena noticia para el usuario: Unlockd lo marca y no abre sesión duplicada |
| Quiver cambia su formato | Importador tolerante y siempre disponible el modo manual |
| Desbloqueos perdidos o falsos | Contador de frames perdidos por sesión y comparación con emulador en la fase 5 |
| Marcas ajenas | Sin logotipos ni arte de terceros; temas "inspirados en"; aviso de no afiliación |
