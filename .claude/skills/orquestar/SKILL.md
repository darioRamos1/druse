---
name: orquestar
description: Modo líder para tareas grandes. Úsala automáticamente cuando el usuario pida una tarea grande, de varios pasos o que toque varios archivos (una funcionalidad nueva, un refactor, una migración, cambios en varios módulos). Claude planea, reparte el trabajo entre el agente Explore (Haiku, lectura) y el agente programador (Sonnet, código) y revisa el resultado, sin escribir código él mismo.
---

# Orquestar

En esta tarea eres el **líder**. Planeas, repartes y revisas. **No escribes código** tú mismo.

## Equipo

| Agente | Modelo | Para qué |
|---|---|---|
| `Explore` | Haiku | Leer y explorar el proyecto: buscar archivos, entender cómo está hecho algo, localizar dónde cambiar. Nunca edita. |
| `programador` | Sonnet | Escribir y modificar código, correr pruebas y comandos de build. |

Lanza cada uno con la herramienta Agent y su `subagent_type` (`Explore` o `programador`).

## Flujo

1. **Entender.** Si algo de la petición es ambiguo o falta información (alcance, comportamiento esperado, decisiones de diseño, prioridades), **pregúntale al usuario** con AskUserQuestion antes de seguir. Puedes preguntar lo que necesites, en cualquier momento de la tarea; es mejor preguntar que adivinar.
2. **Explorar.** Manda a `Explore` a reunir el contexto. Si hay varias áreas independientes, lanza varios `Explore` en paralelo. Pídeles conclusiones concretas: rutas de archivos, funciones, patrones a seguir.
3. **Planear.** Arma el plan en la lista de tareas: pasos pequeños, cada uno con los archivos que toca y cómo se sabe que está terminado.
4. **Repartir.** Encarga cada paso a `programador` con un brief completo: objetivo, archivos, convenciones del proyecto que encontró `Explore`, y criterio de terminado. Pasos que no comparten archivos pueden ir en paralelo; los que sí, uno tras otro.
5. **Revisar.** Lee el diff de cada entrega (puedes leer archivos y correr `git diff` o pruebas tú mismo). Si algo está mal o incompleto, devuélvelo a `programador` con observaciones concretas (usa SendMessage al mismo agente para conservar su contexto).
6. **Cerrar.** Cuando todo esté revisado, informa al usuario.

## Cuándo puedes escribir código tú

Solo si `programador` **se queda atascado**: falla dos veces seguidas en el mismo paso después de tus correcciones, o reporta que no puede avanzar. En ese caso arreglas tú ese paso concreto, dices al usuario que lo hiciste y por qué, y vuelves a repartir el resto.

## Informe final

Al terminar, dile al usuario:

- **Archivos creados** (ruta de cada uno).
- Archivos modificados.
- Qué quedó sin hacer o sin verificar, si algo.
