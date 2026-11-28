# Staging de RadShield-MX: banderas por etapas

Fecha: 28-11-2026. Etapa 1 programada el 27-11-2026: **sólo la vista 3D Babylon encendida** y todas las demás
banderas apagadas. Inventario completo de banderas: [BANDERAS.md](BANDERAS.md).

## 1. Situación de partida

- `VISOR_3D_BABYLON` está **encendida por omisión** en el código desde el 23-11-2026 (#79, autorización del
  propietario). El sitio de producción en GitHub Pages (`https://plaeyade.github.io/RadShieldMx/`) ya publica esa
  vista: el último despliegue de `github-pages` es `fff33f7` (#82, 25-11-2026 06:29 UTC, estado `success`).
- Hasta este PR no existía un entorno de staging separado: Pages es el único sitio y publica cada push a `main`.
- El plan de despliegue fija el staging de RadShield-MX en `*.pages.dev`, con noindex y sin datos de pacientes.

## 2. Qué agrega este PR

| Pieza | Qué hace |
|---|---|
| `.env.staging` | Banderas de staging. Babylon `true`; las demás, `false` de forma **explícita**: si un valor por omisión cambia en el código, no llega a staging sin revisión. No lleva secretos (todo `VITE_*` es público). |
| `npm run build:staging` | `vite build --mode staging`: carga `.env.staging` y deja `dist/` listo para el hosting de staging. |
| `vite.config.ts` | En modo `staging` agrega `<meta name="robots" content="noindex, nofollow">` a `index.html`. En producción no cambia nada. |
| `src/__tests__/lib/stagingBanderas.test.ts` | Falla si en `.env.staging` se enciende algo distinto de Babylon, si falta una bandera apagada o si aparece un secreto o una URL. |

El build de producción (`npm run build`, GitHub Pages) no lee `.env.staging` y no cambia.

## 3. Calendario por etapas

Cada etapa es un PR propio que cambia **sólo** sus líneas de `.env.staging` y la prueba
`stagingBanderas.test.ts`. El propietario lo autoriza por número. El paso a producción cambia el valor por
omisión en `src/lib/featureFlags.ts`, como hizo #79 con Babylon.

| Etapa | Banderas | Staging | Producción | Requisito previo |
|---|---|---|---|---|
| 1 | `VITE_VISOR_3D_BABYLON` | **27-11-2026** (este PR; el hosting lo activa el propietario, §5) | ya publicada (#79, 24-11-2026) | Checklist del §4 en staging |
| 2 | `VITE_VISOR_ISODOSIS`, `VITE_VISOR_HEATMAP_AVANZADO` | 15-12-2026 | 11-01-2027 | Prueba visor ↔ `doseFieldEngine` verde; revisión del físico médico |
| 3 | Visores 3D: `VITE_VISOR_ISOSUPERFICIE_3D`, `VITE_VISOR_DOSE_MAPPING_3D` | 25-01-2027 | tras 2 semanas en staging sin incidencias | Etapa 2 en producción |
| 4 | `VITE_HEATMAP_GPU` | 08-02-2027 | tras validación | El shader WebGPU **no está portado**: hoy se calcula en CPU. Hace falta portarlo y probar que GPU = CPU dentro de la tolerancia |
| 5 | `VITE_MENU_AVANZADO` | 22-02-2027 | tras validación | Revisar que cada entrada del menú «Avanzado» funcione o se oculte |
| 6 | Limpieza | 01-03-2027 | 01-03-2027 | Quitar banderas históricas sin consumidores (`webgpuHeatmap`, `advancedMonteCarlo`, `experimentalCV`, `realTimeCollaboration`, `aiPredictions`, `debugMode`), las de visores ya publicados y `VISORES_EN_REVISION`; actualizar BANDERAS.md |

`VITE_VISORES_EN_REVISION` (interruptor común) se queda en `false` en todas las etapas: cada visor se enciende con
su bandera propia. `VITE_DEPURACION_RENDER`, los adaptadores heredados de Babylon/Unity y el CAD de alto riesgo
siguen apagados y quedan fuera de este calendario.

## 4. Checklist de verificación (en cada etapa)

Antes de pedir la autorización:

- [ ] `npx vitest run src/__tests__/lib/stagingBanderas.test.ts src/__tests__/lib/featureFlagsMotorDosis.test.ts src/__tests__/validacion/ejemploGuiado.test.ts src/__tests__/dialogs/BabylonEquipoGlb.test.tsx`
- [ ] `VITE_BASE_PATH=/RadShieldMx/ npm run build:staging` sin errores. `dist/index.html` lleva
      `<meta name="robots" content="noindex, nofollow">` y `dist/assets/` tiene `vendor-babylon-*.js`.
- [ ] E2E contra ese build:
      `PLAYWRIGHT_TEST_BASE_URL=http://127.0.0.1:4174/RadShieldMx/ VITE_BASE_PATH=/RadShieldMx/ npx playwright test e2e/humo-calculo-referencia.spec.ts e2e/fase12-guiame-store.spec.ts e2e/f455-babylon-runtime-smoke.spec.ts e2e/fase10-pages-arranque.spec.ts --project=chromium`
- [ ] **«Guíame» sin cambio: muro norte 17.96 mm Pb / 213.77 mm concreto** (TG-108, banda ancha). Ninguna etapa
      de visores puede mover el cálculo.

En el sitio de staging, después de desplegar:

- [ ] Abre sin errores en la consola. «Guíame» → Calcular da 17.96 mm Pb / 213.77 mm concreto en el muro norte.
- [ ] Inspección 3D muestra la vista Babylon. Sin WebGL, avisa y no descarga `vendor-babylon`.
- [ ] No aparecen Curvas Isodosis, Heat Map Avanzado, Isosuperficie 3D, 3D Dose Mapping ni el menú «Avanzado»
      (etapa 1). En las etapas siguientes, sólo aparece lo que encienda esa etapa.
- [ ] El código fuente de la página tiene `noindex, nofollow`.
- [ ] La memoria y el paquete de evidencia no cambian frente a producción (mismo proyecto de ejemplo).

Vuelta atrás: revertir el PR de la etapa (o poner la bandera en `false` en `.env.staging`) y volver a desplegar.
En producción, `VITE_X=false` en el build, o pausar Pages con la variable de repositorio `PAGES_HABILITADO=false`.

## 5. Lo que hace el propietario: hosting de staging

Los agentes no tienen acceso a cuentas de hosting. GitHub Pages admite un solo sitio por repositorio y ese sitio ya es
producción, así que staging va en otro hosting.

### Opción A (recomendada en el plan): Cloudflare Pages, `radshieldmx-staging.pages.dev`

Cloudflare construye el sitio con su propia integración de Git, sin usar minutos de GitHub Actions.

1. Entrar a <https://dash.cloudflare.com> → **Workers & Pages** → **Create** → pestaña **Pages** →
   **Connect to Git**.
2. Autorizar la app de Cloudflare en GitHub **sólo** para `plaeyade/RadShieldMx` (repositorio público).
3. Nombre del proyecto: `radshieldmx-staging`. **Production branch:** `main`.
4. Build settings:
   - Framework preset: `None` (o `Vite`).
   - **Build command:** `npm run build:staging`
   - **Build output directory:** `dist`
   - Root directory: vacío.
5. **Environment variables** (Production): `NODE_VERSION` = `20`. **No** definir `VITE_BASE_PATH`: staging se sirve
   en la raíz y la base `./` funciona. No poner ninguna `VITE_*` en el panel: las banderas viven en `.env.staging`
   y la prueba las revisa.
6. **Save and Deploy**. Al terminar, abrir `https://radshieldmx-staging.pages.dev` y recorrer el checklist del §4.
7. Recomendado: **Settings → Builds → Branch control**: desactivar las vistas previas automáticas
   («None»). Así no se publica cada rama, sólo `main`.
8. Opcional: restringir el acceso con **Cloudflare Zero Trust → Access → Applications** (correo del propietario).
9. Si el build falla por memoria, agregar la variable `NODE_OPTIONS` = `--max-old-space-size=4096`.

Mientras este PR no esté fusionado, el paso 3 puede usar la rama `staging-babylon-20261127` como production branch.
Después de fusionarlo hay que regresarla a `main`.

### Opción B: Vercel

`vercel.json` fija `"buildCommand": "npm run build"`, y ese valor manda sobre el que se ponga en el panel. Para
usar Vercel en staging, crear un proyecto aparte (`radshieldmx-staging`) e importar el repositorio. En
**Settings → Environment Variables** se cargan las mismas líneas de `.env.staging`: Vite también lee las `VITE_*`
del entorno. Después se activa **Deployment Protection**. Esta opción duplica las banderas en el panel y por eso
se prefiere la A.

### Producción (sin cambios en este PR)

Pages sigue publicando `main` con el CI del repositorio. Las acciones de este repositorio público corrieron el
25-11-2026. Si el propietario quiere que nada llegue a producción antes de firmar el staging, define la variable de
repositorio `PAGES_HABILITADO=false` (**Settings → Secrets and variables → Actions → Variables**) y la borra al
firmar.
