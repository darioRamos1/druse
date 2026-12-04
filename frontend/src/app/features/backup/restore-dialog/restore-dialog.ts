import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';

import { RestoreRequest } from '../../../core/application-gateway/application-gateway';
import { DesktopHost } from '../../../core/application-gateway/desktop-host';
import { RestoreStore, outcomeLabel } from '../../../core/backup/restore.store';
import { I18nService } from '../../../core/i18n/i18n.service';
import { formatDate, formatNumber } from '../../../core/i18n/locale-format';
import { TranslatePipe } from '../../../core/i18n/translate.pipe';
import { ExplorerNode } from '../../../shared/models/workspace';
import { fileNameOf, looksLikePath } from '../../../shared/util/file-name';
import { FolderPicker } from '../../../shared/ui/folder-picker/folder-picker';
import { Icon } from '../../../shared/ui/icon/icon';
import { OperationProgress } from '../../../shared/ui/operation-progress/operation-progress';
import { OperationSummary } from '../../../shared/ui/operation-summary/operation-summary';
import { DialogFocus } from '../../../shared/a11y/dialog-focus';
import { DialogBackdrop } from '../../../shared/a11y/dialog-backdrop';
import { ActivityRequestService } from '../../../core/jobs/activity-request.service';

/**
 * Aplica un respaldo sobre la base abierta.
 *
 * Es el asistente de respaldo al revés y con una diferencia que lo gobierna
 * todo: **aquí se escribe**. Por eso son dos pasos y no cuatro —se elige el
 * artefacto y se revisa lo que va a pasar— y por eso el segundo enseña, antes
 * que nada, qué tablas del destino se verían afectadas.
 *
 * Cuando algo falla, la pantalla no se limita a decir que falló: dice en qué
 * instrucción, la enseña entera, y ofrece reanudar desde ahí. Es la única forma
 * de que «se paró a mitad» sea una situación de la que se pueda salir.
 */
/**
 * El nombre que se propone para una base nueva a partir de la de origen.
 *
 * Si el origen es un archivo de SQLite, su ruta no sirve de nombre de base en
 * otro servidor: se propone el nombre del archivo sin la extensión.
 */
function proposedName(source: string): string {
  if (!looksLikePath(source)) {
    return source;
  }

  const file = fileNameOf(source);

  return file.replace(/\.(sqlite3?|db3?|s3db)$/i, '') || file;
}

@Component({
  selector: 'app-restore-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DialogBackdrop,
    DialogFocus,
    FolderPicker,
    Icon,
    OperationProgress,
    OperationSummary,
    TranslatePipe,
  ],
  templateUrl: './restore-dialog.html',
  styleUrl: './restore-dialog.scss',
})
export class RestoreDialog {
  private readonly _desktop = inject(DesktopHost);
  private readonly _i18n = inject(I18nService);

  protected readonly store = inject(RestoreStore);

  /** Base sobre la que se restaura. */
  readonly target = input.required<ExplorerNode>();

  readonly sessionId = input.required<string>();

  /** Nombre de la conexión, para decir sin dudas en cuál se restaura. */
  readonly connectionName = input('');

  readonly closed = output<void>();

  protected readonly path = signal('');

  protected readonly outcomeLabel = outcomeLabel;

  /** Dentro del envoltorio hay diálogos del sistema; fuera, el selector propio. */
  protected readonly canChoose = computed(() => this._desktop.isDesktop);

  /** Si está abierto el selector propio, el del navegador. */
  protected readonly picking = signal(false);

  /** Lo que el artefacto dice de sí mismo, cuando ya se ha mirado. */
  protected readonly inspection = this.store.inspection;

  protected readonly canRestore = computed(() => this.inspection()?.canRestore === true);

  /**
   * Cuántas filas tienen hoy las tablas que se sobrescribirían.
   *
   * Se suma porque es el número que hace pensar: «tres tablas» no asusta y
   * «tres tablas con 40.000 filas» sí, y esa es exactamente la diferencia entre
   * avisar y avisar de verdad.
   */
  protected readonly rowsAtRisk = computed(() =>
    (this.inspection()?.collisions ?? []).reduce(
      (total, collision) => total + (collision.rows ?? 0),
      0,
    ),
  );

  /** El aviso de «en {base}, la base abierta», con el nombre en negrita. */
  protected hereParts(target: string) {
    return this._i18n.tParts('restore.hereOpen', { target });
  }

  /** Las filas y los segundos, con los separadores del idioma. */
  protected rows(value: number): string {
    return formatNumber(value);
  }

  protected seconds(milliseconds: number): string {
    return formatNumber(milliseconds / 1000, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  }

  /**
   * La base de origen tal y como se enseña.
   *
   * Un respaldo de SQLite trae la ruta del archivo como «base»; en pantalla vale
   * su nombre (la ruta entera va en el `title`, ver `sourceTitle`).
   */
  protected sourceLabel(database: string | null | undefined): string {
    return database ? (looksLikePath(database) ? fileNameOf(database) : database) : '—';
  }

  /** La ruta completa cuando se acortó, para quien la quiera ver; si no, nada. */
  protected sourceTitle(database: string | null | undefined): string | null {
    return database && looksLikePath(database) ? database : null;
  }

  /** Cuándo se hizo el respaldo, en el idioma elegido. */
  protected made(value: string): string {
    return formatDate(value, { dateStyle: 'medium', timeStyle: 'short' });
  }

  /** Elige el artefacto con el diálogo del sistema. */
  protected async choose(folder: boolean): Promise<void> {
    if (!this._desktop.isDesktop) {
      return;
    }

    const chosen = await this._desktop.chooseRestoreSource(folder);

    if (chosen) {
      await this.use(chosen);
    }
  }

  /**
   * Dónde abrir el selector: la carpeta de lo último que se escribió.
   *
   * Quien vuelve a restaurar suele hacerlo desde el mismo sitio, y empezar otra
   * vez en «Este equipo» obligaría a rehacer el camino entero.
   */
  protected readonly pickerStart = computed(() => {
    const separator = Math.max(this.path().lastIndexOf('/'), this.path().lastIndexOf('\\'));

    return separator > 0 ? this.path().slice(0, separator) : null;
  });

  /** Toma la ruta elegida y la mira en el acto: es lo que se iba a hacer. */
  protected async use(path: string): Promise<void> {
    this.picking.set(false);
    this.path.set(path);

    await this.inspect();
  }

  protected inspect(): Promise<void> {
    return this.store.inspect(this.sessionId(), this.path().trim());
  }

  // --- Dónde se restaura ----------------------------------------------------

  /** `here` es la base abierta; `new` es traerse el respaldo a una que no está. */
  protected readonly destination = signal<'here' | 'new'>('here');

  /** Nombre de la base nueva, propuesto con el que traiga el respaldo. */
  protected readonly newDatabase = signal('');

  constructor() {
    // Al mirar un artefacto se propone el nombre de la base de la que salió:
    // quien copia una base a otro servidor casi siempre la quiere llamar igual.
    effect(() => {
      const source = this.inspection()?.sourceDatabase;

      untracked(() => {
        if (source && this.newDatabase().trim().length === 0) {
          this.newDatabase.set(proposedName(source));
        }
      });
    });
  }

  /** Si el nombre escrito ya está cogido en este servidor. */
  protected readonly nameTaken = computed(() => {
    const name = this.newDatabase().trim().toLowerCase();

    return (
      name.length > 0 &&
      (this.inspection()?.databases ?? []).some((database) => database.toLowerCase() === name)
    );
  });

  /**
   * Lo que impide lanzar, cuando se ha pedido una base nueva.
   *
   * No se restaura dentro de una base que ya existe: quien pide «tráemela a una
   * base nueva» está copiando, y encontrarse con que ha escrito encima de otra
   * cosa no es un matiz.
   */
  protected readonly destinationProblem = computed(() => {
    if (this.destination() === 'here') {
      return null;
    }

    if (this.newDatabase().trim().length === 0) {
      return this._i18n.t('restore.newDatabaseMissing');
    }

    return this.nameTaken()
      ? this._i18n.t('restore.newDatabaseTaken', { name: this.newDatabase().trim() })
      : null;
  });

  protected readonly canLaunch = computed(
    () => this.canRestore() && this.destinationProblem() === null,
  );

  /**
   * Por qué no se puede restaurar todavía.
   *
   * Un botón apagado sin motivo se lee como una avería: quien lo mira no sabe si
   * le falta hacer algo o si Druse está roto. Y el motivo más común es el menos
   * evidente —hay que mirar el respaldo antes— porque es una decisión de
   * seguridad, no un paso de más: lo que se aplica tiene que ser lo que se vio.
   */
  protected readonly launchBlocker = computed(() => {
    if (this.canLaunch()) {
      return null;
    }

    if (!this.canRestore()) {
      return this.inspection() === null
        ? this._i18n.t('restore.blockedInspect')
        : this._i18n.t('restore.blockedRejected');
    }

    return this.destinationProblem();
  });

  /** Lo que se manda al proceso local: la base nueva solo si se pidió una. */
  /** El archivo y lo que trae. */
  protected readonly recapSource = computed(() => {
    const found = this.inspection();

    return this._i18n.t('restore.recapSource', {
      file: this.path().trim(),
      database: this.sourceLabel(found?.manifest?.database ?? found?.sourceDatabase),
      count: found?.tables.length ?? 0,
    });
  });

  /** Conexión y base receptoras, la nueva marcada como tal. */
  protected readonly recapTarget = computed(() => {
    const database =
      this.destination() === 'new'
        ? this._i18n.t('restore.recapNewDatabase', { name: this.newDatabase().trim() })
        : this.target().label;

    return [this.connectionName(), database].filter((part) => !!part).join(' › ');
  });

  protected readonly recapEffect = computed(() => {
    const found = this.inspection();

    if (this.destination() === 'new') {
      return this._i18n.t('restore.effectNew', {
        name: this.newDatabase().trim(),
        target: this.target().label,
      });
    }

    const collisions = found?.collisions.length ?? 0;

    if (collisions === 0) {
      return this._i18n.t('restore.effectCreate', { count: found?.tables.length ?? 0 });
    }

    // Lo mismo que dice el aviso de las que ya existen: no se borran, se choca.
    return this._i18n.t('restore.effectCollide', {
      count: collisions,
      target: this.target().label,
    });
  });

  private request(): RestoreRequest {
    return {
      sessionId: this.sessionId(),
      path: this.path().trim(),
      newDatabase: this.destination() === 'new' ? this.newDatabase().trim() : undefined,
    };
  }

  protected run(): Promise<void> {
    return this.store.start(this.request());
  }

  /** Sigue desde donde se paró, sin repetir lo aplicado. */
  protected resume(): Promise<void> {
    return this.store.resume(this.request());
  }

  protected cancel(): Promise<void> {
    return this.store.cancel();
  }

  /** Vuelve a elegir artefacto sin cerrar el diálogo. */
  /**
   * Vuelve a la revisión sin soltar nada: archivo, destino y nombre siguen
   * elegidos. Se vuelve a inspeccionar porque lo que había en el destino puede
   * haber cambiado con el intento.
   */
  protected async backToReview(): Promise<void> {
    this.store.dismiss();
    await this.inspect();
  }

  protected another(): void {
    this.store.dismiss();
    this.store.clear();
    this.path.set('');
  }

  /**
   * Cierra el asistente **sin parar la restauración**.
   *
   * El trabajo sigue en el proceso local, igual que en el respaldo.
   */
  private readonly _activity = inject(ActivityRequestService);

  /** Cierra el asistente y abre Actividad con este trabajo marcado; no lo para. */
  protected showInActivity(): void {
    this._activity.open(this.store.progress()?.id ?? null);
    this.close();
  }

  protected close(): void {
    this.closed.emit();
  }

  protected dismiss(): void {
    this.store.dismiss();
    this.closed.emit();
  }

  protected async copyReport(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.store.report());
    } catch {
      // Sin portapapeles el texto sigue a la vista para copiarlo a mano.
    }
  }
}
