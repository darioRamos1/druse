import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ApplicationGateway } from '../../../core/application-gateway/application-gateway';
import { FileSaveService } from '../../../core/files/file-save.service';
import { I18nService, LocaleOption } from '../../../core/i18n/i18n.service';
import { Locale } from '../../../core/i18n/locale';
import { TranslatePipe } from '../../../core/i18n/translate.pipe';
import { ThemeService } from '../../../core/theme/theme.service';
import {
  BackgroundFit,
  BackgroundTarget,
  EditorBackground,
  DEFAULT_APPEARANCE,
  DEFAULT_BACKGROUND,
  DEFAULT_GRID,
  EDITOR_FONT_SIZES,
  GRID_FONT_SIZES,
  GridAppearance,
  GridColorKey,
  MAX_BACKGROUND_OPACITY,
  MAX_BACKGROUND_SCALE,
  MAX_SCALE,
  MIN_BACKGROUND_SCALE,
  MIN_SCALE,
  ThemeName,
  isDefaultGrid,
} from '../../../core/theme/appearance';
import { Icon } from '../../../shared/ui/icon/icon';
import { GridPreview } from '../grid-preview/grid-preview';
import { UpdateService } from '../../../core/update/update.service';
import { DialogFocus } from '../../../shared/a11y/dialog-focus';
import { DialogBackdrop } from '../../../shared/a11y/dialog-backdrop';
import { PrivacyNotice } from '../../../shared/privacy/privacy-notice';
import { formatDate } from '../../../core/i18n/locale-format';
import { RELEASE_NOTES } from '../../../core/whats-new/release-notes';
import { fold } from '../../../shared/util/text-match';

/**
 * Colores de acento propuestos.
 *
 * Existen porque un selector de color en blanco es una pregunta difícil: casi
 * nadie sabe qué azul quiere hasta que lo ve al lado de otros. El primero es el
 * del mockup, así que la lista siempre incluye el punto de partida.
 */
const ACCENTS: readonly { readonly name: string; readonly value: string }[] = [
  { name: 'settings.color.indigo', value: '#6c8bff' },
  { name: 'settings.color.violet', value: '#9a7cff' },
  { name: 'settings.color.turquoise', value: '#2fb8b0' },
  { name: 'settings.color.green', value: '#3ddc97' },
  { name: 'settings.color.amber', value: '#f0b429' },
  { name: 'settings.color.coral', value: '#f2686b' },
  { name: 'settings.color.pink', value: '#f472b6' },
];

/**
 * Tintes del decorado.
 *
 * Son los mismos matices que los acentos pero muy poco saturados, porque lo que
 * se tiñe aquí es el fondo de toda la ventana: al 30 % de saturación un azul es
 * un panel azulado, y al 90 % es una pantalla de discoteca.
 */
const TINTS: readonly { readonly name: string; readonly value: string }[] = [
  { name: 'settings.color.neutral', value: '#808080' },
  { name: 'settings.color.blue', value: '#5b7bb8' },
  { name: 'settings.color.violet', value: '#7f6fb0' },
  { name: 'settings.color.green', value: '#5b9c7f' },
  { name: 'settings.color.sand', value: '#a89272' },
  { name: 'settings.color.plum', value: '#a3708f' },
];

/**
 * El SQL de mentira de la miniatura.
 *
 * Anchos y clases inventados a mano en vez de texto de verdad: lo que hay que
 * juzgar es si el color se distingue del fondo, y para eso una barra dice lo
 * mismo que una palabra sin obligar a traducir nada ni a elegir una consulta de
 * ejemplo que después no se parezca a la del usuario.
 */
interface PreviewToken {
  readonly kind: string;
  /** Ancho en porcentaje de la línea, para que parezca código y no un pentagrama. */
  readonly width: number;
}

const PREVIEW_LINES: readonly (readonly PreviewToken[])[] = [
  [
    { kind: 'keyword', width: 16 },
    { kind: 'name', width: 12 },
    { kind: 'name', width: 18 },
    { kind: 'call', width: 14 },
  ],
  [
    { kind: 'keyword', width: 11 },
    { kind: 'name', width: 26 },
  ],
  [
    { kind: 'keyword', width: 14 },
    { kind: 'name', width: 15 },
    { kind: 'string', width: 10 },
    { kind: 'keyword', width: 8 },
    { kind: 'number', width: 9 },
  ],
  [{ kind: 'comment', width: 34 }],
];

/**
 * La zona donde queda un encuadre, para elegir su frase.
 *
 * Solo la zona: la frase entera sale del catálogo. Antes se armaba aquí con
 * trozos —«pegada a» + «la izquierda»—, y eso no se puede traducir.
 */
function corner(x: number, y: number): { h: string; v: string } {
  return {
    h: x < 34 ? 'left' : x > 66 ? 'right' : 'center',
    v: y < 34 ? 'top' : y > 66 ? 'bottom' : 'middle',
  };
}

const FITS: readonly {
  readonly value: BackgroundFit;
  readonly label: string;
  readonly hint: string;
}[] = [
  {
    value: 'cover',
    label: 'settings.background.fit.cover',
    hint: 'settings.background.fit.coverHint',
  },
  {
    value: 'contain',
    label: 'settings.background.fit.contain',
    hint: 'settings.background.fit.containHint',
  },
  {
    value: 'tile',
    label: 'settings.background.fit.tile',
    hint: 'settings.background.fit.tileHint',
  },
  {
    value: 'scale',
    label: 'settings.background.fit.scale',
    hint: 'settings.background.fit.scaleHint',
  },
];

/**
 * Los colores de la cuadrícula, con el token del tema que usan si nadie elige.
 *
 * El token hace falta para enseñar en el selector el color de partida: un
 * selector de color no puede estar vacío, y abrirlo en negro haría creer que
 * ese es el que hay puesto.
 */
const GRID_COLORS: readonly {
  readonly key: GridColorKey;
  readonly label: string;
  readonly token: string;
}[] = [
  {
    key: 'headerBackground',
    label: 'settings.grid.color.headerBackground',
    token: '--dr-surface-grid-header',
  },
  { key: 'headerText', label: 'settings.grid.color.headerText', token: '--dr-text-tertiary' },
  { key: 'lines', label: 'settings.grid.color.lines', token: '--dr-border-input' },
  { key: 'text', label: 'settings.grid.color.text', token: '--dr-text-muted' },
  { key: 'number', label: 'settings.grid.color.number', token: '--dr-info' },
  { key: 'timestamp', label: 'settings.grid.color.timestamp', token: '--dr-text-tertiary' },
  { key: 'boolean', label: 'settings.grid.color.boolean', token: '--dr-success' },
  { key: 'null', label: 'settings.grid.color.null', token: '--dr-text-disabled' },
];

/** Lee el color que da un token del tema, en el hexadecimal que pide el selector. */
function resolveToken(token: string): string {
  try {
    const probe = document.createElement('span');
    probe.style.color = `var(${token})`;
    probe.style.display = 'none';
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();

    const [r, g, b] = (value.match(/[\d.]+/g) ?? []).map(Number);

    return [r, g, b].every(Number.isFinite)
      ? '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
      : '#808080';
  } catch {
    return '#808080';
  }
}

/**
 * Un ajuste que se puede encontrar escribiendo.
 *
 * El título es el de la pantalla, para que lo que se lee en la lista sea lo
 * mismo que se verá al llegar; las palabras clave son aparte porque la gente
 * busca por lo que quiere hacer («letra», «zoom», «logs») y no por el nombre
 * que le dio quien escribió la interfaz.
 */
interface SettingsEntry {
  readonly id: string;
  /** La pestaña donde vive; `null` si está fuera de las pestañas (el pie). */
  readonly section: SettingsSection | null;
  readonly title: string;
  readonly keywords: string;
  /** El elemento al que se lleva al elegirlo. */
  readonly target: string;
}

/** Un resultado ya listo para pintar. */
interface SettingsMatch {
  readonly entry: SettingsEntry;
  readonly title: string;
  readonly where: string;
}

/**
 * El índice, en el orden en que desempatan las coincidencias: con el mismo
 * peso sale antes el ajuste más usado (el tamaño de letra antes que el tipo).
 */
const SETTINGS_INDEX: readonly SettingsEntry[] = [
  {
    id: 'language',
    section: 'appearance',
    title: 'settings.language.title',
    keywords: 'settings.search.keywords.language',
    target: 'settings-item-language',
  },
  {
    id: 'theme',
    section: 'appearance',
    title: 'settings.theme.title',
    keywords: 'settings.search.keywords.theme',
    target: 'settings-item-theme',
  },
  {
    id: 'scale',
    section: 'appearance',
    title: 'settings.search.title.scale',
    keywords: 'settings.search.keywords.scale',
    target: 'settings-item-scale',
  },
  {
    id: 'accent',
    section: 'appearance',
    title: 'settings.accent.title',
    keywords: 'settings.search.keywords.accent',
    target: 'settings-item-accent',
  },
  {
    id: 'tint',
    section: 'appearance',
    title: 'settings.tint.title',
    keywords: 'settings.search.keywords.tint',
    target: 'settings-item-tint',
  },
  {
    id: 'editorFont',
    section: 'editor',
    title: 'settings.font.title',
    keywords: 'settings.search.keywords.editorFont',
    target: 'settings-item-editor-font',
  },
  {
    id: 'editorBackground',
    section: 'editor',
    title: 'settings.background.title',
    keywords: 'settings.search.keywords.editorBackground',
    target: 'settings-item-editor-background',
  },
  {
    id: 'gridFontSize',
    section: 'results',
    title: 'settings.grid.title',
    keywords: 'settings.search.keywords.gridFontSize',
    target: 'settings-item-grid-font-size',
  },
  {
    id: 'gridFont',
    section: 'results',
    title: 'settings.grid.fontGroup',
    keywords: 'settings.search.keywords.gridFont',
    target: 'settings-item-grid-font',
  },
  {
    id: 'gridZebra',
    section: 'results',
    title: 'settings.grid.zebra',
    keywords: 'settings.search.keywords.gridZebra',
    target: 'settings-item-grid-zebra',
  },
  {
    id: 'gridColors',
    section: 'results',
    title: 'settings.grid.colors.title',
    keywords: 'settings.search.keywords.gridColors',
    target: 'settings-item-grid-colors',
  },
  {
    id: 'gridBackground',
    section: 'results',
    title: 'settings.grid.background.title',
    keywords: 'settings.search.keywords.gridBackground',
    target: 'settings-item-grid-background',
  },
  {
    id: 'privacy',
    section: 'privacy',
    title: 'settings.section.privacy',
    keywords: 'settings.search.keywords.privacy',
    target: 'settings-item-privacy',
  },
  {
    id: 'whatsNew',
    section: 'whatsNew',
    title: 'settings.section.whatsNew',
    keywords: 'settings.search.keywords.whatsNew',
    target: 'settings-item-whats-new',
  },
  {
    id: 'updates',
    section: 'about',
    title: 'settings.about.check',
    keywords: 'settings.search.keywords.updates',
    target: 'settings-item-updates',
  },
  {
    id: 'diagnostics',
    section: 'about',
    title: 'settings.diagnostics.save',
    keywords: 'settings.search.keywords.diagnostics',
    target: 'settings-item-diagnostics',
  },
  {
    id: 'license',
    section: 'about',
    title: 'settings.license.title',
    keywords: 'settings.search.keywords.license',
    target: 'settings-item-license',
  },
  {
    id: 'resetAppearance',
    section: null,
    title: 'settings.resetAppearance',
    keywords: 'settings.search.keywords.resetAppearance',
    target: 'settings-item-reset-appearance',
  },
];

/**
 * Palabras que no distinguen un ajuste de otro.
 *
 * Sin quitarlas, «letra de resultados» exigiría que «de» apareciera en los
 * textos, y eso depende de cómo esté redactado cada título en cada idioma.
 */
const STOP_WORDS = new Set([
  'de',
  'del',
  'la',
  'las',
  'el',
  'los',
  'un',
  'una',
  'y',
  'en',
  'para',
  'con',
  'the',
  'of',
  'a',
  'an',
  'to',
  'for',
  'and',
  'in',
  'my',
]);

/** Lo escrito en palabras útiles; si todas son vacías, se respetan tal cual. */
function searchWords(raw: string): string[] {
  const all = fold(raw)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const useful = all.filter((word) => !STOP_WORDS.has(word));

  return useful.length ? useful : all;
}

/** Lo que cuesta al foco encontrar el primer control de un bloque. */
const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** Cuánto dura el realce del ajuste al que se llega, en ms. */
const FOUND_MS = 1800;

export type SettingsSection =
  'appearance' | 'editor' | 'results' | 'privacy' | 'whatsNew' | 'about';

/** Preferencias agrupadas por lo que se quiere ajustar. */
@Component({
  selector: 'app-settings-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogBackdrop, DialogFocus, GridPreview, Icon, PrivacyNotice, TranslatePipe],
  templateUrl: './settings-dialog.html',
  styleUrl: './settings-dialog.scss',
})
export class SettingsDialog {
  /** La sección con la que se abre; tras una actualización, las novedades. */
  readonly initialSection = input<SettingsSection>('appearance');

  protected readonly section = linkedSignal<SettingsSection>(() => this.initialSection());
  protected readonly sections: readonly { id: SettingsSection; label: string }[] = [
    { id: 'appearance', label: 'settings.section.appearance' },
    { id: 'editor', label: 'settings.section.editor' },
    { id: 'results', label: 'settings.section.results' },
    { id: 'privacy', label: 'settings.section.privacy' },
    { id: 'whatsNew', label: 'settings.section.whatsNew' },
    { id: 'about', label: 'settings.section.about' },
  ];
  private readonly body = viewChild<ElementRef<HTMLElement>>('body');
  private readonly _host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly _injector = inject(Injector);
  private _foundTimer: ReturnType<typeof setTimeout> | null = null;

  /** Lo escrito en el buscador de ajustes. */
  protected readonly query = signal('');
  protected readonly searching = computed(() => this.query().trim().length > 0);

  /**
   * Los ajustes que casan con la búsqueda, el que mejor casa primero.
   *
   * Hacen falta todas las palabras. Una palabra en el título pesa más que una
   * en la sección o en las palabras clave: así «letra de resultados» pone el
   * tamaño de letra por delante de, por ejemplo, los colores de los resultados.
   * Lee `locale()` para recalcular si se cambia de idioma con la lista abierta.
   */
  protected readonly results = computed<readonly SettingsMatch[]>(() => {
    this.locale();
    const words = searchWords(this.query());

    if (!words.length) return [];

    const found: { match: SettingsMatch; score: number }[] = [];

    for (const entry of SETTINGS_INDEX) {
      const title = this._i18n.t(entry.title);
      const where = this._i18n.t(
        entry.section
          ? this.sections.find((item) => item.id === entry.section)!.label
          : 'settings.title',
      );
      const foldedTitle = fold(title);
      const rest = fold(`${where} ${this._i18n.t(entry.keywords)}`);
      let score = 0;

      for (const word of words) {
        if (foldedTitle.includes(word)) score += 3;
        else if (rest.includes(word)) score += 1;
        else {
          score = -1;
          break;
        }
      }

      if (score > 0) found.push({ match: { entry, title, where }, score });
    }

    // `sort` es estable: con el mismo peso manda el orden del índice.
    return found.sort((a, b) => b.score - a.score).map((item) => item.match);
  });

  protected onSearchInput(value: string): void {
    this.query.set(value);
  }

  /**
   * Escape con texto vacía la búsqueda en vez de cerrar el diálogo.
   *
   * El diálogo cierra con `document:keydown.escape`; el evento llega ahí
   * burbujeando desde el campo, así que se corta aquí. Con el campo vacío no se
   * toca: Escape vuelve a cerrar, que es lo que se espera.
   */
  protected onSearchEscape(event: Event, input: HTMLInputElement): void {
    if (!this.searching()) return;

    event.stopPropagation();
    event.preventDefault();
    this.query.set('');
    input.value = '';
    input.focus();
  }

  protected onSearchKeydown(event: KeyboardEvent, input: HTMLInputElement): void {
    if (event.key === 'ArrowDown' && this.searching()) {
      const first = this._host.nativeElement.querySelector<HTMLButtonElement>('.search-result');

      if (first) {
        event.preventDefault();
        first.focus();
      }
    } else if (event.key === 'Enter' && this.searching()) {
      const first = this.results()[0];

      if (first) {
        event.preventDefault();
        this.openResult(first.entry, input);
      }
    }
  }

  /** Flechas entre resultados; subir desde el primero devuelve al campo. */
  protected onResultKeydown(event: KeyboardEvent, input: HTMLInputElement): void {
    const buttons = Array.from(
      this._host.nativeElement.querySelectorAll<HTMLButtonElement>('.search-result'),
    );
    const at = buttons.indexOf(event.target as HTMLButtonElement);

    if (at < 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      buttons[Math.min(at + 1, buttons.length - 1)].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      (at === 0 ? input : buttons[at - 1]).focus();
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      this.query.set('');
      input.value = '';
      input.focus();
    }
  }

  /**
   * Lleva al ajuste elegido: vacía la búsqueda, abre su pestaña, lo desplaza a
   * la vista, lo realza un momento y deja el foco en su primer control.
   *
   * Se espera al siguiente pintado porque el panel destino sigue oculto hasta
   * que Angular lo muestra, y un elemento oculto no admite foco ni scroll.
   */
  protected openResult(entry: SettingsEntry, input?: HTMLInputElement): void {
    this.query.set('');
    if (input) input.value = '';
    if (entry.section) this.selectSection(entry.section);

    afterNextRender(
      () => {
        const target = this._host.nativeElement.querySelector<HTMLElement>(`#${entry.target}`);

        if (!target) return;

        target.scrollIntoView?.({ block: 'center' });
        this._highlight(target);

        const control = target.matches(FOCUSABLE)
          ? target
          : target.querySelector<HTMLElement>(FOCUSABLE);

        if (control) {
          control.focus();
        } else {
          // Un bloque solo de texto (privacidad, novedades) no tiene controles.
          target.tabIndex = -1;
          target.focus();
        }
      },
      { injector: this._injector },
    );
  }

  private _highlight(target: HTMLElement): void {
    this._host.nativeElement.querySelector('.is-found')?.classList.remove('is-found');
    if (this._foundTimer) clearTimeout(this._foundTimer);
    // Quitar y volver a poner la clase en el mismo ciclo no reinicia la animación.
    void target.offsetWidth;
    target.classList.add('is-found');
    this._foundTimer = setTimeout(() => target.classList.remove('is-found'), FOUND_MS);
  }

  protected selectSection(section: SettingsSection): void {
    this.section.set(section);
    const body = this.body()?.nativeElement;
    if (body) body.scrollTop = 0;
  }

  protected onSectionKeydown(event: KeyboardEvent, index: number): void {
    const count = this.sections.length;
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? count - 1
          : event.key === 'ArrowRight'
            ? (index + 1) % count
            : event.key === 'ArrowLeft'
              ? (index - 1 + count) % count
              : null;
    if (next === null) return;
    event.preventDefault();
    this.selectSection(this.sections[next].id);
    (event.currentTarget as HTMLElement).parentElement
      ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      [next]?.focus();
  }

  private readonly _themes = inject(ThemeService);
  private readonly _i18n = inject(I18nService);

  protected readonly locale = this._i18n.locale;

  /** Los idiomas que se pueden elegir; llegan en cuanto se leen sus catálogos. */
  protected readonly locales = signal<readonly LocaleOption[]>([]);

  /** El elegido, si está a medias: se avisa de qué pasa con lo que falta. */
  protected readonly incompleteLocale = computed(
    () => this.locales().find((option) => option.id === this.locale() && !option.complete) ?? null,
  );

  protected setLocale(locale: Locale): void {
    void this._i18n.setLocale(locale);
  }
  protected readonly updates = inject(UpdateService);

  private readonly _gateway = inject(ApplicationGateway);
  private readonly _files = inject(FileSaveService);

  protected readonly savingDiagnostics = signal(false);
  protected readonly diagnosticsMessage = signal<string | null>(null);

  /**
   * Pide el paquete de diagnóstico y lo guarda donde diga el usuario.
   *
   * Se dice **dónde quedó**, por lo mismo que al exportar un resultado: sin la
   * ruta, «guardado» no ayuda a encontrarlo, que es justo lo que hace falta para
   * poder adjuntarlo.
   */
  protected async saveDiagnostics(): Promise<void> {
    this.savingDiagnostics.set(true);
    this.diagnosticsMessage.set(null);

    try {
      const paquete = await firstValueFrom(this._gateway.getDiagnostics());
      const nombre = `druse-diagnostico-${new Date().toISOString().slice(0, 10)}.zip`;
      const resultado = await this._files.save(nombre, paquete);

      this.diagnosticsMessage.set(
        resultado.saved
          ? resultado.path
            ? this._i18n.t('settings.diagnostics.savedAt', { path: resultado.path })
            : this._i18n.t('settings.diagnostics.savedDownloads')
          : null,
      );
    } catch {
      this.diagnosticsMessage.set(this._i18n.t('settings.diagnostics.failed'));
    } finally {
      this.savingDiagnostics.set(false);
    }
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this._foundTimer) clearTimeout(this._foundTimer);
    });
    void this.updates.initialize();
    void this._i18n.options().then((options) => this.locales.set(options));
  }

  /**
   * Activa o desactiva la búsqueda automática.
   *
   * Es el único ajuste de esta ventana que cambia si Druse abre una conexión por
   * su cuenta, y por eso se aplica en cuanto se marca: dejarlo pendiente de un
   * botón «Aplicar» dejaría la duda de si llegó a valer.
   *
   * Sale por un evento, como el resto de ajustes del área de trabajo: quien lo
   * recuerda es el store, no la ventana que lo enseña.
   */
  protected toggleAutoCheck(event: Event): void {
    this.autoUpdateCheckChange.emit((event.target as HTMLInputElement).checked);
  }

  /**
   * Proporción del editor de verdad.
   *
   * La miniatura la copia porque el recorte de una imagen depende de la forma
   * del hueco: una previsualización cuadrada de un editor apaisado enseñaría un
   * encuadre que después no se ve.
   */
  readonly editorRatio = input('16 / 9');

  /** Si Druse debe buscar actualizaciones al abrirse. */
  readonly autoUpdateCheckChange = output<boolean>();

  readonly closed = output<void>();

  /** Qué salió mal al elegir una imagen, para decirlo donde se pidió. */
  protected readonly problem = signal<string | null>(null);
  protected readonly gridProblem = signal<string | null>(null);
  protected readonly choosingBackground = signal(false);

  protected readonly accents = ACCENTS;
  protected readonly tints = TINTS;
  protected readonly fits = FITS;
  protected readonly maxOpacity = MAX_BACKGROUND_OPACITY;
  protected readonly fontSizes = EDITOR_FONT_SIZES;
  protected readonly minScale = MIN_SCALE;
  protected readonly maxScale = MAX_SCALE;
  protected readonly minBackgroundScale = MIN_BACKGROUND_SCALE;
  protected readonly maxBackgroundScale = MAX_BACKGROUND_SCALE;

  protected readonly appearance = this._themes.appearance;
  protected readonly theme = this._themes.theme;

  /** El color que enseña el selector: el elegido, o el del tema si no hay ninguno. */
  protected readonly accentValue = computed(
    () => this.appearance().accent ?? (this.theme() === 'light' ? '#4a67e8' : '#6c8bff'),
  );

  protected readonly tintValue = computed(() => this.appearance().tint ?? '#5b7bb8');

  protected readonly background = computed(() => this.appearance().background);

  protected setTheme(theme: ThemeName): void {
    void this._themes.set(theme);
  }

  protected setAccent(accent: string): void {
    void this._themes.update({ accent });
  }

  protected setTint(tint: string): void {
    void this._themes.update({ tint });
  }

  /** Vuelve al color del tema, que no es lo mismo que elegir ese color. */
  protected clearAccent(): void {
    void this._themes.update({ accent: null });
  }

  protected clearTint(): void {
    void this._themes.update({ tint: null });
  }

  protected async chooseBackground(target: BackgroundTarget = 'editor'): Promise<void> {
    if (this.choosingBackground()) return;
    const problem = target === 'editor' ? this.problem : this.gridProblem;
    problem.set(null);
    this.choosingBackground.set(true);

    try {
      await this._themes.chooseBackground(target);
    } catch (error) {
      problem.set(
        error instanceof Error ? error.message : this._i18n.t('settings.background.unusable'),
      );
    } finally {
      this.choosingBackground.set(false);
    }
  }

  protected clearBackground(target: BackgroundTarget = 'editor'): void {
    (target === 'editor' ? this.problem : this.gridProblem).set(null);
    void this._themes.clearBackground(target);
  }

  protected setScale(value: string): void {
    const scale = Number.parseInt(value, 10);

    if (Number.isFinite(scale)) {
      void this._themes.update({ scale });
    }
  }

  protected setEditorFontSize(editorFontSize: number): void {
    void this._themes.update({ editorFontSize });
  }

  protected readonly grid = computed(() => this.appearance().grid);
  protected readonly gridFontSizes = GRID_FONT_SIZES;
  protected readonly gridColors = GRID_COLORS;
  protected readonly gridCustomized = computed(() => !isDefaultGrid(this.grid()));

  /**
   * El color que enseña cada selector: el elegido, o el que pone el tema.
   *
   * Depende del tema y del tono porque los dos cambian lo que resuelve el token;
   * leerlo una sola vez dejaría el selector con el color del tema de antes.
   */
  protected readonly gridColorValues = computed(() => {
    this.theme();
    this.appearance().tint;
    const colors = this.grid().colors;

    return Object.fromEntries(
      GRID_COLORS.map(({ key, token }) => [key, colors[key] ?? resolveToken(token)]),
    ) as Record<GridColorKey, string>;
  });

  protected setGrid(changes: Partial<GridAppearance>): void {
    void this._themes.update({ grid: { ...this.grid(), ...changes } });
  }

  /** `null` devuelve ese color al del tema. */
  protected setGridColor(key: GridColorKey, value: string | null): void {
    this.setGrid({ colors: { ...this.grid().colors, [key]: value } });
  }

  protected readonly gridSizeIsDefault = computed(
    () => this.grid().fontSize === DEFAULT_GRID.fontSize,
  );

  /** Solo la letra: `resetGrid` borraría también el fondo y los colores. */
  protected resetGridSize(): void {
    this.setGrid({ fontSize: DEFAULT_GRID.fontSize });
  }

  protected resetGrid(): void {
    this.gridProblem.set(null);
    void this._themes.resetGrid();
  }

  protected setGridBackground(changes: Partial<EditorBackground>): void {
    const background = this.grid().background;
    if (background) this.setGrid({ background: { ...background, ...changes } });
  }

  protected centerGridBackground(): void {
    const { scale, x, y } = DEFAULT_BACKGROUND;
    this.setGridBackground({ scale, x, y });
  }

  /**
   * Mueve el encuadre en un solo eje.
   *
   * Los dos controles llaman aquí con el otro eje en `null` para no pisarse: si
   * cada uno escribiera la posición entera, arrastrar el horizontal devolvería
   * el vertical a donde estaba al empezar.
   */
  protected setPosition(x: string | null, y: string | null): void {
    const background = this.background();

    if (!background) {
      return;
    }

    void this._themes.update({
      background: {
        ...background,
        x: x === null ? background.x : Number.parseInt(x, 10),
        y: y === null ? background.y : Number.parseInt(y, 10),
      },
    });
  }

  protected setBackgroundScale(value: string): void {
    const background = this.background();
    const scale = Number.parseInt(value, 10);

    if (background && Number.isFinite(scale)) {
      void this._themes.update({ background: { ...background, scale } });
    }
  }

  /** Deshace el encuadre sin quitar la imagen, para cuando uno se pierde arrastrando. */
  protected centerBackground(): void {
    const background = this.background();

    if (background) {
      void this._themes.update({
        background: {
          ...background,
          scale: DEFAULT_BACKGROUND.scale,
          x: DEFAULT_BACKGROUND.x,
          y: DEFAULT_BACKGROUND.y,
        },
      });
    }
  }

  protected setOpacity(value: string): void {
    const background = this.background();
    const opacity = Number.parseInt(value, 10);

    if (background && Number.isFinite(opacity)) {
      void this._themes.update({ background: { ...background, opacity } });
    }
  }

  protected setFit(fit: BackgroundFit): void {
    const background = this.background();

    if (background) {
      void this._themes.update({ background: { ...background, fit } });
    }
  }

  protected reset(): void {
    this.problem.set(null);
    void this._themes.reset();
  }

  /** Líneas de código de mentira para la miniatura, con la pinta de una consulta. */
  protected readonly previewLines = PREVIEW_LINES;

  /**
   * Dónde queda la imagen, dicho con palabras.
   *
   * Dos porcentajes no se leen de un vistazo, y el encuadre es justo el ajuste
   * que uno hace mirando y no calculando.
   */
  protected readonly framing = computed(() => {
    const background = this.background();

    if (!background) {
      return '';
    }

    const position = this._i18n.t(
      'settings.background.position',
      corner(background.x, background.y),
    );

    return this._i18n.t('settings.background.framing', {
      fit: background.fit,
      scale: background.scale,
      position,
    });
  });

  /**
   * La variante, por su identificador y no por la etiqueta que manda la
   * aplicación de escritorio: esa llega en español.
   *
   * i18n-keys: settings.about.variant.*
   */
  protected readonly variantLabel = computed(() => {
    const info = this.updates.info();
    const key = `settings.about.variant.${info?.variant ?? ''}`;

    return this._i18n.has(key) ? this._i18n.t(key) : (info?.variantLabel ?? '');
  });

  /** En el navegador no hay versión instalada: se dice que es la de desarrollo. */
  protected readonly appVersion = computed(() => {
    const info = this.updates.info();

    return info?.variant === 'web'
      ? this._i18n.t('settings.about.devVersion')
      : (info?.version ?? '');
  });

  /**
   * Por qué no hay actualizaciones. En el navegador lo dice la interfaz; en la
   * aplicación de escritorio lo manda Rust, todavía en español (fase 2).
   */
  protected readonly disabledReason = computed(() => {
    const info = this.updates.info();

    return info?.variant === 'web'
      ? this._i18n.t('settings.about.webUpdates')
      : (info?.updatesDisabledReason ?? '');
  });

  /**
   * Lo que trajo cada versión, con la fecha en el idioma elegido.
   *
   * La fecha se lee a mediodía: a medianoche en UTC, al oeste de Greenwich se
   * pintaría el día anterior.
   */
  protected readonly releaseNotes = computed(() => {
    this.locale();

    return RELEASE_NOTES.map((note) => ({
      ...note,
      dateLabel: formatDate(`${note.date}T12:00:00`, { dateStyle: 'long' }),
    }));
  });

  /** Los dos párrafos de la licencia, con sus nombres de archivo dentro. */
  protected readonly licenseGrant = computed(() =>
    this._i18n.tParts('settings.license.grant', { copyright: 'api/COPYRIGHT-Druse.txt' }),
  );

  protected readonly licenseWarranty = computed(() =>
    this._i18n.tParts('settings.license.warranty', {
      license: 'api/LICENSE-Druse.txt',
      url: 'https://www.gnu.org/licenses/gpl-3.0.html',
      notices: 'api/THIRD_PARTY_NOTICES-Druse.md',
    }),
  );

  /** Si hay algo que restablecer; sin esto el botón mentiría estando siempre activo. */
  protected readonly customized = computed(() => {
    const appearance = this.appearance();

    return !!(
      appearance.accent ||
      appearance.tint ||
      appearance.background ||
      !isDefaultGrid(appearance.grid) ||
      appearance.scale !== DEFAULT_APPEARANCE.scale ||
      appearance.editorFontSize !== DEFAULT_APPEARANCE.editorFontSize
    );
  });
}
