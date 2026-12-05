// Apunta git a los ganchos del repositorio (.githooks/).
//
// Lo llama el `prepare` de frontend/package.json, así que basta con un
// `npm install` o `npm ci` para tenerlos. Nunca rompe la instalación: fuera de
// un clon de git (un ZIP, una imagen de CI sin .git) no hay nada que activar.
'use strict';

const { execFileSync } = require('node:child_process');
const path = require('node:path');

const raiz = path.resolve(__dirname, '..', '..');

try {
  execFileSync('git', ['-C', raiz, 'rev-parse', '--git-dir'], { stdio: 'ignore' });
  execFileSync('git', ['-C', raiz, 'config', 'core.hooksPath', '.githooks'], { stdio: 'ignore' });
} catch {
  // Sin git o sin repositorio: la instalación sigue igual.
}
