import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  DestroyRef,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { I18nService } from '../../../core/i18n/i18n.service';
import { TranslatePipe } from '../../../core/i18n/translate.pipe';
import { WorkspaceStore } from '../../../core/workspace/workspace-store';
import { ColumnMapping } from '../../../core/application-gateway/application-gateway';
import { DatabaseObject } from '../../../shared/models/workspace';
import { OperationSummary } from '../../../shared/ui/operation-summary/operation-summary';
import { DialogFocus } from '../../../shared/a11y/dialog-focus';
import { DialogBackdrop } from '../../../shared/a11y/dialog-backdrop';
import { Icon } from '../../../shared/ui/icon/icon';

/**
 * Importar un archivo dentro de una tabla.
 *
 * El diálogo tiene dos estados y no se puede saltar del primero al último:
 * elegir el archivo, y **ver qué va a pasar** antes de escribir. Esa segunda
 * pantalla es la razón de ser de toda la función: una importación mal mapeada no
 * falla, funciona, y mete los datos en la columna equivocada.
 */
@Component({
  selector: 'app-import-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, DialogBackdrop, DialogFocus, FormsModule, OperationSummary, TranslatePipe],
  templateUrl: './import-dialog.html',
  styleUrl: './import-dialog.scss',
})
export class ImportDialog {
  private readonly _store = inject(WorkspaceStore);
  private readonly _i18n = inject(I18nService);

  /** El aviso de columnas obligatorias sin valor, con los nombres en negrita. */
  protected missingParts(columns: readonly string[]) {
    return this._i18n.tParts('import.missingRequired', { columns: columns.join(', ') });
  }

  /** Tabla de destino, la que el usuario eligió en el explorador. */
  readonly table = input.required<DatabaseObject>();
  readonly connectionId = input.required<string>();
  private readonly destinationSession = computed(() =>
    this._store.sessionForConnection(this.connectionId()),
  );

  readonly closed = output<void>();

  protected readonly file = signal<File | null>(null);

  // Opciones de lectura. Se preguntan en lugar de adivinarlas: equivocarse al
  // adivinar sobre un archivo que va a acabar en una tabla es peor que preguntar.
  protected readonly hasHeaders = signal(true);
  protected readonly delimiter = signal(',');
  protected readonly encoding = signal('utf8bom');
  protected readonly nullText = signal('');

  protected readonly preview = this._store.importPreview;
  protected readonly busy = this._store.importing;
  protected readonly running = this._store.importRunning;
  /** Cómo se lee el archivo. Cambiarlo cambia las columnas que trae. */
  private readonly reading = computed(() => ({
    hasHeaders: this.hasHeaders(),
    delimiter: this.delimiter(),
    encoding: this.encoding(),
    nullText: this.nullText(),
  }));

  /**
   * El emparejamiento que el usuario corrigió a mano; `null` mientras vale el
   * que propone el servidor, por nombre.
   *
   * Corregirlo no obliga a volver a elegir el archivo: el mismo archivo se
   * revisa otra vez con el emparejamiento nuevo.
   */
  protected readonly customMappings = signal<readonly ColumnMapping[] | null>(null);

  private readonly options = computed(() => {
    const mappings = this.customMappings();

    return mappings ? { ...this.reading(), mappings } : this.reading();
  });

  /** Columnas de la tabla, para poder elegir a cuál va cada una del archivo. */
  protected readonly targetColumns = signal<readonly string[]>([]);

  /** Lo que se enseña en la tabla de emparejamiento: lo corregido o lo propuesto. */
  protected readonly mappingRows = computed(
    () => this.customMappings() ?? this.preview()?.mappings ?? null,
  );
  protected readonly canImport = computed(() => {
    const file = this.file();
    return (
      !!file &&
      !this.busy() &&
      this.preview()?.problems.length === 0 &&
      this._store.hasImportPreview(this.table(), file, this.options(), this.connectionId())
    );
  });

  constructor() {
    effect(() => {
      this.file();
      this.reading();
      this.table();
      this.connectionId();
      this.destinationSession();
      // Otro archivo u otra forma de leerlo traen otras columnas: lo corregido
      // a mano ya no se refiere a nada.
      untracked(() => this.customMappings.set(null));
      this._store.clearImportPreview();
    });
    effect(() => {
      const table = this.table();
      const connectionId = this.connectionId();

      untracked(() => void this.loadColumns(connectionId, table));
    });
    inject(DestroyRef).onDestroy(() => this._store.clearImportPreview());
  }

  protected readonly qualified = computed(() => {
    const table = this.table();

    return table.schema ? `${table.schema}.${table.name}` : table.name;
  });

  /** Columnas del archivo que no van a ninguna parte. */
  protected readonly ignored = computed(
    () => this.preview()?.mappings.filter((mapping) => !mapping.target) ?? [],
  );

  /** La conexión, la base y la tabla: dos bases de nombre parecido se distinguen así. */
  protected readonly targetLabel = computed(() => {
    const table = this.table();
    const connection = this._store
      .connections()
      .find((candidate) => candidate.id === this.connectionId());

    return [connection?.name, table.database, this.qualified()]
      .filter((part) => !!part)
      .join(' › ');
  });

  protected readonly sourceLabel = computed(() => {
    const file = this.file();
    const preview = this.preview();

    if (!file) {
      return '';
    }

    return preview
      ? this._i18n.t('import.sourceRows', { file: file.name, count: preview.rowCount })
      : file.name;
  });

  private async loadColumns(connectionId: string, table: DatabaseObject): Promise<void> {
    try {
      const columns = await this._store.tableColumns(connectionId, table);

      if (this.table() === table && this.connectionId() === connectionId) {
        this.targetColumns.set(columns.map((column) => column.name));
      }
    } catch {
      // Sin la lista se sigue viendo lo propuesto; solo no se puede corregir.
      this.targetColumns.set([]);
    }
  }

  /**
   * Manda una columna del archivo a otra de la tabla, o a ninguna.
   *
   * Una columna de la tabla solo puede recibir una del archivo: si ya la tenía
   * otra, esa se queda sin destino en vez de escribir dos veces en el mismo sitio.
   */
  protected async setMapping(source: string, target: string): Promise<void> {
    const rows = this.mappingRows();

    if (!rows) {
      return;
    }

    const chosen = target || null;

    this.customMappings.set(
      rows.map((mapping) =>
        mapping.source === source
          ? { source, target: chosen }
          : chosen && mapping.target === chosen
            ? { source: mapping.source, target: null }
            : mapping,
      ),
    );

    await this.analyze();
  }

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;

    this.file.set(input.files?.[0] ?? null);
    this._store.clearImportPreview();
  }

  protected async analyze(): Promise<void> {
    const file = this.file();

    if (!file || this.busy()) {
      return;
    }

    await this._store.previewImport(this.table(), file, this.options(), this.connectionId());
  }

  protected async run(): Promise<void> {
    const file = this.file();

    if (!file || !this.canImport()) {
      return;
    }

    const ok = await this._store.runImport(this.table(), file, this.options(), this.connectionId());

    if (ok) {
      this.close();
    }
  }

  protected close(): void {
    if (this.running()) {
      return;
    }
    this._store.clearImportPreview();
    this.closed.emit();
  }
}
