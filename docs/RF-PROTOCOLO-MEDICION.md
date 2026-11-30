# Protocolo de medición de señal en el cuarto plomado (celular, Wi-Fi, BLE, WMTS)

Sirve para validar el Mapa RF 3D: el modelo multi-pared, la corrección por juntas (FDTD) y la malla de Sionna RT. El
importador está detrás de la bandera **`VITE_RF_SIONNA_MEDICIONES`** (apagada por omisión). El CSV simple del modo
«tiempo real» (`x_m,y_m,z_m,rssi_dBm[,servicio]`) sigue funcionando sin bandera.

## 1. Equipo

| Señal | Gratis | De pago (mejor) | Notas |
|---|---|---|---|
| Celular (RSRP, RSRQ, SINR, PCI, EARFCN) | Android: **NetMonster** o **Network Cell Info Lite**, con exportación del registro; **G-NetTrack Lite** | **G-NetTrack Pro** (barato, modo interior sobre plano, exporta CSV/KML); profesional: Rohde & Schwarz QualiPoc, Keysight Nemo Handy, Infovista TEMS Pocket | El iPhone no da RSRP por API pública: usar Android. Anotar **RSRP**, no RSSI: el RSSI de LTE es 20–30 dB mayor. Un teléfono por operador |
| Wi-Fi 2.4 / 5 / 6 GHz (RSSI por BSSID y canal) | Android: **WiFiAnalyzer** (código abierto); Windows/macOS: **NetSpot** edición gratuita | **NetSpot Pro** (encuestas sobre plano, exporta CSV); referencia de la industria: **Ekahau AI Pro + Sidekick 2** | Fijar el BSSID del AP del pasillo; el teléfono escanea cada pocos segundos: tomar 5 lecturas por orientación |
| BLE (RSSI de un emisor conocido) | **nRF Connect for Mobile** (Nordic), con registro exportable; una baliza BLE a 0 dBm como «paciente» | Gateway BLE con registro de RSSI (el mismo modelo que se instalará) | Medir en los dos sentidos: baliza en la cama → gateway, y gateway → teléfono |
| WMTS 608–614 / 1395–1432 MHz | **RTL-SDR** (hasta 1.7 GHz, uso relativo) | **tinySA Ultra** (analizador de 100 kHz a 6 GHz); para nivel absoluto, analizador con antena calibrada (Siglent SSA3000X, Narda SRM-3006) | Lo más fiable es el diagnóstico de RSSI del propio sistema de telemetría. En México confirmar la banda con el IFT |
| Fuga por juntas (localizar) | — | **tinySA Ultra** o **HackRF One** con una sonda de lazo de campo cercano | Recorrer el perímetro de la puerta a 2–5 cm con un emisor fuera; buscar picos |
| Gap de la puerta | juego de **galgas** (0.05–1 mm) y regla de 10 mm | — | 5 puntos por lado, con la puerta cerrada; anotar el gap en la junta del panel |

Los niveles de teléfonos y SDR son relativos (±3–6 dB entre equipos). Para comparar con el modelo usar **un solo
equipo** por servicio, y anotar su modelo en la columna `equipo`.

### 1.1 Fase 1: mínimo gratuito (aprobada el 29-11-2026)

- **Señal:**
  - teléfonos Android con NetMonster o Network Cell Info Lite (celular), WiFiAnalyzer (Wi-Fi) y nRF Connect (BLE);
  - una baliza BLE, o un segundo teléfono como emisor.
- **Juntas y referencias:**
  - juego de galgas;
  - cinta métrica y la plantilla de malla del panel.
- **Dosis:** la **cámara de ionización calibrada** que ya hay en cada sitio (lo confirmó el Dr.). En la misma visita
  calibra las fuentes del mapa de electrónica (docs/ELECTRONICA-SALAS.md §6). No hace falta comprar nada.

Los niveles son relativos (±3–6 dB entre teléfonos). Sirven para validar el mapa como «guía».

### 1.2 Fase 2: de pago (opciones concretas; decide el Dr.)

Precios consultados el 29-11-2026 en la tienda indicada, en USD salvo que se diga otra cosa. No incluyen envío ni
impuestos de importación.

**Compatibilidad con el importador de #89** (`medicionesProtocolo.ts`):

- Los analizadores exportan **barridos** (frecuencia, nivel).
- `herramientas/mediciones/espectro_a_protocolo.py` los convierte a las columnas exactas del protocolo, con el pico o la
  potencia de canal de la banda del servicio. Tiene prueba en `herramientas/mediciones/pruebas`.

| Tipo | Equipo | Precio | Cubre | Exporta | Importador #89 |
|---|---|---|---|---|---|
| Analizador portátil económico | **tinySA Ultra+ ZS-407** | ≈ 178 (AliExpress, según cnx-software, 12-2025) | 100 kHz–7.3 GHz: WMTS, celular, BLE, Wi-Fi 2.4/5/6 | barrido por USB (tinySA-App, CSV) | **sí, con el convertidor** |
| Analizador portátil económico | tinySA Ultra ZS-405 | ≈ 139 (AliExpress) / 261 (Amazon) | hasta 5.3 GHz: **no** cubre todo Wi-Fi 5 GHz | igual | sí, con el convertidor |
| Analizador portátil | **RF Explorer 6G Combo** | 609.95 AUD con IVA (Core Electronics) | 15–2 700 MHz y 4 850–6 100 MHz | CSV desde RF Explorer for Windows, con guardado periódico | **sí, con el convertidor** |
| Analizador profesional (nivel absoluto calibrado) | **R&S Spectrum Rider FPH** | 6 655 (2 GHz) · 10 775 (FPH.06, 6 GHz) · 13 260 (FPH-8G) (TEquipment) | 5 kHz hasta 2, 6 u 8 GHz | CSV con R&S InstrumentView | sí, con el convertidor |
| Analizador profesional | Anritsu Field Master MS2090A, Keysight FieldFox N9912C | sólo por cotización (no hay precio público) | hasta 9–54 GHz | CSV | sí, con el convertidor |
| Encuesta Wi-Fi profesional | **Ekahau Sidekick 2** (+ licencia de Ekahau AI Pro, aparte) | 5 172.94 (Staples) | Wi-Fi 2.4/5/6 GHz y espectro | informes y CSV de la encuesta | parcial: hay que mapear las columnas (BSSID, RSSI, x, y); comprobar con un archivo real |
| Probador Wi-Fi | NetAlly AirCheck G3 Pro | 4 105.19 (Staples) | Wi-Fi 6 | listas por punto (Link-Live) | parcial: anotar el `punto_id` |
| Celular dedicado | Siretta SNYPER-LTE+ (USA) | sin precio público hoy (la versión EU está descontinuada) | LTE B71/12/13/14/5/4/66/2 | CSV y HTML | sí (RSRP por celda), **pero no tiene B7 ni B28**, que usan Telcel, AT&T y Altán: no se recomienda para México |
| Celular (app) | G-NetTrack Pro (Android) | precio en Google Play (no verificado hoy) | celular por operador, modo interior sobre el plano | CSV/KML | sí (columnas con alias) |
| BLE | Nordic nRF52840 Dongle + nRF Sniffer + Wireshark | precio en distribuidores (no verificado hoy) | BLE, RSSI por paquete | CSV de Wireshark | sí, agregando `punto_id`, x, y, z |

**Recomendación para la fase 2** (opinión de expertos):

1. **Un tinySA Ultra+ ZS-407 por sitio** (≈ 180 USD) con su sonda de campo cercano. Cubre todos los servicios del mapa,
   con un solo equipo, y busca las fugas por juntas.
2. Si se quiere un segundo equipo con software de registro maduro: **RF Explorer 6G Combo**.
3. **Sólo si hace falta un nivel absoluto trazable** (informe formal o disputa con el proveedor): **R&S FPH**, uno para
   toda la red, con calibración vigente.
4. El celular se sigue midiendo con **teléfonos Android** (RSRP por operador). Los medidores dedicados no traen las
   bandas de México.
5. Ekahau o AirCheck sólo si GAMMA va a diseñar el Wi-Fi de varios sitios; para validar el mapa no hacen falta.

## 2. Malla de puntos

- **Retícula de 1 m** en el cuarto, a 0.5 m de los muros, a **dos alturas**: 1.0 m (torso del paciente en la cama) y
  1.5 m (de pie). El panel genera la plantilla con **«Plantilla de malla (CSV)»**. En el cuarto de ejemplo de 4 × 4.5 m
  son 16 puntos por altura.
- **Densificar junto a la puerta**: 5 puntos a 0.3 m de la hoja por dentro y 5 por fuera, y uno a 1 m en el pasillo.
- **Referencias**:
  - un punto fijo en el pasillo, bajo el AP y el gateway;
  - un teléfono fijo **fuera**, en la fachada o una ventana, que registre todo el tiempo. Así se corrige la variación
    de la red celular durante la sesión.
- En cada punto, **4 orientaciones** (0°, 90°, 180° y 270°) con el teléfono a la misma altura y separado del cuerpo,
  con 5 lecturas o 10 s por orientación. El importador toma la **mediana** y avisa si la dispersión es mayor de 6 dB.
- **Condiciones**:
  - cuarto vacío y la misma persona midiendo, siempre detrás del teléfono;
  - **puerta cerrada** para validar el blindaje, y luego una pasada con la puerta abierta como control;
  - anotar la hora, porque la carga de la red celular cambia el SINR.
- **Duración**: unos 90 min por cuarto (32 puntos × 4 orientaciones × 3–4 servicios con dos teléfonos), más la pasada
  con la puerta abierta.

## 3. Formato CSV que importa RadShield (`src/lib/rf/medicionesProtocolo.ts`)

Separador `,`, `;` o tabulador. Decimal con punto o coma si el separador es `;`. Encabezados en español o inglés. Las
filas que empiezan con `#` son comentarios.

```
fecha_hora,sitio,cuarto,punto_id,x_m,y_m,z_m,servicio,tecnologia,banda,canal,celda_o_bssid,metrica,valor_dBm,rsrq_dB,sinr_dB,equipo,app,orientacion_deg,repeticion,puerta,ocupacion,notas
2026-12-02T10:00:05,Toluca,I131-1,P001,2.50,2.50,1.0,,LTE,28,9410,PCI 211,RSRP,-101,-12,3,Teléfono A,NetMonster,0,1,cerrada,vacio,
2026-12-02T10:00:20,Toluca,I131-1,P001,,,,,LTE,28,9410,PCI 211,RSRP,-99,-11,4,Teléfono A,NetMonster,90,1,cerrada,vacio,
2026-12-02T10:03:10,Toluca,I131-1,P001,,,,,Wi-Fi,,6,AA:BB:CC:00:11:22,RSSI,-71,,,Teléfono A,WiFiAnalyzer,0,1,cerrada,vacio,
```

| Columna | Obligatoria | Contenido |
|---|---|---|
| `x_m`, `y_m`, `z_m` | sí (o un `punto_id` que ya las tenga en una fila anterior) | metros desde el origen del plano (px × escala); z = altura del teléfono |
| `punto_id` | recomendada | agrupa repeticiones y orientaciones |
| `valor_dBm` (o `rssi`, `rsrp`, `nivel`) | sí | nivel medido |
| `servicio` | no | id del Mapa RF 3D (`lte700`, `wifi24`, `ble`…). Si falta se infiere de `tecnologia` + `banda` / `canal` (p. ej. LTE 28 → `lte700`; Wi-Fi canal 36 → `wifi5`; n78 → `nr3500`) |
| `metrica` | recomendada | `RSRP` para celular, `RSSI` para Wi-Fi, BLE y WMTS. Si el celular viene en RSSI, el importador avisa |
| `puerta` | recomendada | `cerrada` o `abierta`. El panel filtra; por omisión, sólo `cerrada` |
| resto | no | auditoría: hora, sitio, cuarto, celda/BSSID, RSRQ, SINR, equipo, app, ocupación, notas |

Las mediciones son **datos técnicos sin datos de pacientes**: el CSV puede ir al repositorio del sitio. Nunca anotar
nombres de personas en `notas`.

## 4. Cómo comparar con el mapa

1. **Configurar el diálogo.** Mapa RF 3D: geometría del plano del sitio, emisores en su posición real (AP, gateway,
   azimut de la radiobase) y, con `VITE_RF_JUNTAS_FDTD`, las juntas medidas con galgas.
2. **Cargar el protocolo.** Panel «Trazado de rayos y mediciones» → leer protocolo → **«usar en la fusión»**.
3. **Leer el resumen de la fusión.** Muestra el **sesgo** (medido − modelo), el **RMSE del modelo** y el RMSE tras la
   fusión, con validación dejando uno fuera.
4. **Criterio** (propuesta; nivel: opinión de expertos). El modelo se da por validado en ese cuarto si cumple:
   - |sesgo| ≤ 3 dB;
   - RMSE ≤ 6 dB;
   - la misma clase de cobertura en ≥ 80 % de los puntos.
5. **Si no cumple, se calibra en este orden:**
   1. el exponente n con los puntos del pasillo;
   2. el gap de las juntas o el tope de fuga, con los puntos dentro del cuarto;
   3. los materiales de los muros dieléctricos.

   Después se repite el paso 3 y se informan los valores calibrados junto con el mapa.
6. **Con Sionna.** Importar también su malla (§ docs/RF-SIONNA-RT.md) y ver dónde las mediciones se parecen más a uno
   u otro modelo. Donde Sionna acierta y el multi-pared no (sombras, reflexiones), conviene usar la malla de Sionna
   como base.

## 5. Calendario

Una sesión por cuarto, en el piloto de Toluca primero. Las fechas y en qué se basan están en el informe del
29-11-2026 y en [BANDERAS.md](BANDERAS.md).
