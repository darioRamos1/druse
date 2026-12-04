import { DatabaseEngine, QueryError } from '../../../shared/models/workspace';

/**
 * Qué clase de fallo es, para explicarlo sin asistente.
 *
 * Son los que más se repiten al escribir una consulta. No pretende cubrir todos
 * los códigos de cada motor: el resto se queda con el mensaje del motor y, si
 * hay un proveedor configurado, con «Explicar este error».
 */
export type ErrorHintKind =
  | 'missingTable'
  | 'missingColumn'
  | 'syntax'
  | 'ambiguous'
  | 'permission'
  | 'duplicate'
  | 'foreignKey'
  | 'notNull';

/** Los de Informix, que comparten sus dos protocolos. */
const INFORMIX: Readonly<Record<string, ErrorHintKind>> = {
  '-206': 'missingTable',
  '-217': 'missingColumn',
  '-201': 'syntax',
  '-324': 'ambiguous',
  '-272': 'permission',
  '-268': 'duplicate',
  '-239': 'duplicate',
  '-691': 'foreignKey',
  '-692': 'foreignKey',
  '-391': 'notNull',
};

/**
 * Por motor, el código que da cada clase de fallo.
 *
 * Son los códigos que dejan los normalizadores del backend en `QueryError.code`:
 * SQLSTATE en PostgreSQL, número en MySQL y SQL Server, `ORA-xxxxx` en Oracle y
 * el número negativo en Informix.
 */
const CODES: Partial<Record<DatabaseEngine, Readonly<Record<string, ErrorHintKind>>>> = {
  postgresql: {
    '42P01': 'missingTable',
    '42703': 'missingColumn',
    '42601': 'syntax',
    '42702': 'ambiguous',
    '42501': 'permission',
    '23505': 'duplicate',
    '23503': 'foreignKey',
    '23502': 'notNull',
  },
  mysql: {
    '1146': 'missingTable',
    '1054': 'missingColumn',
    '1064': 'syntax',
    '1052': 'ambiguous',
    '1142': 'permission',
    '1044': 'permission',
    '1062': 'duplicate',
    '1451': 'foreignKey',
    '1452': 'foreignKey',
    '1048': 'notNull',
  },
  sqlserver: {
    '208': 'missingTable',
    '207': 'missingColumn',
    '102': 'syntax',
    '156': 'syntax',
    '209': 'ambiguous',
    '229': 'permission',
    '2627': 'duplicate',
    '2601': 'duplicate',
    '547': 'foreignKey',
    '515': 'notNull',
  },
  oracle: {
    'ORA-00942': 'missingTable',
    'ORA-00904': 'missingColumn',
    'ORA-00933': 'syntax',
    'ORA-00936': 'syntax',
    'ORA-00907': 'syntax',
    'ORA-00918': 'ambiguous',
    'ORA-01031': 'permission',
    'ORA-00001': 'duplicate',
    'ORA-02291': 'foreignKey',
    'ORA-02292': 'foreignKey',
    'ORA-01400': 'notNull',
  },
  // Las dos formas de hablar con Informix dan los mismos números.
  informix: INFORMIX,
  informixsqli: INFORMIX,
};

/**
 * SQLite no da un código por clase de fallo —casi todo es `SQLITE_ERROR`—, así
 * que se reconoce por el texto, que es estable y siempre en inglés.
 */
const SQLITE_MESSAGES: readonly (readonly [RegExp, ErrorHintKind])[] = [
  [/no such table/i, 'missingTable'],
  [/no such column/i, 'missingColumn'],
  [/syntax error|incomplete input/i, 'syntax'],
  [/ambiguous column/i, 'ambiguous'],
  [/UNIQUE constraint failed/i, 'duplicate'],
  [/FOREIGN KEY constraint failed/i, 'foreignKey'],
  [/NOT NULL constraint failed/i, 'notNull'],
];

/** La clase de fallo que se reconoce, o nulo si no hay explicación local. */
export function errorHintKind(
  engine: DatabaseEngine | null,
  error: QueryError | null | undefined,
): ErrorHintKind | null {
  if (!engine || !error) return null;

  if (engine === 'sqlite') {
    return SQLITE_MESSAGES.find(([pattern]) => pattern.test(error.message))?.[1] ?? null;
  }

  const code = error.code?.trim().toUpperCase();

  return (code && CODES[engine]?.[code]) || null;
}

/**
 * La clave del texto de cada clase, escrita entera para que la guarda de
 * idiomas la encuentre.
 */
export const ERROR_HINT_KEYS: Readonly<Record<ErrorHintKind, string>> = {
  missingTable: 'results.hint.missingTable',
  missingColumn: 'results.hint.missingColumn',
  syntax: 'results.hint.syntax',
  ambiguous: 'results.hint.ambiguous',
  permission: 'results.hint.permission',
  duplicate: 'results.hint.duplicate',
  foreignKey: 'results.hint.foreignKey',
  notNull: 'results.hint.notNull',
};
