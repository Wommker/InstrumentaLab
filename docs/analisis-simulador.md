# InstrumentaLab: revisión y próximos pasos

Revisión del código local y documentación técnica: 28 de octubre de 2026. Las recomendaciones de este documento no están implementadas por el cambio de interfaz.

## Qué hay realmente

El navegador ejecuta `web/app.js` y `web/simulation.js`, no el núcleo Python. Ya permite variables constantes o con rampas, conversión de unidades, transmisores calibrados, control por corriente progresivo u ON/OFF con histéresis, posición de válvula, acciones sobre varias variables y balance volumétrico básico. Las tendencias de presión representan escenarios de prueba elegidos por el usuario, no predicciones hidráulicas.

El controlador progresivo actual es un escalador de corriente: no compara una consigna con una medida y no es un PID. La apertura de válvula se obtiene directamente de la señal, sin tiempo de carrera. El cálculo web se actualiza aproximadamente cada segundo y utiliza el tiempo real transcurrido.

El núcleo Python ya tiene medición diferencial, ruido, sesgo, respuesta lenta, retardos de transporte, calidad de señal y alarmas. Estas capacidades no están expuestas ni integradas en el editor web. Antes de ampliar modelos físicos conviene resolver esta separación: un contrato de datos y casos de prueba comunes entre motores, o elegir uno como autoridad. Mantener dos implementaciones sin pruebas de equivalencia hará que los mismos diagramas den resultados distintos.

## Comparación de enfoques

| Referencia | Enfoque documentado | Qué aprovechar aquí |
| --- | --- | --- |
| [Factory I/O: tags](https://docs.factoryio.com/manual/tags/) | Señales identificadas por tags, analógicas y digitales, con forzado manual. | Mantener la instrumentación y las E/S como centro del trabajo; distinguir claramente una medida conectada de un valor forzado de prueba. |
| [MathWorks: modelos de proceso](https://www.mathworks.com/help/ident/process-models.html) | Modelos de bajo orden con ganancia, constante de tiempo y retardo. | Simular respuestas graduales y demoras sin pedir al usuario propiedades completas del fluido. |
| [DWSIM: simulación dinámica](https://dwsim.org/help/main/31-dynamic-simulation-structure-and-configuration.html) | Relaciones presión–caudal, integración temporal, eventos y matrices causa–efecto. | Aprovechar eventos, tendencias y causa–efecto; dejar la resolución hidráulica completa fuera del modo básico. |

Esta comparación es funcional y documental; no es un benchmark ejecutado de esos productos.

## Mecánica de fluidos: alcance recomendado

No añadir un solucionador completo por defecto. Ofrecer tres niveles explícitos:

1. **Escenario de prueba:** valor fijo, rampa y, como ampliación, escalón o secuencia. Ejemplo: pasar de 3 a 6 bar en 8 segundos. Solo interesa probar la reacción de la instrumentación.
2. **Respuesta dinámica simplificada:** la presión responde gradualmente a alimentación, descarga o apertura de válvula. El usuario configura presión objetivo, rapidez y demora; la interfaz puede mostrar opciones sencillas con valores numéricos editables. Internamente se puede usar un modelo de primer orden con retardo y ganancia. Una presión objetivo se aproxima gradualmente, a diferencia de una rampa que termina en un tiempo fijado.
3. **Balance físico opcional:** conservar el balance de volumen para nivel y ofrecer modelos presión–caudal solo cuando un caso de uso lo justifique. Un llenado volumétrico por sí solo no determina la presión: no inferir presión real de un porcentaje lleno sin definir el modelo y sus supuestos.

El segundo nivel es la mejor siguiente ampliación para ensayar lazos. Debe distinguir la dinámica propia del proceso del tiempo de respuesta del transmisor y del tiempo de carrera de la válvula. Las rampas sirven como perturbaciones deliberadas, no como un segundo mecanismo oculto que contradiga el efecto de la válvula.

Para un ejemplo de descarga: configurar un objetivo de presión con la válvula cerrada, otro con la válvula abierta y la rapidez de respuesta. Así el controlador puede modular la apertura y observar un equilibrio, en lugar de limitarse a restar presión indefinidamente. Estos valores serían supuestos del escenario o datos ajustados a mediciones, no propiedades inferidas automáticamente.

Si el objetivo futuro fuera predecir presión real, cavitación, golpe de ariete, compresibilidad o dimensionar una válvula, este modelo no bastaría: harían falta datos físicos y validación especializada. No usar escenarios simplificados para justificar límites de seguridad ni calibraciones reales.

## Prioridades recomendadas

1. **Coherencia y diagnóstico del modelo.** Validar rangos de calibración, unidades, señales sin origen y conexiones incompatibles. Mostrar por qué no hay lectura. Usar un paso interno de integración acotado y repetible, independiente de los retrasos de la pestaña del navegador; no resolver un lapso largo como un único salto.
2. **Gráficas del lazo.** Presión/temperatura/nivel medido, consigna cuando exista, mA y apertura de válvula sobre el mismo eje temporal, con escalas y unidades separadas. Añadir eventos ON/OFF y alarmas para poder explicar la respuesta.
3. **Dinámica simple y fallos.** Respuesta gradual del proceso, demora, carrera de válvula, señal congelada, pérdida de señal y comportamiento de fallo configurable. Aprovechar ruido y respuesta lenta ya presentes en Python sin exigirlos en cada caso básico.
4. **Control opcional más completo.** Mantener el traductor mA actual y el ON/OFF. Añadir un modo regulador separado con consigna, manual/automático y posteriormente PI/PID, límites de salida y protección contra acumulación integral. No llamar PID al escalador actual.
5. **Instrumentación avanzada accesible.** Llevar al editor las entradas alta/baja para medición diferencial y las alarmas independientes del controlador. Separar la alarma que informa del enclavamiento que ordena detener o actuar.
6. **Edición segura y pruebas repetibles.** Deshacer/rehacer, duplicación de lazos, escenarios guardados, restablecimiento completo del estado y registro de eventos. Preparar el contrato de E/S para PLC; implementar la comunicación después de estabilizar el motor.

La siguiente entrega recomendable sería una gráfica temporal del lazo acompañada por un único modelo de respuesta gradual de presión. Eso permite comprobar visiblemente el beneficio antes de añadir más complejidad.
