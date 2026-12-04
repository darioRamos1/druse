# Avisos de las subidas de parche NuGet — 4 de diciembre de 2026

El PR 94 de Dependabot propone subidas de parche del backend. Esta revisión recoge las que se aplican y las que se dejan fuera. La actualización de dependencias no cambia la versión de Druse ni anuncia una publicación nueva.

## Versiones aplicadas

| Paquete | Antes | Ahora | Viaja en Comunidad |
| --- | --- | --- | --- |
| Microsoft.AspNetCore.OpenApi | 10.0.14 | 10.0.15 | Sí |
| Microsoft.OpenApi | 2.13.0 | 2.13.1 | Sí |
| SSH.NET | 2026.0.0 | 2026.0.1 | Sí |
| Net.IBM.Data.Db2-lnx | 10.0.0.300 | 10.0.0.400 | No (Informix) |
| coverlet.collector | 10.1.0 | 10.1.1 | No (pruebas) |
| Microsoft.NET.Test.Sdk | 18.11.0 | 18.12.0 | No (pruebas) |
| Microsoft.AspNetCore.Mvc.Testing | 10.0.14 | 10.0.15 | No (pruebas) |

Los paquetes de Informix, Oracle y de pruebas no viajan en la API de Comunidad. Las variantes `-win` y `-osx` de IBM Db2 se mantienen en 10.0.0.200; el PR solo sube la de Linux.

## Evidencia de las tres fichas nuevas

La API de Comunidad se publicó en modo Comunidad (`win-x64`, autocontenida, sin Informix ni Oracle) y se cruzó su `.deps.json` con el índice: solo faltaban estas tres versiones exactas. Se descargó cada `.nupkg` de NuGet (solo lectura, sin ejecutar nada) y se calcularon SHA-256 del paquete y del `nuspec`. Para los textos de GitHub se comprobó que los bytes del commit declarado producen el identificador de blob de Git y se calculó su SHA-256.

| Paquete | Repositorio y commit declarados en `nuspec` |
| --- | --- |
| Microsoft.AspNetCore.OpenApi 10.0.15 | `dotnet/dotnet`, `8e0f8ed2312954727f8919d7d1c2f78b483b4ee7` |
| Microsoft.OpenApi 2.13.1 | `Microsoft/OpenAPI.NET`, `4f8fab22d4e1ede65229dfbfc07754891b2550bb` |
| SSH.NET 2026.0.1 | `sshnet/SSH.NET`, `eaa52dba9555ca1ce57972557277c46733987dc5` |

Los textos obtenidos (avisos incluidos en el `.nupkg` de OpenApi, `src/aspnetcore/LICENSE.txt` y `THIRD-PARTY-NOTICES.txt`, `LICENSE` de OpenAPI.NET, y `LICENSE` y `THIRD-PARTY-NOTICES.TXT` de SSH.NET) coinciden byte a byte con archivos ya conservados en `fuentes/`. Las fichas nuevas los referencian por hash y registran la procedencia de su versión; no se añade ni se altera ningún archivo de texto. Las fichas de las versiones anteriores se conservan como evidencia histórica. El catálogo pasa de 61 a 64 fichas.

## Fuera de esta revisión

Se dejan a propósito los saltos mayores del mismo PR: Npgsql 11, Microsoft.Data.SqlClient 8, MySqlConnector 3, Microsoft.Data.Sqlite 11 y System.Security.Cryptography.Pkcs 11. Necesitan revisión aparte, con los motores levantados.

Oracle.ManagedDataAccess.Core 23.26.401 tampoco se aplica: exige System.Security.Cryptography.Pkcs 10.0.13 o superior y el proveedor fija la rama 8.0.2, por lo que la restauración falla con una degradación de paquete. Queda en 23.26.400 hasta decidir qué versión de PKCS fijar.

## Comprobaciones

- Compilación `Release` de toda la solución: correcta, sin errores.
- Pruebas unitarias: 784 aprobadas y 14 omitidas; ninguna fallida.
- Cruce del `.deps.json` de la API de Comunidad publicada con el índice: sin versiones sin ficha.
- Prueba de avisos NuGet de Comunidad: correcta.

No se han ejecutado las pruebas contractuales ni de integración, ni se ha construido un instalador. Esta revisión no resuelve la revisión jurídica de redistribución ni la aceptación de SNI por SignPath.
