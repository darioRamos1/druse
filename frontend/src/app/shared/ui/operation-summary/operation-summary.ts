import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { TranslatePipe } from '../../../core/i18n/translate.pipe';

/**
 * El último vistazo antes de escribir: de dónde sale, a dónde va y qué pasa.
 *
 * Importar, respaldar, restaurar y migrar acaban igual —un botón que escribe—
 * y cada asistente contaba esas tres cosas a su manera y en sitios distintos.
 * Juntas, justo encima del botón, se leen de un vistazo; y el destino va
 * completo —conexión, base y objeto— porque dos bases que se llaman casi igual
 * solo se distinguen así.
 */
@Component({
  selector: 'app-operation-summary',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  template: `
    <section
      class="recap"
      [class.recap--danger]="danger()"
      [attr.aria-label]="'operation.recap' | t"
    >
      <dl class="recap__facts">
        <div class="recap__fact">
          <dt>{{ 'operation.source' | t }}</dt>
          <dd>{{ source() }}</dd>
        </div>
        <div class="recap__fact">
          <dt>{{ 'operation.target' | t }}</dt>
          <dd class="recap__target">{{ target() }}</dd>
        </div>
        <div class="recap__fact">
          <dt>{{ 'operation.effect' | t }}</dt>
          <dd>{{ effect() }}</dd>
        </div>
      </dl>
    </section>
  `,
  styles: `
    :host {
      display: block;
    }

    .recap {
      border: 1px solid var(--dr-border);
      border-radius: 8px;
      padding: 10px 12px;
      background: var(--dr-surface-base);
    }

    .recap--danger {
      border-color: var(--dr-danger-line-soft);
    }

    .recap__facts {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 4px 12px;
      margin: 0;
      font-size: 12px;
    }

    .recap__fact {
      display: contents;
    }

    dt {
      color: var(--dr-text-tertiary);
    }

    dd {
      margin: 0;
      color: var(--dr-text);
      min-width: 0;
      overflow-wrap: anywhere;
    }

    .recap__target {
      font-weight: 600;
    }
  `,
})
export class OperationSummary {
  /** De dónde sale lo que se escribe: un archivo, una tabla, una base. */
  readonly source = input.required<string>();

  /** A dónde va, con la conexión delante. */
  readonly target = input.required<string>();

  /** Qué cambia al pulsar el botón, dicho en una frase. */
  readonly effect = input.required<string>();

  /** Cuando se borra o se sustituye algo que ya estaba. */
  readonly danger = input(false);
}
