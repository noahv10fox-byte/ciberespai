<div align="center">

<img src="renderer/icon.png" width="76" alt="Ciberespai" />

# Ciberespai

**Motor local de horas para Steam, para Windows.**  
Añade juegos, elige un objetivo y deja que el motor los reporte como en ejecución: sin servidores, sin nube y sin telemetría.

[English](README.md) · [Capturas](#capturas) · [Instalación](#instalación) · [Desarrollo](#desarrollo) · [Arquitectura](docs/ARCHITECTURE.md)

![Licencia](https://img.shields.io/badge/licencia-MIT-5fe3ff)
![Plataforma](https://img.shields.io/badge/plataforma-Windows%2010%20%2F%2011-3b82f6)
![Electron](https://img.shields.io/badge/electron-45-a78bfa)
![Idiomas](https://img.shields.io/badge/idiomas-5-34d399)

</div>

> [!WARNING]
> Automatizar horas va contra el [Acuerdo de Suscriptor de Steam](https://store.steampowered.com/subscriber_agreement/) y puede acarrear limitaciones en la cuenta. Úsalo con tus cuentas y bajo tu responsabilidad. Ciberespai no está afiliado, respaldado ni soportado por Valve.

## Demo

[![Demo de Ciberespai: panel, farm y flujo de añadir juego](docs/screenshots/showcase-demo.gif)](https://github.com/noahv10fox-byte/ciberespai/raw/main/docs/showcase.mp4)

<sub>Bucle de 12 segundos de la app real. Recorrido completo de **[31 segundos a 1080p / 60 fps](docs/showcase.mp4)** (3,1 MB): panel con la racha diaria, farm, historial, cuentas guardadas, el plan Basic y el plan Premium — grabado con un perfil de demo desechable.</sub>

## Por qué

Steam apunta las horas por lotes mientras una sesión reporta juegos en ejecución. Ciberespai mantiene esa sesión en **tu** equipo, con un panel alrededor:

- **Solo local.** Sin servidores intermedios, sin puertos abiertos, sin analíticas.
- **Tuyo.** Las credenciales se guardan cifradas con DPAPI de Windows y nunca salen del ordenador.
- **Discreto.** Vive en la bandeja, puede arrancar con Windows y tiene modo sin ventana para un servidor.
- **Honesto.** Todos los límites están a la vista: 30 juegos por sesión, objetivos por juego, esperas de reenvío.

## Funciones

- **Cola de juegos** — busca en la tienda de Steam o pega un AppID; hasta 30 juegos reportados a la vez.
- **Objetivo por juego** — de 30 min a 24 h, o sin límite. El motor para el juego solo al llegar.
- **Pausar, reanudar y reiniciar** — desde la tarjeta, o pausa todo con un botón.
- **Inicio de sesión de Steam** — código de Steam Guard por correo, código de la app móvil o shared secret opcional para 2FA automático.
- **Sesión recordada** — el token de Steam evita pedir el código durante meses.
- **Reconexión automática** — si Steam cierra la sesión, el motor vuelve a enlazar y conserva la cola.
- **Dos formas de uso** — app de escritorio con bandeja y autostart, o modo sin ventana para un servidor.
- **5 idiomas** — español, inglés, portugués, francés y alemán. La interfaz, el historial y la bandeja siguen el idioma elegido.
- **Memoria de ventana** — tamaño, posición y maximizado se restauran ajustados a la pantalla actual.
- **Sin framework** — HTML, CSS y JavaScript planos en el renderer.
- **Historial exportable** — los objetivos completados se guardan en local y se pueden exportar a CSV.
- **Racha diaria** — cada día que farmeas cuenta; el panel muestra la racha actual y la mejor racha.
- **Cuentas guardadas** — guarda varias cuentas de Steam cifradas en este equipo y cambia con un clic.
- **Planes** — Basic es gratis para siempre; Pro y Premium son las ediciones de apoyo, con sus límites y precios visibles en la app.

## Planes

La pestaña **Planes** muestra las tres ediciones de apoyo y sus precios de lanzamiento:

| Plan | Precio | Incluye |
| --- | --- | --- |
| Basic | Gratis, para siempre | 1 cuenta, hasta 5 juegos, historial exportable, 100% local |
| Pro | 4,99 € pago único | 3 cuentas, hasta 15 juegos, historial exportable, 100% local |
| Premium | 9,99 € pago único | 10 cuentas, hasta 30 juegos, panel remoto (próximamente), builds anticipadas |

Basic sigue siendo gratis y funcional. Pro y Premium son ediciones de apoyo; su compra y activación llegarán con la tienda, así que de momento las tarjetas son informativas.

## Capturas

| Panel | Farm | Historial |
| --- | --- | --- |
| ![Panel](docs/screenshots/panel.png) | ![Farm](docs/screenshots/farm.png) | ![Historial](docs/screenshots/history.png) |

| Cuenta | Plan Basic | Plan Premium |
| --- | --- | --- |
| ![Cuenta](docs/screenshots/account.png) | ![Basic](docs/screenshots/plans-basic.png) | ![Premium](docs/screenshots/plans-premium.png) |

<sub>Capturadas en inglés con un perfil de demo desechable (`--shot-demo`); sin ninguna cuenta real.</sub>

## Instalación

**Windows 10/11 (x64).** Descarga `Ciberespai-win64.zip` desde la página de [Releases](../../releases), descomprímelo donde quieras y ejecuta `Ciberespai.exe`.

1. Abre **Cuenta** e inicia sesión con tu usuario y contraseña de Steam.
2. Steam envía un código al correo; escríbelo en el bloque de Steam Guard que aparece.
3. Ve a **Farm**, añade un juego, elige duración y listo.

La compilación no está firmada. SmartScreen, o Smart App Control en instalaciones recientes, pueden avisar o bloquearla: usa *Más información → Ejecutar de todas formas* o permite el archivo en Seguridad de Windows. Si Smart App Control está en modo bloqueo y rechaza el archivo, la app no arrancará hasta que la directiva lo permita.

Todo se guarda en `%APPDATA%\Ciberespai`. Si borras esa carpeta, la app vuelve a cero (también la cuenta guardada).

## Desarrollo

Requisitos: **Windows** y **Bun** ≥ 1.1. No hace falta Node.js; Electron es dependencia de desarrollo.

```bash
bun install
bun run start        # abre la app desde el código
bun run check        # comprobaciones estáticas: sintaxis y textos
bun run test         # tests unitarios: secretos y tablas de idioma
```

| Comando | Qué hace |
| --- | --- |
| `bun run start` | Ejecuta Electron con `electron/main.mjs`. |
| `bun run headless` | Ejecuta el motor sin ventana (`src/headless.mjs`). |
| `bun run check` | Comprueba la sintaxis de cada módulo y las 5 tablas de idioma. |
| `bun run test` | Ejecuta los tests unitarios con el runner de Bun. |
| `bun run dist` | Genera `release/win-unpacked` y finaliza el ejecutable. |
| `bun run dist:nsis` | Genera el instalador NSIS. |
| `bun run icons` | Regenera los iconos desde el script del emblema. |

Para el zip portátil después de `bun run dist`:

```bash
cd release/win-unpacked
tar -a -c -f ../../Ciberespai-win64.zip *
```

## Modo sin ventana

Para un equipo siempre encendido, Ciberespai puede farmear sin ventana, bandeja ni sesión de escritorio:

```bat
scripts\start-headless.cmd    :: arranca el motor
scripts\status-headless.cmd   :: muestra el PID y las últimas líneas del log
scripts\stop-headless.cmd     :: lo para usando headless.lock
```

El primer arranque sin ventana necesita una cuenta. O abres la app una vez en ese usuario de Windows, o pasas las credenciales por entorno:

| Variable | Para qué |
| --- | --- |
| `CIBERESPAI_ACCOUNT` | Usuario de Steam del primer inicio. |
| `CIBERESPAI_PASSWORD` | Contraseña del primer inicio (después queda cifrada). |
| `CIBERESPAI_SHARED_SECRET` | Shared secret opcional para 2FA automático. |
| `CIBERESPAI_USER_DATA` | Carpeta de perfil (por defecto `%APPDATA%\Ciberespai`). |
| `CIBERESPAI_DATA_DIR` | Carpeta de datos (por defecto `<perfil>\data`). |
| `CIBERESPAI_LOG` | Archivo de log que lee `status-headless.cmd`. |

## Configuración e interruptores

| Variable / interruptor | Efecto |
| --- | --- |
| `CIBERESPAI_COMMIT_MS` | Intervalo de reconexión/commit en ms (mínimo 10000, por defecto 4 h). |
| `--tray` | Arranca oculto en la bandeja. |
| `--no-tray` / `CIBERESPAI_NO_TRAY=1` | Solo desarrollo: fuerza un fallo de bandeja para probar el respaldo de minimizar. |
| `--shot=<archivo.png>` | Captura la ventana a un PNG y sale. Usa un perfil desechable. |
| `--shot-view=<pestaña>` | Abre una pestaña (`panel`, `farm`, `historial`, `cuenta`, `planes`, `acerca`). |
| `--shot-plan=<plan>` | Marca un plan como actual en las capturas (`basic`, `pro`, `premium`). |
| `--shot-modal=<id>` | Pulsa un elemento antes de capturar (por ejemplo `add-game`). |
| `--shot-guard` | Muestra el bloque de Steam Guard. |
| `--shot-lang=<código>` | Cambia el idioma antes de capturar. |
| `--shot-demo` | Rellena el perfil desechable con una cuenta y una cola de ejemplo, para las capturas de documentación. |

`--shot` nunca lee ni escribe tus datos reales: trabaja sobre un perfil temporal en `%TEMP%` que borra al salir.

## Datos y privacidad

| Ruta | Contenido |
| --- | --- |
| `%APPDATA%\Ciberespai\data\state.json` | Cuenta activa, cuentas guardadas, ajustes y nombres de juegos; todos los secretos y nombres van cifrados con DPAPI (`enc:v1:`). |
| `%APPDATA%\Ciberespai\data\window.json` | Tamaño, posición y maximizado de la ventana. |
| `%APPDATA%\Ciberespai\data\history.jsonl` | Objetivos completados, cifrados en reposo y exportables a CSV. |
| `%APPDATA%\Ciberespai\headless.lock` | PID de la instancia sin ventana. |

- Contraseña, refresh token y shared secret se cifran con AES-256-GCM usando la clave que Electron guarda en `Local State`, envuelta con DPAPI del usuario actual.
- Los nombres de juegos en `state.json` y cada entrada del historial usan el mismo sobre. Sin la clave no se puede leer el historial; el CSV se genera en memoria solo al exportar y nada sensible se escribe en texto plano.
- No hay telemetría, ni informes de fallos, ni comprobación de actualizaciones.
- El tráfico saliente se limita a Steam (sesión de juego) y a `store.steampowered.com` (búsqueda de juegos y nombres).
- El renderer no tiene acceso a Node: `contextIsolation` activo, `nodeIntegration` desactivado, sandbox activado y todo pasa por un preload pequeño. Los enlaces externos se limitan a HTTPS en hosts conocidos.
- El renderer deniega todos los permisos del navegador (cámara, micrófono, notificaciones, portapapeles), bloquea webviews y desactiva DevTools en la compilación empaquetada.
- Las cuentas guardadas usan el mismo sobre AES-256-GCM que la cuenta activa; se puede quitar una cuenta sin tocar las demás.
- Los overrides de dependencias fijan la pila de Steam a versiones corregidas de `adm-zip`, `protobufjs` y `tar`. `bun audit` sigue avisando de la cadena de Electron Builder, que solo se ejecuta al empaquetar, no en la app distribuida.

## Idiomas

La interfaz incluye `es`, `en`, `pt`, `fr` y `de`. Cada texto vive en `src/i18n.mjs`; el renderer recibe las tablas por IPC. Para añadir un idioma, copia una tabla, traduce los valores, añádela a `LANGUAGES` y `DICTIONARIES` y ejecuta `bun run check`: falla si falta o sobra una clave.

## Estructura

```
electron/        proceso principal (ventana, bandeja, IPC, autostart, capturas)
  main.mjs
  preload.cjs
renderer/        interfaz en HTML + CSS + JS planos
src/             motor
  farm.mjs       cola, temporizadores, snapshots, historial
  steam.mjs      sesión de Steam, Guard, reconexión, commits
  store.mjs      persistencia de state.json y secretos
  oscrypt.mjs    cifrador DPAPI para el modo sin ventana
  i18n.mjs       las cinco tablas de textos y formateadores
  steamstore.mjs búsqueda en la tienda y nombres de AppID
  headless.mjs   entrada sin ventana
scripts/         finalización de release, iconos, comprobaciones y .cmd
docs/            notas de arquitectura y capturas
```

## Contribuir

Issues y pull requests son bienvenidos: lee [CONTRIBUTING.md](CONTRIBUTING.md) y el [Código de Conducta](CODE_OF_CONDUCT.md) antes. Los informes de seguridad van por [SECURITY.md](SECURITY.md); no pegues credenciales ni tokens de sesión en un issue.

## Licencia

[MIT](LICENSE) © 2026 Ciberespai Team. Steam y Steam Guard son marcas de Valve Corporation.
