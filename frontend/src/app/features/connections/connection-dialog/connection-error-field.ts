import { DatabaseEngine } from '../../../shared/models/workspace';

/** El dato del formulario que un fallo de conexión señala. */
export type FailedField = 'host' | 'database' | 'password';

/**
 * Qué dato del formulario corregir según el código con el que el motor rechazó
 * la conexión.
 *
 * El mensaje del motor llega abajo, junto al botón, y en un formulario largo el
 * campo culpable puede quedar varias pantallas más arriba. Con el código se
 * puede marcar ese campo. Solo se listan los códigos que apuntan a **un** dato
 * sin duda: un acceso denegado que puede ser del usuario o de la regla del
 * servidor se queda sin campo, porque señalar el equivocado hace perder más
 * tiempo que no señalar ninguno.
 *
 * Los fallos de red no traen código en todos los motores; esos se quedan solo
 * con el mensaje.
 */
const FIELDS: Partial<Record<DatabaseEngine, Readonly<Record<string, FailedField>>>> = {
  postgresql: {
    '28P01': 'password',
    '3D000': 'database',
  },
  mysql: {
    '1042': 'host', // No se pudo llegar a ningún servidor.
    '1045': 'password',
    '1049': 'database',
  },
  sqlserver: {
    '18456': 'password',
    '4060': 'database',
    '53': 'host',
  },
  oracle: {
    'ORA-01017': 'password',
    'ORA-12514': 'database', // El servicio no lo conoce el listener.
    'ORA-12541': 'host',
    'ORA-12545': 'host',
  },
  informix: {
    '-329': 'database',
  },
  informixsqli: {
    '-329': 'database',
  },
  sqlite: {
    '14': 'database', // SQLITE_CANTOPEN: el archivo no se pudo abrir.
  },
};

export function failedField(
  engine: DatabaseEngine,
  code: string | null | undefined,
): FailedField | null {
  return code ? (FIELDS[engine]?.[code] ?? null) : null;
}
