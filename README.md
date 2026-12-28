# Tramo — tu GPS, copiloto de rally y telemetría

Tramo es una app web (PWA) para el celular. Sirve primero como un **GPS normal** para moverte por la
ciudad y, además, es tu copiloto de rally y tu telemetría:

- **GPS normal:** en la pantalla de inicio escribes a dónde vas (o tocas un punto en el mapa) y
  Tramo calcula la ruta por las calles y te guía con voz, paso a paso: «en 200 metros, gira a la
  derecha», «sigue recto 1 kilómetro», «llegaste a tu destino». Necesita internet.
- **Modo copiloto:** grabas el recorrido una vez y Tramo detecta las curvas. En las siguientes pasadas
  te canta por voz «izquierda 3 en 80 metros» y luego «ahora», como un copiloto de rally.
- **Modo telemetría:** mide velocidad, fuerzas G, aceleradas y frenadas fuertes, con aviso por voz
  en las frenadas. Al terminar te da un resumen: tiempo, velocidad máxima, promedio, frenadas y curvas.
- **Ruta dibujada:** si no quieres grabar primero, dibuja el recorrido en el mapa (con el dedo o
  marcando puntos) y Tramo saca las curvas igual que con un tramo grabado. Después lo editas o lo
  corres con el copiloto.
- **Mapa sin conexión:** descarga la zona del mapa alrededor de un tramo (medio MB a unos pocos MB)
  y el mapa se sigue viendo en modo avión, también en el copiloto mientras conduces.

Los modos de rally (copiloto, telemetría, ruta dibujada y mapa sin conexión) viven en el botón
**Rally** de la pantalla de inicio, para no estorbar al GPS normal. Letras grandes, colores fuertes,
se lee de reojo. Los tramos, las pasadas y los mapas descargados se guardan en tu celular (no hay
servidor ni cuentas). La app abre sin internet después de la primera carga; el GPS normal sí necesita
internet para buscar el lugar y calcular la ruta.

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
3. Toca **Agregar**. Aparece el ícono de Tramo (placa naranja con la flecha) en tu pantalla de inicio.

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

## 3. GPS normal: «¿A dónde vas?»

La pantalla de inicio de Tramo es un GPS normal. Escribes a dónde vas (o tocas un punto en el mapa),
Tramo calcula la ruta por las calles y te guía con voz, paso a paso, como un GPS de carro.

**Para este modo necesitas internet:** la búsqueda del lugar y el cálculo de la ruta se hacen con
servicios gratuitos de OpenStreetMap. Sin internet, Tramo te lo dice en pantalla («Sin internet no
puedo calcular la ruta») y no pasa nada más: tus tramos de rally siguen funcionando sin conexión.

### Paso a paso

1. Abre Tramo. Lo primero que ves es el cuadro grande **«¿A dónde vas?»**, debajo del aviso «Tú mandas».
2. Escribe el lugar o la dirección. Por ejemplo: «Parque Simón Bolívar», «Calle 26 # 68, Bogotá» o
   «Aeropuerto El Dorado».
3. Toca **Buscar** (o espera un momento: Tramo también busca solo cuando terminas de escribir).
4. Aparecen hasta 5 resultados con su nombre y la dirección. Toca el que quieras. Debajo queda la
   tarjeta verde **«Tu destino»** con el lugar elegido.
   - ¿No aparece? Prueba con el nombre de la calle y la ciudad. Si sigue igual, toca
     **«O toca un punto en el mapa»**.
5. **O toca un punto en el mapa:** toca **O toca un punto en el mapa**, mueve el mapa con el dedo
   (con dos dedos lo acercas o alejas; en el computador sirve la rueda del mouse) y toca el punto
   exacto a donde quieres ir. Tramo busca el nombre de ese punto y cierra el mapa. Si no lo
   encuentra, igual sirve como «Punto en el mapa».
6. Toca el botón grande **Empezar ruta**. La primera vez el navegador te pide permiso de ubicación:
   elige **Permitir**. Tramo busca dónde estás, calcula la ruta por las calles y abre el mapa.
7. Sigue las indicaciones. Manejando **no toques la pantalla**: solo escucha y mira de reojo.
8. Cuando llegues, Tramo dice **«Llegaste a tu destino»** y pasa solo a la pantalla de llegada. Si
   quieres cortar antes, toca **Terminar**.

### Qué ves en la pantalla de ruta

- **Arriba:** la próxima maniobra. La flecha y la frase te dicen qué hacer («Gira a la derecha»,
  «Sigue recto», «En la rotonda, toma la salida 2») y el **número grande** dice a cuánto queda
  («200 m», «1,2 km», «Ahora»). Debajo, el nombre de la calle, si se conoce.
- **En el medio:** el mapa grande, con la ruta en **línea celeste**, tu posición en el centro (el
  punto blanco con borde naranja) y el mapa moviéndose contigo.
- **Abajo:** **falta** (distancia que queda), **tiempo** (cuánto vas a tardar), **llegada** (la hora
  a la que llegarías) y **km/h** (tu velocidad).
- **Arriba a la derecha:** la señal del GPS («GPS ±8 m»). Si dice «Buscando GPS…», espera unos
  segundos.

### Qué te dice la voz

| Cuándo | Qué escuchas |
|---|---|
| Falta más de medio kilómetro para la próxima maniobra | «Sigue recto 1 kilómetro» (lo dice una vez) |
| Faltan unos 250 metros | «En 250 metros, gira a la derecha» |
| Faltan unos 50 metros | «Gira a la derecha» (la tarjeta se pinta de naranja: **¡AHORA!**) |
| Rotondas | «En la rotonda, toma la salida 2» |
| Llegada | «Llegaste a tu destino» |
| Te sales de la ruta | «Te saliste de la ruta» y, si hay internet, «Buscando otra ruta» → «Nueva ruta lista» |

Las distancias de la voz se redondean: «en 200 metros», «en 1,2 kilómetros», «en 1 kilómetro».

### Si te sales de la ruta o falla algo

- **Te sales de la ruta:** la pantalla avisa «Te saliste de la ruta. Vuelve a la línea celeste». Si
  después de unos segundos sigues lejos, Tramo pide otra ruta desde donde estás y te vuelve a guiar.
  Si no hay internet, dice «Sin internet para otra ruta. Sigue por tu cuenta».
- **Sin internet al empezar:** mensaje claro «Sin internet no puedo calcular la ruta» y el botón
  queda listo para intentar otra vez.
- **El servicio de calles no responde:** «No pude calcular la ruta» (o «El servicio de rutas tardó
  mucho»). Tramo nunca se queda colgado: a los pocos segundos te avisa y puedes reintentar.
- **No hay ruta en carro hasta ese punto:** «No encontré una ruta por calles». Prueba con otro lugar.
- **El destino eres tú mismo:** «Ya estás en ese lugar».

### Guardar la ruta como tramo

Al llegar (o al tocar **Terminar**) ves el resumen: recorrido, tiempo, velocidad promedio y máxima.

- Toca **Guardar como tramo** para guardar la ruta como un tramo de rally. Queda en **Rally → Tus
  tramos** con la etiqueta «ruta GPS».
- Desde ahí puedes correrla con el **copiloto por voz** (eso sí funciona sin internet) y
  **descargar su mapa** para verlo en modo avión.
- Toca **Ver el tramo** para abrirlo, o **Volver al inicio**.

### ¿De dónde salen la búsqueda y la ruta? (y cómo se cuidan)

- **Búsqueda de lugares:** Nominatim (https://nominatim.openstreetmap.org), el buscador gratuito de
  OpenStreetMap. Tramo lo usa con moderación: máximo **1 búsqueda por segundo**, sin autocompletado
  por tecla (espera a que termines de escribir o toca **Buscar**), pide **5 resultados** y nada más.
- **Ruta por calles:** OSRM (https://router.project-osrm.org), el servidor de prueba gratuito de
  OpenStreetMap. Tramo calcula **una ruta** al empezar, y solo pide otra si te sales de la ruta (con
  una espera mínima de 9 segundos entre intentos).
- Ninguno de los dos pide clave ni cuenta. Si algún día no responden, Tramo te lo dice y tus tramos
  de rally siguen igual.
- La atribución aparece en la pantalla de inicio: «Calles y búsqueda: © OpenStreetMap · Nominatim ·
  OSRM».

> **Tú mandas.** El GPS es una ayuda: mira el camino, respeta las señales y no toques la pantalla
> manejando.

---

## 4. Graba un tramo (una sola vez)

La idea es recorrer el tramo despacio y con calma para que Tramo aprenda las curvas.

1. En la pantalla de inicio toca **Rally** y luego **Grabar un tramo**.
2. Escribe un nombre (ejemplo: «Vía La Calera»).
3. Toca **Empezar a grabar**. Tramo pide permiso de ubicación si aún no lo diste.
4. Recorre el tramo completo. Arranca desde donde empieza el tramo y párate donde termina. En
   pantalla ves distancia recorrida, tiempo y curvas detectadas, más el mapa con el recorrido encima.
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

## 5. Dibuja tu propia ruta (sin manejar primero)

Si no quieres (o no puedes) grabar el tramo manejando, dibújalo en el mapa. Tramo une los puntos
en línea recta y saca las curvas igual que con un tramo grabado. Después lo corres con el copiloto
por voz como cualquier otro tramo.

### Paso a paso

1. En la pantalla de inicio toca **Rally**. Baja hasta el panel **«Dibuja la ruta sin manejar»** y toca **Dibujar una ruta**.
2. Si es la primera vez, el navegador te pide permiso de ubicación: es para centrar el mapa donde
   estás. Toca **Permitir**. (Si no lo das, el mapa arranca en otro lado; igual puedes arrastrarlo y dibujar.)
3. Elige cómo quieres dibujar con los dos botones debajo del mapa:
   - **Tocar puntos:** toca el mapa en cada punto por donde pasa la ruta (inicio, cada curva, el
     final). Los puntos se unen con líneas rectas en el orden en que los tocas. Arrastra el mapa
     para moverte; con dos dedos lo acercas o alejas (en el computador también sirve la rueda del mouse).
   - **Con el dedo:** apoya el dedo y dibuja la ruta de un solo trazo, como con un lápiz. Al soltar,
     Tramo quita los puntos de sobra y deja solo los que hacen falta. Si dibujas otra vez, reemplaza la
     ruta (**Deshacer** la devuelve). Con dos dedos mueves y acercas el mapa sin borrar el trazo.
4. Debajo del mapa ves cuánto mide la ruta y cuántas curvas detectó («Ruta: 1,2 km · 7 puntos · 5
   curvas»). Es una vista previa; al guardar se hace el cálculo bueno.
5. Escribe el nombre (ejemplo: «Ruta del mirador») y toca **Guardar ruta**.
6. Tramo te muestra las notas detectadas igual que después de grabar («Recto», «Derecha 3»…). Toca
   **Correr con copiloto** para correrlo por voz, o **Volver al inicio**. En la lista queda marcado
   como «dibujada».

Consejos para que las curvas salgan bien:

- Marca un punto antes y otro después de cada curva, y uno justo en la parte más cerrada. Mientras
  más puntos pongas en una curva, mejor se calcula el grado (**1 = cerrada, 6 = suave**).
- En las rectas basta con un punto al principio y otro al final.
- La ruta debe medir **al menos 100 metros** para que se guarde.
- No hace falta que los puntos sigan las calles reales: se unen en línea recta. Para que el copiloto
  cante bien las curvas, dibuja la ruta parecida al camino real.

### Editar una ruta dibujada

1. En **Rally**, toca el tramo en la lista «Tus tramos» (lleva la etiqueta «dibujada»).
2. Toca **Editar ruta dibujada**. Se abre el mismo mapa con tus puntos.
3. En el modo **Tocar puntos** puedes:
   - **Mover un punto:** mantén el dedo en el punto y arrástralo.
   - **Elegir un punto:** tócalo una vez (queda blanco y más grande).
   - **Agregar un punto al final:** toca el mapa donde no haya otro punto.
   - **Meter un punto al lado del elegido:** toca **Meter punto al lado** y luego toca el mapa; el
     punto nuevo queda justo después del que estaba elegido.
   - **Borrar un punto:** elige el punto y toca **Borrar punto**.
   - **Deshacer** (hasta 40 cambios) y **Borrar todo** para empezar de nuevo.
4. Toca **Guardar ruta**. Se actualizan las curvas y las notas del tramo. Si cambió la forma de una
   curva, se reinicia la velocidad de referencia de esa curva (la próxima pasada con copiloto la aprende otra vez).

> **Tú mandas.** El mapa se maneja antes de arrancar o con el carro parqueado. Manejando no se toca
> la pantalla: el copiloto habla.

---

## 6. Mapa sin conexión (para usarlo en modo avión)

Los tramos ya se guardan sin internet, pero el mapa (calles, relieve, nombres) se ve desde internet.
Para verlo sin señal, **descarga la zona del mapa alrededor de un tramo**.

### Descargar el mapa de un tramo

1. En **Rally**, abre un tramo (tócalo en «Tus tramos»). Debajo del título ves el **mapa del tramo** y la tarjeta
   **Mapa sin internet**.
2. Toca **Descargar mapa del tramo**.
3. En esa pantalla verás:
   - **«Esta zona ocupa unos X MB»**: cuánto va a pesar la descarga (aproximado).
   - Cuántas «piezas» de mapa son y que incluyen unos 250 m a cada lado de la ruta.
   - El aviso de que **se descarga solo la zona de tu tramo**, no un mapa de toda la ciudad.
4. Toca **Descargar mapa**. Las piezas se descargan de a una, despacio, con una barra de progreso
   («12 de 28 piezas»). Puedes cancelar con **Cancelar descarga**: se borra lo que ya bajó y no queda
   nada a medias. Para este paso necesitas internet.
5. Al terminar verás **«Ocupa X MB en este celular»** y el mensaje **«Mapa listo»**.

### Probar que funciona sin señal (modo avión)

1. Activa el **modo avión** del celular (o apaga los datos y el Wi‑Fi).
2. Abre Tramo (si la app estaba cerrada, ábrela igual: la app también está guardada en el celular).
3. Entra al tramo: el mapa se debe seguir viendo, con la ruta dibujada encima.
4. Toca **Correr con copiloto** → **Empezar a correr**: en el copiloto, debajo de la velocidad, hay un
   mapa pequeño donde se ve la ruta y tu punto blanco avanzando. Ese mapa también sale de lo descargado.
5. ¿No se ve el mapa sin señal? Revisa que hayas descargado **ese** tramo, que el permiso de ubicación
   esté dado (el GPS funciona en modo avión) y que no hayas borrado los datos del navegador.

### Cuánto ocupa y cómo borrarlo

- Un tramo corto (menos de 1 km) ocupa **alrededor de 0,5 MB**; uno de 5 a 10 km puede llegar a
  **2 o 3 MB**. El tamaño exacto lo ves al terminar, en la tarjeta «Mapa sin internet» y en la
  pantalla del tramo.
- Para **liberar espacio**: abre el tramo → **Ver mapa sin conexión** (o «Mapa sin conexión») →
  **Borrar mapa descargado** → **Sí, borrar**. Se borra solo el mapa; la ruta, las notas y tus
  velocidades se quedan. También se borra solo si borras el tramo completo.
- Si **editas o vuelves a dibujar** la ruta y cambia la zona, la app te avisa: «La ruta cambió.
  Actualiza el mapa descargado». Toca **Actualizar mapa descargado** cuando tengas internet.
- El mapa se guarda en la caché del navegador. Si borras los datos del sitio (o desinstalas la app)
  también se borran los mapas descargados.

### ¿De dónde salen los mapas y qué límites tienen?

Tramo no tenía mapa antes (solo un dibujo del recorrido). Para este mapa se eligió **OpenTopoMap**
(https://opentopomap.org), un mapa topográfico libre con relieve, calles y nombres:

- Es **gratuito y no pide clave** ni registro, y permite mostrar sus piezas dentro de otra app.
- Su página pide **no hacer descargas masivas** (no es para bajar ciudades enteras ni para precargar
  mapas de un país). Por eso Tramo se limita a la **zona pequeña del tramo**:
  - márgenes de **250 m** a cada lado de la ruta, en los niveles de acercamiento 14 a 17;
  - **máximo 130 piezas** (unos 3 MB) por tramo; si la ruta es larga, se descarga con menos detalle;
    si aun así no cabe (rutas de más de unos 10 km), la app **no deja descargarla** y lo explica en
    pantalla («Esta ruta es muy larga para el mapa sin conexión»);
  - las piezas se bajan **de a una**, con una pausa corta entre una y otra, y solo cuando tú tocas el
    botón (nunca por adelantado ni en segundo plano);
  - al ver el mapa con internet, las piezas que se muestran se guardan en una caché normal limitada
    (350 piezas) que se renueva sola. Eso hace que una zona ya vista se pueda ver un rato sin señal
    aunque no la hayas descargado; los mapas descargados van en otra caché aparte.
- Si OpenTopoMap no responde, el mapa queda oscuro pero la ruta se sigue dibujando encima.
- La atribución que exige su licencia (CC‑BY‑SA, con datos de OpenStreetMap y SRTM) se muestra
  siempre en una esquina del mapa: «© OpenStreetMap · SRTM · OpenTopoMap (CC‑BY‑SA)».

**¿Por qué no otros mapas?** Se revisaron las alternativas gratuitas: los mapas normales de
OpenStreetMap **no permiten descargar** piezas para uso sin conexión; Google, Mapbox, MapTiler,
CARTO, Esri, Stadia y Thunderforest tampoco lo permiten en sus planes gratuitos (o piden clave y
tarjeta); Geoapify sí deja guardar en caché pero **exige una clave** y registro; OpenFreeMap solo
ofrece mapas vectoriales (otro formato, más pesado para este uso). OpenTopoMap es el que cumple:
gratis, sin clave, se puede mostrar y guardar una zona pequeña como esta.

---

## 7. Corre con el copiloto

1. En **Rally**, toca el tramo guardado en «Tus tramos» (o toca **Correr con copiloto** al terminar
   de grabarlo, o **Ver el tramo** después de guardar una ruta del GPS).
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

## 8. Telemetría

1. En **Rally**, toca **Iniciar telemetría**.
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

## 9. Ajustes, datos y borrar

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

## 10. Problemas frecuentes

| Problema | Qué hacer |
|---|---|
| «El GPS tardó mucho en responder» | Sal a cielo abierto, espera unos segundos y toca otra vez. En iPhone revisa que el Servicio de localización esté activo y que Safari (o Tramo) tenga permiso. |
| «El navegador no dejó usar la ubicación» | Sigue los pasos que muestra la app (cambian entre iPhone y Android). |
| La voz no suena | Sube el volumen multimedia, quita el modo silencio del iPhone, toca «Empezar» otra vez, prueba **Ajustes → Probar la voz** y revisa que el idioma del sistema tenga voz en español. |
| «No se pudo guardar en el celular» | Libera espacio en el teléfono o borra tramos viejos. |
| No detectó una curva | Vuelve a grabar el tramo despacio, sin frenar de golpe en las curvas y con buena señal GPS. |
| La app instalada no tiene los tramos de Safari | Son datos separados: graba y corre siempre en la misma (idealmente la instalada). |
| Se ve vieja después de una actualización | Cierra la app o la pestaña y ábrela de nuevo; con internet carga la última versión y sin internet usa la guardada. |
| El mapa se ve oscuro (solo la ruta) | Sin internet y sin haber descargado ese tramo, o el mapa no cargó. Conéctate y mira el mapa un momento, o descarga el mapa del tramo (**Mapa sin internet**). |
| «La ruta cambió. Actualiza el mapa descargado» | Editaste o volviste a dibujar la ruta. Entra a **Mapa sin conexión** y toca **Actualizar mapa descargado** con internet. |
| «Esta ruta es muy larga para el mapa sin conexión» | El mapa sin conexión es para zonas pequeñas (rutas de hasta unos 10 km). Parte la ruta en tramos más cortos y descarga cada uno. |
| La descarga del mapa falla o se corta | Revisa la conexión e intenta otra vez; no se guarda un mapa a medias. Si estabas actualizando, el mapa anterior sigue sirviendo. |
| Quiero liberar espacio | Abre el tramo → **Mapa sin conexión** → **Borrar mapa descargado**. Ahí mismo ves cuánto ocupa. |
| «Sin internet no puedo calcular la ruta» o «Sin internet no puedo buscar lugares» | El GPS normal necesita internet para buscar el lugar y calcular la ruta. Conéctate y vuelve a intentar. Tus tramos de rally siguen funcionando sin conexión. |
| «No pude calcular la ruta» o «El servicio de rutas tardó mucho» | El servicio gratuito de calles (OSRM) no respondió. Revisa tu internet y toca **Empezar ruta** otra vez en un momento. |
| «No encontré una ruta por calles» | Prueba con otro lugar, más cercano o dentro de una vía; o toca otro punto en el mapa. |
| «No encontré ese lugar» al buscar | Escribe también la ciudad (por ejemplo «Calle 26, Bogotá») o toca un punto en el mapa. |
| «Te saliste de la ruta» | Vuelve a la línea celeste. Si sigues lejos, Tramo calcula otra ruta desde donde estás (necesita internet). |
| En el GPS no suena la voz | Sube el volumen multimedia, quita el modo silencio del iPhone y revisa **Ajustes → Probar la voz**. La voz se activa al tocar **Empezar ruta**; si no suena, toca **Terminar** y vuelve a empezar. |
| El GPS no me lleva por dónde quiero | Tramo usa el servidor gratuito de calles de OpenStreetMap (OSRM) y no conoce el estado del tráfico. Para un destino distinto, cambia el lugar o toca otro punto en el mapa. |

---

## 11. Diseño: «tablero y roadbook»

Tramo se ve como un instrumento de navegación, no como una app genérica: la precisión de un
tablero de auto y la claridad de un roadbook de rally.

- **Por qué:** en la calle uno mira la pantalla de reojo, con sol o de noche. Por eso el fondo es
  grafito mate (sin brillos ni degradados), las líneas son de 1 px y lo que importa (próximo giro,
  distancia que falta, velocidad) va en números grandes y condensados que se leen de un vistazo.
- **Letras propias, sin internet:** los números y rótulos usan **Barlow Condensed** y los textos
  **Barlow** (hechas a partir de la señalización de carretera). Las fuentes van guardadas en
  `public/fonts/` (licencia libre OFL, ver `public/fonts/LICENSE.txt`) y el service worker las
  guarda, para que la app se vea igual en modo avión. Las cifras son tabulares: los números no
  bailan cuando cambian.
- **Color con oficio:**
  - **Naranja** (`#ff6a1f`): la acción y el próximo giro. Botones principales, flecha de maniobra y
    distancia grande. Cuando toca girar, la tarjeta entera se pinta de naranja con letra oscura.
  - **Celeste** (`#35c2f0`): el trazado y los datos. La ruta en el mapa y la telemetría.
  - **Verde** (`#3fd27f`): listo y velocidad. GPS con señal, destino elegido, ritmo.
  - **Rojo** (`#ff4d42`): freno y peligro. Terminar, grabar, «Muy rápido: frena».
  - **Amarillo** (`#ffd23f`): cuidado. El aviso «Tú mandas», «Fuera de ruta», «Sin señal».
- **Detalles de instrumento:** los datos viven en tablillas de una pieza con líneas de 1 px entre
  celdas; las barras de avance llevan marcas de escala; cada panel abre con un rótulo corto y una
  regla de marcas finas. Los íconos son propios, dibujados en SVG (flechas de giro, bandera,
  micrófono, medidor, ruta); no hay emojis en la interfaz.
- **Lo táctil manda:** los botones siguen siendo grandes (48–68 px de alto) y nada invita a tocar la
  pantalla manejando. El aviso «Tú mandas» va arriba en la pantalla de inicio, como una etiqueta de
  seguridad. Todo funciona igual en vertical y en horizontal.

---

## 12. Cómo funciona (para curiosos)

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
- **Rutas dibujadas:** los puntos que marcas (o el trazo que haces con el dedo, ya simplificado y
  sin puntos repetidos) pasan por el mismo detector de curvas que un tramo grabado: se unen en línea
  recta y se re-muestrean cada 5 m. Por eso salen las mismas notas que grabando.
- **GPS normal:** la búsqueda usa Nominatim (hasta 5 resultados y una consulta por segundo como
  máximo) y la ruta usa OSRM (trazo completo y maniobras). `nav.js` convierte cada maniobra en una
  frase en español y en una flecha, y calcula a qué distancia del inicio empieza. El motor
  (`NavEngine`) te ubica sobre la ruta igual que el copiloto: dice «sigue recto» cuando la próxima
  maniobra queda a más de 450 m, avisa la maniobra a 260 m y otra vez a 55 m («ahora»), y dice
  «llegaste a tu destino» a 28 m del final. Si te alejas más de 50 m de la ruta, avisa y a los
  4,5 segundos pide otra ruta desde donde estás. Guardar la ruta como tramo usa el mismo detector
  de curvas.
- **Mapa:** se dibuja sobre un `<canvas>` con piezas PNG de OpenTopoMap (256×256 px), calculando
  qué piezas caen en pantalla y a qué escala (`tiles.js` hace las cuentas; `map.js` pinta y maneja
  los gestos). En el editor de ruta se puede tocar, arrastrar puntos, hacer pinza con dos dedos y
  dibujar con el dedo. En las demás pantallas el mapa es solo de vista: no recibe toques.
- **Mapa sin conexión:** el plan de descarga (`planPack`) calcula la zona con margen de 250 m y las
  piezas de los niveles 14–17 que caben en el límite de 130; la firma del plan (`packSignature`) dice
  si la ruta cambió. Las piezas descargadas se guardan en la caché `tramo-tiles-pack-v1` del
  navegador y su lista (tamaño, firma, URLs) en `localStorage`. Al dibujar el mapa se busca primero
  en la caché del mapa descargado, después en la caché automática y al final en internet.
- **Sin servidor:** todo corre en tu navegador. La app se puede instalar y funciona sin internet
  (service worker con caché; primero intenta la red y si no hay, usa lo guardado).

### Estructura del proyecto

```
public/                 la app (se publica esta carpeta)
  index.html            todas las pantallas (una sola página)
  styles.css            estilos (tablero oscuro: Barlow, líneas finas, colores de señal)
  manifest.webmanifest  datos para instalar la app
  sw.js                 service worker (funciona sin internet)
  fonts/                fuentes Barlow y Barlow Condensed (woff2, libres, guardadas aquí)
  icons/                íconos de la app
  js/
    app.js              controlador de pantallas y flujos
    map.js              mapa (teselas, ruta, puntos, gestos) y caché de mapas sin conexión
    tiles.js            cuentas de teselas, plan de descarga y simplificación del trazo
    nav.js              GPS normal: búsqueda, ruta por calles (OSRM) y guía por voz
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
# Pruebas de lógica (curvas, copiloto, telemetría, velocidad, mapas, rutas dibujadas y GPS)
node --test tests/*.test.mjs

# Servir la app en local
python3 -m http.server 8080 --directory public
# y abrir http://localhost:8080 (la ubicación y el service worker piden https o localhost)
```

Para publicar en Freebuff Sites se usa `freebuff-site.json` (carpeta `public/` como assets y
`worker.js` como entrada).
