import { Injectable, signal } from '@angular/core';

/**
 * Pide abrir Actividad señalando un trabajo concreto.
 *
 * Los asistentes de respaldo, restauración y traslado no conocen el diálogo de
 * Actividad, que vive en la ventana principal: dejan aquí el id del trabajo y la
 * ventana lo abre con ese trabajo marcado. El id es el mismo que usa la API en
 * su progreso y en el historial de trabajos.
 */
@Injectable({ providedIn: 'root' })
export class ActivityRequestService {
  private readonly _job = signal<string | null>(null);
  private readonly _requests = signal(0);

  /** El trabajo que se quiere ver; `null` abre Actividad sin señalar ninguno. */
  readonly job = this._job.asReadonly();

  /** Cuenta las peticiones: cambia también al pedir dos veces el mismo trabajo. */
  readonly requests = this._requests.asReadonly();

  open(jobId: string | null): void {
    this._job.set(jobId);
    this._requests.update((count) => count + 1);
  }

  /** Al cerrar Actividad: la próxima vez se abre sin señalar nada. */
  clear(): void {
    this._job.set(null);
  }
}
