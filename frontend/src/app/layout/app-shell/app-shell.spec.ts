import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import { of, Subject, throwError } from 'rxjs';

import {
  ApplicationGateway,
  ConnectRequest,
} from '../../core/application-gateway/application-gateway';
import { WorkspaceStore } from '../../core/workspace/workspace-store';
import { TabStore } from '../../core/workspace/tab-store';
import {
  ConnectionForm,
  DatabaseObject,
  SavedConnection,
  SessionInfo,
} from '../../shared/models/workspace';
import { AppShell } from './app-shell';
import { AiCatalog } from '../../core/ai/ai-catalog';
import { ConnectionsSidebar } from '../../features/connections/connections-sidebar/connections-sidebar';
import { ConnectionDialog } from '../../features/connections/connection-dialog/connection-dialog';
import { EditorToolbar } from '../../features/query-editor/editor-toolbar/editor-toolbar';
import { ResultsPanel } from '../../features/query-results/results-panel/results-panel';
import { ActivityRequestService } from '../../core/jobs/activity-request.service';

/** Gateway que no habla con nadie: el shell debe montarse sin API detrás. */
function silentGateway(): Partial<ApplicationGateway> {
  return {
    getEngines: () => of([]),
    getSavedConnections: () => of([]),
    getSecretStoreStatus: () => of({ available: false, description: 'Sin almacén seguro' }),
    getHistory: () => of([]),
    getJobs: () => of([]),
    getAiProviders: () => of({ providers: [], canStoreKeys: true, storeDescription: '' }),
    getDatabases: () => of([]),
    getChildren: () => of([]),
  };
}

/**
 * Gateway mínimo que sí deja abrir una sesión, para probar el contexto.
 *
 * `schemaName` es lo único que cambia entre motores: en PostgreSQL el esquema se
 * llama `public`, y en MySQL igual que la base.
 */
function connectedGateway(
  engine: 'mysql' | 'postgresql',
  schemaName: string,
): Partial<ApplicationGateway> {
  return {
    getEngines: () => of([]),
    getSavedConnections: () => of([]),
    getSecretStoreStatus: () => of({ available: true, description: 'Prueba' }),
    getHistory: () => of([]),
    openSession: () =>
      of({
        sessionId: 'sesion-1',
        engine,
        serverVersion: '18.0.0',
        database: 'druse_test',
        readOnly: false,
      }),
    getDatabases: () =>
      of([
        { id: 'db:druse_test', name: 'druse_test', kind: 'database' as const, hasChildren: true },
      ]),
    getChildren: () =>
      of([
        {
          id: `schema:${schemaName}`,
          name: schemaName,
          kind: 'schema' as const,
          database: 'druse_test',
          schema: schemaName,
          hasChildren: true,
        },
      ]),
  };
}

/**
 * Catálogo con fondo, para el asistente de respaldos.
 *
 * El del resto de pruebas devuelve siempre el mismo esquema, y el asistente
 * recorre hacia abajo hasta dar con las tablas: sin un final, la recursión no
 * pararía nunca.
 */
function backupGateway(): Partial<ApplicationGateway> {
  const schema: DatabaseObject = {
    id: 'schema:public',
    name: 'public',
    kind: 'schema',
    database: 'druse_test',
    schema: 'public',
    hasChildren: true,
  };
  const tables: DatabaseObject[] = [
    {
      id: 'Table:public.orders',
      name: 'orders',
      kind: 'table',
      database: 'druse_test',
      schema: 'public',
      hasChildren: true,
    },
  ];

  return {
    ...connectedGateway('postgresql', 'public'),
    getChildren: (_sessionId: string, parent: DatabaseObject) => {
      if (parent.kind === 'database') {
        return of([schema]);
      }

      return of(parent.kind === 'schema' ? tables : []);
    },
  };
}

const connectionForm: ConnectionForm = {
  name: 'Pruebas',
  engine: 'mysql',
  host: '127.0.0.1',
  port: 33306,
  database: 'druse_test',
  username: 'root',
  password: 'da-igual',
  authentication: 'password',
  sslMode: 'prefer',
  readOnly: false,
  environment: 'development',
  save: false,
  storePassword: false,
};

describe('AppShell', () => {
  let fixture: ComponentFixture<AppShell>;
  let element: HTMLElement;

  beforeEach(async () => {
    vi.restoreAllMocks();
    await TestBed.configureTestingModule({
      imports: [AppShell],
      providers: [{ provide: ApplicationGateway, useValue: silentGateway() }],
    }).compileComponents();

    fixture = TestBed.createComponent(AppShell);
    element = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  it('recupera el SQL del historial con su conexión y base sin ejecutarlo', async () => {
    const panel = fixture.debugElement.query(By.directive(ResultsPanel))
      .componentInstance as ResultsPanel;
    const store = TestBed.inject(WorkspaceStore);
    const execute = vi.spyOn(store, 'execute');
    panel.reuseQuery.emit({
      id: 'historial',
      connectionId: 'conexion-original',
      connectionName: 'Origen',
      database: 'otra_base',
      sql: 'SELECT 1;',
      executedAtUtc: '2026-10-02T12:00:00Z',
      durationMs: 1,
      succeeded: true,
    });
    await fixture.whenStable();
    expect(store.activeTab()).toMatchObject({
      sql: 'SELECT 1;',
      connectionId: 'conexion-original',
      database: 'otra_base',
      title: 'Historial · Consulta',
    });
    expect(execute).not.toHaveBeenCalled();
  });

  it('componer desde el diagrama lo cierra y abre el compositor con las tablas unidas', () => {
    const shell = fixture.componentInstance as any;
    const esquema = {
      id: 'conexion|druse_test|schema:ventas',
      label: 'ventas',
      kind: 'schema',
      depth: 2,
      expandable: true,
      expanded: false,
      loading: false,
      connectionId: 'conexion',
    };
    const tabla = (name: string): DatabaseObject => ({
      id: `table:ventas.${name}`,
      name,
      kind: 'table',
      database: 'druse_test',
      schema: 'ventas',
      hasChildren: true,
    });

    shell.diagramTarget.set(esquema);
    shell.composeFromDiagram({ table: tabla('factura'), related: [tabla('cliente')] });

    expect(shell.diagramTarget()).toBeNull();
    expect(shell.builderTarget()).toMatchObject({
      kind: 'table',
      label: 'factura',
      connectionId: 'conexion',
      source: { name: 'factura' },
    });
    expect(shell.builderJoins().map((table: DatabaseObject) => table.name)).toEqual(['cliente']);

    // Cerrar el compositor olvida las uniones pedidas: la próxima vez se abre solo.
    shell.closeBuilder();
    expect(shell.builderJoins()).toEqual([]);
  });

  it('reproduce las cinco zonas del mockup', () => {
    expect(element.querySelector('app-top-bar')).toBeTruthy();
    expect(element.querySelector('app-connections-sidebar')).toBeTruthy();
    expect(element.querySelector('app-editor-tabs')).toBeTruthy();
    expect(element.querySelector('app-results-panel')).toBeTruthy();
    expect(element.querySelector('app-status-bar')).toBeTruthy();
  });

  it('permite ajustar resultados y volver al tamaño automático con Intro', () => {
    const sidebar = element.querySelector<HTMLElement>('app-connections-sidebar');
    const results = element.querySelector<HTMLElement>('app-results-panel');

    expect(sidebar?.style.width).toBe('274px');
    const initial = Number.parseFloat(results!.style.height);
    const handle = element.querySelector<HTMLElement>('app-resize-handle[axis="height"]')!;
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    fixture.detectChanges();
    expect(Number.parseFloat(results!.style.height)).toBe(initial + 16);
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    fixture.detectChanges();
    expect(Number.parseFloat(results!.style.height)).toBe(initial);
  });

  it('ofrece un tirador por cada panel redimensionable', () => {
    const handles = element.querySelectorAll('app-resize-handle');

    expect(handles.length).toBe(2);
    expect(handles[0].getAttribute('aria-orientation')).toBe('vertical');
    expect(handles[1].getAttribute('aria-orientation')).toBe('horizontal');
  });

  it('amplía ambos paneles sin desmontarlos y recupera el tamaño ajustado', async () => {
    const results = element.querySelector<HTMLElement>('app-results-panel')!;
    const handle = element.querySelector<HTMLElement>('app-resize-handle[axis="height"]')!;
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    await fixture.whenStable();
    const height = results.style.height;
    const toggle = (panel: string) =>
      element.querySelector<HTMLButtonElement>(`${panel} .panel-toggle`)!.click();

    toggle('app-editor-toolbar');
    await fixture.whenStable();
    expect(results.hidden).toBe(true);
    expect(handle.hidden).toBe(true);
    toggle('app-editor-toolbar');
    await fixture.whenStable();
    expect(results.hidden).toBe(false);
    expect(results.style.height).toBe(height);

    toggle('app-results-panel');
    await fixture.whenStable();
    expect(element.querySelector('.main')?.classList).toContain('is-results-maximized');
    expect(element.querySelector<HTMLElement>('.editor')?.hidden).toBe(true);
    toggle('app-results-panel');
    await fixture.whenStable();
    expect(element.querySelector('app-results-panel')).toBe(results);
    expect(results.style.height).toBe(height);
    expect(handle.hidden).toBe(false);
    expect(element.querySelector<HTMLElement>('.editor')?.hidden).toBe(false);
  });

  it('el atajo a resultados los muestra aunque el editor estuviera ampliado', async () => {
    element.querySelector<HTMLButtonElement>('app-editor-toolbar .panel-toggle')!.click();
    await fixture.whenStable();
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'R', ctrlKey: true, shiftKey: true }),
    );
    await fixture.whenStable();
    expect(element.querySelector<HTMLElement>('app-results-panel')!.hidden).toBe(false);
    expect(element.querySelector<HTMLElement>('app-resize-handle[axis="height"]')!.hidden).toBe(
      false,
    );
  });

  it('una pestaña nueva vuelve a mostrar el editor sin perder el SQL anterior', async () => {
    const store = TestBed.inject(WorkspaceStore);
    store.updateSql('SELECT 42;');
    await fixture.whenStable();
    const previous = store.activeTab()!.id;
    element.querySelector<HTMLButtonElement>('app-results-panel .panel-toggle')!.click();
    await fixture.whenStable();
    element.querySelector<HTMLButtonElement>('app-editor-tabs .tabs__add')!.click();
    await fixture.whenStable();
    expect(element.querySelector<HTMLElement>('.editor')!.hidden).toBe(false);
    expect(store.tabs().find((tab) => tab.id === previous)!.sql).toBe('SELECT 42;');
  });

  it('sin conexiones, invita a crear una', () => {
    expect(element.querySelector('.empty__action')?.textContent).toContain('Crear una conexión');
  });

  describe('abrir un perfil guardado desde el explorador', () => {
    const profile: SavedConnection = {
      id: 'perfil-sin-clave',
      name: 'Servidor guardado',
      engine: 'postgresql',
      host: '127.0.0.1',
      port: 5432,
      database: 'druse_test',
      username: 'postgres',
      authentication: 'password',
      sslMode: 'disable',
      environment: 'development',
      readOnly: false,
      hasStoredPassword: false,
    };

    async function openSaved(
      response: ReturnType<ApplicationGateway['openSavedSession']>,
      origin: 'explorador' | 'editor' | 'reconectar' = 'explorador',
    ) {
      const gateway = TestBed.inject(ApplicationGateway);
      const store = TestBed.inject(WorkspaceStore);
      Object.assign(gateway, {
        getSavedConnections: () => of([profile]),
        getSecretStoreStatus: () => of({ available: false, description: 'Sin almacén seguro' }),
        openSavedSession: () => response,
      });
      await store.loadSavedConnections();
      await fixture.whenStable();
      const sidebar = fixture.debugElement.query(By.directive(ConnectionsSidebar))
        .componentInstance as ConnectionsSidebar;
      if (origin === 'editor') {
        const toolbar = fixture.debugElement.query(By.directive(EditorToolbar))
          .componentInstance as EditorToolbar;
        toolbar.connectionChange.emit(profile.id);
      } else if (origin === 'reconectar') {
        sidebar.reconnect.emit(profile.id);
      } else {
        sidebar.connectSaved.emit(profile.id);
      }
      await fixture.whenStable();
      return store;
    }

    it.each(['explorador', 'editor', 'reconectar'] as const)(
      'ofrece Conectar con el perfil completo al pedir contraseña desde %s',
      async (origin) => {
        const store = await openSaved(
          throwError(() => new HttpErrorResponse({ status: 428 })),
          origin,
        );
        const dialog = fixture.debugElement.query(By.directive(ConnectionDialog))
          .componentInstance as ConnectionDialog;

        expect(dialog.connection()).toEqual(profile);
        expect(dialog.purpose()).toBe('connect');
        expect(
          element.querySelector<HTMLInputElement>('app-connection-dialog input[type="password"]')
            ?.value,
        ).toBe('');
        const actions = [...element.querySelectorAll('app-connection-dialog .foot button')].map(
          (button) => button.textContent?.trim(),
        );
        expect(actions).toContain('Conectar');
        expect(actions).not.toContain('Guardar cambios');
        expect(store.connections()[0].state).toBe('disconnected');
        expect(store.notice()).toBeNull();
      },
    );

    it('cancelar la contraseña no conecta ni modifica el perfil y editar sigue ofreciendo solo guardar', async () => {
      const store = await openSaved(throwError(() => new HttpErrorResponse({ status: 428 })));
      const cancel = [
        ...element.querySelectorAll<HTMLButtonElement>('app-connection-dialog button'),
      ].find((button) => button.textContent?.trim() === 'Cancelar')!;
      cancel.click();
      await fixture.whenStable();

      expect(element.querySelector('app-connection-dialog')).toBeNull();
      expect(store.connections()[0].state).toBe('disconnected');
      expect(store.savedProfile(profile.id)).toEqual(profile);

      const sidebar = fixture.debugElement.query(By.directive(ConnectionsSidebar))
        .componentInstance as ConnectionsSidebar;
      sidebar.edit.emit(profile.id);
      await fixture.whenStable();
      const dialog = fixture.debugElement.query(By.directive(ConnectionDialog))
        .componentInstance as ConnectionDialog;
      expect(dialog.purpose()).toBe('edit');
      const actions = [...element.querySelectorAll('app-connection-dialog .foot button')].map(
        (button) => button.textContent?.trim(),
      );
      expect(actions).toContain('Guardar cambios');
      expect(actions).not.toContain('Conectar');
    });

    async function pendingSwitch(destination?: Subject<SessionInfo>) {
      const gateway = TestBed.inject(ApplicationGateway);
      const store = TestBed.inject(WorkspaceStore);
      const session = (request: ConnectRequest): SessionInfo => ({
        sessionId: `sesion-${request.profile.name}`,
        engine: request.profile.engine,
        serverVersion: '18.0',
        database: request.profile.database,
        readOnly: false,
      });
      const openSession = vi.fn((request: ConnectRequest) =>
        destination && request.profile.name === profile.name ? destination : of(session(request)),
      );
      Object.assign(gateway, {
        openSession,
        updateConnection: () => of(profile),
      });
      await store.connect({ ...connectionForm, id: 'origen' });
      store.updateSql('SELECT 42;');
      const tabId = store.activeTab()!.id;
      expect(store.activeTab()!.connectionId).toBe('origen');

      await openSaved(
        throwError(() => new HttpErrorResponse({ status: 428 })),
        'editor',
      );
      return { store, openSession, tabId };
    }

    function submitConnectionPassword() {
      const password = element.querySelector<HTMLInputElement>(
        'app-connection-dialog input[type="password"]',
      )!;
      password.value = 'clave-ahora';
      password.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      const connect = [
        ...element.querySelectorAll<HTMLButtonElement>('app-connection-dialog .foot button'),
      ].find((button) => button.textContent?.trim() === 'Conectar')!;
      connect.click();
    }

    it('completa el cambio de conexión de una pestaña ya vinculada después de escribir la contraseña', async () => {
      const { store, openSession, tabId } = await pendingSwitch();
      submitConnectionPassword();
      await fixture.whenStable();

      expect(openSession).toHaveBeenLastCalledWith(
        expect.objectContaining({ password: 'clave-ahora' }),
      );
      expect(element.querySelector('app-connection-dialog')).toBeNull();
      expect(store.activeTab()).toMatchObject({
        id: tabId,
        connectionId: profile.id,
        sql: 'SELECT 42;',
      });
      expect(store.activeConnection()?.id).toBe(profile.id);
    });

    it('una respuesta tardía no vincula otra pestaña vacía que se abrió mientras conectaba', async () => {
      const destination = new Subject<SessionInfo>();
      const { store, openSession, tabId } = await pendingSwitch(destination);
      submitConnectionPassword();
      await vi.waitFor(() => expect(openSession).toHaveBeenCalledTimes(2));
      TestBed.inject(TabStore).create({ sql: 'SELECT otra;' });
      const otra = store.activeTab()!.id;

      destination.next({
        sessionId: 'sesion-destino',
        engine: 'postgresql',
        serverVersion: '18.0',
        database: profile.database,
        readOnly: false,
      });
      destination.complete();
      await fixture.whenStable();

      expect(store.connections().find((connection) => connection.id === profile.id)?.state).toBe(
        'connected',
      );
      expect(store.tabs().find((tab) => tab.id === tabId)?.connectionId).toBe('origen');
      expect(store.activeTab()).toMatchObject({ id: otra, sql: 'SELECT otra;' });
      expect(store.activeTab()?.connectionId).toBeUndefined();
      expect(store.activeConnection()?.id).toBe('origen');
    });

    it('no repunta el contexto que cambió mientras se esperaba la contraseña', async () => {
      const destination = new Subject<SessionInfo>();
      const { store, openSession } = await pendingSwitch(destination);
      submitConnectionPassword();
      await vi.waitFor(() => expect(openSession).toHaveBeenCalledTimes(2));
      store.useDatabase('otra_base');

      destination.next({
        sessionId: 'sesion-destino',
        engine: 'postgresql',
        serverVersion: '18.0',
        database: profile.database,
        readOnly: false,
      });
      destination.complete();
      await fixture.whenStable();

      expect(store.activeTab()).toMatchObject({
        connectionId: 'origen',
        database: 'otra_base',
        sql: 'SELECT 42;',
      });
    });

    it('abre el árbol sin pedir contraseña si el servidor puede recuperar la guardada', async () => {
      const store = await openSaved(
        of({
          sessionId: 'sesion-guardada',
          engine: 'postgresql',
          serverVersion: '18.0',
          database: 'druse_test',
          readOnly: false,
        }),
      );

      expect(element.querySelector('app-connection-dialog')).toBeNull();
      expect(store.connections()[0]).toMatchObject({ state: 'connected', expanded: true });
    });

    it('conserva el error de conexión sin confundirlo con una contraseña pendiente', async () => {
      const store = await openSaved(
        throwError(
          () => new HttpErrorResponse({ status: 503, statusText: 'Servicio no disponible' }),
        ),
      );

      expect(element.querySelector('app-connection-dialog')).toBeNull();
      expect(store.connections()[0].state).toBe('error');
      expect(store.notice()).toBeTruthy();
    });
  });

  it('la ayuda inicial abre el formulario de conexión', async () => {
    expect(element.querySelector('.welcome h2')?.textContent).toContain('primera base de datos');
    element.querySelector<HTMLButtonElement>('.welcome__primary')!.click();
    await fixture.whenStable();
    expect(element.querySelector('app-connection-dialog')).not.toBeNull();
  });

  it('la ayuda inicial se retira cuando ya hay SQL en una pestaña', async () => {
    const store = TestBed.inject(WorkspaceStore);
    store.updateSql('SELECT 1;');
    await fixture.whenStable();
    expect(element.querySelector('.welcome')).toBeNull();
    store.createTab();
    await fixture.whenStable();
    expect(element.querySelector('.welcome')).toBeNull();
  });

  it('sin conexión, la barra de estado lo dice', () => {
    expect(element.querySelector('app-status-bar')?.textContent).toContain('Sin conexión');
  });

  it('orienta una consulta vacía solo mientras su conexión está abierta', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [AppShell],
      providers: [
        {
          provide: ApplicationGateway,
          useValue: {
            ...connectedGateway('mysql', 'druse_test'),
            closeSession: () => of(undefined),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AppShell);
    element = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
    const store = TestBed.inject(WorkspaceStore);
    await store.connect(connectionForm);
    await fixture.whenStable();
    expect(element.querySelector('#query-start-title')?.textContent).toBe('Conexión lista');
    store.updateSql('SELECT 1;');
    await fixture.whenStable();
    expect(element.querySelector('#query-start-title')).toBeNull();
    store.updateSql('');
    await fixture.whenStable();
    expect(element.querySelector('#query-start-title')).not.toBeNull();
    await store.disconnect(store.activeConnection()!.id);
    await fixture.whenStable();
    expect(element.querySelector('#query-start-title')).toBeNull();
  });

  it('sin conexión, no se puede ejecutar', () => {
    const run = element.querySelector<HTMLButtonElement>('app-editor-toolbar .run');

    expect(run?.disabled).toBe(true);
  });

  it('abre el diálogo de conexión desde la barra superior', async () => {
    expect(element.querySelector('app-connection-dialog')).toBeNull();

    element.querySelector<HTMLButtonElement>('app-top-bar .btn--primary')?.click();
    await fixture.whenStable();

    expect(element.querySelector('app-connection-dialog')).toBeTruthy();
  });

  it('abre una pestaña nueva y la deja activa', async () => {
    const tabsBefore = element.querySelectorAll('app-editor-tabs .tab').length;

    element.querySelector<HTMLButtonElement>('app-editor-tabs .tabs__add')?.click();
    await fixture.whenStable();

    const tabs = element.querySelectorAll('app-editor-tabs .tab');
    const active = element.querySelectorAll('app-editor-tabs .tab.is-active');

    expect(tabs.length).toBe(tabsBefore + 1);
    expect(active.length).toBe(1);
    expect(tabs[tabs.length - 1].classList).toContain('is-active');
  });

  /** Conecta un shell nuevo y expande la base, para que el árbol cargue su esquema. */
  async function toolbarTextAfterConnecting(
    engine: 'mysql' | 'postgresql',
    schemaName: string,
  ): Promise<string> {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [AppShell],
      providers: [{ provide: ApplicationGateway, useValue: connectedGateway(engine, schemaName) }],
    }).compileComponents();

    const shell = TestBed.createComponent(AppShell);
    await shell.whenStable();

    const store = TestBed.inject(WorkspaceStore);
    await store.connect({ ...connectionForm, engine });
    // Expandir la base es lo que hace que el árbol cargue su esquema, que es de
    // donde sale el contexto.
    await store.toggleNode(store.explorerNodes()[0].id);

    shell.detectChanges();
    await shell.whenStable();

    return (
      (shell.nativeElement as HTMLElement).querySelector('app-editor-toolbar')?.textContent ?? ''
    );
  }

  it('no inventa un esquema en el contexto del editor', async () => {
    // `public` es el esquema por omisión de PostgreSQL y de nadie más: en SQL
    // Server es `dbo` y en MySQL el esquema es la propia base. Escribirlo fijo
    // mentía en dos motores de tres.
    const toolbar = await toolbarTextAfterConnecting('mysql', 'druse_test');

    expect(toolbar).toContain('druse_test');
    expect(toolbar).not.toContain('public');
  });

  it('muestra el esquema cuando el motor sí tiene uno propio', async () => {
    const toolbar = await toolbarTextAfterConnecting('postgresql', 'public');

    expect(toolbar).toContain('druse_test.public');
  });

  it('al cerrar la pestaña activa deja otra activa', async () => {
    element.querySelector<HTMLButtonElement>('app-editor-tabs .tabs__add')?.click();
    await fixture.whenStable();

    element.querySelector<HTMLButtonElement>('app-editor-tabs .tab.is-active .tab__close')?.click();
    await fixture.whenStable();

    // Nunca debe quedar el editor sin pestaña seleccionada.
    expect(element.querySelectorAll('app-editor-tabs .tab.is-active').length).toBe(1);
  });

  it('no cierra una pestaña modificada sin confirmación', async () => {
    element.querySelector<HTMLButtonElement>('app-editor-tabs .tabs__add')?.click();
    await fixture.whenStable();
    const store = TestBed.inject(WorkspaceStore);
    store.updateSql('SELECT 1;');
    fixture.detectChanges();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const count = store.tabs().length;

    element.querySelector<HTMLButtonElement>('app-editor-tabs .tab.is-active .tab__close')?.click();
    await fixture.whenStable();

    expect(confirm).toHaveBeenCalled();
    expect(store.tabs().length).toBe(count);
  });

  it('abre la paleta global con Ctrl+K', async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(element.querySelector('app-command-palette')).toBeTruthy();
  });

  it('la paleta conserva la búsqueda y explica por qué no puede ejecutar sin sesión', async () => {
    const store = TestBed.inject(WorkspaceStore);
    store.updateSql('SELECT 1;');
    const execute = vi.spyOn(store, 'execute');
    element.querySelector<HTMLButtonElement>('[aria-label="Abrir búsqueda global"]')!.click();
    await fixture.whenStable();
    const search = element.querySelector<HTMLInputElement>('app-command-palette input')!;
    search.value = 'Ejecutar consulta activa';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await fixture.whenStable();
    expect(execute).not.toHaveBeenCalled();
    expect(
      element.querySelector('app-command-palette [aria-disabled="true"]')?.textContent,
    ).toContain('Abre una conexión');
    expect(search.value).toBe('Ejecutar consulta activa');
  });

  describe('atajos de pestañas', () => {
    /** Deja tres pestañas abiertas y la tercera activa. */
    async function tresPestanas(): Promise<WorkspaceStore> {
      const store = TestBed.inject(WorkspaceStore);

      store.createTab();
      store.createTab();
      fixture.detectChanges();
      await fixture.whenStable();

      return store;
    }

    function pulsar(key: string, modificadores: Partial<KeyboardEventInit> = {}): void {
      document.dispatchEvent(new KeyboardEvent('keydown', { key, ...modificadores }));
      fixture.detectChanges();
    }

    it('Alt y un número va a esa pestaña', async () => {
      const store = await tresPestanas();

      pulsar('1', { altKey: true });

      expect(store.tabs()[0].active).toBe(true);
    });

    it('Alt+9 va a la última aunque no sean nueve', async () => {
      const store = await tresPestanas();
      pulsar('1', { altKey: true });

      pulsar('9', { altKey: true });

      expect(store.tabs().at(-1)?.active).toBe(true);
    });

    /** Con tres pestañas, «siguiente» desde la última es la primera. */
    it('las flechas dan la vuelta por los extremos', async () => {
      const store = await tresPestanas();

      pulsar('ArrowRight', { altKey: true });

      expect(store.tabs()[0].active).toBe(true);

      pulsar('ArrowLeft', { altKey: true });

      expect(store.tabs().at(-1)?.active).toBe(true);
    });

    it('Ctrl+F4 cierra la pestaña de delante', async () => {
      const store = await tresPestanas();
      const antes = store.tabs().length;

      pulsar('F4', { ctrlKey: true });
      await fixture.whenStable();

      expect(store.tabs().length).toBe(antes - 1);
      expect(store.tabs().filter((tab) => tab.active)).toHaveLength(1);
    });

    /**
     * Con un diálogo delante el teclado es suyo: cambiar de pestaña por detrás
     * dejaría al usuario mirando un formulario que ya no corresponde.
     */
    it('con la paleta abierta, los atajos de pestaña no actúan', async () => {
      const store = await tresPestanas();
      const activa = store.tabs().findIndex((tab) => tab.active);

      pulsar('k', { ctrlKey: true });
      await fixture.whenStable();
      pulsar('1', { altKey: true });

      expect(store.tabs().findIndex((tab) => tab.active)).toBe(activa);
    });
  });

  it('F1 abre la hoja de atajos', async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1' }));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(element.querySelector('app-shortcuts-sheet')).toBeTruthy();
  });

  it('Actividad se abre desde la barra, bloquea atajos de fondo y cierra con Escape', async () => {
    element.querySelector<HTMLButtonElement>('.op--activity')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const dialog = element.querySelector<HTMLElement>('app-activity-dialog .dialog');
    expect(dialog).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1' }));
    fixture.detectChanges();
    expect(element.querySelector('app-shortcuts-sheet')).toBeNull();
    dialog!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(element.querySelector('app-activity-dialog')).toBeNull();
  });

  it('un asistente abre Actividad con su trabajo, y al cerrarla se olvida', async () => {
    const peticiones = TestBed.inject(ActivityRequestService);

    peticiones.open('job-7');
    fixture.detectChanges();
    await fixture.whenStable();

    expect(element.querySelector('app-activity-dialog')).not.toBeNull();

    element
      .querySelector<HTMLElement>('app-activity-dialog .dialog')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    expect(element.querySelector('app-activity-dialog')).toBeNull();
    expect(peticiones.job()).toBeNull();
  });

  it('duplicar la pestaña deja el mismo SQL en otra nueva', async () => {
    const store = TestBed.inject(WorkspaceStore);
    store.updateSql('SELECT 42;');
    fixture.detectChanges();
    const antes = store.tabs().length;

    element.querySelector('app-command-palette');
    (fixture.componentInstance as unknown as { duplicateTab(): void }).duplicateTab();
    await fixture.whenStable();

    expect(store.tabs().length).toBe(antes + 1);
    expect(store.activeTab()?.sql).toBe('SELECT 42;');
  });

  /**
   * El enganche completo de la función: sin esto, el asistente existe en el
   * paquete pero no hay forma de llegar a él desde la aplicación.
   */
  it('abre el asistente de respaldos desde el menú del árbol', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [AppShell],
      providers: [{ provide: ApplicationGateway, useValue: backupGateway() }],
    }).compileComponents();

    const shell = TestBed.createComponent(AppShell);
    const dom = shell.nativeElement as HTMLElement;
    await shell.whenStable();
    await TestBed.inject(WorkspaceStore).connect({ ...connectionForm, engine: 'postgresql' });
    shell.detectChanges();

    const fila = [...dom.querySelectorAll('.node--object')].find((nodo) =>
      nodo.textContent?.includes('druse_test'),
    ) as HTMLElement;
    fila.querySelector<HTMLButtonElement>('.node__menu-trigger')?.click();
    shell.detectChanges();

    const respaldar = [...fila.querySelectorAll('.node-menu button')].find((boton) =>
      boton.textContent?.includes('Respaldar'),
    ) as HTMLButtonElement;

    expect(respaldar).toBeTruthy();

    respaldar.click();
    shell.detectChanges();
    await shell.whenStable();
    shell.detectChanges();

    expect(dom.querySelector('app-backup-dialog')).toBeTruthy();
  });

  it('añadir una tabla del explorador abre su base en el chat sin ejecutar consultas', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [AppShell],
      providers: [
        {
          provide: ApplicationGateway,
          useValue: {
            ...backupGateway(),
            getAiProviders: silentGateway().getAiProviders,
            getColumns: () =>
              of([
                {
                  name: 'id',
                  dataType: 'integer',
                  ordinal: 0,
                  isPrimaryKey: true,
                  isNullable: false,
                },
              ]),
            getTableStructure: () =>
              of({ indexes: [], foreignKeys: [], uniqueConstraints: [], checkConstraints: [] }),
          },
        },
      ],
    }).compileComponents();
    const shell = TestBed.createComponent(AppShell);
    await shell.whenStable();
    const store = TestBed.inject(WorkspaceStore);
    await store.connect({ ...connectionForm, engine: 'postgresql' });
    store.useDatabase('otra_base');
    shell.detectChanges();
    const sidebar = shell.debugElement.query(By.directive(ConnectionsSidebar))
      .componentInstance as ConnectionsSidebar;
    const execute = vi.spyOn(store, 'execute');
    sidebar.addToChat.emit({
      id: 'objeto',
      label: 'orders',
      kind: 'table',
      depth: 4,
      expandable: true,
      expanded: false,
      loading: false,
      connectionId: store.activeConnection()!.id,
      source: {
        id: 'table:public.orders',
        name: 'orders',
        schema: 'public',
        database: 'druse_test',
        kind: 'table',
        hasChildren: true,
      },
    });
    await vi.waitFor(() => {
      shell.detectChanges();
      expect(shell.nativeElement.querySelector('app-ai-panel')).toBeTruthy();
      expect(TestBed.inject(AiCatalog).selected()).toHaveLength(1);
    });
    expect(store.activeDatabase()).toBe('druse_test');
    expect(TestBed.inject(AiCatalog).selected()[0].table.schema).toBe('public');
    expect(execute).not.toHaveBeenCalled();
  });

  it('en móvil conserva un control para abrir el explorador', () => {
    expect(element.querySelector('.mobile-explorer-toggle')).toBeTruthy();
  });

  it('ajusta el asistente con teclado, conserva el panel al cerrar y restablece su ancho', async () => {
    vi.spyOn(TestBed.inject(ApplicationGateway), 'getAiProviders').mockReturnValue(
      of({
        providers: [
          {
            id: 'local-test',
            name: 'Prueba',
            kind: 'openaicompatible',
            baseUrl: 'http://localhost:11434',
            model: 'prueba',
            command: '',
            disclosure: 'nothing',
            ownSession: false,
            isDefault: true,
            hasStoredKey: false,
          },
        ],
        canStoreKeys: true,
        storeDescription: '',
      }),
    );
    const toggle = element.querySelector<HTMLButtonElement>('app-top-bar .assistant')!;
    toggle.click();
    await fixture.whenStable();
    const panel = element.querySelector<HTMLElement>('app-ai-panel')!;
    const initial = parseFloat(panel.style.width);
    const draft = panel.querySelector<HTMLTextAreaElement>('textarea')!;
    draft.value = 'Explica esta consulta';
    draft.dispatchEvent(new Event('input'));
    element
      .querySelector<HTMLElement>('.ai-resize')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    await fixture.whenStable();
    expect(parseFloat(panel.style.width)).toBe(initial + 16);
    panel.querySelector<HTMLButtonElement>('[aria-label="Cerrar el asistente"]')!.click();
    await fixture.whenStable();
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(toggle);
    toggle.click();
    await fixture.whenStable();
    expect(element.querySelector('app-ai-panel')).toBe(panel);
    expect(panel.hidden).toBe(false);
    expect(panel.querySelector('textarea')?.value).toBe('Explica esta consulta');
    expect(parseFloat(panel.style.width)).toBe(initial + 16);
    element
      .querySelector<HTMLElement>('.ai-resize')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await fixture.whenStable();
    expect(parseFloat(panel.style.width)).toBe(initial);
    element
      .querySelector<HTMLElement>('.ai-resize')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(toggle);
  });

  it('Escape con el foco en el botón Asistente cierra el panel abierto y deja el foco en el botón', async () => {
    const toggle = element.querySelector<HTMLButtonElement>('app-top-bar .assistant')!;
    const panel = () => element.querySelector<HTMLElement>('app-ai-panel')!;
    toggle.click();
    await fixture.whenStable();
    expect(panel().hidden).toBe(false);
    toggle.focus();
    toggle.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await fixture.whenStable();
    expect(panel().hidden).toBe(true);
    expect(document.activeElement).toBe(toggle);
  });

  it('con el asistente cerrado, Escape en su botón no lo abre ni lo cierra', async () => {
    const toggle = element.querySelector<HTMLButtonElement>('app-top-bar .assistant')!;
    toggle.focus();
    toggle.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await fixture.whenStable();
    const panel = element.querySelector<HTMLElement>('app-ai-panel');
    expect(!panel || panel.hidden).toBe(true);
  });

  it('pliega el explorador sin perder el filtro ni el ancho elegido y el atajo lo recupera', async () => {
    const toggle = element.querySelector<HTMLButtonElement>('.explorer-toggle')!;
    const sidebar = element.querySelector<HTMLElement>('.sidebar')!;
    const input = sidebar.querySelector<HTMLInputElement>('.filter__input')!;
    const resize = element.querySelector<HTMLElement>('.sidebar + app-resize-handle')!;
    input.value = 'ventas';
    input.dispatchEvent(new Event('input'));
    resize.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    await fixture.whenStable();
    const width = sidebar.style.width;
    toggle.click();
    await fixture.whenStable();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(sidebar.classList.contains('is-collapsed')).toBe(true);
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'E', ctrlKey: true, shiftKey: true }),
    );
    await fixture.whenStable();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(sidebar.classList.contains('is-collapsed')).toBe(false);
    expect(sidebar.style.width).toBe(width);
    expect(sidebar.querySelector('.filter__input')).toBe(input);
    expect(input.value).toBe('ventas');
    expect(document.activeElement).toBe(input);
    expect(input.selectionEnd).toBe(6);
  });

  it('el atajo del explorador respeta el diálogo abierto', async () => {
    element.querySelector<HTMLButtonElement>('.explorer-toggle')!.click();
    element.querySelector<HTMLButtonElement>('.op--activity')!.click();
    await fixture.whenStable();
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'E', ctrlKey: true, shiftKey: true }),
    );
    await fixture.whenStable();
    expect(element.querySelector('.sidebar')!.classList.contains('is-collapsed')).toBe(true);
    expect(document.activeElement?.closest('app-connections-sidebar')).toBeNull();
  });
});
