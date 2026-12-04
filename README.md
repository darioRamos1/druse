# Druse

Aplicación de escritorio para administrar y consultar distintos motores de bases de datos desde una interfaz moderna y personalizable.

El código original de Druse está bajo **GNU GPL v3, exclusivamente versión 3** (`GPL-3.0-only`): [licencia completa](LICENSE) y [aviso de autoría](COPYRIGHT), que incluye un permiso adicional para combinarlo con los controladores de Oracle, IBM y Microsoft que no son libres. Las dependencias conservan sus [licencias de terceros](THIRD_PARTY_NOTICES.md); la revisión de compatibilidad y redistribución sigue pendiente. Esta elección no cambia la visibilidad del repositorio ni anuncia una nueva release pública.

Una *drusa* es la costra de cristales que tapiza el interior de una geoda: la estructura que aparece al abrir la piedra. Es lo que hace la aplicación con una base de datos.

El repositorio es público. Las [descargas para Windows x64](https://darioramos1.github.io/druse/#descargar) muestran la última publicación disponible, con las opciones de instalador y portable de cada edición. Comunidad incluye PostgreSQL, SQL Server, MySQL/MariaDB y SQLite; Completa añade Oracle e IBM Informix y Sin Informix conserva Oracle. Solo se enlazan archivos ya publicados: una opción pendiente aparece como no disponible. Los paquetes actuales no tienen firma Authenticode. Consulta los hashes y las limitaciones en las notas antes de ejecutarlos.

**Prueba de diez minutos:** sigue la [guía SQLite](docs/guias/primera-prueba-sqlite.md) para crear una base de ejemplo, consultar y exportar datos ficticios sin configurar un servidor.

SignPath rechazó por ahora la solicitud el 9 de octubre por falta de reconocimiento público. El [plan de reaplicación](docs/planes/plan-reaplicacion-signpath-2026-10-11.md) reúne las pruebas externas y verificaciones pendientes; no hay firma concedida.

> **Estado: versión 1.31.13.** Funciona el flujo completo contra **PostgreSQL, SQL Server y MySQL/MariaDB**: conectar, explorar el catálogo, escribir SQL con ayudas de esquema, ejecutar, cancelar, consultar el historial, **exportar e importar CSV o Excel** y **editar filas desde la cuadrícula**, todo dentro de una aplicación de escritorio que no necesita .NET ni Node.js instalados. Las [notas de la primera beta](docs/release-notes/0.1.0-beta.md) siguen describiendo con qué números se comprobó ese flujo.

## Editar, importar y exportar

Lo que escribe en tus datos comparte tres reglas: **va en una transacción**, usa
parámetros y **te enseña el SQL antes de ejecutarlo**.

| Acción | Dónde | Qué exige |
| --- | --- | --- |
| Editar filas | Doble clic en una celda del resultado | Que la pestaña venga de una tabla con clave primaria y que esa clave esté entre las columnas |
| Importar | Icono en la tabla, dentro del explorador | Ver antes la correspondencia de columnas y que ningún valor sea imposible |
| Componer consultas | Icono en la tabla, dentro del explorador | Nada: no escribe en la base, solo produce SQL |

Al editar, **cada instrucción tiene que afectar exactamente a una fila**. Si toca
cero —la fila ya no está— o más de una —la clave no era única—, se deshace todo.
Al importar, las columnas se emparejan **por nombre y nunca por posición**, y si
un solo valor no cabe en su columna no entra nada.

## Exportar

El botón **Exportar** del panel de resultados manda la consulta al servidor y descarga el archivo completo, **no solo las 500 filas que muestra la cuadrícula**.

| Formato | Límite | Notas |
| --- | --- | --- |
| CSV | 1 000 000 filas | UTF-8 con BOM, para que Excel no rompa los acentos |
| Excel | 200 000 filas | El formato XLSX obliga a construir el libro en memoria |

El CSV sigue el RFC 4180: entrecomilla los valores con separador, comillas o saltos de línea. Los valores se escriben tal y como los devuelve el motor, sin que Excel los reinterprete.

**Exportar no salta las protecciones**: una instrucción destructiva sigue necesitando confirmación y una conexión de solo lectura sigue rechazando escrituras.

---

## Requisitos

| Herramienta | Versión mínima | Para qué |
| --- | --- | --- |
| .NET SDK | 10.0 | API local y proveedores |
| Node.js | 22 o superior | Frontend Angular |
| Docker | — | Solo para las bases de datos de pruebas |
| Rust (cargo) | estable | Solo para el envoltorio de escritorio |
| MSVC Build Tools | 2022 | En Windows: el enlazador que necesita Rust |
| libxml2 | — | **Solo en Linux**: dependencia nativa del driver de Informix |

En Linux, el driver de Informix es una biblioteca nativa de IBM que depende de `libxml2`. No viaja en el paquete de NuGet, así que hay que instalarla aparte:

```bash
sudo apt-get install libxml2   # Debian y Ubuntu
```

Sin ella, la primera conexión a Informix falla con un mensaje sobre `libxml2.so.2`. Los otros tres motores no la necesitan.

En Windows, Rust por sí solo no basta: necesita el enlazador de Microsoft. Se instala con

```powershell
winget install --id Microsoft.VisualStudio.2022.BuildTools
# y en el instalador, marcar «Desarrollo para el escritorio con C++»
```

## Empaquetar como aplicación de escritorio

```powershell
./build/scripts/package.ps1                       # instalador para esta máquina
./build/scripts/package.ps1 -SkipInstaller        # solo preparar el contenido
./build/scripts/package.ps1 -Runtime linux-x64
```

Publica la API de forma **autocontenida** y la mete dentro del paquete, de modo que quien instale Druse **no necesita .NET ni Node.js**.

Al empaquetar cambian dos cosas respecto al desarrollo:

- **La API usa un puerto que le asigna el sistema**, no el 5177. Publica el puerto y su token en `endpoint.json`, dentro del directorio de datos.
- **Tauri lee ese archivo** y se lo pasa al frontend. En desarrollo esa misma función la cumple el proxy del servidor de Angular. El resto de la aplicación no distingue un caso del otro.

### Publicar actualizaciones

El instalador público es `Druse-<versión>-installer.exe`. Primero pregunta qué
edición quiere la persona:

- **Completa:** incluye Informix y el controlador de IBM.
- **Sin Informix:** conserva PostgreSQL, SQL Server, MySQL y MariaDB, pero ocupa
  bastante menos.

El selector descarga el instalador correspondiente desde GitHub Releases y
comprueba su SHA-256 antes de ejecutarlo. La edición elegida queda compilada en
Druse y todas sus actualizaciones posteriores siguen el mismo canal, de modo que
una instalación sin Informix no descarga Informix por sorpresa.

Druse **no busca actualizaciones por su cuenta mientras nadie lo autorice**: la
casilla está en **Preferencias > Acerca de y actualizaciones**, junto a lo que se
envía al hacerlo, y hasta que se marca no se consulta nada. Buscar a mano sigue
disponible siempre. Cuando hay una versión nueva, esa misma sección permite leer
las notas, descargarla e instalarla. La descarga lleva además la firma obligatoria de Tauri;
no basta con que la dirección responda. Si hay una transacción sin confirmar, la
instalación se bloquea para no perder el trabajo.

Para preparar una publicación:

1. Cambia la misma versión SemVer en `shells/desktop-tauri/tauri.conf.json` y
   `shells/desktop-tauri/Cargo.toml`.
2. Escribe las notas en `docs/release-notes/<versión>.md`.
3. Ejecuta `./build/scripts/release.ps1` para construir y verificar los
   artefactos localmente.
4. Ejecuta `./build/scripts/release.ps1 -Publish` para crear la GitHub Release, o
   lanza manualmente el workflow **Publicar versión**.

El guion va por etapas —`-Etapa construir`, `verificar` o `publicar`— para que la
verificación y la publicación puedan ejecutarse sin reconstruir: cuando la firma
la haga un servicio externo, los bytes que vuelven son los que hay que publicar,
y reconstruir produciría otros. La etapa de verificación comprueba que cada `.sig`
**corresponde a los bytes** del artefacto, que `latest.json` dice lo mismo que los
archivos, que Authenticode no es inválido y que los instaladores son los que
revisó el empaquetado. Publicar exige además integración continua verde para ese
commit exacto; `-SinComprobarCI` lo salta y lo deja anotado en `evidencia.json`,
junto al commit, los hashes y el resultado de cada comprobación.

El proceso produce los dos instaladores, sus `.sig`, `latest.json` y el selector.
El actualizador consulta siempre
`https://github.com/darioRamos1/druse/releases/latest/download/latest.json`.

La clave privada de actualización local está en
`~/.tauri/druse-updater.key`; **hay que guardarle una copia fuera del equipo**.
La clave pública sí está versionada en `shells/desktop-tauri/tauri.conf.json`.
Perder la privada impediría publicar actualizaciones aceptadas por quienes ya
instalaron Druse. GitHub Actions recibe la misma clave mediante el secreto
`TAURI_SIGNING_PRIVATE_KEY`.

El ZIP portable no se autoactualiza: reemplazar de forma fiable el ejecutable que
está abierto y su API auxiliar exigiría otro proceso residente. Quien ya tenga un
portable deberá instalar una vez esta versión mediante el selector; a partir de
ahí las actualizaciones serán automáticas.

### Firmar los artefactos

SmartScreen evalúa la reputación del archivo descargado y de su editor. Un instalador nuevo sin firma puede mostrar una advertencia; firmarlo con un certificado confiable identifica al editor, pero no garantiza que el aviso desaparezca inmediatamente.

```powershell
$env:DRUSE_SIGN_THUMBPRINT = 'huella del certificado'
./build/scripts/package.ps1 -Portable
```

La huella es la de un certificado **ya instalado en el almacén de Windows**. No se admite un `.pfx` con su contraseña, y no es una omisión: desde 2023 ninguna CA pública emite certificados de firma de código en archivo, porque la clave privada tiene que vivir en hardware o en un HSM.

| Variable | Para qué |
| --- | --- |
| `DRUSE_SIGN_THUMBPRINT` | Certificado del almacén de Windows |
| `DRUSE_SIGN_COMMAND` | Herramienta propia del servicio de firma; `{path}` es el archivo. Sustituye a signtool |
| `DRUSE_SIGN_TIMESTAMP_URL` | Servidor de sellado. Por defecto, el de DigiCert |

**Sin ninguna de las tres el empaquetado funciona igual**, solo que los artefactos salen sin firmar y el script lo dice al empezar, no al terminar.

Se firma el ejecutable, los dos instaladores y **también la API que viaja dentro**: Tauri no la toca, y un instalador firmado que suelta un binario sin firmar es lo que hace saltar a los antivirus corporativos. El runtime de .NET no se refirma, porque ya viene firmado por Microsoft.

El estado real de la firma de lo que se publica —hoy, sin Authenticode— y cómo comprobar un instalador descargado están en [`CODE_SIGNING_POLICY.md`](CODE_SIGNING_POLICY.md).

Cada empaquetado deja además un **manifiesto** en `artifacts/paquete/` con el SHA-256 de cada archivo que viaja dentro y de los artefactos generados. Antes de eso, `package.ps1` compara el contenido con [`build/paquete-excluidos.json`](build/paquete-excluidos.json) y **se detiene** si aparece algo que esa variante no debe llevar: es lo que evita repartir una versión «sin Informix» que arrastre el controlador de IBM por una dependencia transitiva.

Dos advertencias que evitan un chasco caro:

- **Firmar no apaga SmartScreen al instante.** Tanto OV como EV pueden mostrar avisos hasta acumular reputación. Microsoft indica que los certificados EV ya no conceden confianza inmediata; no conviene pagar su sobrecoste solo para SmartScreen.
- **El sellado de tiempo no es opcional.** Sin él, la firma deja de validar el día que caduca el certificado, y fallan las copias ya repartidas.

La huella nunca se escribe en `tauri.conf.json`: es de la máquina que compila, no del proyecto. El script genera la configuración de firma al vuelo y la borra al terminar, incluso si la construcción falla.

La firma `.sig` del actualizador de Tauri valida actualizaciones, pero **no es Authenticode** y no aporta por sí sola confianza a SmartScreen. Para distribuir sin comprar un certificado, consulta el [plan de MSIX y Microsoft Store](docs/distribucion/distribucion-windows-smartscreen.md). La Store firma los paquetes MSIX que aprueba; subir el mismo EXE de NSIS no equivale a esa ruta. Referencia: [opciones de firma de Microsoft](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options).

## Atajos del editor

| Atajo | Acción |
| --- | --- |
| `Ctrl/Cmd + Enter` | Ejecutar |
| `Ctrl/Cmd + Shift + Enter` | Ejecutar solo la selección |
| `Esc` | Cancelar la consulta en curso |
| `Ctrl/Cmd + O` | Abrir un archivo `.sql` |
| `Ctrl/Cmd + S` | Guardar el archivo `.sql` activo |
| `Ctrl/Cmd + Shift + S` | Guardar como otro archivo `.sql` |
| `Ctrl/Cmd + T` | Nueva consulta |
| `Ctrl/Cmd + Shift + F` | Formatear |
| `Ctrl/Cmd + F` | Buscar en el editor |
| `Ctrl/Cmd + Espacio` | Sugerencias |

El autocompletado ofrece las tablas, vistas y columnas **que el explorador ya ha cargado**, resolviendo los alias del `FROM`: si escribes `FROM users u`, después `u.` sugiere las columnas de `users`.

En la aplicación de escritorio, abrir y guardar utiliza los selectores nativos y
`Ctrl/Cmd + S` vuelve a escribir el mismo archivo. En navegador, abrir usa el
selector web y guardar descarga un `.sql` nuevo.

## Motores soportados

| Motor | Estado |
| --- | --- |
| PostgreSQL 12 – 18 | Funcionando |
| SQL Server 2016 – 2022 | Funcionando (autenticación SQL; la integrada de Windows está en el backlog) |
| MySQL 8.0+ y MariaDB | Funcionando |
| Oracle 12c – 23ai | Funcionando |
| SQLite 3.16+ | Funcionando (es un archivo: sin servidor, sin usuario y sin procedimientos) |
| Informix 12.10+ | Funcionando (por DRDA; en Linux necesita `libxml2`) |

Todos superan **el mismo conjunto de pruebas contractuales**, sin excepciones
por motor: lo que un motor no puede hacer se declara en su fixture —Oracle no
tiene booleanos ni cadenas vacías— en lugar de relajar la comprobación.

Esos rangos son la compatibilidad que el proveedor pretende cubrir. **Contra qué
versión se ejecutaron pruebas de verdad** —una por motor, no el rango entero— está
en la [matriz de motores](docs/motores/matriz-de-motores.md).

En MySQL, `SCHEMA` es un sinónimo de `DATABASE`, así que el explorador muestra un esquema del mismo nombre que su base. El árbol se comporta igual en los tres motores; la alternativa habría sido ramificar por motor en la interfaz, que es justo lo que el plan prohíbe.

## Ejecutar en desarrollo

Un único comando arranca la API local y el frontend:

```powershell
# Windows
./build/scripts/dev.ps1
```

```bash
# Linux y macOS
./build/scripts/dev.sh
```

| Servicio | Dirección |
| --- | --- |
| Frontend | http://127.0.0.1:4200 |
| API local | http://127.0.0.1:5177 |
| Estado de la API | http://127.0.0.1:5177/api/health |

El servidor de desarrollo de Angular redirige `/api` a la API local mediante `frontend/proxy.conf.json`, de modo que ningún componente conoce el host ni el puerto.

La API escucha **exclusivamente en la interfaz de loopback**. Nunca debe exponerse en `0.0.0.0`.

### Arrancar cada parte por separado

```bash
dotnet run --project backend/src/Druse.Host.LocalApi
cd frontend && npm start
```

## Compilar y probar

```bash
dotnet build backend/Druse.slnx
dotnet test  backend/Druse.slnx

cd frontend
npm run build
npm test
```

Todo junto, que es lo que comprobaría la integración continua:

```powershell
./build/scripts/comprobar-todo.ps1            # backend, frontend, guiones y envoltorio
./build/scripts/comprobar-todo.ps1 -Rapido    # sin compilar el frontend ni pasar Clippy
./build/scripts/comprobar-todo.ps1 -ConMotores -ConE2E
```

Sigue hasta el final aunque algo falle, resume qué pasó con cada bloque y deja la
salida de cada uno en `artifacts/comprobaciones/`. Al terminar dice también **qué
no comprobó**: sin `-ConMotores` los proveedores se saltan solos, y lo que solo
falla en otro sistema operativo aquí no se ve.

**Este guion es hoy la única comprobación que se ejecuta.** El workflow de
GitHub Actions quedó a petición —`workflow_dispatch`— porque la cuenta no tiene
cuota: sus trabajos morían en tres segundos sin llegar a empezar, y dieciséis
rojos por push que no significan nada enseñan a ignorar los rojos.

### De punta a punta

La aplicación entera por donde la usa una persona —Angular, la API local y un
PostgreSQL de verdad— con Playwright. Levanta los servidores por su cuenta, en
puertos propios, y escribe en una carpeta aparte para no tocar el Druse de quien
las lanza:

```bash
cd e2e
npm install
npx playwright install chromium   # solo la primera vez
npm test
```

Los detalles, en [`e2e/README.md`](e2e/README.md).

### Bases de datos de pruebas

Las pruebas de proveedor y de integración necesitan servidores reales. Hay contenedores desechables preparados:

```powershell
./build/scripts/test-db.ps1                    # los tres motores
./build/scripts/test-db.ps1 -Engine postgres   # solo uno
./build/scripts/test-db.ps1 -Down              # retirarlos
```

```bash
./build/scripts/test-db.sh                     # los tres motores
./build/scripts/test-db.sh sqlserver           # solo uno
./build/scripts/test-db.sh down                # retirarlos
```

| Motor | Imagen | Puerto | Variable para cambiarlo |
| --- | --- | --- | --- |
| PostgreSQL | `postgres:18-alpine` | 55440 | `DRUSE_TEST_PG_PORT` |
| SQL Server | `mssql/server:2022-latest` | 14433 | `DRUSE_TEST_MSSQL_PORT` |
| MySQL | `mysql:8.4` | 33306 | `DRUSE_TEST_MYSQL_PORT` |

Para comprobar MariaDB basta apuntar las variables `DRUSE_TEST_MYSQL_*` a un contenedor `mariadb`: el contrato es el mismo y el proveedor no distingue entre ambos.

**Sin contenedor las pruebas no fallan: se omiten.** Una máquina sin Docker no debería dar por rota la suite entera.

Eso tiene un riesgo, y por eso existe `DRUSE_REQUIRE_ENGINES=1`: con esa variable, un motor que no responda **rompe la compilación** en lugar de dejar una suite verde que no comprobó nada. La integración continua siempre la activa.

### Pruebas contractuales

`backend/tests/Druse.ProviderContractTests` define **un solo conjunto de comprobaciones que todos los motores deben superar**. Cada proveedor aporta únicamente su conexión y sus diferencias de dialecto, declaradas en `IProviderFixture`.

Si alguna vez hay que cambiar *lo que comprueba* una de esas pruebas para que pase en un motor concreto, es señal de que se ha colado una fuga de dialecto en las abstracciones.

## Estructura

```text
druse/
├── backend/            Solución .NET (Druse.slnx)
│   ├── src/            Núcleo, contratos, proveedores y host local
│   └── tests/          Unitarias, contractuales de proveedores e integración
├── frontend/           Aplicación Angular
├── shells/             Envoltorio de escritorio (Tauri, Fase 7)
├── build/              Scripts y empaquetado
└── docs/
    ├── README.md       Índice de documentación
    ├── planes/         Plan maestro y planes por funcionalidad
    ├── seguimiento/    Bitácora de sesiones
    ├── guias/          Desarrollo, empaquetado y publicación
    ├── motores/        Compatibilidad y nuevos proveedores
    ├── distribucion/   Instaladores, firma y financiación
    ├── privacidad/     Aplicación y landing
    ├── revisiones/     Auditorías y revisiones fechadas
    ├── api/            Contrato HTTP
    ├── decisions/      ADR
    ├── release-notes/  Notas de cada versión publicada
    └── mockups/        Mockup de referencia
```

La dirección de las dependencias apunta siempre al núcleo. Está fijada por pruebas automáticas en `backend/tests/Druse.UnitTests/ArchitectureRulesTests.cs`: si alguien agrega una referencia que rompe la arquitectura, la compilación de las pruebas falla.

## Documentación

Consulta el [índice de documentación](docs/README.md) para ver los planes, guías,
revisiones y políticas organizados por tema.

La landing está en [`landing/`](landing/index.html), con despliegue independiente
en GitHub Pages. Consulta [cómo previsualizarla y publicarla](docs/guias/landing-github-pages.md).

| Documento | Contenido |
| --- | --- |
| [`docs/planes/PLAN_TRABAJO_DRUSE.md`](docs/planes/PLAN_TRABAJO_DRUSE.md) | Plan maestro: alcance, arquitectura y las 8 fases |
| [`docs/seguimiento/BITACORA.md`](docs/seguimiento/BITACORA.md) | Bitácora por sesión: estado actual, qué toca retomar y decisiones |
| [`docs/decisions/`](docs/decisions/) | ADR de las decisiones estructurales |
| [`docs/motores/como-anadir-un-motor.md`](docs/motores/como-anadir-un-motor.md) | Qué hay que escribir y qué hay que tocar para que Druse hable con un motor más |
| [`docs/planes/plan-nuevos-motores.md`](docs/planes/plan-nuevos-motores.md) | Plan de Oracle y SQLite, con la lista de lo que un motor tiene que cubrir para estar terminado |
| [`docs/guias/guia-estrategia-open-source.md`](docs/guias/guia-estrategia-open-source.md) | Ruta futura para abrir el proyecto, conseguir usuarios y evaluar su sostenibilidad |
| [`docs/planes/plan-signpath-donaciones.md`](docs/planes/plan-signpath-donaciones.md) | Tareas, decisiones y verificaciones para solicitar SignPath y habilitar aportes voluntarios |
| [`docs/revisiones/auditoria-apertura-2026-09-13.md`](docs/revisiones/auditoria-apertura-2026-09-13.md) | Resultados iniciales del análisis de historial, dependencias y preparación de la publicación |
| [`docs/motores/matriz-de-motores.md`](docs/motores/matriz-de-motores.md) | Contra qué versiones se ejecutaron pruebas de verdad, y qué rangos solo están anunciados |
| [`docs/distribucion/expediente-signpath.md`](docs/distribucion/expediente-signpath.md) | Lo reunido para la candidatura a SignPath y lo que todavía no se cumple |
| [`docs/privacidad/privacidad-aplicacion.md`](docs/privacidad/privacidad-aplicacion.md) | Qué sale del equipo, qué se guarda y dónde, con la evidencia de dónde se comprobó |
| [`CODE_SIGNING_POLICY.md`](CODE_SIGNING_POLICY.md) | Estado de la firma de los artefactos y cómo comprobar lo que descargaste |
| [`SECURITY.md`](SECURITY.md) y [`CONTRIBUTING.md`](CONTRIBUTING.md) | Cómo informar de un fallo de seguridad y qué se puede aportar hoy |
| [`docs/release-notes/0.1.0-beta.md`](docs/release-notes/0.1.0-beta.md) | Qué trajo la primera beta, con qué números se comprobó y qué no garantizaba |
| [`docs/mockups/druse-main.html`](docs/mockups/druse-main.html) | Mockup de referencia de la interfaz |

## Dónde guarda Druse tus datos

| Qué | Dónde |
| --- | --- |
| Perfiles de conexión, historial y preferencias | `druse.db` en el directorio de datos del usuario |
| Contraseñas | Almacén del sistema: Administrador de credenciales, Llavero o Secret Service |
| Token de la API | `api-token`, junto a la base; se regenera en cada arranque |

Directorio de datos por plataforma:

- **Windows:** `%APPDATA%\Druse`
- **macOS:** `~/Library/Application Support/Druse`
- **Linux:** `$XDG_DATA_HOME/druse` (por defecto `~/.local/share/druse`)

Si el sistema no ofrece un almacén seguro, Druse **no guarda la contraseña** y la pide en cada conexión, indicándolo en la interfaz. Ver [ADR 0004](docs/decisions/0004-almacenamiento-de-secretos-y-token-local.md).

## Seguridad

- Las contraseñas nunca se guardan en el repositorio, en `appsettings.json` ni en SQLite. La tabla de perfiles no tiene columna para ellas, y hay pruebas que lo comprueban.
- Las respuestas de la API no devuelven credenciales ni cadenas de conexión.
- La API local escucha solo en loopback **y exige un token**: sin él, cualquier proceso de la máquina podría abrir sesiones contra tus bases de datos.
- Las instrucciones destructivas (`DROP`, `TRUNCATE`, `DELETE` sin filtro) exigen confirmación explícita.
- Una conexión marcada como solo lectura rechaza cualquier instrucción que escriba, y confirmar un riesgo no permite saltarse esa marca.
