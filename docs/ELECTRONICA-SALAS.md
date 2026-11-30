# Efectos de la radiación en la electrónica: todos los tipos de sala

Funcionalidad **permanente** de RadShield (decisión del Dr., 29-11-2026). Extiende el mapa de la electrónica del cuarto
de I-131 (docs/ELECTRONICA-TID-3D.md, que no cambia) a todas las salas de la red GAMMA.

- **Bandera:** `VITE_ELECTRONICA_SALAS`, **apagada por omisión** (también en `.env.staging`). Vive dentro del panel de
  `VITE_ELECTRONICA_TID_3D`, que también debe estar encendida (y ésta requiere `VITE_MAPA_RF_3D`).
- **Por qué una bandera nueva y no reutilizar `VITE_ELECTRONICA_TID_3D`:** el I-131 ya tiene calendario propio (beta en
  producción el 11-01-2027, validación OSL en curso) y su motor no cambia. Las 12 salas nuevas traen física nueva
  (neutrones, activación, rayos X de baja energía) que necesita su propia revisión por el físico/ESR y su propia
  calibración con la cámara de ionización. Con dos banderas, cada parte sale a producción cuando esté validada, sin
  arrastrar a la otra; con la bandera nueva apagada, el panel del I-131 es idéntico al de `main`.
- **Código:** motor `src/lib/rf/efectosSalas.ts`; estado `src/sections/dialogs/mapaRF3D/usoEfectosSala.ts`; panel
  `src/sections/dialogs/mapaRF3D/EfectosSala.tsx`; integración en `MapaRF3DDialog.tsx`.
- **Pruebas:** `src/__tests__/lib/efectosSalas.test.ts` y `src/__tests__/dialogs/MapaRF3DEfectosSalas.test.tsx`.

Las recomendaciones son técnicas, no clínicas; ATA 2025 no aplica. Cada número lleva su nivel de evidencia: **norma**,
**publicado** (revisado por pares), **fabricante** u **OE** (opinión de expertos / orden de magnitud). En el panel, el
nivel y la cita aparecen al pasar el cursor sobre cada campo.

## 1. Modelo

En un punto *p* (un equipo o una celda de la malla), por año:

| Magnitud | Fórmula | Qué es |
|---|---|---|
| Dosis total ionizante | D = Σ K1m · (Si/aire) · T_muros · T_local / d² | Gy(Si)/año |
| Fluencia de neutrones | Φ = Σ N [T_n / (4π d²) + 1{dentro} · (5.4 + 1.3) / (2π S)] | n/cm²/año: directa + dispersa + térmica (McCall; NCRP 79/151) |
| Fluencia eq. a 1 MeV | Φ_eq = Σ N [T_n / (4π d²) + 1{dentro} · (0.3·5.4 + 0.01·1.3) / (2π S)] | para el daño por desplazamiento (NIEL). Los pesos 0.3 y 0.01 son OE |
| Eventos singulares | SEU/año = Φ · σ · bits | σ = 10⁻¹⁴ cm²/bit equivalente de SRAM (orden de Baumann 2005, OE en el número) |

- **K1m:** kerma en aire a 1 m de la fuente por año, sin blindaje. Sale de la carga de trabajo de la sala (§2).
- **Si/aire:** cociente (μen/ρ)Si/(μen/ρ)aire de NIST a la energía efectiva. A 364–1 250 keV vale ≈ 1. A 55 keV (CT y
  fluoroscopia) vale ≈ 5.3, y a 20 keV (mastografía) ≈ 7.6: el silicio absorbe más que el aire a baja energía. Es
  conservador para chips dentro de una carcasa metálica.
- **T_muros:** el cociente con/sin barreras del motor de dosis (`doseFieldEngine`), con la modalidad de la sala y las
  **mismas capas** que ve el mapa RF.
- **T_local:** blindaje propio de la fuente (celda caliente, dispensador, autoblindaje del ciclotrón) para los equipos
  que no están dentro de él; y blindaje propio del equipo (p. ej., la mampara de la mastografía), con la capa
  hemirreductora de plomo de la fuente.
- **N:** neutrones emitidos al año. **S:** superficie interior de la sala (de la huella del plano y el plafón).
  **T_n:** 10^(−Σ t/TVL) con TVL de neutrones rápidos ≈ 250 mm de concreto y 300 mm de ladrillo (orden de NCRP 151 e
  IAEA SRS-47; OE). El plomo casi no frena neutrones rápidos y no se cuenta. Fuera de la sala no hay término de sala.

La malla (heat map) usa la transmisión de los muros desde el punto de referencia, una vez por celda. El blindaje local
de cada fuente se aplica a más de 0.6 m de ella.

## 2. Salas, fuentes y carga por omisión (todo editable)

| Sala | Fuentes y espectro | Neutrones / activación | Carga por omisión (evidencia) |
|---|---|---|---|
| **LINAC** | Fuga del cabezal (0.1 % a 1 m, ×2 por IMRT) y dispersión del paciente (10⁻³, OE); MV | Sí, con energía alta > 10 MV: Q = 0.5×10¹² n/Gy (0.14–1.2×10¹² a 15–18 MV según el modelo; Naseri y Mesbahi 2010). Activación residual de 10 µGy/h a 1 m, 1 000 h/año (OE) | W = 450 Gy/sem, 50 sem; 25 % de la carga a 15 MV |
| **Ciclotrón** | Neutrones del blanco (p,n), ≈ 1–2 MeV; γ prontos y 511 keV | 2×10¹⁰ n/s por µA (simulación de 3×10¹⁰ y canal (p,n) de 1.1×10¹⁰ según IAEA-TECDOC-1211; Konheiser et al.); autoblindaje ×10⁻³ (OE, tomar del plan de sitio); activación de 100 µGy/h, 2 000 h/año (OE) | 40 µA, 500 h de haz al año |
| **Gamma Knife** | Co-60, 1.25 MeV: fuga y dispersión durante el tratamiento | No | 50 µGy/h a 1 m durante 400 h/año (**OE: medir con la cámara de ionización**) |
| **Gammacámara / SPECT** | Paciente con Tc-99m, 140 keV | No | 740 MBq, 2 500 pacientes, estudio a las 2 h, 0.5 h en la sala |
| **PET/CT** | Paciente con F-18 (511 keV) y dispersión del CT (κ = 3×10⁻⁴ cm⁻¹ × DLP, NCRP 147) | No | 370 MBq, 3 000 pacientes, 1 h de captación, 0.4 h en la sala; DLP de 600 mGy·cm |
| **Inyección / captación** | Paciente con F-18 en reposo | No | 370 MBq, 1 500 pacientes por cuarto, 1 h |
| **Radiofarmacia** | Celda de síntesis (150 GBq de F-18, 1 h, 250 al año, 75 mm de Pb), dispensador (50 GBq, 750 h/año, 50 mm) y activímetro | No | — |
| **CT** | Dispersión: κ cabeza 9×10⁻⁵ y cuerpo 3×10⁻⁴ cm⁻¹ × DLP (1 200 y 550 mGy·cm; NCRP 147); ≈ 55 keV | No | 9 000 pacientes, 30 % de cabeza |
| **Arco en C** | Dispersión: 5 µGy a 1 m por Gy·cm² de KAP (**OE: calibrar**) | No | 1 500 procedimientos de 50 Gy·cm² |
| **HDR** | Ir-192 fuera del contenedor, ≈ 380 keV; actividad media del ciclo de recambio | No | 370 GBq, recambio cada 90 d, 100 h/año |
| **Rayos X** | Secundaria de 0.034 mGy/paciente a 1 m (orden de NCRP 147; OE) | No | 12 000 pacientes |
| **Mastografía** | Secundaria de 0.02 mGy/paciente a 1 m (OE), ≈ 20 keV | No | 8 000 pacientes |
| **I-131** | El modelo de docs/ELECTRONICA-TID-3D.md, sin cambios | No | 7.4 GBq, 100 pacientes |

Las Γ de los radionúclidos son las del catálogo de modalidades de RadShield, las mismas del cálculo de blindaje.

**Equipos típicos que permanecen en cada sala** (posición editable, con el modelo genérico o una caja):

- monitores (de signos, pantallas suspendidas, consolas);
- bombas e inyectores (de contraste y de radiofármaco);
- cámaras (CCTV, SGRT, la infrarroja del Gamma Knife, la de dentro de la celda);
- routers, AP y gateways;
- PC, UPS, teléfonos e intercomunicadores;
- sensores IoT, el de presión diferencial de la celda y los láseres;
- robots (módulo de síntesis, brazo del dispensador, equipo de carga diferida);
- el electrómetro del activímetro, el detector DR inalámbrico (en su cargador) y el monitor de área del ciclotrón.

## 3. Umbrales por componente y referencias

| Familia | Inicio TID (Gy(Si)) | Inicio NIEL (n/cm², 1 MeV eq.) | SEU | Referencia (verificada) |
|---|---|---|---|---|
| Sensor de imagen CMOS/CCD | 10 | 10⁹ | — | Goiffon et al., IEEE TNS 2012; Srour et al. 2003 |
| Flash / EEPROM | 50 | 10¹³ | — | Gerardin et al. 2013 |
| MOSFET de potencia, reguladores, bipolares | 100 | 10¹¹ | — | Oldham y McLean 2003; Srour et al. 2003 |
| MCU / FPGA | 200 | 10¹³ | sí (SRAM, configuración; posible SEL) | Barnaby 2006; Baumann 2005 |
| DRAM / SRAM (PC, router, UPS) | 300 (OE) | 10¹³ | sí (≈ 1/100 por bit de la SRAM en DRAM; OE) | Baumann 2005; Wilkinson et al. 2005 |
| LED, optoacoplador, fibra | 100 | 10¹⁰ | — | Girard et al. 2013; Johnston 2013 |
| LCD / vidrio | 100 (OE) | — | — | OE |
| Batería de litio | 1 000 (OE) | — | — | OE |
| **DCEI (marcapasos, DAI)** | TG-203: < 2 Gy bajo; 2–5 medio; > 5 alto; con neutrones, alto | — | sin umbral con neutrones | AAPM TG-203 (Tabla VI); TG-34 (2 Gy); Elders et al. 2013 |

Lista de referencias, con DOI comprobado en Crossref el 29-11-2026:

1. Miften M et al. *Management of radiotherapy patients with implanted cardiac pacemakers and defibrillators: A Report
   of the AAPM TG-203.* Med Phys 2019;46(12):e757. doi:10.1002/mp.13838. PMID 31571229.
2. Marbach JR et al. *Management of radiation oncology patients with implanted cardiac pacemakers: Report of AAPM Task
   Group No. 34.* Med Phys 1994;21(1):85-90. doi:10.1118/1.597259.
3. Elders J et al. *High incidence of implantable cardioverter defibrillator malfunctions during radiation therapy:
   neutrons as a probable cause of soft errors.* Europace 2013;15(1):60-65. doi:10.1093/europace/eus197.
4. Wilkinson JD et al. *Cancer-radiotherapy equipment as a cause of soft errors in electronic equipment.* IEEE Trans
   Device Mater Reliab 2005;5(3):449-451. doi:10.1109/TDMR.2005.858342.
5. Baumann RC. *Radiation-induced soft errors in advanced semiconductor technologies.* IEEE Trans Device Mater Reliab
   2005;5(3):305-316. doi:10.1109/TDMR.2005.853449.
6. Srour JR, Marshall CJ, Marshall PW. *Review of displacement damage effects in silicon devices.* IEEE TNS
   2003;50(3):653-670. doi:10.1109/TNS.2003.813197.
7. Oldham TR, McLean FB. *Total ionizing dose effects in MOS oxides and devices.* IEEE TNS 2003;50(3):483-499.
   doi:10.1109/TNS.2003.812927.
8. Gerardin S et al. *Radiation effects in flash memories.* IEEE TNS 2013;60(3):1953-1969. doi:10.1109/TNS.2013.2254497.
9. Girard S et al. *Radiation effects on silica-based optical fibers: recent advances and future challenges.* IEEE TNS
   2013;60(3):2015-2036. doi:10.1109/TNS.2012.2235464.
10. Johnston AH. *Radiation effects in optoelectronic devices.* IEEE TNS 2013;60(3):2054-2073. doi:10.1109/TNS.2013.2259504.
11. Naseri A, Mesbahi A. *A review on photoneutrons characteristics in radiation therapy with high-energy photon beams.*
    Rep Pract Oncol Radiother 2010;15(5):138-144. doi:10.1016/j.rpor.2010.08.003.
12. Smith DS, Stabin MG. *Exposure rate constants and lead shielding values for over 1,100 radionuclides.* Health Phys
    2012;102(3):271-291. doi:10.1097/HP.0b013e318235153a.
13. Konheiser J et al. *Source term calculation and validation for ¹⁸F-production with a cyclotron for medical
    applications at HZDR.* arXiv:1903.02453 (J Radiol Prot). Cita IAEA-TECDOC-1211 para el canal (p,n).
14. NIST, *X-Ray Mass Attenuation Coefficients* (Hubbell y Seltzer): tablas de Si (Z = 14) y aire, consultadas el 29-11-2026.
15. Normas sin DOI: NCRP Report 147 (2004), NCRP Report 151 (2005), NCRP Report 79, IAEA SRS-47 y JEDEC JESD89B (flujo
    de referencia a nivel del mar ≈ 13 n/cm²/h por encima de 10 MeV). No se reproducen: sólo se cita el número.

Las referencias de Goiffon (2012) y Barnaby (2006) vienen del modelo del I-131 (#88). No se volvieron a cotejar aquí.

## 4. Semáforo

- **TID y NIEL** (como en el I-131): verde si la vida útil se queda por debajo del 10 % de la dosis o la fluencia de
  inicio del componente más sensible; ámbar entre 10 y 100 %; rojo si la supera.
- **SEU:** verde por debajo de 0.1 al año, es decir, uno cada 10 años; ámbar de 0.1 a 10; rojo desde 10 (OE). Como
  referencia, a nivel del mar un equipo con 1 Mbit tiene ≈ 10⁻³ SEU al año.
- **Combinado (dosis + señal RF):** manda el peor de la radiación. Si el equipo **necesita** la red inalámbrica
  (telemetría, alarma, detector DR) y no tiene servicio en su capa, sube un nivel: verde pasa a ámbar y ámbar a rojo. Un
  equipo que se degrada y además no reporta es una falla silenciosa.

  El color de la carcasa en 3D es el combinado; el anillo a sus pies es la señal RF.

**Recomendaciones automáticas por equipo:**

- **TID:** distancia para bajar al 5 % del inicio, por inverso del cuadrado. O bien los mm de plomo del lado de la
  fuente, según la capa hemirreductora de su espectro. Si hacen falta más de 12 mm de plomo, se recomienda reubicar.
- **Neutrones:** el plomo no sirve. Hay que sacar el equipo de la sala o al final del laberinto. Si debe quedarse,
  polietileno borado de 5 cm o más y una lámina de Cd o B para los térmicos. Las cámaras van fuera, con mirilla o espejo.
- **SEU:** memoria con ECC, watchdog y reinicio remoto; registrar cada cuelgue.
- **Sin señal:** AP o gateway dentro de la sala, por cable o fibra a través del pasamuros.

## 5. Resultado en las salas de ejemplo (sintéticas, valores por omisión)

| Sala | Equipo | Gy(Si)/año | Neutrones (n/cm²/año) | Semáforo radiación | Lectura |
|---|---|---|---|---|---|
| LINAC, 25 % a 15 MV | Cámara CCTV a 4.6 m | 3.2 | 2.8×10⁹ | rojo (TID, NIEL y ≈ 110 SEU/año) | Es lo que se ve en los búnkeres: las cámaras duran pocos años. Va fuera o tras espejo |
| LINAC | PC de la consola, fuera | 3 mGy | ≈ 10³ | verde | — |
| Ciclotrón autoblindado | PLC en la bóveda | 0.22 | 3×10⁹ | rojo (SEU) | Los neutrones del término de sala dominan. Anotar reinicios |
| Gamma Knife | Todos | ≤ 10 mGy | — | verde | Calibrar la tasa con la cámara de ionización |
| PET/CT | Inyector de contraste a 1.3 m | 1.7 | — | ámbar | Domina la dispersión del CT (Si/aire ≈ 5), no el 511 keV |
| CT | Inyector / bomba a 1.3 m | 4.2 | — | ámbar | Igual |
| Radiofarmacia | Módulo de síntesis (en la celda) | ≈ 50 | — | rojo | Sabido: la electrónica dentro de la celda se cambia; la PC fuera queda en verde |
| Radiofarmacia | Brazo del dispensador | ≈ 100 | — | rojo | Igual |
| HDR | Equipo de carga diferida a 1.1 m | 2.4 | — | ámbar | — |
| Arco en C | Pantallas suspendidas | 0.9 | — | ámbar | — |
| SPECT, inyección, rayos X, mastografía | — | < 0.4 | — | verde o ámbar (cámaras) | La mastografía, tras la mampara, en verde |

Nivel: cálculo propio con supuestos OE. Debe calibrarse (§6).

## 6. Calibración con la cámara de ionización del sitio

El Dr. confirma que **cada sitio tiene una cámara de ionización calibrada**. Con ella se calibra cada fuente.

**Cómo se mide:**

- Dentro de la sala, sin blindaje entre la fuente y la cámara.
- A una distancia conocida, con el factor de calibración vigente aplicado.

**Qué se mide:**

- **tasa** (µGy/h) con la fuente o el haz activos (LINAC, Gamma Knife, HDR, arco en C, celda, ciclotrón); o
- **integrado** (µGy por paciente o procedimiento), en CT, rayos X y mastografía.

El panel calcula k = medido / modelado y lo aplica a esa fuente en la tabla y en el heat map.

**Los neutrones no se calibran con la cámara de ionización.** Se toman del plan de sitio del fabricante o de un detector
de neutrones (rem-meter).

Validación opcional: un trimestre de OSL/TLD pegado a los equipos en ámbar o rojo, igual que en
docs/ELECTRONICA-TID-3D.md §5.

## 7. Integración (regla canónica de interconexión)

- **Mapa 3D:**
  - heat map log de TID en corte y volumen;
  - capas «RF», «Dosis» y «Ambas»: en «Ambas», el rayado marca dónde no hay servicio;
  - equipos con el color del semáforo combinado y el anillo RF;
  - marcador del punto de referencia: isocentro, blanco, paciente o celda.
- **Búnker «Esquemático / Real»:** el mismo selector de #88. En «Real» se cargan:
  - los GLB de equipo de `VITE_EQUIPO_GLB_BASE` (el ejemplo de cada sala trae una fuente de la modalidad, así que el
    LINAC, el Gamma Knife o el PET/CT toman su GLB si está configurado);
  - el cuarto importado en GLB, convertido fuera de línea (docs/IFC-A-GLB.md).
- **Mapa RF:** las mismas capas de muro sirven para la RF y para la gamma. El nivel de cada equipo sale de la capa de su
  servicio y entra al semáforo combinado.
- **Modelos 3D genéricos (#90, sin fusionar):** este PR **no depende de #90**. #90 elige el modelo por la `forma` del
  equipo (`MODELO_POR_FORMA`): monitor, cámara, bomba, router, gateway, TV, oxímetro y pulsera tendrán su modelo
  genérico al fusionarlo. Las formas nuevas (`pc`, `ups`, `robot`, `inyector`, `sensor`, `telefono`, `activimetro`,
  `detector`) se dibujan como caja hasta que se agreguen a ese mapa: es un cambio de una línea tras fusionar #90.
  Verificado: los dos PR se fusionan sin conflicto (`git merge-tree`).
- **CURIE / inventario:** botón «Carga de trabajo desde CURIE / inventario». Lee un JSON con el esquema
  `gamma.carga-sala.v1`:

  ```json
  { "esquema": "gamma.carga-sala.v1", "origen": "CURIE", "sitio": "Toluca", "sala": "petct", "periodo": "2026-01/2026-10",
    "n": 2800, "carga": { "pacientes": 2800, "A_MBq": 330 },
    "fuentesSelladas": [{ "nuclido": "Ir-192", "actividad_GBq": 370, "fecha_ref": "2026-09-15" }] }
  ```

  - Sólo se aceptan **agregados con n ≥ 5**. Se rechaza el archivo si trae nombre, CURP, RFC, NSS, expediente, fecha de
    nacimiento, teléfono, correo o domicilio.
  - Las claves de `carga` son las de la sala; las desconocidas se ignoran con aviso.
  - El Ir-192 del inventario se decae a la fecha de hoy.
  - La exportación desde CURIE (GAMMA-AI) queda pendiente de un PR allá.

## 8. Límites

- Es un **orden de magnitud** para decidir dónde poner un equipo. No es una garantía ni un cálculo de blindaje.
- Las fuentes son puntuales en la referencia de la sala. Ni el haz primario ni la rotación del gantry se modelan: un
  equipo dentro del haz primario necesita otro análisis.
- El término de sala de neutrones supone una sala cerrada; no modela el laberinto.
- σ de SEU y los pesos de NIEL son de orden de magnitud. El SEU real depende del nodo de fabricación y del ¹⁰B del chip.
- Si/aire supone silicio desnudo, así que es conservador con una carcasa.
- La dosis a un DCEI la da el plan de tratamiento (TG-203), no este mapa. El panel sólo clasifica el riesgo.
