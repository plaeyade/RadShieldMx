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

> **29-11-2026:** el propietario autorizó el calendario adelantado v2; la versión vigente (2.1) está en
> [BANDERAS.md](BANDERAS.md#calendario-adelantado-v2--autorizado-por-el-propietario-el-29-11-2026-versión-21-adelantada).
> Las fechas de esta sección se conservan como historial.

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

Cloudflare construye el sitio con su propia integración de Git, sin usar minutos de GitHub Actions. Guía corregida el
28-11-2026, después del primer intento fallido («falló el deploy, no me dejó agregar rama ni main»). El diagnóstico
está en §5.1.

#### Valores exactos

| Campo del panel | Valor |
|---|---|
| Tipo de proyecto | **Pages** (no Worker) conectado a Git, no «Upload assets» |
| Repositorio | `plaeyade/RadShieldMx` |
| Project name | `radshieldmx-staging` |
| **Production branch** | **`main`** (la rama `staging-babylon-20261127` se fusionó en #83 y **ya no existe**) |
| Framework preset | `None` |
| **Build command** | `npm run build:staging` |
| **Build output directory** | `dist` |
| Root directory | vacío |
| Variable `NODE_VERSION` | `20.20.2` (la misma del CI, verificada en el build de `main` del 28-11-2026). Alternativa: `22.23.4`, la que trae por omisión la imagen v3 de Cloudflare, verificada en local con `npm ci && npm run build:staging` |
| Variable `VITE_BASE_PATH` | **no definirla**. Staging se sirve en la raíz y la base `./` funciona. Con `/RadShieldMx/` la página queda en blanco porque los `assets/` dan 404 |
| Otras `VITE_*` | ninguna. Las banderas viven en `.env.staging` y la prueba `stagingBanderas.test.ts` las revisa |
| Build system version | v3 (la de omisión en proyectos nuevos) |

#### Pasos

1. Entra a <https://dash.cloudflare.com> → **Workers & Pages** → **Create application**. En el panel nuevo, Workers &
   Pages queda dentro del grupo «Compute» del menú lateral.
2. **Ojo: la primera pantalla es la de Workers.** No uses «Import a repository» ni «Start with Hello World» de esa
   pantalla, porque crean un *Worker* con `npx wrangler deploy` y sin campo de rama de producción. Busca la pestaña
   **Pages** o, según la versión del panel, un enlace al pie del tipo «Looking to deploy Pages? **Get started**».
   Ahí elige **Import an existing Git
   repository** (en paneles anteriores se llama **Connect to Git**).
   - No elijas **Upload assets / Drag and drop**: eso crea un proyecto de *Direct Upload*, que **no se puede conectar
     a Git después** ni deja elegir rama.
3. **GitHub** → **Add account** (o el usuario `plaeyade`) → **Install & Authorize**. En la pantalla de GitHub elige
   **Only select repositories** → `plaeyade/RadShieldMx` → **Install**.
   - Si la app ya estaba instalada sin este repositorio, la lista sale vacía y no se puede elegir rama. Para
     corregirlo: GitHub → foto de perfil → **Settings** → **Applications** → **Installed GitHub Apps** →
     **Cloudflare Workers and Pages** → **Configure** → **Repository access** → agrega `RadShieldMx` → **Save**.
     Regresa a Cloudflare y recarga la lista.
4. Selecciona `RadShieldMx` → **Begin setup**. Llena la tabla de arriba: nombre, **Production branch = `main`**,
   preset `None`, build command, output `dist`. En **Environment variables (advanced)** agrega `NODE_VERSION`.
5. **Save and Deploy**. El build tarda de 2 a 4 min (1 min 43 s en local). Al terminar, abre
   `https://radshieldmx-staging.pages.dev` y recorre el checklist del §4.
6. Recomendado: **Settings → Build → Branch control** → **Preview branch: None**. Así sólo se publica `main`.
7. Opcional: restringe el acceso con **Zero Trust → Access → Applications** (correo del propietario).

#### 5.0 Estado al 02-12-2026: Workers con activos estáticos (vía vigente)

En la cuenta existen dos **Workers** conectados a GitHub (`radshieldmx` y `radshieldmx-staging`), no proyectos
Pages. Sus builds de `main` compilaban bien, pero `npx wrangler deploy` fallaba: «The detected framework ("Hono")
cannot be automatically configured» (no había configuración de Wrangler). Desde este cambio el repositorio trae
`wrangler.jsonc`: un Worker **sólo de activos estáticos** (`dist/`, SPA, sin código de servidor) con el entorno
`staging`. No hace falta borrar nada ni crear un proyecto Pages.

| Worker | Build command | Deploy command | Sitio |
|---|---|---|---|
| `radshieldmx-staging` | `npm run build:staging` | `npx wrangler deploy --env staging` | `radshieldmx-staging.<subdominio>.workers.dev` (noindex) |
| `radshieldmx` | `npm run build` | `npx wrangler deploy` | copia de producción; la producción pública sigue en GitHub Pages |

Root directory `/`; sin `VITE_BASE_PATH`. Comprobado con `wrangler deploy --dry-run` (4.170.0) en los dos entornos.
La guía de Pages de abajo se conserva como alternativa.

#### 5.1 Por qué falló el primer intento (diagnóstico del 28-11-2026)

Desde aquí no se ve la cuenta de Cloudflare. El diagnóstico sale del repositorio y de la API de GitHub:

| Causa probable | Indicio | Corrección |
|---|---|---|
| **(a) Se creó un Worker, no un proyecto Pages** | El panel nuevo abre «Create application» en Workers. Un Worker importado de Git no tiene campo «Production branch» y despliega con `npx wrangler deploy`. Sin `wrangler.toml` ese despliegue falla en un sitio Vite | Paso 2. Si ya existe un Worker `radshieldmx-staging`, bórralo (**Settings → Delete**) o usa otro nombre. Si no, el nombre puede aparecer ocupado |
| **(a′) Se creó por «Upload assets»** | Un proyecto Direct Upload no muestra ramas | Crea otro proyecto con Git (paso 2). Un proyecto Direct Upload no se puede convertir |
| **(b) La app de GitHub no ve el repositorio** | Ningún commit reciente de `main` (`6ad5c31`, `03b7845`, `fff33f7`) tiene un *check* o *status* de Cloudflare: sólo los de GitHub Actions. Cloudflare nunca construyó este repositorio por Git | Paso 3 (Repository access) |
| **(c) Se buscó la rama `staging-babylon-20261127`** | Esa rama se fusionó en #83 (28-11-2026 22:31 UTC) y se borró: el desplegable ya no la muestra | Production branch = `main`. `main` ya trae `.env.staging` y `build:staging` |
| **(d) Error de build** | No es probable. `npm ci && npm run build:staging` funciona con Node 22.23.4 (local, 28-11-2026) y Node 20.20.2 (CI). Detalle abajo | Valores de la tabla |

Detalle de (d), verificado el 28-11-2026 sobre `6ad5c31`:

- **Instalación.** `npm ci` instala sin errores (lockfile v3, sin `engines` en la raíz, `.npmrc` sólo con el
  registro público). Con Node 20 aparece **un aviso** `EBADENGINE` de `camera-controls@3.1.2`, que pide Node ≥ 22. Es
  sólo un aviso: npm no lo trata como error sin `engine-strict`, y el CI construye así.
- **Versión de Node.** Vite 7 pide Node `^20.19.0 || >=22.12.0`. Por eso `NODE_VERSION` va con la versión completa
  (`20.20.2`) y no con un `20` suelto. Además, la imagen v3 **no lee** `engines` de `package.json`: la versión sale
  sólo de `NODE_VERSION`, `.nvmrc` o `.node-version`.
- **Build.** `npm run build:staging` termina en 1 min 43 s. `dist/` pesa 32 MB y tiene 395 archivos. Ningún archivo
  pasa de 20 MB. Los límites de Pages son 20 000 archivos, 25 MiB por archivo y 20 min de build. `dist/index.html`
  lleva `noindex, nofollow` y `dist/assets/` trae `vendor-babylon-*.js`.
- **Memoria.** En local bastó `--max-old-space-size=4096`, y el CI usa 6144. Si el log dice `JavaScript heap out of
  memory`, agrega la variable `NODE_OPTIONS` = `--max-old-space-size=4096`.
- **`public/_redirects`** (`/* /index.html 200`). Cloudflare puede avisar «Infinite loop detected in this rule» e
  ignorar la regla. Es inofensivo: la app usa `HashRouter` y Pages ya hace el *fallback* de SPA sin `404.html`.
  `public/_headers` es compatible tal cual.

Si vuelve a fallar: **Deployments → (el intento) → View details** → copia la **primera** línea roja del log de build y
compártela en el issue o en el PR.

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
