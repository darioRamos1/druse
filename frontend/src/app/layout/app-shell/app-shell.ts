import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  HostListener,
  inject,
  Injector,
  signal,
  untracked,
  viewChild,
} from '@angular/core';

import { ExportFormat, SavedSnippet } from '../../core/application-gateway/application-gateway';
import { ActivityRequestService } from '../../core/jobs/activity-request.service';
import { RunningJobsService } from '../../core/jobs/running-jobs.service';
import { shortcutFor } from '../../core/shortcuts/shortcuts';
import { SnippetStore } from '../../core/snippets/snippet.store';
import { SplashScreen } from '../../core/startup/splash-screen';
import { rememberFocus } from '../../shared/a11y/remember-focus';
import { ThemeName, ThemeService } from '../../core/theme/theme.service';
import { UpdateService } from '../../core/update/update.service';
import {
  SettingsDialog,
  type SettingsSection,
} from '../../features/settings/settings-dialog/settings-dialog';
import { WhatsNewService } from '../../core/whats-new/whats-new.service';
import { ActivityDialog } from '../../features/activity/activity-dialog/activity-dialog';
import { FormatSettings } from '../../core/workspace/format-settings';
import { ComposedQueries } from '../../core/workspace/composed-queries';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { WorkspaceStore } from '../../core/workspace/workspace-store';
import { SqlFileService } from '../../core/sql-files/sql-file.service';
import { ConnectionDialog } from '../../features/connections/connection-dialog/connection-dialog';
import { ConnectionsSidebar } from '../../features/connections/connections-sidebar/connections-sidebar';
import { EditorTabs } from '../../features/query-editor/editor-tabs/editor-tabs';
import {
  ConnectionChoice,
  EditorToolbar,
} from '../../features/query-editor/editor-toolbar/editor-toolbar';
import {
  CursorPosition,
  EditorSelection,
  ExecutionErrorContext,
} from '../../features/query-editor/sql-editor/sql-editor';
import SqlEditor from '../../features/query-editor/sql-editor/sql-editor';
import { BackupDialog } from '../../features/backup/backup-dialog/backup-dialog';
import { RestoreDialog } from '../../features/backup/restore-dialog/restore-dialog';
import { ImportDialog } from '../../features/import/import-dialog/import-dialog';
import { TransferDialog } from '../../features/transfer/transfer-dialog/transfer-dialog';
import { TransferSetDialog } from '../../features/transfer/transfer-set-dialog/transfer-set-dialog';
import { TableDesigner } from '../../features/tables/table-designer/table-designer';
import { DiagramPanel } from '../../features/diagram/diagram-panel/diagram-panel';
import { ReportBuilder } from '../../features/reports/report-builder/report-builder';
import { ProcedureRunner } from '../../features/query-builder/procedure-runner/procedure-runner';
import { QueryBuilder } from '../../features/query-builder/query-builder/query-builder';
import { buildSelect } from '../../features/query-editor/sql-language/sql-writer';
import { statementScope } from '../../features/query-editor/sql-language/sql-statements';
import { ResultsPanel } from '../../features/query-results/results-panel/results-panel';
import {
  CellEdit,
  DatabaseEngine,
  DatabaseObject,
  ExplorerNode,
  ForeignKeyDesign,
  KnownColumn,
  QueryHistoryEntry,
  QueryHistoryFilter,
  SavedConnection,
  SessionStatus,
} from '../../shared/models/workspace';
import { ResizeHandle } from '../../shared/ui/resize-handle/resize-handle';
import { StatusBar } from '../status-bar/status-bar';
import { assistantPanelLayout, resultPanelLayout } from '../panel-layout';
import { TopBar } from '../top-bar/top-bar';
import CommandPalette from '../command-palette/command-palette';
import { ShortcutsSheet } from '../shortcuts-sheet/shortcuts-sheet';
import { AiPanel } from '../../features/ai/ai-panel/ai-panel';
import { sqlitePlan } from '../../core/ai/ai-plans';
import { AiPlanAttachment } from '../../shared/models/ai';
import { AiErrorAttachment, AiSelectionAttachment } from '../../shared/models/ai';
import { AiRowsRequest } from '../../core/ai/ai-rows';
import { AiProviderDialog } from '../../features/ai/ai-provider-dialog/ai-provider-dialog';
import { AiStore } from '../../core/ai/ai-store';
import { resolveAiDatabase } from '../../core/ai/ai-context';
import { fileNameOf } from '../../shared/util/file-name';

/** Límites de arrastre de los paneles, en píxeles. */
const SIDEBAR_MIN = 200;
const SIDEBAR_MAX = 520;

/** Estado que se muestra mientras no hay ninguna conexión abierta. */
const DISCONNECTED: SessionStatus = {
  connected: false,
  engine: 'postgresql',
  engineVersion: '',
  database: '—',
  user: '—',
  lastDurationMs: null,
};

interface PendingConnectionSelection {
  readonly tabId: string;
  readonly connectionId: string;
  readonly previousConnectionId?: string;
  readonly previousDatabase?: string;
}

/**
 * Ventana principal: compone la barra superior, el panel lateral, el editor,
 * los resultados y la barra de estado.
 *
 * El estado vive en {@link WorkspaceStore}; aquí solo queda lo que es puramente
 * de presentación, como el tamaño de los paneles o si el diálogo está abierto.
 */
@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TopBar,
    StatusBar,
    ConnectionsSidebar,
    ConnectionDialog,
    EditorTabs,
    EditorToolbar,
    SqlEditor,
    ResultsPanel,
    ImportDialog,
    TransferDialog,
    TransferSetDialog,
    BackupDialog,
    RestoreDialog,
    TableDesigner,
    DiagramPanel,
    ReportBuilder,
    QueryBuilder,
    ProcedureRunner,
    CommandPalette,
    ShortcutsSheet,
    SettingsDialog,
    ActivityDialog,
    ResizeHandle,
    AiPanel,
    AiProviderDialog,
    TranslatePipe,
  ],
  templateUrl: './app-shell.html',
  styleUrl: './app-shell.scss',
})
export class AppShell {
  private readonly _store = inject(WorkspaceStore);
  private readonly _sqlFiles = inject(SqlFileService);
  private readonly _snippets = inject(SnippetStore);
  private readonly _themes = inject(ThemeService);
  private readonly _splash = inject(SplashScreen);
  protected readonly updates = inject(UpdateService);
  private readonly _whatsNew = inject(WhatsNewService);

  /**
   * No se usa desde aquí: se inyecta para que exista.
   *
   * Es quien le dice al envoltorio que hay un respaldo en marcha —y quien lo
   * cancela si el usuario decide cerrar igual—, y nada más lo pide. Sin esta
   * línea, el servicio no se construiría y cerrar Druse durante un respaldo
   * volvería a no preguntar nada.
   */
  private readonly _runningJobs = inject(RunningJobsService);

  // --- Apariencia ------------------------------------------------------------
  protected readonly theme = this._themes.theme;

  /** El acento elegido, que el editor necesita para su cursor y su selección. */
  protected readonly accent = computed(() => this._themes.appearance().accent);

  protected readonly editorFontSize = computed(() => this._themes.appearance().editorFontSize);

  protected readonly settingsOpen = signal(false);
  protected readonly settingsSection = signal<SettingsSection>('appearance');
  protected readonly activityOpen = signal(false);
  private readonly _activityRequests = inject(ActivityRequestService);

  // --- Asistente -------------------------------------------------------------
  private readonly _ai = inject(AiStore);

  protected readonly aiOpen = signal(false);
  protected readonly aiProvidersOpen = signal(false);
  protected readonly aiTableRequest = signal<DatabaseObject | null>(null);
  protected readonly aiErrorRequest = signal<AiErrorAttachment | null>(null);
  protected readonly aiSelectionRequest = signal<AiSelectionAttachment | null>(null);
  protected readonly aiRowsRequest = signal<AiRowsRequest | null>(null);
  protected readonly aiPlanRequest = signal<AiPlanAttachment | null>(null);
  protected readonly analyzablePlan = computed(() => {
    if (!this.canAnalyzeRows()) return null;
    const result = this._store.result()!;
    const source = this._store.resultSource()!;
    const engine = this._store.engines().find((item) => item.id === source.aiSource?.engine);
    return sqlitePlan(
      engine?.capabilities,
      source.aiSource!,
      source.sql,
      result.executionId,
      source.occurredAtUtc!,
      result.resultSets,
    );
  });
  protected analyzeQueryPlan(executionId: string): void {
    const attachment = this.analyzablePlan();
    if (!attachment || attachment.plan.executionId !== executionId) return;
    this.aiPlanRequest.set({ source: { ...attachment.source }, plan: { ...attachment.plan } });
    this.aiOpen.set(true);
    void this._ai.refresh();
  }
  protected readonly canAnalyzeRows = computed(() => {
    const result = this._store.result();
    const source = this._store.resultSource();
    const current = this.aiContext().source;
    return (
      result?.state === 'succeeded' &&
      !!source?.occurredAtUtc &&
      !!source.aiSource &&
      source.aiSource.connectionId === current.connectionId &&
      source.aiSource.database === current.database &&
      !this._store.running() &&
      result.resultSets.some((set) => set.rows.length > 0)
    );
  });

  protected analyzeQueryRows(event: { executionId: string; resultSetIndex: number }): void {
    if (!this.canAnalyzeRows()) return;
    const result = this._store.result();
    const source = this._store.resultSource();
    const set = result?.resultSets[event.resultSetIndex];
    if (
      result?.executionId !== event.executionId ||
      !source?.aiSource ||
      !source.occurredAtUtc ||
      !set?.rows.length
    )
      return;
    this.aiRowsRequest.set({
      source: { ...source.aiSource },
      executionId: result.executionId,
      occurredAtUtc: source.occurredAtUtc,
      resultSetIndex: event.resultSetIndex,
      resultSet: set,
    });
    this.aiOpen.set(true);
    void this._ai.refresh();
  }
  protected readonly explainableError = computed<AiErrorAttachment | null>(() => {
    const result = this._store.result();
    const source = this._store.resultSource();
    const current = this.aiContext().source;
    if (
      result?.state !== 'failed' ||
      !result.error?.message ||
      !source?.aiSource ||
      !source.occurredAtUtc ||
      source.aiSource.connectionId !== current.connectionId ||
      source.aiSource.database !== current.database ||
      this._store.running()
    )
      return null;
    return {
      source: { ...source.aiSource },
      error: {
        executionId: result.executionId,
        occurredAtUtc: source.occurredAtUtc,
        sql: source.sql,
        message: result.error.message,
        code: result.error.code,
        line: result.error.line,
        position: result.error.position,
      },
    };
  });

  /** «Ver en el editor», desde el error de Resultados. */
  protected revealExecutionError(): void {
    if (this.maximizedPanel() === 'results') this.togglePanel('results');
    this._editor()?.revealExecutionError();
  }

  protected explainQueryError(executionId: string): void {
    const attachment = this.explainableError();
    if (!attachment || attachment.error.executionId !== executionId) return;
    // Cada clic es una elección nueva, incluso al volver a adjuntar el mismo fallo.
    this.aiErrorRequest.set({ source: { ...attachment.source }, error: { ...attachment.error } });
    this.aiOpen.set(true);
    void this._ai.refresh();
  }

  /**
   * «Explicar selección»: el asistente recibe solo el texto marcado.
   *
   * Se toma la selección y no `activeFragment()`, que sin selección devolvería
   * la instrucción del cursor: quien no marcó nada no ha elegido qué contar.
   */
  protected explainSelection(): void {
    const selection = this._selection;
    if (!selection.hasSelection || !selection.text.trim()) return;
    const source = this.aiContext().source;
    // Cada clic es una elección nueva, incluso para el mismo fragmento.
    this.aiSelectionRequest.set({ source: { ...source }, sql: selection.text });
    this.aiOpen.set(true);
    void this._ai.refresh();
  }

  /**
   * Del asistente al compositor visual: unir tablas sin IA. Si ya se habían
   * elegido tablas en la conversación, el compositor arranca con ellas.
   */
  protected composeFromAssistant(tables: readonly DatabaseObject[]): void {
    const connectionId = this.aiContext().source.connectionId;
    const [first, ...related] = tables.filter((table) => table.kind === 'table');
    if (!connectionId || !first) {
      this._store.notify(this._i18n.t('ai.join.pickInExplorer'));
      return;
    }
    this.openBuilder(
      {
        id: `ai-compose:${connectionId}:${first.id}`,
        label: first.name,
        kind: 'table',
        depth: 0,
        expandable: false,
        expanded: false,
        loading: false,
        source: first,
        connectionId,
      },
      null,
      related,
    );
  }

  /**
   * Lo que el asistente puede saber de la base sin que nadie se lo escriba.
   *
   * Lo compone el shell porque es quien conoce el espacio de trabajo; el panel
   * recibe el origen y el SQL; el catálogo del chat carga únicamente la
   * selección explícita de tablas de esa base:
   * **nombres y consulta, nunca filas de resultados**.
   */
  protected readonly aiContext = computed(() => {
    const session = this._store.session();
    const connection = this._store.activeConnection();
    const engine = this._store.engines().find((item) => item.id === connection?.engine);
    const database = resolveAiDatabase(
      this._store.activeDatabase() ?? '',
      this._store.databasesFor(connection?.id ?? ''),
      engine?.capabilities.usesFilePath ?? false,
    );
    const table = this._store.activeTab()?.sourceTable;

    return {
      database,
      sessionId: connection?.sessionId,
      connectionSaved: connection?.saved ?? false,
      knownConnectionIds: this._store
        .connections()
        .filter((item) => item.saved)
        .map((item) => item.id),
      revision: this._store.catalogRevision(),
      source: {
        connectionId: connection?.id ?? '',
        connectionName: connection?.name ?? '',
        database,
        serverVersion: session?.serverVersion,
        schema: table?.database === database ? table.schema : undefined,
        engine: session?.engine ?? connection?.engine,
      },
      tables: [],
      schema: '',
      sql: this._store.activeTab()?.sql ?? '',
    };
  });

  protected toggleAssistant(): void {
    const abriendo = !this.aiOpen();

    this.aiOpen.set(abriendo);
    if (!abriendo) this.aiTableRequest.set(null);

    // La lista se pide al abrir y no al arrancar: quien no use el asistente no
    // tiene por que pagar una peticion mas en cada arranque.
    if (abriendo) {
      void this._ai.refresh();
    }
  }

  /** Quién tenía el foco cuando se abrió el asistente, para devolvérselo al cerrar. */
  private _assistantFocus: { restore(): void } | null = null;

  protected closeAssistant(): void {
    this.aiOpen.set(false);
    this.aiTableRequest.set(null);

    // Al cerrar, el foco vuelve a quien abrió el asistente; si ya no existe
    // (una opción de menú que desapareció), al botón de la barra superior.
    const volver =
      this._assistantFocus ??
      rememberFocus(() =>
        this.host.nativeElement.querySelector<HTMLButtonElement>('app-top-bar .assistant'),
      );

    this._assistantFocus = null;
    volver.restore();
  }

  protected async addTableToChat(node: ExplorerNode): Promise<void> {
    const outcome = await this._store.useConnection(node.connectionId);
    if (outcome === 'needsPassword') {
      this.requestConnectionPassword(node.connectionId);
      return;
    }
    if (outcome !== 'ok') return;
    if (node.source.database) this._store.useDatabase(node.source.database);
    if (node.source.database && this._store.activeDatabase() !== node.source.database) return;
    this.aiTableRequest.set({ ...node.source });
    this.aiOpen.set(true);
    void this._ai.refresh();
  }

  /** Inserta donde esté el cursor, o sustituye únicamente la selección activa. */
  protected insertFromAi(sql: string): void {
    this.revealPanel('editor', () => this._editor()?.insertText(sql));
  }

  /** Sustituye solo la selección o sentencia activa; el resto de la pestaña sobrevive. */
  protected replaceFromAi(sql: string): void {
    this.revealPanel('editor', () => this._editor()?.replaceActiveStatement(sql));
  }

  /**
   * Proporción del editor, para que la miniatura de preferencias enseñe el
   * mismo recorte. Se mide al abrir el panel y no antes: depende de cómo tenga
   * el usuario repartidos los paneles en ese momento.
   */
  protected readonly editorRatio = signal('16 / 9');

  protected openSettings(section: SettingsSection = 'appearance'): void {
    this.settingsSection.set(section);
    this.prepareOverlay();
    const box = this._editorElement()?.nativeElement.getBoundingClientRect();

    if (box?.height) {
      // Acotada: con el panel de resultados abierto del todo, el editor puede
      // quedar en una franja de diez a uno, y una miniatura con esa forma no se
      // ve. Se pierde algo de fidelidad justo cuando el encuadre importa menos,
      // porque apenas hay editor donde enseñar la imagen.
      const ratio = Math.min(2.6, Math.max(1.2, box.width / box.height));

      this.editorRatio.set(`${ratio.toFixed(2)} / 1`);
    }

    this.settingsOpen.set(true);
  }

  protected selectTheme(theme: ThemeName): void {
    void this._themes.set(theme);
  }

  // --- Tamaños de panel ------------------------------------------------------
  protected readonly sidebarWidth = signal(274);
  protected readonly explorerOpen = signal(true);
  protected readonly mobileExplorerOpen = signal(false);
  protected readonly requestedResultsHeight = signal<number | null>(null);
  /** Temporal: no modifica el tamaño elegido ni desmonta los paneles. */
  protected readonly maximizedPanel = signal<'editor' | 'results' | null>(null);
  protected readonly requestedAssistantWidth = signal<number | null>(null);
  private readonly sidePanelSpace = signal({ width: 1280, sidebar: 275 });
  protected readonly assistantLayout = computed(() => {
    const space = this.sidePanelSpace();
    return assistantPanelLayout(space.width, space.sidebar, this.requestedAssistantWidth());
  });
  private readonly availablePanelHeight = signal(580);
  private readonly resultsLayout = computed(() =>
    resultPanelLayout(this.availablePanelHeight(), this.requestedResultsHeight()),
  );
  protected readonly resultsHeight = computed(() => this.resultsLayout().height);

  protected readonly sidebarMin = SIDEBAR_MIN;
  protected readonly sidebarMax = SIDEBAR_MAX;
  protected readonly resultsMin = computed(() => this.resultsLayout().min);
  protected readonly resultsMax = computed(() => this.resultsLayout().max);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly explorer = viewChild(ConnectionsSidebar);

  protected togglePanel(panel: 'editor' | 'results'): void {
    this.maximizedPanel.update((current) => (current === panel ? null : panel));
  }

  protected focusExplorer(): void {
    this.explorerOpen.set(true);
    if (window.matchMedia?.('(max-width: 720px)').matches) {
      this.mobileExplorerOpen.set(true);
    }
    afterNextRender(() => this.explorer()?.focusFilter(), { injector: this.injector });
  }

  protected focusEditor(): void {
    this.revealPanel('editor', () => this._editor()?.focus());
  }

  /** Mostrar antes de enfocar: un panel oculto conserva su trabajo, pero no admite foco. */
  private revealPanel(panel: 'editor' | 'results', action: () => void = () => {}): void {
    const maximized = this.maximizedPanel();
    if (maximized && maximized !== panel) {
      this.maximizedPanel.set(null);
      afterNextRender(action, { injector: this.injector });
    } else {
      action();
    }
  }

  private observeSidePanelSpace(): void {
    const body = this.host.nativeElement.querySelector<HTMLElement>('.body');
    const sidebar = this.host.nativeElement.querySelector<HTMLElement>('.sidebar');
    if (!body || !sidebar || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const occupied = getComputedStyle(sidebar).position === 'fixed' ? 0 : sidebar.offsetWidth;
      this.sidePanelSpace.set({ width: body.clientWidth, sidebar: occupied ? occupied + 1 : 0 });
    };
    const resize = new ResizeObserver(measure);
    resize.observe(body);
    resize.observe(sidebar);
    measure();
    this.destroyRef.onDestroy(() => resize.disconnect());
  }

  /** Solo mide las barras fijas: cambiar el resultado no provoca un ciclo de medidas. */
  private observePanelSpace(): void {
    const main = this.host.nativeElement.querySelector<HTMLElement>('.main');
    if (!main || typeof ResizeObserver === 'undefined') return;
    const fixed = () =>
      Array.from(main.children).filter(
        (child) => !child.classList.contains('editor') && !child.classList.contains('results'),
      );
    const measure = () => {
      if (!main.clientHeight) return;
      const occupied = fixed().reduce((total, child) => {
        const styles = getComputedStyle(child);
        if (styles.display === 'none') return total;
        return (
          total +
          (child as HTMLElement).offsetHeight +
          (parseFloat(styles.marginTop) || 0) +
          (parseFloat(styles.marginBottom) || 0)
        );
      }, 0);
      this.availablePanelHeight.set(Math.max(0, main.clientHeight - occupied));
    };
    const resize = new ResizeObserver(measure);
    const observe = () => {
      resize.disconnect();
      resize.observe(main);
      fixed().forEach((child) => resize.observe(child));
      measure();
    };
    const children = new MutationObserver(observe);
    children.observe(main, { childList: true });
    observe();
    this.destroyRef.onDestroy(() => {
      resize.disconnect();
      children.disconnect();
    });
  }

  // --- Diálogo ---------------------------------------------------------------
  protected readonly dialogOpen = signal(false);

  /** Perfil que se está editando; `null` cuando el diálogo crea uno nuevo. */
  protected readonly editingConnection = signal<SavedConnection | null>(null);
  protected readonly connectionDialogPurpose = signal<'edit' | 'connect'>('connect');
  protected readonly pendingConnectionSelection = signal<PendingConnectionSelection | null>(null);
  protected readonly paletteOpen = signal(false);

  /**
   * Al cerrar o al perder el foco se guarda ya lo que estuviera esperando.
   *
   * El guardado normal espera a que se deje de escribir, y esa espera deja una
   * rendija: cerrar la ventana justo después de teclear se llevaría lo último.
   * `blur` cubre además el caso de irse a otra aplicación y no volver.
   */
  @HostListener('window:beforeunload')
  @HostListener('window:blur')
  protected onLeaving(): void {
    this._store.flushTabs();
  }

  @HostListener('document:keydown', ['$event'])
  protected onGlobalKeydown(event: KeyboardEvent): void {
    // Con un diálogo delante el teclado es suyo: cambiar de pestaña o exportar
    // por detrás dejaría al usuario mirando un formulario que ya no corresponde
    // a lo que hay debajo.
    if (this.overlayOpen()) {
      if (event.key === 'Escape' && this.paletteOpen()) {
        this.paletteOpen.set(false);
      }

      return;
    }

    const shortcut = shortcutFor(event);

    if (shortcut === null) {
      return;
    }

    switch (shortcut.kind) {
      case 'focus-explorer':
        event.preventDefault();
        this.focusExplorer();
        return;

      case 'palette':
        event.preventDefault();
        this.prepareOverlay();
        this.paletteOpen.set(true);
        return;

      case 'shortcuts':
        event.preventDefault();
        this.prepareOverlay();
        this.shortcutsOpen.set(true);
        return;

      case 'tab':
        this.goToTab(shortcut.index, event);
        return;

      case 'tab-last':
        this.goToTab(this.tabs().length - 1, event);
        return;

      case 'tab-next':
        this.stepTab(1, event);
        return;

      case 'tab-previous':
        this.stepTab(-1, event);
        return;

      case 'tab-close': {
        const active = this._store.activeTab();

        if (active) {
          event.preventDefault();
          this.closeTab(active.id);
        }

        return;
      }

      case 'focus-results':
        event.preventDefault();
        this.revealPanel('results', () => this._resultsPanel()?.focusGrid());
        return;

      case 'focus-editor':
        // El botón «Asistente» de la barra también cuenta como «dentro»: con el
        // panel abierto, Escape sobre él lo cierra en vez de saltar al editor.
        if (
          this.aiOpen() &&
          (event.target as HTMLElement | null)?.closest?.('.ai, .ai-resize, app-top-bar .assistant')
        ) {
          event.preventDefault();
          this.closeAssistant();
          return;
        }
        // Escape ya significa «cancelar» dentro del editor, así que solo se
        // atiende desde fuera: si el foco ya está ahí, no hay nada que traer.
        if (!this.editorHasFocus()) {
          event.preventDefault();
          this.revealPanel('editor', () => this._editor()?.focus());
        }

        return;

      case 'run-again':
        // F5 recargaría la página, y recargar es perder las pestañas abiertas.
        event.preventDefault();
        this.execute();
        return;

      case 'export':
        event.preventDefault();
        this.revealPanel('results', () => this._resultsPanel()?.openExportMenu());
        return;
    }
  }

  /** Si hay algo por encima del espacio de trabajo que se lleve el teclado. */
  private overlayOpen(): boolean {
    return (
      this.paletteOpen() ||
      this.shortcutsOpen() ||
      this.settingsOpen() ||
      this.activityOpen() ||
      this.aiProvidersOpen() ||
      this.dialogOpen() ||
      this.importTarget() !== null ||
      this.transferTarget() !== null ||
      this.transferSetTarget() !== null ||
      this.builderTarget() !== null ||
      this.reportsOpen() ||
      this.designTarget() !== null ||
      this.procedureTarget() !== null ||
      this.diagramTarget() !== null ||
      this.backupOpen() ||
      this.restoreOpen()
    );
  }

  /** Si el editor tiene el foco ahora mismo. */
  private editorHasFocus(): boolean {
    const element = this._editorElement()?.nativeElement as HTMLElement | undefined;

    return element?.contains(document.activeElement) ?? false;
  }

  /** Va a la pestaña que ocupa esa posición, si existe. */
  private goToTab(index: number, event: KeyboardEvent): void {
    const tab = this.tabs()[index];

    if (tab) {
      event.preventDefault();
      this.selectTab(tab.id);
    }
  }

  /** La siguiente o la anterior, dando la vuelta por los extremos. */
  private stepTab(paso: number, event: KeyboardEvent): void {
    const tabs = this.tabs();
    const actual = tabs.findIndex((tab) => tab.active);

    if (tabs.length < 2 || actual === -1) {
      return;
    }

    event.preventDefault();

    // Da la vuelta a propósito: con tres pestañas, «siguiente» desde la última
    // solo puede querer decir la primera.
    this.selectTab(tabs[(actual + paso + tabs.length) % tabs.length].id);
  }

  /** Tabla a la que se está importando, si el diálogo está abierto. */
  protected readonly importTarget = signal<ExplorerNode | null>(null);

  protected openImport(node: ExplorerNode): void {
    this.prepareOverlay();
    this.importTarget.set(node);
  }

  protected closeImport(): void {
    this.importTarget.set(null);
  }

  /**
   * Tabla desde la que se está trasladando, si el asistente está abierto.
   *
   * Se borra al cerrar y el traslado sigue: el estado que sobrevive vive en el
   * `TransferStore`, no aquí, igual que en los respaldos.
   */
  protected readonly transferTarget = signal<ExplorerNode | null>(null);

  protected openTransfer(node: ExplorerNode): void {
    this.prepareOverlay();
    this.transferTarget.set(node);
  }

  /**
   * Sitio del que se están migrando varias tablas.
   *
   * Va aparte del de una tabla porque son dos asistentes: aquí lo que se elige es
   * el conjunto, y el destino es dónde viven las tablas y no una de ellas.
   */
  protected readonly transferSetTarget = signal<ExplorerNode | null>(null);

  protected openTransferSet(node: ExplorerNode): void {
    this.prepareOverlay();
    this.transferSetTarget.set(node);
  }

  protected closeTransferSet(): void {
    this.transferSetTarget.set(null);
  }

  protected closeTransfer(): void {
    this.transferTarget.set(null);
  }

  /**
   * Nodo desde el que se abrió el asistente de respaldos.
   *
   * No se borra al cerrar el asistente **a propósito**: el respaldo sigue
   * corriendo en el proceso local y el indicador de la barra de estado tiene que
   * poder devolver aquí. Lo que se cierra es la visibilidad, no el destino.
   */
  protected readonly backupTarget = signal<ExplorerNode | null>(null);

  protected readonly backupOpen = signal(false);

  /** Sesión de la conexión del nodo respaldado; vacía si se perdió. */
  protected readonly backupSessionId = computed(() => {
    const target = this.backupTarget();

    return target ? (this._store.sessionForConnection(target.connectionId) ?? '') : '';
  });

  /**
   * Base sobre la que está abierto el asistente de restauración.
   *
   * Se guarda igual que el del respaldo y por lo mismo: el trabajo sigue en el
   * proceso local aunque se cierre la ventana.
   */
  protected readonly restoreTarget = signal<ExplorerNode | null>(null);

  protected readonly restoreOpen = signal(false);

  protected readonly restoreSessionId = computed(() => {
    const target = this.restoreTarget();

    return target ? (this._store.sessionForConnection(target.connectionId) ?? '') : '';
  });

  protected openRestore(node: ExplorerNode): void {
    this.prepareOverlay();
    this.restoreTarget.set(node);
    this.restoreOpen.set(true);
  }

  protected closeRestore(): void {
    this.restoreOpen.set(false);
  }

  /** Vuelve al detalle desde el indicador de la barra, igual que el respaldo. */
  protected reopenRestore(): void {
    if (this.restoreTarget()) {
      this.restoreOpen.set(true);
    }
  }

  protected openBackup(node: ExplorerNode): void {
    this.prepareOverlay();
    this.backupTarget.set(node);
    this.backupOpen.set(true);
  }

  protected closeBackup(): void {
    this.backupOpen.set(false);
  }

  /**
   * Vuelve al detalle desde el indicador de la barra de estado.
   *
   * Sin destino no hay nada que reabrir: pasa si la aplicación se recargó con un
   * respaldo en marcha, y entonces el indicador solo informa.
   */
  protected reopenBackup(): void {
    if (this.backupTarget()) {
      this.backupOpen.set(true);
    }
  }

  /**
   * Nodo sobre el que está abierto el diseñador de tablas.
   *
   * Un esquema significa crear; una tabla, modificarla. El propio diseñador
   * distingue por la clase del nodo.
   */
  protected readonly designTarget = signal<ExplorerNode | null>(null);

  protected openTableDesigner(node: ExplorerNode): void {
    this.prepareOverlay();
    this.designTarget.set(node);
  }

  protected closeTableDesigner(): void {
    this.designTarget.set(null);

    // La clave que llegó del diagrama se olvida al cerrar: si no, volvería a
    // aparecer la próxima vez que alguien abriera el diseñador desde el árbol.
    this.designedForeignKey.set(null);

    // Y si se vino del diagrama, se vuelve a él. Al montarse otra vez relee el
    // catálogo, así que el cambio que se acabe de aplicar sale dibujado.
    const back = this._backToDiagram();

    if (back !== null) {
      this._backToDiagram.set(null);
      this.diagramTarget.set(back);
    }
  }

  /**
   * Esquema o tabla cuyo diagrama se está mirando.
   *
   * Vive aquí y no entre las pestañas porque el diagrama todavía no se guarda:
   * en cuanto se pueda guardar tendrá pestaña propia, que es donde caben varios
   * abiertos a la vez.
   */
  /** La hoja de atajos, que se pide con F1 y desde la paleta. */
  protected readonly shortcutsOpen = signal(false);

  protected readonly diagramTarget = signal<ExplorerNode | null>(null);

  /** Sesión de la conexión cuyo diagrama se mira; vacía si se perdió. */
  protected readonly diagramSessionId = computed(() => {
    const target = this.diagramTarget();

    return target ? (this._store.sessionForConnection(target.connectionId) ?? '') : '';
  });

  protected openDiagram(node: ExplorerNode): void {
    this.prepareOverlay();
    this.diagramTarget.set(node);
  }

  /** El constructor de Reportes BI. No depende de la pestaña ni de la conexión activa. */
  protected readonly reportsOpen = signal(false);

  protected openReports(): void {
    this.prepareOverlay();
    this.reportsOpen.set(true);
  }

  protected closeDiagram(): void {
    this.diagramTarget.set(null);
  }

  /**
   * A dónde volver cuando se cierre el diseñador.
   *
   * Quien llegó al diseñador desde el diagrama espera volver al diagrama, y de
   * paso es lo que lo hace releer el catálogo: lo que se enseñe después tiene
   * que ser lo que el motor tiene ahora, no lo que se pidió.
   */
  private readonly _backToDiagram = signal<ExplorerNode | null>(null);

  /** Del diagrama al diseñador: el mismo camino que desde el explorador. */
  protected designFromDiagram(table: DatabaseObject): void {
    const target = this.diagramTarget();

    if (!target) {
      return;
    }

    this._backToDiagram.set(target);
    this.diagramTarget.set(null);
    this.openTableDesigner({ ...target, source: table });
  }

  /** Ver los datos de una tabla del diagrama, sin cerrar el diagrama. */
  protected dataFromDiagram(table: DatabaseObject): void {
    const target = this.diagramTarget();

    if (!target) {
      return;
    }

    this.diagramTarget.set(null);
    this.openNode({ ...target, source: table });
  }

  /**
   * Una clave foránea que llega escrita desde el diagrama.
   *
   * Es una suposición que alguien aceptó, y **aceptarla no la crea**: se abre el
   * diseñador con los campos puestos para que enseñe su `ALTER TABLE` como
   * cualquier otro cambio.
   */
  protected readonly designedForeignKey = signal<ForeignKeyDesign | null>(null);

  protected designKeyFromDiagram(request: { table: DatabaseObject; key: ForeignKeyDesign }): void {
    this.designedForeignKey.set(request.key);
    this.designFromDiagram(request.table);
  }

  /** Tabla sobre la que se está componiendo una consulta. */
  protected readonly builderTarget = signal<ExplorerNode | null>(null);

  /** El formulario con el que se abre, cuando se reabre algo ya compuesto. */
  protected readonly builderState = signal<unknown>(null);

  private readonly _composed = inject(ComposedQueries);
  private readonly _i18n = inject(I18nService);

  /** Tablas que el compositor une al abrirse; las pone el diagrama. */
  protected readonly builderJoins = signal<readonly DatabaseObject[]>([]);

  /** El nombre con que el usuario reconoce una conexión, para los resúmenes. */
  protected connectionNameOf(connectionId: string): string {
    return (
      this._store.connections().find((connection) => connection.id === connectionId)?.name ?? ''
    );
  }

  protected openBuilder(
    node: ExplorerNode,
    state: unknown = null,
    joins: readonly DatabaseObject[] = [],
  ): void {
    this.prepareOverlay();
    this.builderState.set(state);
    this.builderJoins.set(joins);
    this.builderTarget.set(node);
  }

  /**
   * Del diagrama al compositor: la tabla marcada y sus vecinas por clave, ya
   * unidas. El diagrama se cierra, como al abrir los datos de una tabla, porque
   * el compositor ocupa el mismo sitio.
   */
  protected composeFromDiagram(request: {
    readonly table: DatabaseObject;
    readonly related: readonly DatabaseObject[];
  }): void {
    const target = this.diagramTarget();

    if (!target) {
      return;
    }

    this.diagramTarget.set(null);
    this.openBuilder(
      { ...target, kind: 'table', label: request.table.name, source: request.table },
      null,
      request.related,
    );
  }

  /** Recuerda lo que el compositor mandó al editor, para poder reabrirlo. */
  protected rememberComposed(event: { readonly sql: string; readonly state: unknown }): void {
    const target = this.builderTarget();

    if (target) {
      this._composed.remember({ sql: event.sql, state: event.state, node: target });
    }
  }

  /**
   * Reabre en el compositor la consulta del editor, si salió de allí.
   *
   * Si no se reconoce se dice por qué, en vez de abrir un formulario vacío que
   * haría pensar que se perdió lo compuesto.
   */
  protected openComposedAt(sql: string): void {
    const found = this._composed.find(sql);

    if (!found) {
      this._store.notify(this._i18n.t('shell.composer.notFromBuilder'));
      return;
    }

    this.openBuilder(found.node, found.state);
  }

  protected closeBuilder(): void {
    this.builderTarget.set(null);
    this.builderState.set(null);
    this.builderJoins.set([]);
  }

  /**
   * Lo compuesto va a una pestaña nueva, no encima de la que hubiera.
   *
   * Pisar lo que el usuario tenía a medio escribir sería la peor forma de
   * estrenar una ayuda.
   */
  protected insertComposed(sql: string): void {
    const target = this.builderTarget();
    const operation = sql
      .trimStart()
      .match(/^(SELECT|INSERT|UPDATE|DELETE|CREATE TABLE|DROP TABLE)/i)?.[1];
    const editableSource = operation?.toUpperCase() === 'SELECT' && !/\bJOIN\b/i.test(sql);

    this._store.createTab(
      sql,
      target?.kind === 'table' && editableSource ? target.source : undefined,
      target?.connectionId,
      target ? `${target.label} · ${operation?.toUpperCase() ?? 'Consulta'}` : undefined,
      target?.source.database,
    );
  }

  /** Procedimiento que se está preparando para ejecutar. */
  protected readonly procedureTarget = signal<ExplorerNode | null>(null);

  protected openProcedureRunner(node: ExplorerNode): void {
    this.prepareOverlay();
    this.procedureTarget.set(node);
  }

  protected closeProcedureRunner(): void {
    this.procedureTarget.set(null);
  }

  /** La llamada compuesta se abre en una pestaña, para poder revisarla. */
  protected insertCall(sql: string): void {
    const target = this.procedureTarget();

    this._store.createTab(
      sql,
      undefined,
      target?.connectionId,
      target ? `${target.label} · EXEC` : undefined,
      target?.source.database,
    );

    this.procedureTarget.set(null);
  }

  /**
   * Ejecutar abre igualmente la pestaña antes de lanzar.
   *
   * Lo que se ejecuta tiene que quedar escrito en algún sitio: si la llamada
   * falla o devuelve algo raro, el usuario necesita el SQL delante para
   * entenderlo, y no un diálogo que ya se cerró.
   */
  protected async runCall(sql: string): Promise<void> {
    this.insertCall(sql);
    await this._store.execute();
  }

  // --- Estado del área de trabajo -------------------------------------------
  protected readonly connections = this._store.connections;
  protected readonly explorerNodes = this._store.explorerNodes;

  /** Todo lo cargado, para que el filtro del explorador alcance lo plegado. */
  protected readonly catalogNodes = this._store.catalogNodes;
  protected readonly searchableRelations = this._store.searchableRelations;
  protected readonly tabs = this._store.tabs;
  protected readonly resultSet = this._store.resultSet;
  protected readonly result = this._store.result;
  protected readonly running = this._store.running;
  protected readonly canceling = this._store.canceling;

  // Borrado de filas: la selección y el SQL viven en el store, como la edición.
  protected readonly selectedRows = this._store.selectedRows;
  protected readonly deletePreview = this._store.deletePreview;
  protected readonly deleting = this._store.deleting;

  protected toggleRowSelection(row: number): void {
    this._store.toggleRowSelection(row);
  }

  protected clearRowSelection(): void {
    this._store.clearRowSelection();
  }

  protected async prepareDelete(): Promise<void> {
    await this._store.prepareDelete();
  }

  protected cancelDeletePreview(): void {
    this._store.cancelDeletePreview();
  }

  protected async deleteSelectedRows(): Promise<void> {
    await this._store.deleteSelectedRows();
  }
  protected readonly rejection = this._store.rejection;
  protected readonly notice = this._store.notice;
  protected readonly history = this._store.history;
  protected readonly historyFilter = this._store.historyFilter;
  protected readonly historyLoading = this._store.historyLoading;
  protected readonly historyError = this._store.historyError;
  protected readonly historyHasMore = this._store.historyHasMore;
  protected readonly exporting = this._store.exporting;
  protected readonly transaction = this._store.transaction;
  protected readonly transactionBusy = this._store.transactionBusy;
  protected readonly formatSettings = this._store.formatSettings;

  /**
   * Estado de la sesión para la barra inferior.
   *
   * La base es la de la pestaña, no la que se abrió al conectar: se puede
   * cambiar desde la barra del editor, y una barra de estado que siguiera
   * diciendo la original estaría señalando a otra base que la que se ejecuta.
   */
  protected readonly session = computed(() => {
    // «Sin conexión» se traduce al pintarse: el estado de reserva es una
    // constante y no sabe en qué idioma está la interfaz.
    const status = this._store.session() ?? {
      ...DISCONNECTED,
      engineVersion: this._i18n.t('status.disconnected'),
    };
    const database = this._store.activeDatabase();

    return database && database !== status.database ? { ...status, database } : status;
  });

  protected readonly sql = computed(() => this._store.activeTab()?.sql ?? '');
  private readonly startedWriting = signal(false);
  protected readonly firstSession = computed(
    () =>
      !this.startedWriting() &&
      this.connections().length === 0 &&
      this.history().length === 0 &&
      this.tabs().every((tab) => !tab.sql.trim() && !tab.fileName),
  );

  protected readonly hasConnection = computed(() => !!this._store.activeConnection()?.sessionId);

  /**
   * Contexto que muestra la barra del editor.
   *
   * El esquema solo se añade cuando el explorador ha cargado **uno y solo uno**,
   * y no coincide ya con el nombre de la base. Antes se escribía `public` fijo,
   * que es el esquema por omisión de PostgreSQL y de nadie más: en SQL Server es
   * `dbo` y en MySQL no existe, porque allí el esquema *es* la base. Inventar un
   * nombre de esquema es peor que no mostrar ninguno.
   */
  protected readonly editorContext = computed(() => {
    const session = this._store.session();

    if (!session) {
      return this._i18n.t('shell.noConnection');
    }

    const database = this._store.activeTab()?.database ?? session.database;

    // En SQLite la sesión llama a la base por la ruta del archivo, y en el chip
    // se quedaba en «C:\Users\…» recortado: lo que distingue un archivo de otro
    // es su nombre. Su esquema es siempre `main`, que no añade nada.
    if (this.activeEngine() === 'sqlite') {
      return fileNameOf(database);
    }

    const schemas = this._store.schemaIndex().schemas;
    const only = schemas.length === 1 ? schemas[0] : null;

    return only && only !== database ? `${database}.${only}` : database;
  });

  // --- Estado del editor -----------------------------------------------------
  protected readonly cursor = signal<CursorPosition>({ line: 1, column: 1 });
  protected readonly hasSelection = signal(false);

  /** Cuántas instrucciones hay y en cuál está el cursor, para nombrar el alcance. */
  protected readonly statements = computed(() =>
    statementScope(this.sql(), this.cursor().line, this.cursor().column),
  );

  /** Motor de la conexión activa; decide el dialecto del editor. */
  protected readonly activeEngine = computed<DatabaseEngine>(
    () => this._store.activeConnection()?.engine ?? 'postgresql',
  );

  protected engineFor(connectionId: string): DatabaseEngine {
    return this._store.engineForConnection(connectionId) ?? 'postgresql';
  }

  protected readonly schemaIndex = this._store.schemaIndex;

  // --- Edición de filas --------------------------------------------------------
  protected readonly editableTable = this._store.editableTable;
  protected readonly edits = this._store.edits;
  protected readonly editPreview = this._store.editPreview;
  protected readonly savingEdits = this._store.savingEdits;

  protected onCellEdited(edit: CellEdit): void {
    this._store.editCell(edit);
  }

  protected async prepareEdits(): Promise<void> {
    await this._store.prepareEdits();
  }

  protected async saveEdits(): Promise<void> {
    await this._store.saveEdits();
  }

  protected discardEdits(): void {
    this._store.discardEdits();
  }

  /** Vuelve del SQL a la lista de cambios, sin perderlos. */
  protected cancelSave(): void {
    this._store.cancelPreview();
  }

  /**
   * El editor pide por aquí las columnas de una tabla que aún no está abierta en
   * el explorador. Va como propiedad ligada, no como método suelto, para que
   * conserve el `this` del store.
   */
  protected readonly loadColumns = (
    schema: string | null,
    name: string,
  ): Promise<readonly KnownColumn[]> => {
    const tab = this._store.activeTab();

    return this._store.ensureColumnsAsync(schema, name, tab?.connectionId, tab?.database);
  };

  /** Lo mismo para las tablas de un esquema que el precalentado no alcanzó. */
  protected readonly loadRelations = (schema: string): Promise<void> => {
    const tab = this._store.activeTab();

    return this._store.ensureRelationsAsync(schema, tab?.connectionId, tab?.database);
  };
  protected readonly timeoutSeconds = this._store.timeoutSeconds;

  protected readonly maxRows = this._store.maxRows;

  private readonly _editor = viewChild<SqlEditor>('editor');
  private readonly _editorElement = viewChild('editor', { read: ElementRef });
  private readonly _resultsPanel = viewChild<ResultsPanel>('resultsPanel');

  protected showHistory(): void {
    this.revealPanel('results', () => this._resultsPanel()?.openHistory());
  }

  /** Última selección y su origen, para trasladar a Monaco los errores del motor. */
  private _selection: EditorSelection = { hasSelection: false, text: '', startOffset: 0 };
  private _executionContext: { sql: string; startOffset: number } | null = null;
  protected readonly executionError = signal<ExecutionErrorContext | null>(null);

  // --- Productividad del editor ----------------------------------------------

  protected format(): void {
    this.revealPanel('editor', () => void this._editor()?.formatDocument());
  }

  protected toggleLineComment(): void {
    this.revealPanel('editor', () => this._editor()?.toggleLineComment());
  }

  protected findInEditor(replace: boolean): void {
    this.revealPanel('editor', () => this._editor()?.openFind(replace));
  }

  // --- Fragmentos guardados ---------------------------------------------------

  protected readonly snippets = this._snippets.snippets;

  /**
   * Guarda lo que hay en el editor con el nombre que dio la paleta.
   *
   * Se guarda **lo mismo que ejecutaría «Ejecutar actual»**: la selección, o la
   * instrucción donde esté el cursor. Guardar la pestaña entera cuando lo que se
   * quería era una consulta obligaría a recortarla después a mano.
   */
  protected async saveSnippet(name: string): Promise<void> {
    const sql = this._editor()?.activeFragment().text.trim() ?? '';

    if (sql.length === 0) {
      this._store.notify(this._i18n.t('shell.snippet.empty'));

      return;
    }

    const saved = await this._snippets.save(name || SnippetStore.suggestName(sql), sql);

    this._store.notify(
      saved
        ? this._i18n.t('shell.snippet.saved', { name: saved.name })
        : (this._snippets.error() ?? this._i18n.t('shell.snippet.saveFailed')),
    );
  }

  /** Lo pone donde esté el cursor, que es de donde vino el usuario. */
  protected insertSnippet(snippet: SavedSnippet): void {
    this.revealPanel('editor', () => this._editor()?.insertText(snippet.sql));
  }

  protected async deleteSnippet(snippet: SavedSnippet): Promise<void> {
    const removed = await this._snippets.remove(snippet.id);

    this._store.notify(
      removed
        ? this._i18n.t('shell.snippet.deleted', { name: snippet.name })
        : (this._snippets.error() ?? this._i18n.t('shell.snippet.deleteFailed')),
    );
  }

  protected onFormatFailed(message: string): void {
    this._store.notify(this._i18n.t('shell.format.failed', { message }));
  }

  protected setMaxRows(rows: number): void {
    this._store.setMaxRows(rows);
  }

  protected setAutoUpdateCheck(enabled: boolean): void {
    void this._store.setAutoUpdateCheck(enabled);
  }

  protected setTimeout(seconds: number): void {
    this._store.setTimeout(seconds);
  }

  protected async openSqlFile(): Promise<void> {
    try {
      const document = await this._sqlFiles.open();

      if (document) {
        this._store.openSqlFile(document.fileName, document.contents, document.documentId);
      }
    } catch (error) {
      this._store.notify(this.fileError('shell.file.openFailed', error));
    }
  }

  protected async saveTab(saveAs = false): Promise<void> {
    const tab = this._store.activeTab();

    if (!tab) {
      return;
    }

    try {
      const saved = await this._sqlFiles.save(
        {
          documentId: tab.documentId,
          fileName: tab.fileName,
          title: tab.title,
          contents: tab.sql,
        },
        saveAs,
      );

      if (saved) {
        this._store.markTabSaved(tab.id, tab.sql, saved.fileName, saved.documentId);
        this._store.notify(this._i18n.t('shell.file.saved', { name: saved.fileName }));
      }
    } catch (error) {
      this._store.notify(this.fileError('shell.file.saveFailed', error));
    }
  }

  protected closeActivity(): void {
    this.activityOpen.set(false);
    this._activityRequests.clear();
  }

  constructor() {
    afterNextRender(() => {
      this.observePanelSpace();
      this.observeSidePanelSpace();
    });
    void this.startup();

    // Un asistente pide ver su trabajo en Actividad: se abre con él marcado.
    effect(() => {
      if (this._activityRequests.requests() > 0) {
        untracked(() => this.activityOpen.set(true));
      }
    });

    let tabId = this._store.activeTab()?.id;
    effect(() => {
      const nextTabId = this._store.activeTab()?.id;

      if (nextTabId !== tabId) {
        tabId = nextTabId;
        this.executionError.set(null);
        untracked(() => this.revealPanel('editor'));
      }
    });

    // Se apunta el foco al abrir el asistente, antes de que él mismo lo tome:
    // se abre desde varios sitios (barra, menú de tabla, error) y todos deben
    // poder volver a donde estaban al cerrarlo.
    let asistenteAbierto = false;
    effect(() => {
      const abierto = this.aiOpen();

      if (abierto && !asistenteAbierto) {
        this._assistantFocus = rememberFocus(() =>
          this.host.nativeElement.querySelector<HTMLButtonElement>('app-top-bar .assistant'),
        );
      }
      asistenteAbierto = abierto;
    });

    // Solo al iniciar una ejecución: se puede ampliar el editor de nuevo mientras espera.
    effect(() => {
      if (this.running()) untracked(() => this.revealPanel('results'));
    });
  }

  /**
   * Lo que hay que leer para que la ventana tenga algo que enseñar.
   *
   * Las cinco lecturas salen a la vez porque ninguna depende de otra, y la
   * pantalla de carga se retira cuando han terminado todas: hasta entonces, lo
   * que hay detrás es una interfaz vacía que se iría poblando a saltos.
   *
   * `allSettled` y no `all`: que una falle —el historial, pongamos— deja a la
   * aplicación sin esa parte, pero no es motivo para dejar la pantalla de carga
   * puesta encima de todo lo demás, que sí funciona.
   */
  private async startup(): Promise<void> {
    await Promise.allSettled([
      // Los perfiles guardados deben estar antes de que el usuario mire la barra
      // lateral; si no, parecería que se han perdido.
      this._store.loadSavedConnections(),
      this._store.loadHistory(),
      this._store.loadPreferences(),

      // Los fragmentos, con lo demás: los ofrece el autocompletado desde la
      // primera tecla, así que no pueden llegar cuando al usuario ya le hizo
      // falta uno.
      this._snippets.load(),

      // Lo que quedó escrito y sin ejecutar vuelve tal cual. Va aquí y no más
      // tarde porque hasta que no se ha leído, el store no guarda nada: la
      // pestaña vacía del arranque pisaría el trabajo de la sesión anterior.
      this._store.restoreTabs(),
    ]);

    this._splash.dismiss();

    void this.updates.initialize().then(() => {
      this.showWhatsNew();

      // Mientras nadie haya elegido, Druse no ha consultado nada y hay que
      // decirlo: un programa que calla sobre las conexiones que abre —o que deja
      // de abrir— no deja elegir, solo decide por su cuenta.
      if (this.updates.state() === 'undecided') {
        this._store.notify(this._i18n.t('shell.updates.undecided'));
        return;
      }

      const release = this.updates.available();

      if (release) {
        this._store.notify(this._i18n.t('shell.updates.available', { version: release.version }));
      }
    });
  }

  /**
   * Tras actualizar, abre Preferencias en las novedades, una vez por versión.
   *
   * En el navegador no: ahí no hay versión instalada, y la ventana taparía la
   * aplicación en cada arranque de desarrollo y de las pruebas.
   */
  private showWhatsNew(): void {
    const info = this.updates.info();

    if (!info || info.variant === 'web' || !this._whatsNew.shouldShow(info.version)) {
      return;
    }

    void this._store.markWhatsNewSeen(info.version);

    if (!this.settingsOpen()) {
      this.openSettings('whatsNew');
    }
  }

  // --- Conexiones ------------------------------------------------------------
  protected openDialog(): void {
    this.prepareOverlay();
    this.editingConnection.set(null);
    this.pendingConnectionSelection.set(null);
    this.connectionDialogPurpose.set('connect');
    this.dialogOpen.set(true);
  }

  /**
   * Abre el formulario con los datos de una conexión guardada.
   *
   * Si el perfil no está cargado no se abre nada: un formulario vacío que dice
   * «Editar» acabaría creando una conexión nueva sin que el usuario lo pidiera.
   */
  protected editConnection(id: string): void {
    this.openSavedConnectionDialog(id, 'edit');
  }

  private requestConnectionPassword(id: string, selection?: PendingConnectionSelection): void {
    this.openSavedConnectionDialog(id, 'connect', selection);
  }

  private openSavedConnectionDialog(
    id: string,
    purpose: 'edit' | 'connect',
    selection?: PendingConnectionSelection,
  ): void {
    const profile = this._store.savedProfile(id);

    if (!profile) {
      return;
    }

    this.prepareOverlay();
    this.editingConnection.set(profile);
    this.pendingConnectionSelection.set(selection ?? null);
    this.connectionDialogPurpose.set(purpose);
    this.dialogOpen.set(true);
  }

  protected async connectSaved(id: string): Promise<void> {
    // Sin almacén seguro, el perfil existe pero necesita que se escriba su
    // contraseña. La barra lateral y la paleta deben ofrecer el mismo diálogo
    // que el selector del editor, en vez de dejar el clic sin respuesta.
    if ((await this._store.openSaved(id)) === 'needsPassword') {
      this.requestConnectionPassword(id);
    }
  }

  protected activateFromPalette(id: string): void {
    const connection = this.connections().find((item) => item.id === id);

    if (connection?.state === 'disconnected' && connection.saved) {
      this.connectSaved(id);
    } else {
      this._store.selectConnection(id);
    }
  }

  protected forget(id: string): void {
    void this._store.forget(id);
  }

  protected closeDialog(): void {
    this.dialogOpen.set(false);
    this.editingConnection.set(null);
    this.pendingConnectionSelection.set(null);
    this.connectionDialogPurpose.set('connect');
  }

  protected toggleConnection(id: string): void {
    this._store.toggleConnection(id);
  }

  protected toggleNode(id: string): void {
    void this._store.toggleNode(id);
  }

  protected closeMobileExplorer(): void {
    this.mobileExplorerOpen.set(false);
  }

  private prepareOverlay(): void {
    this.mobileExplorerOpen.set(false);
  }

  protected refreshNode(id: string): void {
    void this._store.refreshNode(id);
  }

  protected openDefinition(node: ExplorerNode): void {
    void this._store.openDefinition(node);
  }

  protected disconnect(id: string): void {
    // Cerrar la conexión deshace lo que no esté confirmado, y eso puede ser el
    // trabajo de un buen rato. Es el mismo aviso que al cerrar una pestaña con
    // cambios sin guardar, por el mismo motivo.
    if (
      this._store.hasOpenTransaction(id) &&
      !window.confirm(this._i18n.t('shell.closeWithTransaction'))
    ) {
      return;
    }

    void this._store.disconnect(id);
  }

  protected setFormatSettings(changes: Partial<FormatSettings>): void {
    void this._store.setFormatSettings(changes);
  }

  /** Bases de la conexión activa, para el desplegable de la barra. */
  protected readonly databases = computed(() => {
    const connectionId = this._store.activeConnection()?.id;

    return connectionId ? this._store.databasesFor(connectionId) : [];
  });

  protected readonly activeDatabase = this._store.activeDatabase;
  protected readonly lostConnection = this._store.lostConnection;

  protected useDatabase(database: string): void {
    this._store.useDatabase(database);
  }

  /**
   * Las conexiones entre las que puede moverse la pestaña.
   *
   * Van todas: las abiertas y las guardadas que no lo están. Pasar de desarrollo
   * a preproducción es el caso de todos los días, y obligar a ir al panel de
   * conexiones y volver es lo que lleva a tener la misma consulta en dos
   * pestañas y ejecutarla en la equivocada.
   */
  protected readonly connectionChoices = computed<readonly ConnectionChoice[]>(() =>
    this._store.connections().map((connection) => ({
      id: connection.id,
      name: connection.name,
      environment: connection.environment,
      open: connection.sessionId !== undefined,
      readOnly: connection.readOnly,
    })),
  );

  protected readonly activeConnectionId = computed(
    () => this._store.activeConnection()?.id ?? null,
  );

  /**
   * Cambia la conexión de la pestaña.
   *
   * Si la elegida no está abierta y su contraseña no está guardada, se abre el
   * mismo diálogo que al editarla: es donde el usuario ya sabe escribirla.
   */
  protected async useConnection(connectionId: string): Promise<void> {
    const tab = this._store.activeTab();
    if ((await this._store.useConnection(connectionId)) === 'needsPassword') {
      this.requestConnectionPassword(
        connectionId,
        tab
          ? {
              tabId: tab.id,
              connectionId,
              previousConnectionId: tab.connectionId,
              previousDatabase: tab.database,
            }
          : undefined,
      );
    }
  }

  protected async completeConnectionSelection(): Promise<void> {
    const selection = this.pendingConnectionSelection();
    this.pendingConnectionSelection.set(null);
    if (!selection) return;

    const tab = this._store.activeTab();
    // La clave sólo completa el cambio que se pidió: cancelar, cambiar de
    // pestaña o elegir otro contexto no debe repuntar trabajo distinto.
    if (
      tab?.id === selection.tabId &&
      tab.connectionId === selection.previousConnectionId &&
      tab.database === selection.previousDatabase
    ) {
      await this._store.useConnection(selection.connectionId);
    }
  }

  /**
   * Vuelve a abrir una conexión.
   *
   * Si el perfil no guarda la contraseña, la API la pide y aquí se abre el mismo
   * diálogo que al editarla: es donde el usuario ya sabe escribirla.
   */
  protected async reconnect(id: string): Promise<void> {
    const outcome = await this._store.reconnect(id);

    if (outcome === 'needsPassword') {
      this.requestConnectionPassword(id);
    }
  }

  protected beginTransaction(): void {
    void this._store.beginTransaction();
  }

  protected commitTransaction(): void {
    void this._store.commitTransaction();
  }

  protected rollbackTransaction(): void {
    void this._store.rollbackTransaction();
  }

  /** Doble clic sobre una tabla: abre una consulta preparada. */
  protected openNode(node: ExplorerNode): void {
    const engine = this._store.engineForConnection(node.connectionId);

    if (!engine || (node.kind !== 'table' && node.kind !== 'view')) {
      return;
    }

    this._store.openSelectFor(
      node,
      buildSelect(engine, {
        schema: node.source.schema,
        table: node.source.name,
        columns: [],
        filters: [],
        limit: 100,
      }),
    );
  }

  // --- Pestañas --------------------------------------------------------------
  /**
   * Vuelve a una pestaña elegida en la paleta, con el cursor en su editor.
   *
   * El foco se da tras pintar: antes, la paleta todavía está en pantalla y el
   * editor no ha cambiado de pestaña, y el foco se perdía al retirarla.
   */
  protected selectTabFromPalette(id: string): void {
    this.selectTab(id);
    afterNextRender(() => this.focusEditor(), { injector: this.injector });
  }

  protected selectTab(id: string): void {
    if (this._store.selectTab(id)) {
      this.executionError.set(null);
    }
  }

  protected closeTab(id: string): void {
    const tab = this.tabs().find((item) => item.id === id);

    if (tab?.dirty && !window.confirm(this._i18n.t('shell.closeDirtyTab', { title: tab.title }))) {
      return;
    }

    if (this._store.closeTab(id) && tab?.active) {
      this.executionError.set(null);
    }
  }

  protected createTab(): void {
    if (this._store.createTab()) {
      this.executionError.set(null);
    }
  }

  /**
   * Otra pestaña con el mismo SQL.
   *
   * Para probar una variante —cambiar un `WHERE`, quitar un `JOIN`— sin perder
   * la consulta que ya funcionaba. Copiar y pegar en una pestaña nueva es lo que
   * se hace hoy, y esto es lo mismo en un paso.
   */
  protected duplicateTab(): void {
    const tab = this._store.activeTab();

    if (!tab) {
      return;
    }

    this.executionError.set(null);
    this._store.createTab(tab.sql, tab.sourceTable, tab.connectionId);
  }

  /** Cierra las demás, preguntando por cada una que tenga cambios sin guardar. */
  protected closeOtherTabs(): void {
    const active = this._store.activeTab();

    if (!active) {
      return;
    }

    for (const tab of this.tabs().filter((item) => item.id !== active.id)) {
      this.closeTab(tab.id);
    }
  }

  /**
   * El nombre calificado de la tabla de esta pestaña, al portapapeles.
   *
   * Es lo que se escribe veinte veces al día. El explorador ya lo ofrece sobre
   * cada tabla; esto lo alcanza sin buscarla en el árbol cuando ya se está
   * trabajando sobre ella.
   */
  protected async copyQualifiedName(): Promise<void> {
    const table = this._store.activeTab()?.sourceTable;

    if (!table) {
      this._store.notify(this._i18n.t('shell.tab.noSource'));
      return;
    }

    const name = table.schema ? `${table.schema}.${table.name}` : table.name;

    try {
      await navigator.clipboard.writeText(name);
    } catch {
      this._store.notify(this._i18n.t('shell.clipboard.copyFailed'));
    }
  }

  /**
   * El diagrama de donde se está trabajando.
   *
   * Sale de la tabla de la pestaña: es lo que hay a mano sin volver al árbol. Si
   * la pestaña es SQL suelto no hay de dónde deducirlo, y se dice.
   */
  protected openDiagramHere(): void {
    const tab = this._store.activeTab();
    const table = tab?.sourceTable;

    if (!tab || !table || !tab.connectionId) {
      this._store.notify(this._i18n.t('shell.diagram.noSource'));
      return;
    }

    this.openDiagram({
      id: `${tab.connectionId}|${table.id}`,
      label: table.name,
      kind: table.kind,
      depth: 0,
      expandable: false,
      expanded: false,
      loading: false,
      source: table,
      connectionId: tab.connectionId,
    });
  }

  /** Abrir, confirmar o deshacer la transacción desde la paleta. */
  protected runTransactionCommand(action: 'begin' | 'commit' | 'rollback'): void {
    if (action === 'begin') {
      this.beginTransaction();
    } else if (action === 'commit') {
      this.commitTransaction();
    } else {
      this.rollbackTransaction();
    }
  }

  // --- Editor ----------------------------------------------------------------
  protected onSqlChange(sql: string): void {
    if (!this._store.updateSql(sql)) {
      this._editor()?.rejectLastChange();
      return;
    }
    if (sql.trim()) this.startedWriting.set(true);
    this.executionError.set(null);
  }

  /** El aviso de un archivo que no se pudo leer o escribir, con el motivo dentro. */
  private fileError(key: string, error: unknown): string {
    return this._i18n.t(key, { message: error instanceof Error ? error.message : String(error) });
  }

  protected onCursorChange(position: CursorPosition): void {
    this.cursor.set(position);
  }

  protected onSelectionChange(selection: EditorSelection): void {
    this.hasSelection.set(selection.hasSelection);
    this._selection = selection;
  }

  // --- Ejecución -------------------------------------------------------------
  protected execute(): void {
    void this.runQuery(this.sql(), 0);
  }

  /**
   * Ejecuta un trozo de la pestaña, sin alterar su contenido.
   *
   * Con selección, lo seleccionado. Sin ella, **la instrucción donde está el
   * cursor**: es lo que se espera de un editor con varias consultas dentro, y
   * antes obligaba a resaltarla a mano cada vez.
   *
   * Se le pregunta al editor porque el cursor es suyo. El shell solo guarda la
   * última selección, que no basta: el cursor se mueve sin seleccionar nada.
   */
  protected executeSelection(): void {
    const fragment = this._editor()?.activeFragment() ?? this._selection;

    void this.runQuery(fragment.text, fragment.startOffset);
  }

  protected cancel(): void {
    void this._store.cancel();
  }

  protected confirmDestructive(): void {
    const rejection = this.rejection();

    // Solo se puede confirmar un riesgo, nunca saltarse el modo de solo lectura.
    if (rejection?.reason === 'unconfirmeddestructive') {
      void this.confirmQuery();
    }
  }

  private async runQuery(sql: string, startOffset: number): Promise<void> {
    if (this.running()) {
      return;
    }

    if (this.hasConnection() && sql.trim()) this.revealPanel('results');

    this._executionContext = { sql, startOffset };
    this.executionError.set(null);
    const result = await this._store.execute(
      startOffset === 0 && sql === this.sql() ? undefined : sql,
    );

    if (result?.state === 'failed' && result.error) {
      this.executionError.set({ error: result.error, sql, startOffset });
    }
  }

  private async confirmQuery(): Promise<void> {
    const context = this._executionContext;
    this.executionError.set(null);
    const result = await this._store.confirmAndExecute();

    if (context && result?.state === 'failed' && result.error) {
      this.executionError.set({ error: result.error, ...context });
    }
  }

  protected dismissRejection(): void {
    this._store.dismissRejection();
  }

  protected dismissNotice(): void {
    this._store.dismissNotice();
  }

  // --- Exportación -----------------------------------------------------------
  protected exportAs(format: ExportFormat): void {
    void this._store.export(format);
  }

  // --- Copiar nombres --------------------------------------------------------
  protected onCopied(name: string): void {
    this._store.notify(this._i18n.t('shell.copied', { name }));
  }

  protected onCopyFailed(): void {
    this._store.notify(this._i18n.t('shell.clipboard.unavailable'));
  }

  // --- Historial -------------------------------------------------------------
  protected refreshHistory(): void {
    void this._store.loadHistory();
  }

  protected searchHistory(filter: QueryHistoryFilter): void {
    this._store.searchHistory(filter);
  }

  protected moreHistory(): void {
    void this._store.loadMoreHistory();
  }

  protected clearHistory(): void {
    void this._store.clearHistory();
  }

  /** Recupera una consulta del historial en una pestaña nueva. */
  protected reuseQuery(entry: QueryHistoryEntry): void {
    this._store.createTab(
      entry.sql,
      undefined,
      entry.connectionId,
      this._i18n.t('history.tabTitle'),
      entry.database,
    );
  }
}
