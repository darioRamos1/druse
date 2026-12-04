import { expect, test, type Locator, type Page } from '@playwright/test';

import { abrir, apuntarPestana, conectar, ejecutar, escribirSql, situarCursor } from '../support/druse';
import { medir } from '../support/medir';
import { comprobarTresTablas } from '../support/query-canvas';
import {
  METAS_SQL,
  VENTAS_SQL,
  abrirGaleria,
  abrirReportes,
  abrirVisualizacion,
  actualizar,
  anadirFuente,
  borrarPlantillas,
  borrarRestos,
  crearTablero,
  previsualizar,
  guardarReporte,
} from '../support/reportes';
import { comprobarDiagnosticoIa, prepararDiagnosticoIa } from '../support/ai-diagnostics';
import { comprobarContextoChat, prepararContextoChat, comprobarSelectorContexto, comprobarNotasContexto } from '../support/ai-context';
import { comprobarErrorContexto } from '../support/ai-execution-error';
import { comprobarMuestraContexto } from '../support/ai-rows';
import { comprobarPlanContexto } from '../support/ai-plans';

/**
 * Barrido visual de toda la aplicación: recorre pantallas y diálogos, los
 * fotografía y anota lo que se puede medir.
 *
 * No es una prueba de regresión —no afirma nada— sino una herramienta para
 * mirar. Las capturas van fuera de `test-results` a propósito: Playwright limpia
 * esa carpeta en cada arranque y aquí interesa poder compararlas después.
 */
const SALIDA = process.env['DRUSE_BARRIDO_DIR'] ?? 'barrido';

const hallazgos: string[] = [];

/** Nombre propio para el conjunto del barrido: así se encuentra y se borra sin confundirlo. */
const CONJUNTO_BARRIDO = 'Barrido · Ventas y metas';
const TABLERO_BARRIDO = 'Barrido · Tablero comercial';
/** Los reportes del barrido, con nombre propio para elegirlos sin confundirlos. */
const INDICADOR_BARRIDO = 'Barrido · Cumplimiento';
const BARRAS_BARRIDO = 'Barrido · Ventas por municipio';
/** Lo que dejan el barrido y la e2e de Reportes si se cortan antes de limpiar. */
const PLANTILLA_BARRIDO = 'Barrido · Plantilla comercial';
const RESTOS_TABLEROS = /Barrido · |Tablero \d{10,}|E2E Plantilla/;
const RESTOS_CONJUNTOS = /Barrido · |E2E Reportes \d+|E2E Plantilla|Conjunto sin nombre/;
const RESTOS_PLANTILLAS = /Barrido · |E2E Plantilla \d+/;

async function foto(page: Page, nombre: string, sitio?: Locator): Promise<void> {
  await (sitio ?? page).screenshot({ path: `${SALIDA}/${nombre}.png` });
}

/**
 * Cierra un diálogo y anota si no obedece a Escape.
 *
 * Escape es lo que se espera de una ventana modal y casi todas lo hacen, así
 * que la que no lo haga es un hallazgo, no un motivo para cortar el barrido:
 * se cierra por su aspa y se sigue mirando lo que venga detrás.
 */
async function cerrar(page: Page, dialogo: Locator, donde: string): Promise<void> {
  await page.keyboard.press('Escape');

  /**
   * Se espera a que se vaya, y solo entonces se juzga.
   *
   * Preguntar por `isVisible()` justo después de la tecla no vale: un diálogo
   * que **sí** obedece está a mitad de destruirse y todavía responde que sí, y
   * el clic de rescate cae sobre un nodo que Angular acaba de quitar del DOM.
   * Playwright lo reintenta hasta agotar la prueba entera —cuatro minutos por
   * un diálogo que se había cerrado bien—.
   */
  try {
    await expect(dialogo).toBeHidden({ timeout: 2_000 });

    return;
  } catch {
    hallazgos.push(`${donde}: no se cierra con Escape, a diferencia del resto`);
  }

  await dialogo.getByRole('button', { name: 'Cerrar' }).first().click();
  await expect(dialogo).toBeHidden({ timeout: 10_000 });
}

/** Abre el menú de acciones de un nodo del árbol. */
async function menuDe(page: Page, nodo: string): Promise<void> {
  await page
    .locator('app-connections-sidebar .node', { hasText: nodo })
    .first()
    .getByRole('button', { name: `Acciones para ${nodo}` })
    .click();
}

/**
 * Deja el árbol abierto hasta las tablas.
 *
 * Los diálogos que se piden desde el menú de un nodo lo necesitan, y entre paso
 * y paso el árbol puede haberse quedado plegado: el del filtro lo pliega a
 * propósito, y basta con que algo lo recargue para que `Tables` deje de estar.
 * Sin esto, el barrido se queda esperando un botón de un nodo que no se ve.
 */
async function arbolAbierto(page: Page): Promise<void> {
  await desplegar(page, 'druse_test', 'public');
  await desplegar(page, 'public', 'Tables');
}

async function desplegar(page: Page, nodo: string, hijo: string): Promise<void> {
  const sidebar = page.locator('app-connections-sidebar');
  const dentro = sidebar.getByText(hijo, { exact: true }).first();

  if (await dentro.isVisible().catch(() => false)) {
    return;
  }

  await sidebar.getByText(nodo, { exact: true }).first().click();
  await expect(dentro).toBeVisible({ timeout: 30_000 });
}

test.describe('barrido visual', () => {
  /**
   * No corre con la suite: no afirma nada y tarda casi un minuto.
   *
   * Se pide a mano cuando toca mirar la aplicación con calma:
   * `DRUSE_BARRIDO=1 npx playwright test tests/barrido.spec.ts`, y las capturas
   * salen donde diga `DRUSE_BARRIDO_DIR`.
   */
  test.skip(!process.env['DRUSE_BARRIDO'], 'El barrido se pide a mano.');

  test('recorre la aplicación entera', async ({ page }) => {
    const consola: string[] = [];

    page.on('console', (message) => {
      if (message.type() === 'error') {
        consola.push(message.text().slice(0, 140));
      }
    });

    await abrir(page);
    await conectar(page);
    await apuntarPestana(page);
    await desplegar(page, 'druse_test', 'public');
    await desplegar(page, 'public', 'Tables');

    // --- Trabajo normal ----------------------------------------------------
    await escribirSql(
      page,
      `SELECT generate_series AS numero,
              'texto de ejemplo bastante largo para ver cómo respira la celda' AS descripcion,
              NULL::text AS vacio,
              now() AS cuando
       FROM generate_series(1, 40)`,
    );
    await ejecutar(page, 'todo');
    await expect(page.locator('.pager__range')).toBeVisible({
      timeout: 30_000,
    });
    await medir(page, 'resultados', hallazgos);
    await foto(page, '01-resultados');
    await page.locator('app-results-grid .cell--value').first().focus();
    await page.keyboard.press('Shift+ArrowRight');
    await foto(page, '01a-cuadricula-teclado');

    await page.getByRole('button', { name: 'Filtros', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Filtrar numero', exact: true }).fill('1');
    await expect(page.locator('.filter-scope')).toContainText('no se aplican al exportar');
    await foto(page, '01b-alcance-filtros');
    await page.getByRole('button', { name: /Exportar CSV/ }).click();
    await expect(page.getByRole('menu', { name: 'Exportar o copiar resultados' })).toBeVisible();
    await foto(page, '01c-alcance-exportacion');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Limpiar filtros', exact: true }).click();
    await page.getByRole('button', { name: 'Filtros', exact: true }).click();

    // Pestañas del panel inferior.
    await page
      .getByRole('tab', { name: 'Mensajes' })
      .click()
      .catch(() => {});
    await page.locator('app-results-panel').getByText('Mensajes').first().click();
    await page.waitForTimeout(200);
    await medir(page, 'mensajes', hallazgos);
    await foto(page, '02-mensajes');

    await page.locator('app-results-panel').getByText('Historial').first().click();
    await page.waitForTimeout(400);
    await medir(page, 'historial', hallazgos);
    await foto(page, '03-historial');
    const detalleHistorial = page.locator('app-query-history .item__detail > summary').first();
    if (await detalleHistorial.count()) {
      await detalleHistorial.click();
      await foto(page, '03-historial-sql-completo');
    }

    await page.locator('app-results-panel').getByText('Resultados').first().click();

    // --- Una consulta que falla -------------------------------------------
    await escribirSql(page, 'SELECT * FROM tabla_que_no_existe');
    await ejecutar(page, 'todo');
    await page.waitForTimeout(500);
    await medir(page, 'error de consulta', hallazgos);
    await foto(page, '04-error');

    // --- Menú del árbol ----------------------------------------------------
    await menuDe(page, 'Tables');
    await page.waitForTimeout(200);
    await medir(page, 'menú del árbol', hallazgos);
    await foto(page, '05-menu-arbol');
    await page.keyboard.press('Escape');
    await page.locator('app-sql-editor').click();

    // --- Filtro del explorador ---------------------------------------------
    // Se fotografía con el esquema plegado a propósito: es donde se ve que el
    // filtro llega a lo que el árbol no enseña.
    const sidebar = page.locator('app-connections-sidebar');

    await sidebar.getByText('public', { exact: true }).first().click();
    await sidebar.locator('.filter__input').fill('e2e');
    await page.waitForTimeout(400);
    await medir(page, 'filtro del explorador', hallazgos);
    await foto(page, '19-filtro', sidebar);
    await sidebar.locator('.filter__clear').click();

    // El árbol se deja como estaba: lo que sigue baja por él.
    await desplegar(page, 'public', 'Tables');

    // --- Paleta de comandos ------------------------------------------------
    // También sirve desde Monaco: Druse registra el acorde antes de que el
    // editor se quede esperando la segunda tecla de sus propios atajos.
    await page.locator('app-sql-editor .monaco-editor textarea').first().focus();
    await page.keyboard.press('Control+k');
    await expect(page.locator('app-command-palette')).toBeVisible();
    await medir(page, 'paleta', hallazgos);
    await foto(page, '06-paleta');
    await page.getByLabel('Buscar comandos', { exact: true }).fill('Confirmar la transacción');
    await expect(page.getByRole('option', { name: /^Confirmar la transacción/ }))
      .toHaveAttribute('aria-disabled', 'true');
    await page.getByLabel('Buscar comandos', { exact: true }).press('Enter');
    await expect(page.locator('app-command-palette')).toBeVisible();
    await foto(page, '06b-paleta-transaccion');
    await page.keyboard.press('Escape');

    // --- Muchas pestañas abiertas ------------------------------------------
    // Doce no caben en la barra: interesa ver que se llega a las de detrás.
    const barra = page.locator('app-editor-tabs');
    // Las que ya había: el espacio de trabajo de las pruebas se guarda entre
    // ejecuciones, así que el punto de partida no es una pestaña sola.
    const antes = await barra.locator('.tab').count();
    const activa = (await barra.locator('.tab.is-active .tab__title').textContent()) ?? '';

    // Hasta doce, y nunca menos de tres nuevas: la foto necesita una barra
    // desbordada y el buscador, alguna «Query N» que encontrar.
    const nuevas = Math.max(3, 12 - antes);

    for (let vez = 0; vez < nuevas; vez += 1) {
      await barra.getByRole('button', { name: 'Nueva consulta' }).click();
    }

    await expect(barra.locator('.tab')).toHaveCount(antes + nuevas);
    await medir(page, 'barra con muchas pestañas', hallazgos);
    await foto(page, '06c-pestanas', barra);

    await barra.locator('.listing__toggle').click();
    await expect(barra.locator('.listing__menu')).toBeVisible();
    await medir(page, 'lista de pestañas', hallazgos);
    await foto(page, '06d-lista-pestanas');

    await barra.locator('.listing__search input').fill('Consulta 1');
    await page.waitForTimeout(200);
    await foto(page, '06e-lista-pestanas-buscando');
    await page.keyboard.press('Escape');

    // Se deja como estaba: lo que sigue trabaja sobre la pestaña apuntada.
    while ((await barra.locator('.tab').count()) > antes) {
      await barra.locator('.tab').last().locator('.tab__close').click();
    }

    await barra.locator('.tab', { hasText: activa }).first().click();

    // --- La hoja de atajos, que se pide con F1 -----------------------------
    await page.keyboard.press('F1');

    const atajos = page.locator('app-shortcuts-sheet');

    await expect(atajos).toBeVisible({ timeout: 30_000 });
    await medir(page, 'hoja de atajos', hallazgos);
    await foto(page, '06b-atajos', atajos.locator('.dialog'));
    await page.keyboard.press('Escape');

    // --- Diálogos ----------------------------------------------------------
    const dialogos: [string, string, () => Promise<void>][] = [
      [
        '07-conexion',
        'app-connection-dialog',
        async () => page.getByRole('button', { name: 'Nueva conexión' }).click(),
      ],
      [
        '08-preferencias',
        'app-settings-dialog',
        async () => page.getByRole('button', { name: 'Preferencias' }).click(),
      ],
      [
        '08d-actividad',
        'app-activity-dialog',
        async () =>
          page
            .getByRole('button', {
              name: 'Ver actividad reciente',
              exact: true,
            })
            .click(),
      ],
      [
        '09-disenador',
        'app-table-designer',
        async () => {
          await arbolAbierto(page);
          await menuDe(page, 'Tables');
          await page.getByRole('menuitem', { name: 'Crear tabla' }).click();
        },
      ],
      [
        '10-respaldo',
        'app-backup-dialog',
        async () => {
          await menuDe(page, 'druse_test');
          await page.getByRole('menuitem', { name: 'Respaldar' }).click();
        },
      ],
      [
        '11-restaurar',
        'app-restore-dialog',
        async () => {
          await menuDe(page, 'druse_test');
          await page.getByRole('menuitem', { name: 'Restaurar' }).click();
        },
      ],
      [
        '12-migrar-varias',
        'app-transfer-set-dialog',
        async () => {
          await arbolAbierto(page);
          await menuDe(page, 'Tables');
          await page.getByRole('menuitem', { name: 'Migrar tablas a…' }).click();
        },
      ],
    ];

    for (const [nombre, selector, abrirlo] of dialogos) {
      await abrirlo();

      const dialogo = page.locator(selector);

      await expect(dialogo).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(500);
      await medir(page, nombre, hallazgos);
      await foto(page, nombre, dialogo.locator('.dialog').first());
      if (selector === 'app-settings-dialog') {
        for (const [tab, file] of [
          ['Editor', '08b-preferencias-editor'],
          ['Acerca de', '08c-preferencias-version'],
        ]) {
          await dialogo.getByRole('tab', { name: tab, exact: true }).click();
          await foto(page, file, dialogo.locator('.dialog'));
        }
      }
      await cerrar(page, dialogo, nombre);
    }

    // --- Los colores de la cuadrícula ------------------------------------------
    // Se prueban con la cuadrícula de verdad detrás, no solo con la miniatura: la
    // miniatura copia las reglas a mano y podría quedarse atrás sin que nadie lo
    // viera. Se deja como estaba al terminar, que lo que sigue fotografía el tema
    // de serie.
    await page.getByRole('button', { name: 'Preferencias' }).click();

    const ajustes = page.locator('app-settings-dialog');

    await expect(ajustes).toBeVisible({ timeout: 30_000 });
    await ajustes.getByRole('tab', { name: 'Resultados', exact: true }).click();
    await page.waitForTimeout(300);
    await medir(page, 'preferencias de resultados', hallazgos);
    await foto(page, '08e-preferencias-resultados', ajustes.locator('.dialog'));

    await ajustes.getByRole('button', { name: '14', exact: true }).click();
    await ajustes.getByRole('checkbox', { name: /Filas alternas/ }).check();
    await ajustes.getByLabel('Color: Fondo de la cabecera').fill('#2b3a55');
    await ajustes.getByLabel('Color: Números').fill('#f0b429');
    await ajustes.getByLabel('Color: Texto').fill('#9ad7c3');
    await ajustes.getByLabel('Color: NULL').fill('#f2686b');
    await page.waitForTimeout(300);
    await foto(page, '08f-preferencias-resultados-a-mano', ajustes.locator('.dialog'));
    await cerrar(page, ajustes, 'preferencias de resultados');

    // Una consulta propia, con un valor de cada tipo que tiene color: la de la
    // pestaña puede ser cualquiera a estas alturas.
    await apuntarPestana(page);
    await escribirSql(
      page,
      `SELECT n AS numero, 'fila ' || n AS descripcion, NULLIF(n % 3, 0)::text AS vacio,
              now() AS cuando, n % 2 = 0 AS par
       FROM generate_series(1, 12) AS n`,
    );
    await ejecutar(page, 'todo');
    await page.locator('app-results-panel').getByText('Resultados').first().click();
    await expect(page.locator('app-results-grid .row').first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(300);
    await medir(page, 'resultados a mano', hallazgos);
    await foto(page, '08g-resultados-a-mano', page.locator('app-results-panel'));

    await page.getByRole('button', { name: 'Preferencias' }).click();
    await expect(ajustes).toBeVisible({ timeout: 30_000 });
    await ajustes.getByRole('tab', { name: 'Resultados', exact: true }).click();
    await ajustes.getByRole('button', { name: 'Restablecer los resultados' }).click();
    await cerrar(page, ajustes, 'preferencias de resultados');

    // --- El paso donde se elige el destino del respaldo --------------------
    // La casilla de sobrescribir solo sale cuando lo que se va a escribir es una
    // carpeta: un archivo o un zip los nombra el usuario en el diálogo del
    // sistema, que ya pregunta antes de reemplazar uno. Una carpeta no pregunta
    // nada, y sin marcarla el respaldo se rechaza en vez de mezclarse.
    await menuDe(page, 'druse_test');
    await page.getByRole('menuitem', { name: 'Respaldar' }).click();

    const respaldo = page.locator('app-backup-dialog');

    await expect(respaldo).toBeVisible({ timeout: 30_000 });
    await respaldo.getByRole('button', { name: '3. Formato y destino' }).click();
    await respaldo.getByRole('radio', { name: 'Carpeta por tipo de objeto' }).check();

    await expect(
      respaldo.getByText('Sobrescribir el respaldo anterior de esa carpeta'),
    ).toBeVisible();

    await page.waitForTimeout(300);
    await medir(page, 'destino del respaldo', hallazgos);
    await foto(page, '10b-respaldo-destino', respaldo.locator('.dialog'));
    await cerrar(page, respaldo, 'destino del respaldo');

    // --- El diagrama, en sus dos pasos -------------------------------------
    // Va fuera del bucle porque son dos pantallas y no una: primero se elige
    // qué tablas entran y después se dibujan.
    await arbolAbierto(page);
    await menuDe(page, 'public');
    await page.getByRole('menuitem', { name: 'Ver diagrama' }).click();

    const diagrama = page.locator('app-diagram-panel');

    await expect(diagrama.locator('.chooser')).toBeVisible({ timeout: 60_000 });
    await medir(page, 'elegir tablas del diagrama', hallazgos);
    await foto(page, '20-mer-tablas', diagrama.locator('.dialog'));

    await diagrama.getByRole('button', { name: 'Dibujar' }).click();
    await expect(diagrama.locator('.node').first()).toBeVisible({
      timeout: 60_000,
    });
    await page.waitForTimeout(400);
    await medir(page, 'diagrama', hallazgos);
    await foto(page, '20-mer', diagrama.locator('.dialog'));
    await cerrar(page, diagrama, 'diagrama');

    // --- El mismo diagrama, pero de la base entera -------------------------
    // Donde una base tiene varios esquemas, el selector dice de cuál es cada
    // tabla: dos «orders» sin apellido no se pueden elegir.
    await arbolAbierto(page);
    await menuDe(page, 'druse_test');
    await page.getByRole('menuitem', { name: 'Ver diagrama' }).click();

    const diagramaBase = page.locator('app-diagram-panel');

    await expect(diagramaBase.locator('.chooser')).toBeVisible({
      timeout: 60_000,
    });
    await medir(page, 'elegir tablas de la base', hallazgos);
    await foto(page, '20-mer-base-tablas', diagramaBase.locator('.dialog'));
    await cerrar(page, diagramaBase, 'diagrama de la base');

    // --- Reportes BI: vacío, una fuente y el cruce de dos -------------------
    const reportes = await abrirReportes(page);

    await borrarPlantillas(reportes, RESTOS_PLANTILLAS);
    await borrarRestos(reportes, RESTOS_TABLEROS, RESTOS_CONJUNTOS);
    await medir(page, 'reportes vacío', hallazgos);
    await foto(page, '21-reportes-vacio', reportes.locator('.dialog'));

    await reportes.getByLabel('Nombre del conjunto de datos').fill(CONJUNTO_BARRIDO);
    await anadirFuente(reportes, 'Ventas', VENTAS_SQL);
    await previsualizar(reportes);
    await medir(page, 'reportes con una fuente', hallazgos);
    await foto(page, '21a-reportes-fuente', reportes.locator('.dialog'));

    await anadirFuente(reportes, 'Metas', METAS_SQL);
    await previsualizar(reportes);
    await reportes.locator('.steps__item').nth(1).click();
    await previsualizar(reportes);
    await medir(page, 'reportes combinar', hallazgos);
    await foto(page, '21b-reportes-combinar', reportes.locator('.dialog'));

    // Sin guardar: Escape pregunta antes de descartar, y eso también se mira.
    await page.keyboard.press('Escape');
    await expect(reportes.locator('.confirm')).toBeVisible();
    await foto(page, '21c-reportes-descartar', reportes.locator('.dialog'));
    await reportes.getByRole('button', { name: 'Cancelar' }).click();

    // Visualización: el resultado guardado, en barras y como indicador.
    await reportes.getByRole('button', { name: 'Guardar', exact: true }).click();
    await abrirVisualizacion(reportes);
    await actualizar(reportes);
    await reportes.locator('.inspector').getByLabel('Agrupar por').selectOption({ label: 'Ventas.municipio' });
    await medir(page, 'reportes barras', hallazgos);
    await foto(page, '21d-reportes-barras', reportes.locator('.dialog'));
    await reportes.getByRole('radio', { name: 'Indicador' }).click();
    await medir(page, 'reportes indicador', hallazgos);
    await foto(page, '21e-reportes-indicador', reportes.locator('.dialog'));

    // Se guardan un indicador y unas barras: el tema claro y los anchos
    // estrechos se miran más abajo sobre este mismo conjunto, y al final se borra.
    await reportes.locator('.inspector').getByLabel('Nombre del reporte').fill(INDICADOR_BARRIDO);
    await reportes.locator('.inspector summary', { hasText: 'Apariencia' }).click();
    // Umbrales: 60 % queda «cerca de la meta», con icono y texto.
    await reportes.locator('.inspector').getByLabel('En meta desde').fill('90');
    await reportes.locator('.inspector').getByLabel('En meta desde').press('Tab');
    await reportes.locator('.inspector').getByLabel('Cerca desde').fill('50');
    await reportes.locator('.inspector').getByLabel('Cerca desde').press('Tab');
    await expect(reportes.locator('.indicator__status')).toContainText('Cerca de la meta');
    await medir(page, 'reportes indicador con umbrales', hallazgos);
    await foto(page, '21l-reportes-umbrales', reportes.locator('.dialog'));
    await guardarReporte(reportes);
    await reportes.getByRole('button', { name: 'Nuevo reporte' }).click();
    // El nombre propuesto llega un instante después del clic: rellenar antes lo
    // dejaría detrás de «Reporte 2» en vez de sustituirlo.
    await expect(reportes.locator('.inspector').getByLabel('Nombre del reporte')).toHaveValue(/^Reporte \d+$/);
    await reportes.locator('.inspector').getByLabel('Nombre del reporte').fill(BARRAS_BARRIDO);
    await reportes.locator('.inspector').getByLabel('Agrupar por').selectOption({ label: 'Ventas.municipio' });
    // Un color por categoría y prefijo de moneda.
    // Dentro de `has` el localizador es relativo al elemento: no puede partir de `reportes`.
    const apariencia = reportes.locator('.inspector details', {
      has: page.locator('summary', { hasText: 'Apariencia' }),
    });
    if ((await apariencia.getAttribute('open')) === null) {
      await apariencia.locator('summary').click();
    }
    await reportes.locator('.inspector').getByLabel('Un color por categoría').check();
    await reportes.locator('.inspector').getByLabel('Prefijo').fill('$ ');
    await expect(reportes.locator('.chart__value').first()).toHaveText('$ 80');
    await medir(page, 'reportes apariencia', hallazgos);
    await foto(page, '21m-reportes-apariencia', reportes.locator('.dialog'));
    await guardarReporte(reportes);
    await expect(reportes.locator('.reports__tab')).toHaveCount(2);

    // Un tablero con los dos reportes y filtros de fecha y categoría.
    await crearTablero(reportes, TABLERO_BARRIDO, [BARRAS_BARRIDO, INDICADOR_BARRIDO]);
    const tablero = reportes.locator('app-report-dashboard');

    await expect(tablero.locator('.panel .chart__bar')).toHaveCount(3);
    await medir(page, 'tablero', hallazgos);
    await foto(page, '22-tablero', reportes.locator('.dialog'));
    await tablero.locator('.filter select').selectOption({ label: '05001' });
    await expect(tablero.locator('.panel .chart__bar')).toHaveCount(1);
    await medir(page, 'tablero filtrado', hallazgos);
    await foto(page, '22a-tablero-filtrado', reportes.locator('.dialog'));
    await tablero.getByRole('button', { name: 'Quitar filtros' }).click();

    // Pulsar una barra filtra todo el tablero; las demás se apagan sin cambiar de color.
    await tablero.locator('.panel .chart__bar').nth(1).click();
    await expect(tablero.locator('.filter select')).toHaveValue('v08001');
    await medir(page, 'tablero pulsado', hallazgos);
    await foto(page, '22e-tablero-pulsado', reportes.locator('.dialog'));
    await tablero.getByRole('button', { name: 'Quitar filtros' }).click();

    await tablero.getByRole('button', { name: 'Editar diseño' }).click();
    await tablero.locator('.panel').first().click();
    await medir(page, 'tablero en edición', hallazgos);
    await foto(page, '22b-tablero-edicion', reportes.locator('.dialog'));

    // Estilo: color del tablero heredado por el indicador, descripción y otra página.
    await tablero.locator('.inspector').getByLabel('Color de los paneles').selectOption({ label: 'Turquesa' });
    await tablero.locator('.panel').nth(1).click();
    await tablero.locator('.inspector').getByLabel('Descripción', { exact: true }).fill('Ventas sobre metas de enero');
    await expect(tablero.locator('.inspector')).toContainText('Heredado del tablero: Turquesa.');
    await medir(page, 'tablero estilo', hallazgos);
    await foto(page, '22f-tablero-estilo', reportes.locator('.dialog'));
    await tablero.getByRole('button', { name: 'Página', exact: true }).click();
    await expect(tablero.locator('.pages__tab')).toHaveCount(2);
    await medir(page, 'tablero segunda página', hallazgos);
    await foto(page, '22g-tablero-pagina', reportes.locator('.dialog'));
    await tablero.locator('.pages__tab').first().click();
    await tablero.getByRole('button', { name: 'Guardar tablero' }).click();
    await expect(tablero.getByRole('button', { name: 'Editar diseño' })).toBeVisible();

    // --- Plantillas: guardar el tablero, la galería y vincular sus campos --------
    await tablero.getByRole('button', { name: 'Guardar como plantilla' }).click();
    await tablero.locator('.template-form').getByLabel('Nombre de la plantilla').fill(PLANTILLA_BARRIDO);
    await tablero.locator('.template-form').getByLabel('Descripción (opcional)').fill('Ventas por municipio contra la meta, con filtros de mes y municipio.');
    await medir(page, 'guardar como plantilla', hallazgos);
    await foto(page, '23-plantilla-guardar', reportes.locator('.dialog'));
    await tablero.getByRole('button', { name: 'Guardar plantilla' }).click();
    await expect(tablero.locator('.banner--success')).toContainText('guardada');

    const galeria = await abrirGaleria(reportes);

    await expect(galeria.locator('.card', { hasText: PLANTILLA_BARRIDO })).toBeVisible();
    await medir(page, 'galería de plantillas', hallazgos);
    await foto(page, '23a-plantillas-galeria');
    await galeria.locator('.card', { hasText: PLANTILLA_BARRIDO }).getByRole('button', { name: 'Usar' }).click();
    await expect(galeria.locator('.fields__row').first()).toBeVisible();
    await expect(galeria.getByRole('button', { name: 'Crear copia' })).toBeEnabled();
    await medir(page, 'vincular campos de plantilla', hallazgos);
    await foto(page, '23b-plantilla-vincular');
    await galeria.getByRole('button', { name: 'Crear copia' }).click();
    await expect(tablero.locator('.board__heading')).toHaveText(PLANTILLA_BARRIDO);
    await expect(tablero.locator('.panel .chart__bar')).toHaveCount(3);
    await medir(page, 'tablero desde plantilla', hallazgos);
    await foto(page, '23c-tablero-desde-plantilla', reportes.locator('.dialog'));

    // --- Exportar: el menú del tablero, el de un panel y la vista de impresión --
    await reportes.locator('.datasets__item', { hasText: TABLERO_BARRIDO }).first().click();
    await expect(tablero.locator('.panel .chart__bar')).toHaveCount(3);
    await tablero.locator('.filter select').selectOption({ label: '05001' });
    await tablero.getByRole('button', { name: 'Exportar', exact: true }).click();
    await expect(tablero.locator('.menu')).toBeVisible();
    await medir(page, 'menú exportar tablero', hallazgos);
    await foto(page, '24-exportar-tablero', reportes.locator('.dialog'));
    await page.keyboard.press('Escape');
    await expect(tablero.locator('.menu')).toHaveCount(0);
    await tablero.locator('.panel').first().getByRole('button', { name: /^Exportar / }).click();
    await expect(tablero.locator('.panel .menu')).toBeVisible();
    await medir(page, 'menú exportar panel', hallazgos);
    await foto(page, '24a-exportar-panel', reportes.locator('.dialog'));
    await page.keyboard.press('Escape');
    await tablero.getByRole('button', { name: 'Exportar', exact: true }).click();
    await tablero.getByRole('menuitem', { name: 'PDF · todas las páginas' }).click();
    const impresion = page.locator('body > app-report-print');

    await expect(impresion.locator('.paper .chart__bar').first()).toBeVisible();
    await page.waitForTimeout(300);
    await medir(page, 'vista de impresión', hallazgos);
    await foto(page, '24b-vista-impresion');
    // Lo que sale en papel: sin barra, solo la hoja.
    await page.emulateMedia({ media: 'print' });
    await impresion.screenshot({ path: `${SALIDA}/24c-impresion-papel.png` });
    await page.emulateMedia({ media: 'screen' });
    await impresion.getByRole('button', { name: 'Cerrar' }).click();
    await expect(impresion).toHaveCount(0);
    await tablero.getByRole('button', { name: 'Quitar filtros' }).click();

    // Y en Visualización, «Desde plantilla» junto a «Nuevo reporte».
    await reportes.locator('.datasets__item', { hasText: CONJUNTO_BARRIDO }).first().click();
    await abrirVisualizacion(reportes);
    await reportes.getByRole('button', { name: 'Guardar como plantilla' }).click();
    await medir(page, 'guardar reporte como plantilla', hallazgos);
    await foto(page, '23d-plantilla-reporte', reportes.locator('.dialog'));
    await reportes.locator('app-report-template-save').getByRole('button', { name: 'Cancelar' }).click();

    // Programar: semanal, lunes y jueves. Queda guardada para verla en claro
    // y estrecha más abajo; el horario cae en el futuro y no llega a dispararse.
    await reportes.getByRole('button', { name: 'Programar', exact: true }).click();
    const programar = reportes.locator('form.schedule');

    await programar.getByRole('radio', { name: 'Semanal' }).click();
    await programar.getByLabel('Jueves').check();
    await medir(page, 'programar actualización', hallazgos);
    await foto(page, '25-programar', reportes.locator('.dialog'));
    await programar.getByRole('button', { name: 'Guardar programación' }).click();
    await expect(reportes.locator('.freshness__schedule')).toContainText('Próxima actualización');
    await medir(page, 'actualización programada', hallazgos);
    await foto(page, '25a-programada', reportes.locator('.dialog'));
    await reportes.getByRole('button', { name: 'Historial', exact: true }).click();
    await expect(reportes.locator('app-report-history .runs tbody tr').first()).toBeVisible();
    await expect(reportes.locator('app-report-history .space')).toContainText('de 512 MB');
    await reportes.locator('app-report-history').getByRole('button', { name: 'Borrar datos guardados' }).click();
    await medir(page, 'historial y espacio', hallazgos);
    await foto(page, '26-historial', reportes.locator('.dialog'));
    await reportes.locator('app-report-history').getByRole('button', { name: 'Cancelar' }).click();
    await page.keyboard.press('Escape');
    await expect(reportes.locator('.dialog')).toBeHidden();

    // --- El asistente de una tabla, con sus pasos --------------------------
    await desplegar(page, 'Tables', 'accionista');
    await menuDe(page, 'accionista');
    await page.getByRole('menuitem', { name: 'Abrir SELECT', exact: true }).click();
    await situarCursor(page, 1, 1);
    await ejecutar(page, 'todo');
    const celdaEditable = page.locator('app-results-grid .cell--value.is-editable').first();
    if (await celdaEditable.count()) {
      await celdaEditable.dblclick();
      await foto(page, '12c-celda-con-nulo-explicito');
      await celdaEditable.locator('.cell__editor').press('Escape');
    }
    await menuDe(page, 'accionista');
    await page.getByRole('menuitem', { name: 'Migrar datos a…' }).click();

    const traslado = page.locator('app-transfer-dialog');

    await expect(traslado).toBeVisible();
    await medir(page, 'migrar una tabla', hallazgos);
    await foto(page, '13-migrar-una', traslado.locator('.dialog'));
    await page.keyboard.press('Escape');

    // --- Lo que cuelga de una tabla ---------------------------------------
    const sobreLaTabla: [string, string, string][] = [
      ['13a-importar', 'app-import-dialog', 'Importar archivo'],
      ['13b-componer', 'app-query-builder', 'Componer consulta'],
    ];

    for (const [nombre, selector, opcion] of sobreLaTabla) {
      await menuDe(page, 'accionista');
      await page.getByRole('menuitem', { name: opcion }).click();

      const dialogo = page.locator(selector);

      await expect(dialogo).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(600);
      await medir(page, nombre, hallazgos);
      await foto(page, nombre, dialogo.locator('.dialog').first());
      if (selector === 'app-import-dialog') {
        await dialogo.locator('input[type=file]').setInputFiles({
          name: 'ejemplo.csv', mimeType: 'text/csv', buffer: Buffer.from('id\n'),
        });
        await foto(page, '13aa-importar-pendiente-de-analizar', dialogo.locator('.dialog'));
      }
      if (selector === 'app-query-builder') {
        await comprobarTresTablas(page, dialogo, 'ciudad');
        await foto(page, '13bb-uniones-tres-tablas', dialogo.locator('.dialog').first());
        await dialogo.getByRole('button', { name: 'Cancelar', exact: true }).last().click();
      }
      await cerrar(page, dialogo, nombre);
    }

    // --- Un procedimiento, si la base de pruebas tiene alguno --------------
    // No se siembra ninguno: se mira el primero que haya y, si no hay, se
    // sigue. El barrido no afirma nada, así que quedarse sin esta captura vale
    // más que cortar las que vienen detrás.
    await page
      .locator('app-connections-sidebar')
      .getByText('Procedures', { exact: true })
      .first()
      .click();
    await page.waitForTimeout(1500);

    // El árbol no marca la clase del nodo, así que el procedimiento se busca
    // por posición: el primer nodo que cuelga de «Procedures» con más sangría.
    const suNombre = await page.evaluate(() => {
      const nodos = [
        ...document.querySelectorAll<HTMLElement>('app-connections-sidebar .node--object'),
      ];
      const indice = nodos.findIndex((nodo) => nodo.textContent?.trim() === 'Procedures');

      if (indice < 0) {
        return null;
      }

      const sangria = Number.parseFloat(nodos[indice].style.paddingLeft || '0');
      const hijo = nodos
        .slice(indice + 1)
        .find((nodo) => Number.parseFloat(nodo.style.paddingLeft || '0') > sangria);

      return hijo?.querySelector('.node__label')?.textContent?.trim() ?? null;
    });

    if (suNombre) {
      await menuDe(page, suNombre);
      await page.getByRole('menuitem', { name: 'Ejecutar procedimiento' }).click();

      const runner = page.locator('app-procedure-runner');

      await expect(runner).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(600);
      await medir(page, 'ejecutar procedimiento', hallazgos);
      await foto(page, '13c-procedimiento', runner.locator('.dialog'));
      await page.keyboard.press('Escape');
    } else {
      hallazgos.push('procedimientos: la base de pruebas no tiene ninguno, sin captura');
    }

    // --- El diálogo de conexión con cada motor ----------------------------
    // Los motores no enseñan los mismos campos —Informix por SQLI añade el
    // servidor lógico— y es justo donde el diálogo puede quedar descuadrado.
    for (const motor of ['SQL Server', 'MySQL', 'Informix', 'Informix (DRDA)']) {
      await page.getByRole('button', { name: 'Nueva conexión' }).click();

      const dialogo = page.locator('app-connection-dialog');

      await expect(dialogo).toBeVisible({ timeout: 30_000 });
      await dialogo
        .locator('.engine')
        .filter({
          has: page.locator('.engine__name', {
            hasText: new RegExp(
              `^${(motor === 'Informix (DRDA)' ? 'Informix' : motor).replace(/[()]/g, '\\$&')}$`,
            ),
          }),
        })
        .first()
        .click();
      await page.waitForTimeout(400);
      if (motor === 'Informix (DRDA)') {
        await dialogo.getByRole('button', { name: 'DRDA', exact: true }).click();
      }
      await medir(page, `conexión ${motor}`, hallazgos);
      await foto(
        page,
        `13d-conexion-${motor.replace(/[^a-z]/gi, '').toLowerCase()}`,
        dialogo.locator('.dialog'),
      );
      await cerrar(page, dialogo, `conexion ${motor}`);
    }

    // --- El asistente ------------------------------------------------------
    // El diagnóstico visual usa un proveedor simulado para no gastar cuota.
    await prepararDiagnosticoIa(page);
    await page.getByRole('button', { name: 'Asistente', exact: true }).click();

    const asistente = page.locator('app-ai-panel');

    await expect(asistente).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(500);
    await medir(page, 'asistente', hallazgos);
    await foto(page, '14-asistente');

    const anchoAsistente = page.getByRole('separator', {
      name: 'Ancho del asistente',
      exact: true,
    });
    await anchoAsistente.press('ArrowLeft');
    await anchoAsistente.press('ArrowLeft');
    await foto(page, '14b-asistente-ampliado');
    await page
      .getByRole('button', {
        name: 'Ocultar explorador de bases de datos',
        exact: true,
      })
      .click();
    await expect(page.locator('app-connections-sidebar')).toBeHidden();
    await foto(page, '14c-explorador-plegado');
    await page
      .getByRole('button', {
        name: 'Mostrar explorador de bases de datos',
        exact: true,
      })
      .click();
    await anchoAsistente.press('Enter');

    // Su diálogo de proveedores, que es donde se elige quién responde.
    await asistente.getByRole('button', { name: 'Configurar un proveedor' }).click();

    const proveedores = page.locator('app-ai-provider-dialog');

    await expect(proveedores).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(500);
    await medir(page, 'proveedor de IA', hallazgos);
    await foto(page, '15-proveedor-ia', proveedores.locator('.dialog'));
    await comprobarDiagnosticoIa(page, name => foto(page, `15b-${name}`, proveedores.locator('.dialog')));
    await cerrar(page, proveedores, 'proveedor de IA');

    await page.getByRole('button', { name: 'Asistente', exact: true }).click();
    await expect(asistente).toBeHidden({ timeout: 10_000 });

    const contextoRequests = await prepararContextoChat(page);
    await comprobarContextoChat(page, contextoRequests,
      // Incluye la vista previa y el presupuesto antes de la primera pregunta.
      name => foto(page, `15c-${name}`, asistente));
    await comprobarSelectorContexto(page, name => foto(page, `15d-${name}`, asistente));
    await comprobarNotasContexto(page, name => foto(page, `15e-${name}`, asistente));
    await comprobarErrorContexto(page, name => foto(page, `15f-${name}`, asistente));
    await comprobarMuestraContexto(page, name => foto(page, `15g-${name}`, asistente));
    await page.getByRole('button', { name: 'Asistente', exact: true }).click();
    await expect(asistente).toBeHidden();

    // --- Tema claro en las dos pantallas que más se miran ------------------
    await page.getByRole('button', { name: 'Tema claro' }).click();
    await page.waitForTimeout(400);
    await escribirSql(page, 'SELECT 1 AS uno, 2 AS dos, 3 AS tres');
    await ejecutar(page, 'todo');
    await page.waitForTimeout(300);
    await medir(page, 'claro: resultados', hallazgos);
    await foto(page, '16-claro-resultados');

    await page.getByRole('button', { name: 'Nueva conexión' }).click();
    await expect(page.locator('app-connection-dialog')).toBeVisible();
    await medir(page, 'claro: conexión', hallazgos);
    await foto(page, '17-claro-conexion', page.locator('app-connection-dialog .dialog'));
    await page.keyboard.press('Escape');

    // Reportes en claro: el conjunto guardado arriba, reabierto desde reports.db.
    const reportesClaro = await abrirReportes(page);

    await reportesClaro.locator('.datasets__item', { hasText: CONJUNTO_BARRIDO }).first().click();
    await abrirVisualizacion(reportesClaro);
    await expect(reportesClaro.locator('.indicator__value')).toBeVisible();
    await medir(page, 'claro: reportes indicador', hallazgos);
    await foto(page, '21f-claro-reportes-indicador', reportesClaro.locator('.dialog'));
    await reportesClaro.locator('.reports__tab').nth(1).click();
    await expect(reportesClaro.locator('.chart__bar')).toHaveCount(3);
    await medir(page, 'claro: reportes barras', hallazgos);
    await foto(page, '21g-claro-reportes-barras', reportesClaro.locator('.dialog'));
    await reportesClaro.getByRole('button', { name: 'Programación', exact: true }).click();
    await expect(reportesClaro.locator('form.schedule')).toBeVisible();
    await medir(page, 'claro: programar', hallazgos);
    await foto(page, '25b-claro-programar', reportesClaro.locator('.dialog'));
    await reportesClaro.locator('form.schedule').getByRole('button', { name: 'Cancelar' }).click();
    await reportesClaro.getByRole('button', { name: 'Historial', exact: true }).click();
    await expect(reportesClaro.locator('app-report-history .space')).toContainText('de 512 MB');
    await medir(page, 'claro: historial', hallazgos);
    await foto(page, '26a-claro-historial', reportesClaro.locator('.dialog'));
    await reportesClaro.getByRole('button', { name: 'Historial', exact: true }).click();
    await reportesClaro.locator('.steps__item').nth(1).click();
    await previsualizar(reportesClaro);
    await medir(page, 'claro: reportes combinar', hallazgos);
    await foto(page, '21h-claro-reportes-combinar', reportesClaro.locator('.dialog'));
    await reportesClaro.locator('.datasets__item', { hasText: TABLERO_BARRIDO }).first().click();
    await expect(reportesClaro.locator('app-report-dashboard .panel .chart__bar')).toHaveCount(3);
    await medir(page, 'claro: tablero', hallazgos);
    await foto(page, '22c-claro-tablero', reportesClaro.locator('.dialog'));
    const galeriaClara = await abrirGaleria(reportesClaro);

    await medir(page, 'claro: galería de plantillas', hallazgos);
    await foto(page, '23e-claro-plantillas');
    await galeriaClara.locator('.card', { hasText: PLANTILLA_BARRIDO }).getByRole('button', { name: 'Usar' }).click();
    await expect(galeriaClara.locator('.fields__row').first()).toBeVisible();
    await expect(galeriaClara.getByRole('button', { name: 'Crear copia' })).toBeEnabled();
    await medir(page, 'claro: vincular campos', hallazgos);
    await foto(page, '23f-claro-plantilla-vincular');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(galeriaClara).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(reportesClaro.locator('.dialog')).toBeHidden();
    await page.getByRole('button', { name: 'Tema oscuro' }).click();

    // Reportes en anchos estrechos: por debajo de 1.100 px el inspector se
    // superpone a la vista previa, y eso es lo que hay que mirar.
    // Se abre ya estrecho, como lo encontraría alguien con la ventana así.
    const tamano = page.viewportSize();
    let reportesEstrecho = page.locator('app-report-builder');

    for (const ancho of [1024, 900]) {
      await page.setViewportSize({ width: ancho, height: 760 });
      reportesEstrecho = await abrirReportes(page);
      await reportesEstrecho.locator('.datasets__item', { hasText: CONJUNTO_BARRIDO }).first().click();
      await abrirVisualizacion(reportesEstrecho);
      await expect(reportesEstrecho.locator('app-report-workbench .inspector')).toHaveCount(0);
      await page.waitForTimeout(300);
      await medir(page, `reportes visualización a ${ancho}`, hallazgos);
      await foto(page, `21i-reportes-visual-${ancho}`, reportesEstrecho.locator('.dialog'));
      await reportesEstrecho.getByRole('button', { name: 'Programación', exact: true }).click();
      await expect(reportesEstrecho.locator('form.schedule')).toBeVisible();
      await medir(page, `programar a ${ancho}`, hallazgos);
      await foto(page, `25c-programar-${ancho}`, reportesEstrecho.locator('.dialog'));
      await reportesEstrecho.locator('form.schedule').getByRole('button', { name: 'Cancelar' }).click();
      await reportesEstrecho.getByRole('button', { name: 'Historial', exact: true }).click();
      await expect(reportesEstrecho.locator('app-report-history .space')).toContainText('de 512 MB');
      await medir(page, `historial a ${ancho}`, hallazgos);
      await foto(page, `26b-historial-${ancho}`, reportesEstrecho.locator('.dialog'));
      await reportesEstrecho.getByRole('button', { name: 'Historial', exact: true }).click();
      await reportesEstrecho.getByRole('button', { name: 'Mostrar u ocultar la configuración' }).click();
      await page.waitForTimeout(300);
      await foto(page, `21j-reportes-visual-inspector-${ancho}`, reportesEstrecho.locator('.dialog'));
      await reportesEstrecho.locator('.steps__item').first().click();
      await page.waitForTimeout(300);
      await medir(page, `reportes fuentes a ${ancho}`, hallazgos);
      await foto(page, `21k-reportes-fuentes-${ancho}`, reportesEstrecho.locator('.dialog'));
      await reportesEstrecho.locator('.datasets__item', { hasText: TABLERO_BARRIDO }).first().click();
      await expect(reportesEstrecho.locator('app-report-dashboard .panel').first()).toBeVisible();
      await page.waitForTimeout(300);
      await medir(page, `tablero a ${ancho}`, hallazgos);
      await foto(page, `22d-tablero-${ancho}`, reportesEstrecho.locator('.dialog'));

      if (ancho === 900) {
        const galeriaEstrecha = await abrirGaleria(reportesEstrecho);

        await medir(page, 'galería de plantillas a 900', hallazgos);
        await foto(page, '23g-plantillas-900');
        await galeriaEstrecha.locator('.card', { hasText: PLANTILLA_BARRIDO }).getByRole('button', { name: 'Usar' }).click();
        await expect(galeriaEstrecha.locator('.fields__row').first()).toBeVisible();
        await expect(galeriaEstrecha.getByRole('button', { name: 'Crear copia' })).toBeEnabled();
        await medir(page, 'vincular campos a 900', hallazgos);
        await foto(page, '23h-plantilla-vincular-900');
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        await expect(galeriaEstrecha).toHaveCount(0);

        const tableroEstrecho = reportesEstrecho.locator('app-report-dashboard');

        await tableroEstrecho.getByRole('button', { name: 'Exportar', exact: true }).click();
        await tableroEstrecho.getByRole('menuitem', { name: /^PDF/ }).first().click();
        await expect(page.locator('body > app-report-print .paper')).toBeVisible();
        await page.waitForTimeout(300);
        await medir(page, 'vista de impresión a 900', hallazgos);
        await foto(page, '24d-vista-impresion-900');
        await page.locator('body > app-report-print').getByRole('button', { name: 'Cerrar' }).click();
        await expect(page.locator('body > app-report-print')).toHaveCount(0);
      }

      if (ancho !== 900) {
        await page.keyboard.press('Escape');
        await expect(reportesEstrecho.locator('.dialog')).toBeHidden();
      }
    }

    // Se deja como estaba: sin conjuntos del barrido, tampoco los que dejara
    // a medias una ejecución anterior que se cortó antes de llegar aquí.
    await borrarPlantillas(reportesEstrecho, RESTOS_PLANTILLAS);
    await borrarRestos(reportesEstrecho, RESTOS_TABLEROS, RESTOS_CONJUNTOS);

    await page.keyboard.press('Escape');
    await expect(reportesEstrecho.locator('.dialog')).toBeHidden();
    if (tamano) {
      await page.setViewportSize(tamano);
    }

    // --- Anchos ------------------------------------------------------------
    for (const ancho of [1440, 1280, 1024, 900]) {
      await page.setViewportSize({ width: ancho, height: 760 });
      await page.waitForTimeout(400);
      await medir(page, `ancho ${ancho}`, hallazgos);
      await foto(page, `18-ancho-${ancho}`);
    }

    console.log('=== HALLAZGOS ===');
    console.log([...new Set(hallazgos)].join('\n') || '(ninguno)');
    console.log('=== CONSOLA ===');
    console.log([...new Set(consola)].join('\n') || '(limpia)');
  });
});

for (const locale of ['es', 'en']) {
  test(`barrido del plan estimado de SQLite (${locale})`, async ({ page }) => {
    test.skip(!process.env['DRUSE_BARRIDO'], 'El barrido se pide a mano.');
    await comprobarPlanContexto(page, locale, name => foto(page, `19-${locale}-${name}`, page.locator('app-ai-panel')));
  });
}
