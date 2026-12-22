# InstrumentaLab

Núcleo lógico de instrumentación en Python más un simulador visual 2D local. La entidad principal es el **lazo de control**. El editor conserva valores estáticos, rampas de prueba y balance simple de llenado; añade una respuesta gradual de presión configurable. Ninguno de estos modos resuelve mecánica de fluidos.

## Filosofía de objetos

- **Proceso** (`Tank`, `ProcessLine`): contiene variables identificadas por etiqueta y ubicación. Puede calcular volumen y porcentaje de llenado por balance entre flujo entrante y saliente; el editor web permite tendencias independientes sin exigir diámetro, compresibilidad ni caudal. Admite valores fijos para pruebas.
- **Variable de proceso**: soporta presión, temperatura, caudal y nivel. Se actualiza explícitamente con un valor y un instante, o se configura con un valor constante.
- **Sensor**: mide una variable o la diferencia entre dos variables de la misma dimensión. Puede incorporar sesgo, ganancia, ruido y respuesta lenta.
- **Transmisor**: recibe una medida de un sensor separado o directamente de una variable de proceso (instrumento integrado). Su módulo de calibración puede traducir, por ejemplo, 0–100 psi a 4–20 mA.
- **Switch**: crea una salida ON/OFF a partir de umbrales de presión, temperatura, caudal o nivel, con banda muerta opcional.
- **Controlador**: recibe canales con nombres como `PV`, puede convertir 4–20 mA de vuelta a unidades de ingeniería y ejecuta reglas declarativas en español o una acción simple de presión alta con histéresis. No evalúa código libre.
- **Elemento final de control**: recibe una orden en porcentaje o 4–20 mA y expone su apertura entre 0 y 100 %. Un vínculo `ProcessActuator` indica si gobierna la entrada o la salida del proceso.
- **Señales**: matriz central con un valor por canal en unidad canónica, calidad, origen, instante e incertidumbre básica. `view()` convierte solo para presentación.
- **Alarmas**: observan cualquier canal, incluso sin controlador asociado. Admiten reconocimiento manual.
- **Conexiones**: permiten rutas explícitas y retardos de transporte. El motor detecta dependencias circulares.

Para presiones se calcula en Pa; para temperaturas absolutas, K; para diferencias térmicas, ΔK; para caudal, m³/s; para niveles lineales, m; para corriente, A; y para órdenes, %. Se admiten psi, kPa, bar, °C, °F, L/min, m³/h, mA y otras unidades definidas en `units.py`. Las conversiones se realizan en los límites de entrada y salida; no se recalcula una matriz completa para cada unidad de visualización.

## Editor local de diagramas

El editor está en `web/` y funciona sin servicios remotos. Permite crear símbolos 2D para tanques o tuberías, instrumentos (sensores, indicadores, transmisores y switches), controladores y elementos finales; moverlos; configurar valores constantes; y conectarlos arrastrando entre puntos de cualquiera de los cuatro lados. Los puntos no son entradas ni salidas fijas: el sentido se establece al conectar. El estado se guarda en `localStorage` y se puede importar/exportar como JSON. El botón de la luna alterna el tema claro/oscuro y recuerda la elección en el navegador.

Las etiquetas son el título principal de cada símbolo; el nombre queda como dato secundario. Cada objeto mantiene variables de presión, temperatura, caudal y nivel identificadas solo por etiqueta. En el menú derecho, entra a **Variables** para añadirlas y elegir **Estática**, **Subir**, **Bajar** o, para presión, **Respuesta gradual a válvula**. Conecta el objeto directamente al instrumento y selecciona allí la variable medida. En el modo de balance también puedes asociar el nivel al llenado y el caudal a la entrada o salida nominal. Un instrumento de temperatura no puede leer presión. Un switch tiene umbrales ON y OFF independientes.

El panel derecho muestra la lectura y un menú de opciones; cada opción abre un solo formulario. El transmisor entrega 4–20 mA. El controlador recibe esa corriente y permite una respuesta **progresiva** o **ON/OFF** con umbrales y órdenes configurables en mA; no es un PID. La válvula convierte 4–20 mA en 0–100 % de apertura. En los modos de prueba antiguos se pueden añadir varias órdenes manuales sobre las variables. En **Respuesta gradual**, la apertura de la válvula gobierna directamente el objetivo de presión y las tasas manuales sobre esa misma variable se ignoran para evitar una doble acción.

### Estados visuales y PLC

El fondo del lienzo se puede arrastrar para desplazarse sin mover los equipos. En **Símbolo 2D** cada equipo ofrece dos dibujos locales; la elección no altera la simulación. La válvula muestra su compuerta y vástago según el porcentaje de apertura. La compuerta se anima en el nivel 2, y el movimiento se desactiva si el sistema solicita movimiento reducido. Los diagramas nuevos empiezan en nivel 2; un botón visible **Animación: sí/no** permite cambiarlo sin abrir Proyecto. Los diagramas guardados conservan su preferencia.

Las conexiones hidráulicas tienen una dirección explícita: **equipo → válvula** controla su salida y **válvula → equipo** controla su entrada. En **Ruta de fluido** de la válvula se eligen origen y destino; en **Ruta de fluido** del equipo se puede elegir la válvula de entrada o de salida y los caudales nominales. El asistente **Crear lazo** muestra la cadena equipo → transmisor → controlador → válvula, permite reutilizar una válvula sin conexiones y, para un lazo de entrada, elegir un equipo existente como origen. Los enlaces mecánicos de diagramas anteriores siguen funcionando con la función de entrada/salida configurada en la válvula.

El balance simple transporta al destino el caudal nominal de salida del origen multiplicado por la apertura de la válvula. Si hay varias válvulas de salida, reparte el caudal nominal por igual entre ellas antes de aplicar cada apertura. La entrada externa nominal se suma al caudal recibido. En el modo de tendencias por variable, esos caudales solo alimentan la visualización; **no calculan la presión**. Ninguna animación implica una predicción física del flujo.

En **Proyecto → Visualización** se elige **Nivel 1 · Estado** (cambios inmediatos, sin animación) o **Nivel 2 · Animado** (transiciones de llenado, aguja y vástago, y movimiento simbólico en líneas activas). El nivel se guarda con el diagrama y se incluye al exportarlo. El tanque o la línea muestran el porcentaje de llenado solo si usan el balance de volumen; una línea indica flujo únicamente cuando hay un caudal configurado o medido. La aguja de un transmisor usa su rango de calibración; la de un sensor o indicador usa la escala visual configurable en **Medición**. El elemento final desplaza su vástago según su apertura. La animación no interviene en los cálculos y se desactiva si el sistema solicita movimiento reducido.

Se puede añadir un **PLC** desde la biblioteca o seleccionar ese modo en un controlador. Acepta varias entradas eléctricas de transmisores (comparación en mA) y switches (ON/OFF). Cada elemento final conectado recibe una salida propia. En **Entradas y salidas PLC**, se agregan condiciones por salida y se elige **todas (AND)** o **cualquiera (OR)**, más las corrientes ON/OFF entre 4 y 20 mA. Un switch mide directamente la variable del objeto, aplica sus umbrales e histéresis y envía su estado al PLC. Una entrada ausente o una regla sin condiciones deja esa salida sin orden y genera diagnóstico. El PLC es una lógica didáctica declarativa evaluada con el paso del simulador; no emula tiempos de barrido, enclavamientos de seguridad ni un PLC industrial real.

El diagrama inicial muestra un lazo circular completo **PL-101 → PT-101 → PIC-101 → PCV-101 → PL-101**. Las conexiones indican sentido, medio y señal; una leyenda distingue la toma de proceso, la señal eléctrica y la acción mecánica. Un panel señala conexiones incompatibles, señales sin origen y calibraciones inválidas; al elegir un diagnóstico se localiza el símbolo. También puedes añadir **«Descarga por presión»** o **«Cierre de alimentación»**. En el ejemplo, la presión empieza en 100 kPa y se aproxima a 500 kPa con la válvula de descarga cerrada, o a 120 kPa con la válvula abierta. La constante de tiempo es 5 s y la demora de la acción 1,5 s. El transmisor escala 0–500 kPa a 4–20 mA; el controlador conmuta a 15,2 mA y retorna a 9,76 mA. Son supuestos editables de ensayo, no predicciones físicas.

### Crear y comprender un lazo

**Crear lazo** abre una guía breve para configurar una prueba de presión alta: tanque o tubería, etiqueta del equipo, función de la válvula, unidad, presión inicial, objetivo, umbral de actuación y presión después de actuar. El editor genera un lazo completo y editable. La unidad elegida se aplica al proceso y a la calibración; cambiar de unidad en el formulario convierte los valores mostrados. **Lazos** muestra el estado de cada cadena, el siguiente paso pendiente y un recorrido plegable. **Ver lazo** resalta sus símbolos. Los diagramas anteriores se migran al abrirse y se guardan en el formato nuevo en este navegador.

El proceso contiene las variables físicas; el **instrumento** mide directamente una de ellas y, si es transmisor, la convierte a corriente. Un sensor separado puede alimentar un transmisor; un indicador muestra la magnitud medida sin añadir una tarjeta intermedia de variable. Los diagramas antiguos con puntos de lectura se migran automáticamente: se unen los enlaces equipo–transmisor o se conserva la lectura independiente como indicador. El resumen «Entrada → Transformación → Salida» está en **Conexiones y señal**. Los valores forzados llevan una marca **PRUEBA**. El modo del controlador llamado **Escalado de corriente** convierte un rango de mA en otro: no mantiene una consigna. El modo **ON/OFF** sí cambia de estado en sus umbrales configurados.

**Simular** inicia o continúa el reloj y **Pausar** conserva el estado. **Paso 0,25 s** avanza exactamente un paso mientras está pausado. La gráfica se abre en el primer ensayo si el usuario todavía no ha elegido su preferencia de plegado. Registra eventos del controlador, la válvula y el comienzo de la bajada de presión; sus marcas se pueden consultar sobre el mismo eje temporal. **Reiniciar** devuelve las variables al inicio y borra curvas y eventos. Al pulsar una conexión se muestran sus propiedades; para borrarla se usa **Eliminar conexión**. Los botones **Deshacer/Rehacer** recuperan hasta 50 ediciones de la sesión; no registran los pasos automáticos de la simulación.

La ecuación de cada paso es `P_nueva = P_actual + (P_equilibrio - P_actual) × (1 - exp(-Δt/τ))`; `P_equilibrio` interpola linealmente entre los objetivos de válvula cerrada/abierta usando la apertura después de la demora. Se admite una función de válvula por variable de presión (entrada **o** descarga); el sistema diagnostica si se conectan ambas. No se calculan propiedades del fluido, pérdida de carga, cavitación, golpe de ariete ni capacidad real de la válvula. No utilizar la tendencia para diseño, dimensionamiento o decisiones de seguridad.

La tarjeta de válvula permite elegir **Entrada / alimentación** o **Salida / descarga**. En balance volumétrico, su apertura también modula el caudal nominal correspondiente. Sus acciones adicionales pueden afectar varias variables del objeto o el porcentaje de llenado. El motor toma la posición de la válvula al inicio de cada paso temporal para evitar un ciclo algebraico instantáneo.

Debajo del diagrama, **Respuesta del sistema** compara simultáneamente presión del proceso, corriente del transmisor, corriente de salida del controlador y apertura de válvula en cuatro pistas con el **mismo eje de tiempo**, cada una con unidad y escala propias. El botón **Comparar lazo** alterna con la vista de una sola señal, donde se conserva el selector de tarjetas y variables. La gráfica se puede plegar y desplazar horizontalmente; guarda hasta 3000 muestras por señal durante la sesión, no en `localStorage`. **Reiniciar** vuelve a las condiciones iniciales y borra las curvas.

El reloj web integra siempre en pasos de **0,25 s simulados**. Si una actualización visible del navegador se retrasa, procesa los pasos pendientes en tandas de hasta 40, sin resolver el retraso como un único paso grande. Al ocultar la pestaña, el simulador se pausa y no acumula tiempo oculto; al volver, continúa. Esto mantiene la reproducibilidad para una secuencia de acciones y pasos dada, aunque la simulación no pretende ser un sistema de tiempo real estricto.

Para probar la presión alta de principio a fin: abre `web/index.html` en un navegador sin un diagrama local guardado y comprueba en **Lazos** que PL-101 esté listo. Pulsa **Simular** y observa las cuatro pistas de la gráfica. Cerca de 350 kPa (15,2 mA del PT), PIC-101 ordena 20 mA y PCV-101 abre. Tras la demora de 1,5 s, la presión empieza a descender hacia el objetivo de descarga. Al bajar de 180 kPa (9,76 mA), el controlador devuelve 4 mA y la válvula cierra. Consulta **Eventos**, pulsa **Pausar** y usa **Paso 0,25 s** si quieres inspeccionar una transición; **Reiniciar** prepara otra prueba desde el comienzo. Si ya hay un diagrama guardado, puedes añadir **Descarga por presión** o crear otro lazo sin borrar el tuyo.

El navegador ejecuta `web/simulation.js` y **no llama** al núcleo Python. Python conserva por separado `GuidedPressureScenario`, su instrumentación más rica y reglas habladas. Para el nuevo modo de presión, ambos núcleos implementan la misma ecuación y se verifican con `tests/pressure_response_cases.json`; los demás modos no se consideran automáticamente equivalentes. En Python se puede asignar `FirstOrderPressureResponse` a `pressure_scenario` de un `ProcessLine` y marcar `follow_process_pressure=True` en la variable publicada. Usa `line.add_actuator(ProcessActuator("PCV", "outlet"))` para abrir una descarga o `"inlet"` para cerrar una alimentación. El campo anterior `relief_element_tag` sigue siendo compatible como salida.

```python
from instrumentalab import GuidedPressureScenario, ProcessLine, ProcessVariable, Quantity

line = ProcessLine("PL-101", pressure_scenario=GuidedPressureScenario(
    Quantity(100, "kPa"), Quantity(500, "kPa"), 10,
    Quantity(120, "kPa"), 5,
))
line.add_variable(ProcessVariable("P1", "Presión de línea", "pressure",
                                  follow_process_pressure=True))
line.advance(1)  # 140 kPa; sin diámetro ni cálculo de caudal
```

Para abrirlo solo en esta computadora desde la carpeta del proyecto: `python3 -m http.server 8000 --bind 127.0.0.1 --directory web` y visitar `http://127.0.0.1:8000`.

## Paneles y selección de fuentes

Arrastra el separador junto a cualquiera de los paneles laterales para cambiar su ancho. La preferencia se guarda en este navegador, separada del diagrama. También puedes enfocar el separador y usar las flechas del teclado; un doble clic recupera el ancho inicial. El lienzo conserva sus coordenadas.

La interfaz usa paneles claros, acento azul e iconos SVG locales. La biblioteca permite buscar componentes y plegar sus categorías. El inspector muestra la etiqueta, lectura actual y un menú de tareas; **Identificación** permite cambiar el tag/nombre y eliminar el símbolo. Las modificaciones se aplican directamente y se guardan automáticamente, sin un paso adicional de confirmación. En **Variables**, pulsa la cabecera de cada variable para plegar o desplegar sus opciones; su etiqueta y lectura permanecen visibles y cada variable conserva su estado de apertura durante la sesión.

En **Medición** del instrumento, **Variable medida** solo ofrece etiquetas compatibles del proceso conectado. Cambiarla no sustituye el cable: actualiza la variable transportada por esa conexión. Sin conexión no hay lectura del proceso; los valores constantes siguen disponibles en **Valor de prueba**.

La revisión del alcance y las recomendaciones de evolución están en [docs/analisis-simulador.md](docs/analisis-simulador.md). Son propuestas, no funcionalidades añadidas al motor.

## Ejemplo mínimo

```python
from instrumentalab import ControlLoop, Tank, ProcessVariable, Quantity
from instrumentalab import Sensor, Transmitter, Controller, FinalControlElement, SpokenRule

loop = ControlLoop("L-101")
tank = Tank("TK-101")
tank.add_variable(ProcessVariable("P1", "Presión superior", "pressure", "techo"))
loop.add_process(tank)
loop.add_instrument(Sensor("PE-101", source_a="process:P1"))
loop.add_instrument(Transmitter("PT-101", source="PE-101.out"))
loop.add_instrument(Controller("PC-101", inputs={"PV": "PT-101.out"}, rules=[
    SpokenRule.parse("si PV mayor que 100 psi entonces salida 100 % si no salida 0 %")
]))
loop.add_instrument(FinalControlElement("PCV-101", source="PC-101.out"))

loop.variable("P1").set(loop.board, Quantity(110, "psi"), at=0)
loop.tick(at=0)
print(loop.board.view("PT-101.out", "kPa"))
print(loop.instruments["PCV-101"].position)
```

Instalación local: `python3 -m pip install -e .`. Pruebas sin instalar: `PYTHONPATH=src python3 -m unittest discover -s tests`, `node tests/test_simulation.js`, `node tests/test_flow_model.js` y, con Playwright disponible, `node tests/test_flow_ui.js` y `node tests/test_panels_ui.js`.

## Límites de esta primera etapa

La gramática hablada admite `si <entrada> mayor que|menor que|igual a <valor> <unidad> entonces salida <valor> % [si no salida <valor> %]`. Las reglas son de orden y el primer resultado aplicable gana. El tiempo lo entrega el usuario en segundos a `tick`; se puede simular sin reloj real. No hay aún PID, enclavamientos, persistencia ni enlace físico. La calidad de señal evita usar lecturas instrumentales antiguas como si fueran nuevas; una variable de proceso conserva su última lectura hasta que se actualice.
