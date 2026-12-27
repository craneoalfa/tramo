# Tramo — tu copiloto de rally y telemetría

Tramo es una app web (PWA) para el celular, pensada para correr un tramo de rally o una carretera
cerrada:

- **Modo copiloto:** grabas el recorrido una vez y Tramo detecta las curvas. En las siguientes pasadas
  te canta por voz «izquierda 3 en 80 metros» y luego «ahora», como un copiloto de rally.
- **Modo telemetría:** mide velocidad, fuerzas G, aceleradas y frenadas fuertes, con aviso por voz
  en las frenadas. Al terminar te da un resumen: tiempo, velocidad máxima, promedio, frenadas y curvas.

Es estilo F1/estilo juego: letras grandes, colores fuertes, se lee de reojo. Funciona sin internet
después de la primera carga y guarda todo en tu celular (no hay servidor ni cuentas).

> **Tú mandas.** Tramo te ayuda a leer el camino, pero no reemplaza tus ojos. Nada de tocar la
> pantalla manejando: toca antes de arrancar y después de parar. Úsala solo en vías cerradas o
> donde sea legal y seguro hacerlo.

- App publicada: https://tramo-3i4f1q.freebuff.site
- Código: https://github.com/craneoalfa/tramo

---

## 1. Abre la app en tu celular

1. Abre **Safari** (iPhone) o **Chrome** (Android) y entra a **https://tramo-3i4f1q.freebuff.site** .
   - Si la abres desde el chat de Freebuff, copia el enlace y pégalo en el navegador del celular.
2. La primera vez vas a ver la pantalla de inicio con el aviso «Tú mandas».
3. Listo. No hay que registrarse ni instalar nada obligatoriamente.

### Instálala como app (recomendado)

Así se abre a pantalla completa, como una app normal, y funciona sin internet.

**iPhone (Safari):**
1. Con la página abierta, toca el botón **Compartir** (el cuadradito con la flecha hacia arriba, abajo
   o arriba según la versión de iOS).
2. Baja y toca **Agregar a pantalla de inicio**.
3. Toca **Agregar**. Aparece el ícono de Tramo (flecha amarilla) en tu pantalla de inicio.

**Android (Chrome):**
1. Toca el menú **⋮** (tres puntos, arriba a la derecha).
2. Toca **Instalar app** o **Agregar a pantalla principal**.
3. Confirma. Aparece el ícono de Tramo.

**Importante en iPhone:** Safari y el ícono de la pantalla de inicio guardan los datos **por separado**.
Si grabas un tramo en Safari, no aparece en la app instalada (y al revés). Elige una de las dos y usa
siempre esa. Recomendado: la app instalada (después de instalarla, graba y corre desde ahí).

---

## 2. Primer uso: permite la ubicación

Tramo necesita tu ubicación para todo. La primera vez que toques un botón que use GPS, el navegador
te va a preguntar:

- iPhone: **«Permitir mientras uso la app»** (o «Permitir una vez»). Toca **Permitir** o **Permitir
  acceso a ubicación precisa**. No elijas «No permitir» ni «Ubicación aproximada».
- Android: **«Mientras uso la app»** y activa **Ubicación precisa**.

**Si dijiste que no por error:**

- iPhone: Ajustes → Safari → Ubicación → **Permitir** (o Ajustes → Privacidad y seguridad → Servicio
  de localización → Safari → Mientras uso la app). Si usas la app instalada: Ajustes → Privacidad y
  seguridad → Servicio de localización → **Tramo** → Mientras uso la app, y activa **Ubicación
  precisa**.
- Android (Chrome): toca el candadito al lado de la dirección → Permisos → Ubicación → Permitir. O
  Ajustes del teléfono → Aplicaciones → Chrome → Permisos → Ubicación.

Consejos para que el GPS dé buena señal: sal a cielo abierto, espera 10–20 segundos antes de
arrancar y pon el celular en un soporte o bolsillo con la pantalla hacia ti (si puedes, en un soporte
de vidrio, la señal mejora). En la esquina verás «GPS ±6 m» (mientras más bajo, mejor).

---

## 3. Graba un tramo (una sola vez)

La idea es recorrer el tramo despacio y con calma para que Tramo aprenda las curvas.

1. En la pantalla de inicio, toca **Grabar un tramo**.
2. Escribe un nombre (ejemplo: «Vía La Calera»).
3. Toca **Empezar a grabar**. Tramo pide permiso de ubicación si aún no lo diste.
4. Recorre el tramo completo. Arranca desde donde empieza el tramo y párate donde termina. En
   pantalla ves distancia recorrida, tiempo y curvas detectadas, más un dibujo del recorrido.
5. Al terminar, detente y toca **Terminar y guardar**.
6. Tramo te muestra las notas que detectó: «Recto», «Izquierda 3», «Derecha 5», etc.
   - El número es lo cerrado de la curva: **1 = cerrada, 6 = suave**.
   - «Recto» son los tramos largos entre curvas (también te los canta para que sepas cuándo
     acelerar).
   - Revisa que tengan sentido. Si algo no cuadra (por ejemplo, se perdió una curva), vuelve a
     grabar el tramo.

Si la señal de GPS falla, Tramo te avisa en pantalla («Sin señal de GPS»). Si grabas menos de
100 metros, no lo guarda como tramo: hace falta más recorrido para detectar curvas.

---

## 4. Corre con el copiloto

1. Desde la pantalla de inicio toca el tramo guardado (o toca **Correr con copiloto** al terminar de
   grabarlo).
2. Toca **Empezar a correr**. Acomódate en el punto donde empieza la grabación.
3. Tramo empieza a seguirte y te habla:

| En pantalla | Por voz | Qué significa |
|---|---|---|
| **SIGUIENTE · Izquierda 3 · en 80 m** | «izquierda 3 en 80 metros» | Viene una curva en unos 80 m |
| **¡AHORA! · Izquierda 3** | «ahora» | Estás entrando a la curva |
| **SIGUIENTE · Recto · en 120 m** | «recto en 120 metros» | Viene un recto largo |
| **META · en 70 m** | «Meta» | Falta poco para el final |
| **«¡Muy rápido! Frena»** | «muy rápido para la izquierda 3, frena» | Llegas más rápido que tu última pasada |

4. Al llegar al final del tramo, Tramo cierra la pasada solo. Si paras antes, toca **Terminar**.
5. En el resumen ves tiempo, velocidad máxima, promedio y cuántas curvas pasaste. Tramo guarda tu
   velocidad en cada curva: la próxima vez te avisa si llegas **muy rápido** (más o menos 12 % más
   rápido que tu mejor pasada en esa curva).

Cosas que conviene saber:

- **La primera pasada no avisa de velocidad**, solo canta las curvas; aprende tu ritmo.
- Si te sales del recorrido, la pantalla te avisa «fuera de ruta» y la voz te lo dice. Vuelve al punto
  de la grabación y sigue.
- La voz usa el español del sistema (busca es-CO primero). Si no escuchas nada, revisa el volumen
  multimedia y, en iPhone, que el interruptor de silencio no esté activado; también puedes probar con
  **Ajustes → Probar la voz**.
- El audio de la voz se desbloquea con el toque de **Empezar a correr** (Safari lo exige). Si no
  oyes nada, sal y vuelve a tocar el botón.
- La pantalla no se apaga mientras corre (cuando el navegador lo permite).

---

## 5. Telemetría

1. En la pantalla de inicio toca **Telemetría**.
2. Elige si quieres medir **sin tramo** (libre) o **con un tramo** guardado. Con tramo, además te
   avisa si llegas muy rápido a una curva y guarda tu velocidad por curva; sin tramo, cuenta las
   curvas al final con lo que grabó.
3. El navegador te pide permiso de **ubicación** y de **movimiento** (en iPhone, «Permitir» el
   acceso a movimiento y orientación; es para medir las fuerzas G con el acelerómetro).
4. Toca **Empezar telemetría**.
5. En pantalla ves: velocidad en grande, fuerzas G (con el acelerómetro, o estimadas con GPS si no
   hay acelerómetro), tiempo, frenadas fuertes y la siguiente curva.
6. Al terminar, detente y toca **Terminar**. El resumen muestra tiempo total, velocidad máxima,
   promedio, frenadas fuertes, curvas, distancia, aceleradas fuertes y fuerza G máxima, más lo que
   pasó en cada curva.

**Si el navegador no deja usar el movimiento:** Tramo te muestra los pasos para activarlo en iPhone o
Android y te deja seguir sin acelerómetro (las G se estiman con el GPS). En un computador no hay
acelerómetro: es normal.

**Qué cuenta Tramo:**

- **Frenada fuerte:** cuando bajas la velocidad muy rápido (más o menos 3 m/s², unos 11 km/h por
  segundo). La voz dice «frenada fuerte».
- **Acelerada fuerte:** cuando subes la velocidad muy rápido (más o menos 2,6 m/s²).
- **Fuerzas G:** las medidas por el acelerómetro del celular, combinadas con el GPS. Es un valor
  aproximado de lo brusco que se siente el carro.

---

## 6. Ajustes, datos y borrar

- En la pantalla de inicio, arriba a la derecha, está el botón de **Ajustes** (las tuercas):
  prender o apagar la voz, **Probar la voz**, cómo instalar la app y ayuda de permisos.
- En la pantalla de un tramo puedes **cambiarle el nombre** o **borrarlo** (con sus pasadas).
- Todo se guarda **en tu celular** (en el almacenamiento local del navegador). No se sube a ningún
  servidor. Si borras los datos del navegador o desinstalas la app, se pierden los tramos y las
  pasadas. Para empezar de cero en iPhone: Ajustes → Safari → Avanzado → Datos de sitios web (o
  Ajustes → General → Almacenamiento del iPhone → Tramo → Borrar datos). En Android (Chrome): toca
  el candadito → Configuración del sitio → Borrar datos.
- Si usas Safari y la app instalada al mismo tiempo, cada una guarda sus propios datos (ver arriba).

---

## 7. Problemas frecuentes

| Problema | Qué hacer |
|---|---|
| «El GPS tardó mucho en responder» | Sal a cielo abierto, espera unos segundos y toca otra vez. En iPhone revisa que el Servicio de localización esté activo y que Safari (o Tramo) tenga permiso. |
| «El navegador no dejó usar la ubicación» | Sigue los pasos que muestra la app (cambian entre iPhone y Android). |
| La voz no suena | Sube el volumen multimedia, quita el modo silencio del iPhone, toca «Empezar» otra vez, prueba **Ajustes → Probar la voz** y revisa que el idioma del sistema tenga voz en español. |
| «No se pudo guardar en el celular» | Libera espacio en el teléfono o borra tramos viejos. |
| No detectó una curva | Vuelve a grabar el tramo despacio, sin frenar de golpe en las curvas y con buena señal GPS. |
| La app instalada no tiene los tramos de Safari | Son datos separados: graba y corre siempre en la misma (idealmente la instalada). |
| Se ve vieja después de una actualización | Cierra la app o la pestaña y ábrela de nuevo; con internet carga la última versión y sin internet usa la guardada. |

---

## 8. Cómo funciona (para curiosos)

- **Detección de curvas:** el recorrido grabado se re-muestrea cada 5 m y se suaviza. Se calcula la
  curvatura a lo largo del camino; donde la curvatura supera un umbral hay una curva. El grado 1–6 sale
  del radio de la curva (1 = cerrada, 6 = suave). Los tramos rectos largos (más de 90 m entre curvas)
  se convierten en notas «recto». Izquierda/derecha sale del giro acumulado.
- **Copiloto:** te ubica sobre el recorrido grabado (proyectando tu posición y con el rumbo), cuenta
  los metros que faltan y canta cada nota a unos 90 m de la curva y al entrar. Guarda tu velocidad
  al entrar a cada curva y la compara con tu referencia.
- **Telemetría:** velocidad por GPS (o la que reporta el GPS del celular), aceleración estimada por
  regresión de la velocidad, fuerzas G del acelerómetro (o estimadas por GPS), y avisos de frenada y
  acelerada fuerte con histéresis para que no suenen todo el tiempo.
- **Sin servidor:** todo corre en tu navegador. La app se puede instalar y funciona sin internet
  (service worker con caché; primero intenta la red y si no hay, usa lo guardado).

### Estructura del proyecto

```
public/                 la app (se publica esta carpeta)
  index.html            todas las pantallas (una sola página)
  styles.css            estilos (tema oscuro, grande, retrato y horizontal)
  manifest.webmanifest  datos para instalar la app
  sw.js                 service worker (funciona sin internet)
  icons/                íconos de la app
  js/
    app.js              controlador de pantallas y flujos
    geo.js              geometría, proyección sobre el recorrido y velocidad
    curves.js           detección de curvas y notas
    recorder.js         grabación del tramo
    copilot.js          motor del copiloto (voz y pantalla)
    telemetry.js        motor de telemetría (G, frenadas, resumen)
    voice.js            voz (SpeechSynthesis) con prioridades
    motion.js           acelerómetro (permiso en iPhone)
    storage.js          guardado en el celular (localStorage)
    format.js           formatos de números, tiempo y fechas
worker.js               Worker de Freebuff Sites: sirve public/
freebuff-site.json      configuración de publicación
scripts/make_icons.py   genera los íconos PNG (solo Python estándar)
tests/                  pruebas de la lógica (Node, sin dependencias)
```

### Pruebas y desarrollo local

No requiere instalar dependencias. Solo necesitas Node 18 o más nuevo para las pruebas, y cualquier
servidor de archivos estáticos para probar en el navegador.

```bash
# Pruebas de lógica (curvas, copiloto, telemetría, velocidad)
node --test tests/*.test.mjs

# Servir la app en local
python3 -m http.server 8080 --directory public
# y abrir http://localhost:8080 (la ubicación y el service worker piden https o localhost)
```

Para publicar en Freebuff Sites se usa `freebuff-site.json` (carpeta `public/` como assets y
`worker.js` como entrada).
