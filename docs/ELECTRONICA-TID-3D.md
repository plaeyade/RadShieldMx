# Electrónica en el cuarto de I-131: dosis acumulada (TID) y conectividad RF en 3D

Bandera **`VITE_ELECTRONICA_TID_3D`, apagada por omisión** (también en `.env.staging`). Vive dentro del Mapa RF 3D
(`VITE_MAPA_RF_3D`, [MAPA-RF-3D.md](MAPA-RF-3D.md)), así que necesita las dos encendidas. Con la bandera apagada el
diálogo queda exactamente como en el PR #87. No modifica el plano ni el cálculo de blindaje.

Entrada: **Verificación → Mapa RF 3D (multi-señal)**. Con la bandera aparecen:

- **Geometría:** el *cuarto plomado de I-131 de ejemplo* (sintético: 4 × 4.5 m, baño de 2 × 2 m, muros de concreto
  150 mm + plomo 10 mm, pasillo al sur con el AP Wi-Fi y el gateway BLE) o el plano del proyecto.
- **Capa 3D:** RF (conectividad), Dosis TID (daño) o Ambas. Funciona en *corte* (a la altura del deslizador) y en
  *volumen* (todos los cortes apilados), en la vista 2D y en Babylon.
- **Búnker:** *Esquemático* (cajas) o *Real* (modelos GLB y cuarto importado; ver [BUNKER-REAL-3D.md](BUNKER-REAL-3D.md)).
- **Tabla de equipos:** Gy/año, dosis en la vida útil, componente más sensible, semáforo, años hasta la dosis de
  inicio y el nivel RF de su enlace con su estado de conectividad.

## 1. Modelo de dosis (`src/lib/rf/electronicaTID.ts`)

```
Ḋ0(p)      = Γ · A0 · f_cuerpo · T_blindaje(p) / d(p)²                 (µGy/h, kerma en aire)
D_paciente = Ḋ0 · (T_ef / ln 2) · (1 − e^(−ln2 · t_estancia / T_ef))
D_año      = D_paciente · pacientes/año · (μen/ρ)_Si / (μen/ρ)_aire     (≈ 1.00 a 364 keV)
1/T_ef     = 1/T_física + 1/T_biológica
```

| Parámetro | Por omisión | Comentario |
|---|---|---|
| A0 | 7.4 GBq | editable |
| Γ | 0.057 µGy·m²/(MBq·h) | mismo valor que `radiacionYSenal.ts` (Fase 8c) |
| T½ física | 8.025 d | |
| T½ biológica | 24 h (T_ef ≈ 21 h) | casilla «sólo físico» = conservador |
| Estancia | 72 h | |
| Pacientes/año | 100 | ≈ 2 por semana |
| Autoatenuación del cuerpo | 1 (ninguna) | conservador; el cuerpo quita 30–50 % |
| Vida útil | 10 años | para el semáforo |
| Paciente | torso a 0.8 m | posición de la cama editable |

- **T_blindaje** sale del **motor de dosis existente** (`dosisEnPunto` de `doseFieldEngine`) con una fuente de
  radioyodoterapia (`radioiodine-i131`) en la cama: es el cociente «kerma con barreras / sin barreras». Los muros
  pasan al motor con **las mismas capas que ve el mapa RF** (`barrerasGammaDesdeParedes`: plomo → `PB`, concreto →
  `CONCRETE235`, acero, ladrillo, tablaroca, vidrio plomado). Madera, vidrio común y agua no cuentan (conservador).
  Si un muro del plano no tiene espesor, el mapa RF le supone uno («supuesto» en su tabla) y el motor usa ese mismo.
- El motor es 2D: la transmisión se calcula en planta y la distancia es 3D. La malla TID usa **las mismas celdas y
  cortes** que el campo RF, para poder superponerlas.
- Fuente puntual: por debajo de 0.1 m se recorta la distancia.

Prueba de consistencia: a 0.3 m, sólo físico, 100 pacientes → ≈ 30 Gy/año, igual que la tabla del informe del 28-11.

## 2. Susceptibilidad y semáforo

El semáforo de cada equipo lo decide **su componente más sensible**. Se compara la dosis en su vida útil con la
**dosis de inicio** de ese componente:

- **verde:** menos del 10 % de la dosis de inicio;
- **ámbar:** entre el 10 y el 100 %;
- **rojo:** la supera.

| Familia | Inicio (Gy(Si)) | Falla típica | Fuente |
|---|---|---|---|
| Sensor de imagen CMOS/CCD | 10 | 100 | Goiffon et al., IEEE TNS 2012 |
| Flash / EEPROM | 50 | 100 | Gerardin et al., IEEE TNS 60(3), 2013 |
| MOSFET de potencia, reguladores, bipolares (ELDRS) | 100 | 500 | Oldham & McLean, IEEE TNS 50(3), 2003; NASA NEPP |
| MCU / FPGA COTS | 200 | 1 000 | INL/OSTI 1238384; Barnaby, IEEE TNS 53(6), 2006 |
| LCD / vidrio | 100 | 1 000 | opinión de expertos |
| Batería de litio | 1 000 | 10 000 | opinión de expertos |

Estos umbrales son el extremo bajo de los rangos publicados para electrónica comercial. Son un criterio de este
modelo, no normas. Nivel: evidencia técnica publicada para los rangos; opinión de expertos para el corte del
semáforo.

## 3. Equipos

| Equipo | Ubicación | Posición por omisión | Componentes | Enlace RF |
|---|---|---|---|---|
| Monitor de signos vitales | cuarto | 0.9 m a la cabecera, 1.5 m de alto | flash, MCU, MOSFET, LCD, batería | WMTS 608 |
| Cámara de vigilancia | cuarto | esquina, 2.6 m | **sensor de imagen**, flash, MCU | Wi-Fi 5 GHz |
| Bomba de infusión | cuarto | poste, 1.1 m | MCU, flash, MOSFET, batería | Wi-Fi 2.4 GHz |
| Televisión | cuarto | muro, 1.8 m | flash, MCU, LCD, MOSFET | TV UHF |
| Pulsera de telemetría BLE | paciente | muñeca | flash, MCU, batería | BLE |
| Oxímetro de pulso | paciente | dedo | flash, MCU, MOSFET, batería | BLE |
| Gateway BLE | pasillo | junto al emisor BLE del mapa | flash, MCU, MOSFET | BLE |
| Router / AP Wi-Fi | pasillo | junto al emisor Wi-Fi 5 del mapa | flash, MCU, MOSFET | Wi-Fi 5 GHz |

Las posiciones son editables (x, y, z en la tabla).

Por omisión se simulan **los equipos que permanecen en la habitación todo el tiempo** y la infraestructura del
pasillo. La pulsera y el oxímetro se suman con la casilla «equipos en el paciente»: su dosis depende de cuánto tiempo
los use cada paciente.

**Conectividad.** El nivel RF de cada equipo se lee del campo 3D de su servicio en su posición (`nivelEnPunto`) y se
compara con el umbral y el margen de ese servicio. Si la capa no está activa, el estado es «capa no activa».

## 4. Vista

- **Corte 2D:** heat map de la dosis en escala logarítmica (1 mGy–100 Gy por año). Se usa una rampa secuencial
  monótona en luminosidad, que se lee igual en modo claro, en modo oscuro y en gris. Encima van el paciente y los
  equipos (cuadros con el color del semáforo).
- **Ambas:** sobre el color de la dosis, un **rayado** marca donde la capa RF mostrada no tiene servicio y una **línea
  blanca** marca su umbral. Así se leen juntos el daño (color) y la conectividad (rayado).
- **Babylon:** los mismos cortes como texturas, o el volumen apilado. Además:
  - cama y paciente;
  - cada equipo como **primitiva etiquetada**, coloreada por el semáforo, con un **anillo** del color de su
    conectividad RF y una etiqueta con Gy/año y dBm;
  - fondo y etiquetas según el tema de la app (clase `dark`).
- **Leyenda** con las décadas, el semáforo y la clave RF.

## 5. Validación propuesta (dosímetros pegados a los equipos)

1. **Dosímetros.**
   - OSL de Al₂O₃:C (p. ej. nanoDot) o TLD-100 (LiF:Mg,Ti), en pares, pegados con cinta a la carcasa de cada equipo
     del cuarto, en la cara que mira a la cama: monitor, cámara, bomba y TV.
   - Uno de control en el pasillo, junto al AP.
   - Uno de fondo fuera de la zona controlada.
   - Opcional: un dosímetro electrónico de lectura directa en el monitor, para ver el perfil temporal y comprobar T_ef.
   - **Cámara de ionización calibrada del sitio** (el Dr. confirma que hay una en cada sitio): el día de cada alta, medir
     la tasa a 1 m del paciente y junto a cada equipo (monitor, cámara, bomba, TV). Da la tasa inicial sin esperar al
     laboratorio y calibra Γ·A·f_cuerpo; los OSL dan la dosis integrada. El mismo procedimiento sirve para las demás
     salas: ver [ELECTRONICA-SALAS.md](ELECTRONICA-SALAS.md) §6.
2. **Periodo.** Un trimestre, o 25 pacientes. Se anota por paciente: actividad, horas de estancia y posición de la
   cama (y si se movió el equipo).
3. **Lectura.** Por el laboratorio de dosimetría acreditado que ya lee los dosímetros del personal. Se resta el fondo.
   El kerma en aire leído se convierte a Gy(Si) con el factor ≈ 1.
4. **Comparación.** En el diálogo se ponen la actividad media, los pacientes y las horas del periodo, y las posiciones
   medidas.
   - **Aceptable:** cociente medido/modelo entre 0.5 y 2. Es un orden de magnitud: el modelo no tiene dispersión en
     los muros ni la autoatenuación real.
   - **Medido > 2 × modelo:** revisar la posición y el T½ biológico.
   - **Medido < 0.5 × modelo:** se puede usar `factorCuerpo` ≈ 0.6–0.7.
5. **Acción.**
   - Rojo o ámbar confirmados: alejar el equipo (la dosis baja con 1/d²) o ponerle una pantalla local de plomo. Unos
     3 mm de plomo la reducen a la mitad, aproximadamente; 11 mm (la TVL de banda ancha del repo), a una décima.
   - Rotar el equipo entre cuartos.
   - Usar flash con ECC.
   - Registrar la dosis acumulada en el expediente del equipo y repetir la medición una vez al año.

Nivel: opinión de expertos / cálculo propio (método); dosimetría con TLD/OSL es práctica estándar.

## 6. Límites

- Es una fuente puntual, sin dispersión ni acumulación (buildup) dentro del cuarto. Fuera del cuarto, el motor de
  dosis sí aplica su modelo de transmisión de banda ancha.
- No se modela el tiempo que el paciente pasa en el baño ni de pie.
- Los umbrales son genéricos. El fabricante casi nunca publica la dureza a radiación de un equipo comercial.
- Los equipos son primitivas: no hay modelos 3D con licencia compatible con este repositorio público
  ([BUNKER-REAL-3D.md](BUNKER-REAL-3D.md) §4).
