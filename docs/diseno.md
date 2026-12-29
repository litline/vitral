# Vitral: diseño de la v1

Estado: **aprobado**, 2026-12-25. Fases 0, 1 y 2 terminadas. La 1 se está desplegando ([cómo](despliegue.md)).

Lo marcado con 🔶, si aparece, es una propuesta pendiente de tu visto bueno. Lo demás está aceptado.

## 1. Qué es

Un gestor de ficheros donde nada se guarda *en* una carpeta. Los ficheros tienen etiquetas y las carpetas son reglas
que los seleccionan. Es el sucesor de Photron.

Un vitral son trozos de cristal de colores que, con la luz, forman una imagen. Los colores son las etiquetas.

| Pieza | Quién la pone |
|---|---|
| Cuentas, login y permisos | Ory, con Bia |
| Guardar bytes, trocear, deduplicar | Block IO |
| Ficheros, etiquetas, carpetas, cuotas y transferencias | **Este proyecto** |

**Fuera de la v1:** compartir (diseñado en la [sección 9](#9-compartir)), versiones, cifrado en el navegador, API S3, y de Photron la zona pública, precios, pedidos y contactos.

## 2. Carpetas

### La regla

Cumple **todos** los grupos y **ninguna** exclusión. Dentro de un grupo basta con uno. Cada elemento es una etiqueta o una carpeta.

```json
{
    "all": [
        { "any": [{ "tag": "foto" }] },
        { "any": [{ "tag": "2025" }, { "tag": "2026" }] }
    ],
    "none": [{ "folder": "Privado" }]
}
```

Se lee: *fotos, de 2025 o 2026, que no estén en Privado*. En la base de datos van identificadores, así que renombrar no rompe nada.

### Lo que se cumple siempre

1. **Una subcarpeta solo reduce.** Hereda las reglas de todos sus antepasados, a cualquier profundidad.
2. **Nombrar una carpeta es nombrar su contenido**, con lo que ella hereda.
3. **No hay ciclos.** Se comprueba al guardar, contando padres y carpetas nombradas.
4. **No se mete ni se saca nada de una carpeta.** Solo se cambian etiquetas, y la pantalla avisa de en qué carpetas entrará o saldrá el fichero.
5. **Lo tirado a la papelera no sale en ninguna carpeta**, tampoco en las que solo tienen exclusiones ("todo menos Trabajo").

### Qué se ve

- **En la raíz:** las carpetas sin padre, los ficheros sin clasificar y, aparte, la [papelera](#papelera).
- **En una carpeta:** sus subcarpetas y todos los ficheros que la cumplen, también los que salen en una subcarpeta.

**"Sin clasificar" significa que no sale en ninguna carpeta**, no que no tenga etiquetas.
Con etiquetas automáticas todo fichero tendría alguna, y esa lista estaría siempre vacía.
Basta con mirar las carpetas de la raíz, porque una subcarpeta nunca añade nada.

Lo que está en "Por preparar" tampoco sale en ninguna carpeta ni en "sin clasificar".

### Las pantallas

A la izquierda, un menú; en el móvil, abajo. La cabecera y el menú no se mueven.

| Pantalla | Qué tiene |
|---|---|
| Ficheros | Carpetas y ficheros. Al pulsar uno, su detalle sale al lado, y con las flechas se pasa al siguiente |
| Por preparar, Etiquetas, Papelera | Lo de siempre, cada una en su sitio |
| Transferencias | Lo que se mueve, lo que espera, lo que se cortó y lo terminado. En el menú se ve cuántas quedan |
| Ajustes | Idioma, tema, espacio, privacidad y la aplicación |
| Administrar | Solo para quien puede |

**Una lista puede tener miles de ficheros**, y se maneja entera:

- **La barra de scroll es la de toda la lista.** Solo se piden y se pintan las filas que se ven, así que se llega al final sin cargar lo de en medio. Por eso todas las filas miden lo mismo, y un nombre largo se corta.
- **La casilla de arriba elige todo lo del sitio**, también lo que no se ha visto. Con Mayúsculas y un clic se elige todo hasta ahí.
- **Lo que miras no se mueve** cuando llega o se va algo por encima. Lo hace Vitral, y no el navegador: el motor de la aplicación en Linux no sabe.
- **La API da las páginas de dos formas:** `offset`, para ir a cualquier sitio y saber el total, y `after`, para recorrerlo todo sin saltarse nada aunque cambie. Como mucho, 1.000 por petición. `around` da la página donde está un fichero, para abrir su dirección.

### Dónde se decide

La regla está escrita dos veces, y una prueba con reglas al azar compara el resultado de las dos:

- **En SQL**, para listar los ficheros de una carpeta (`folder-condition.function.ts`).
- **En TypeScript** (`src/rules`), para contar los de todas a la vez y para que el editor avise antes de guardar. De cada fichero solo mira las carpetas que alguna de sus etiquetas puede abrir: con miles de carpetas, mirarlas todas pararía el servidor.

Al nombrar carpetas que nombran a otras, una regla puede crecer sin fin. Hay un tope de 500 condiciones, y al pasarlo no deja guardar.

### Borrar

- **Una carpeta** borra también sus subcarpetas. No se pierde ningún fichero: solo eran reglas. Si otra carpeta la nombra, no deja y dice cuál.
- **Una etiqueta** que use alguna carpeta tampoco se puede borrar sin cambiar antes la regla. Si era una exclusión, quitarla haría aparecer ficheros.
- **Muchas etiquetas a la vez** se eligen en su pantalla, y un botón elige las que no se usan. Las que pide una regla se quedan, y se dice cuántas son. En la API se borran todas o ninguna.

## 3. Ficheros

### Subir

1. Se eligen ficheros o una carpeta entera. No hay destino.
2. El navegador lee las cabeceras y propone etiquetas. No gasta servidor, y se ve al momento. Ninguna se crea hasta guardar.
3. Se abre el editor (nombre, descripción, etiquetas) **mientras ya se está subiendo**.
4. Al confirmar, el fichero aparece. Si se cierra antes, queda en "Por preparar".

### Etiquetas o metadatos

| | Ejemplos | Para qué |
|---|---|---|
| **Etiqueta automática** | `foto`, `2026`, y cada carpeta de la ruta de origen | Clasificar. Pocas, y se pueden quitar |
| **Metadato** | Cámara, artista, páginas, duración, ruta original | Distinguir y buscar. En el futuro, reglas |

Si todo fuera etiqueta, habría cientos que nadie usa. Las automáticas se proponen una sola vez: las que quites no vuelven.

- **Propuestas:** el tipo (`foto`, `vídeo`, `música`, `documento`), cada carpeta de la ruta (todas: una colección de música tiene cientos, y con más de 12 se ven como un árbol) y el año, solo si el fichero dice cuándo se hizo.
- **"Crear también estas carpetas"** está sin marcar. Rehace el árbol del dispositivo con reglas: `Fotos` pide la etiqueta `Fotos`, y dentro, `Roma` pide `Roma`. Si ya existe una con ese nombre en ese sitio, se usa.
- **Al volver a elegir una carpeta**, lo que ya estaba subido y sigue por preparar se etiqueta con el resto.

**El color** de una etiqueta es el de su carpeta principal, y todo lo que cuelga de ella lo comparte: así dice dónde está algo. Sin carpeta es gris. Si se elige uno, manda sobre lo que tiene dentro. En la base de datos, `hue` vacío significa que nadie lo ha elegido.

Dos ficheros con el mismo nombre conviven. Se distinguen por fecha, tamaño y ruta de origen.

**Lo que ya está no se vuelve a subir:** misma ruta, nombre original, tamaño y fecha. Se dice cuántos son y se puede forzar. La papelera no cuenta. Un fichero renombrado en el dispositivo, o elegido suelto en vez de dentro de su carpeta, se toma por otro.

### Metadatos

Los lee el navegador antes de subir, y van a `metadata jsonb`. Lo subido antes de la fase 3 se queda sin ellos.

| Tipo | Qué se guarda | Formatos |
|---|---|---|
| Foto | Fecha, cámara, dimensiones | JPEG, HEIC, AVIF, PNG, WebP, TIFF y los RAW hechos como TIFF |
| Vídeo | Fecha, duración, dimensiones, título | MP4, MOV, MKV, WebM |
| Música | Título, artista, álbum, duración | MP3, FLAC, M4A, OGG, WAV, con `music-metadata` |
| Documento | Título, autoría, páginas | PDF, con `pdfjs-dist` |

Un fichero roto o desconocido se sube igual, sin metadatos. Las miniaturas quedan para otra fase.

**El buscador** mira el nombre, la descripción, la ruta, las etiquetas y los metadatos, sin acentos ni mayúsculas. Todas las palabras tienen que estar. También enseña carpetas y lo que está por preparar, pero no la papelera.

### Ubicación

- **Se quita en el dispositivo, antes de subir**, escribiendo ceros o espacios encima. El fichero no cambia de tamaño ni se vuelve a comprimir, y conserva la fecha y la cámara.
- El ajuste de la cuenta empieza apagado, y se puede cambiar en cada subida.
- **Si se conserva, se puede quitar después** desde los detalles del fichero. La subida guarda qué bytes tapar (`location`), así que el servidor no tiene que entender formatos. Escribe un blob nuevo y borra el anterior: no se puede deshacer.
- Hasta que se decide, los ficheros que la llevan esperan. Los demás van subiendo.
- **No se quita** el recorrido GPS que algunas cámaras de acción graban dentro del vídeo, ni el nombre del lugar si alguien lo escribió como texto, ni la de los formatos que no están en la tabla.

### Papelera

Es una carpeta fija del sistema, no una etiqueta. Se ve en la raíz, aparte de las demás.

- **Su regla es una marca del fichero**, `trashed_at`: la fecha en que se tiró. No se puede editar, borrar ni anidar, y ninguna otra carpeta puede nombrarla.
- **Lo tirado no sale en ningún otro sitio.** Toda consulta de carpetas, y la de "sin clasificar", lleva `trashed_at is null`.
- **Las etiquetas se quedan donde están, congeladas.** No hace falta apartarlas en una copia: en la papelera un fichero no se puede editar.
- **Recuperar es quitar la marca**, y el fichero vuelve solo a sus carpetas. Si entretanto se borró una de sus etiquetas, vuelve sin ella.
- Sigue ocupando cuota. Se vacía a mano o sola a los 30 días.

La marca es una columna, y no parte de `metadata`, porque la usan todas las consultas y así se puede indexar.

## 4. Transferencias

### Subida

```
POST /api/uploads                  reserva cuota → id, tamaño de parte y permiso firmado
POST /api/connections              abre una conexión directa con el servicio de transferencias
     (conexión directa)            cada parte, con su SHA-256
GET  /api/uploads/{id}             qué partes han llegado (así se reanuda)
POST /api/uploads/{id}/complete    une las partes en Block IO y borra las sueltas
```

**Las partes nunca van por HTTP**, ni existe una ruta para ellas: solo por la conexión directa de la [sección 5](#5-sacar-los-datos-del-túnel).
Una parte se da por subida cuando está en Block IO y apuntada en la base de datos, no antes.

- **Partes de 16 MiB.** Son la unidad para reintentar y reanudar, vayan por el camino que vayan.
- **Varias a la vez**, y se ajusta según la velocidad. Block IO rinde bien con cuatro escribiendo.
- **Una parte que falla se reintenta.** Si no llega, la transferencia falla y lo dice. En Photron se daba por terminada.
- **Reanudar tras cerrar el navegador:** el servidor sabe qué falta. El navegador apunta en IndexedDB qué se eligió y qué se decidió (nombre, etiquetas, ubicación).
  - Chrome y Edge de escritorio recuerdan los ficheros, y solo piden permiso. En Firefox, y con fotos sueltas en Android, hay que volver a elegirlos.
  - Las bajadas siguen sin elegir nada, con lo que ya había en el almacén privado.
  - Lo apuntado dura 7 días y se borra al cerrar sesión. Solo lo ve quien lo empezó, y solo en una pestaña.
- **Desde otro dispositivo** se ve lo que está subiendo, sin nada que pulsar. Solo se ofrece seguir con ello cuando lleva 10 minutos sin recibir nada (`moving`).
- **Más de 6 ficheros elegidos a la vez son una sola cosa** en la pantalla: un punto por carpeta, lo que sube ahora y lo que va después. Al terminar queda una línea.
- Una subida abandonada caduca a los 7 días y libera su cuota.

### Probado con el Block IO real

En el portátil, sin red de por medio, 192 MiB de datos al azar en partes de 16 MiB. Una sola pasada, así que son orientativas:

| Qué | Resultado |
|---|---|
| Subir entero | 46 MiB/s |
| En partes: 1, 4 y 8 a la vez | 39, 65 y 44 MiB/s |
| Unir 12 partes | 18-42 ms |
| Bajar por rangos: 1, 4 y 8 a la vez | 363, 306 y 336 MiB/s |
| ¿Idéntico, con las partes sueltas ya borradas? | Sí |
| Volver a subir en partes algo ya guardado entero | 2,4 MiB nuevos de 192 |

- Subir en partes apenas estropea la deduplicación: un 1,3 %.
- Bajar en paralelo **no acelera el disco**. Solo ayuda cuando el límite es la red.

### Prueba completa: 10 GB, 2026-12-26

En el portátil, con Chrome y Vitral entero. Una sola pasada:

| | Subida | Bajada |
|---|---|---|
| Duración, con los cortes incluidos | 8 min 40 s | 6 min |
| Velocidad en marcha | unos 27 MB/s | unos 34 MB/s |

- **Cortes, en cada sentido:** 45 segundos sin respuesta de los servidores, el servicio de transferencias matado y la API matada. Siguió sola las tres veces, y el SHA-256 final es el mismo.
- **Copiar los 10 GB a Descargas** llevó otros 3 minutos. Eso lo hace el navegador.
- **La velocidad es parecida al techo de WebRTC medido en este equipo** ([sección 5](#navegador-o-aplicación)). No dice cuánto dará tu fibra.
- En Firefox se probó con 100 MB, por el almacén privado y por descarga normal: idénticos los dos.

### Guardar en el dispositivo

Lo que ves en Mega es real. He leído su código: baja a un almacén privado del navegador y luego se lo entrega como descarga.
Tiene tres vías, y guarda en memoria lo pequeño. Su licencia solo permite mirarlo: tomamos la idea, no el código.

**Navegadores: Chrome, Edge y Firefox, en escritorio y Android.** Mac e iOS quedan fuera.

Probado con Chrome 159 y Firefox 161 de escritorio, un fichero de 5 GB, partes de 16 MB desordenadas y solo 2,5 GB de memoria para todo el navegador:

| Vía | Chrome | Firefox | ¿Sigue tras cerrar el navegador? |
|---|---|---|---|
| **Almacén privado (OPFS)** | Intacto, +190 MB de memoria | Completo, +105 MB | **Sí.** Matándolo a mitad, siguió donde estaba |
| Descarga normal, con un *service worker* | Intacto, +143 MB | Intacto, +352 MB | No |
| Directo al disco | Intacto, +100 MB | No existe | **No.** Quedan 0 bytes y un temporal suelto |

La entrega desde el almacén llegó intacta con 5 GB en Chrome y con 1 GB en Firefox. Con 5 GB en Firefox llegó con su tamaño exacto, pero no se comprobó el contenido.

**Qué vía se usa**

| Caso | Vía |
|---|---|
| Lo normal | Almacén privado, y al acabar se entrega como descarga |
| Ficheros pequeños | En memoria |
| No hay sitio para dos copias | Directo al disco, o descarga normal donde no exista. Se avisa de que no se podrá reanudar tras cerrar |

Lo que hay que respetar, visto en las pruebas:

- **El almacén necesita el doble de espacio** mientras se entrega. Copiar 5 GB tardó entre 1 y 2 minutos, y la página no sabe cuándo acaba. No se puede borrar el original sin preguntar.
- **Firefox solo deja 10 GB por sitio** si no se le concede almacenamiento permanente. Al llegar al tope **no da error: escribe de menos**. Hay que comprobar cada escritura. El permiso solo se pide si no hay sitio, porque Firefox pregunta y se queda esperando la respuesta.
- **Firefox corta la descarga normal a los 30-40 segundos** y deja un fichero incompleto que parece terminado. Se evita mandando una señal al *service worker* cada 5 segundos: así aguantó 10 minutos.
- **El límite que anuncia Chrome no es fiable:** en escritorio decía entre 11 y 15 GB, y aceptó uno de 12. En Android decía 2 GB, y guardó uno de 5. No sirve para rechazar un fichero de antemano.
- Primero se guarda la parte y después se apunta como hecha. Así un corte repite una parte, pero nunca la da por buena sin estarlo.

**En Android, con Chrome 152, el almacén también funciona:** tras cerrar el navegador siguió con 171 de las 320 partes ya guardadas, y los 5 GB entregados en Descargas llegaron intactos. Las otras dos vías y Firefox para Android no están probados.

## 5. Sacar los datos del túnel

**Es obligatorio, no una mejora.** Cloudflare exige sus servicios de pago para servir "video and other large files" en los planes
que no son Enterprise ([condiciones][cf-terms]), y [aclara][cf-video] que incluye las direcciones públicas de Tunnel.

La web y la API siguen por el túnel. Los bytes van **directos entre tu casa y el dispositivo (P2P), sin abrir ningún puerto**.

### Cómo se encuentran los dos lados

Cada uno pregunta a un servidor STUN qué dirección se ve desde fuera, se las cambian a través de la API, y se llaman a la vez (*hole punching*).

- **Tu router lo permite.** Desde el portátil y desde el nodo, tres servidores STUN vieron el mismo puerto de salida.
- **La red de los pods de k3s no.** Cambia el puerto para cada destino y la conexión directa falla. La solución está abajo.
- **Depende también del otro lado.** Tu operador móvil lo permitió en la prueba de abajo. Otros, o algunas wifis públicas, pueden impedirlo. Un [estudio con libp2p][punch] mide en torno a un 70 % de éxito.
- **En casa va por la red local** sin tocar el DNS: los dos lados también se dan su dirección interna.

### Redes que cambian de puerto

Algunas operadoras, sobre todo de móvil, dan un puerto distinto para cada destino (CGNAT). Lo que ve un servidor STUN no le sirve a nadie más, y la conexión de arriba no se abre nunca. La solución está tomada de [Hyperswarm][hyperdht]:

1. **El navegador lo nota antes de llamar:** dos servidores STUN ven dos puertos distintos.
2. **Llama desde 64 conexiones a la vez**, las puertas. Cada una sale por un puerto que nadie conoce.
3. **El servicio llama a puertos al azar** desde un solo sitio, 500 por segundo, hasta dar con una. Al haber 64, acierta la mitad de las veces en 700 llamadas, y el 95 % en 3.000.
4. **La que se abre la usan todos.** Cada transferencia lleva su propio canal, y las demás puertas se cierran.

En una red simulada, con Chrome 129 y este mismo código, se abrió en las 10 pasadas, entre 0,7 y 4,9 s. Antes fallaba a los 15 s.

- **La API no cambia.** Las puertas viajan dentro de la descripción de WebRTC, en líneas que una versión anterior no entiende y deja pasar.
- **Sigue sin abrirse ningún puerto en el router.** Hace falta que el del servidor sea de los que no cambian, y el servicio lo comprueba cada vez.
- **Una búsqueda a la vez, y con tope.** El router de una casa recuerda un rato cada llamada sin respuesta, y no tiene memoria para muchas.
- **Quien llega con un enlace no puede pedirlo.** La dirección a la que se llama la dice el navegador y no hay cómo comprobarla: solo se acepta de quien tiene cuenta, y nunca una dirección privada.
- **El servicio apunta** el tipo de red de cada conexión (`nat`) y cómo fue cada búsqueda (`Door found`, `No door found`), sin direcciones.
- **Si no pasa UDP, no hay nada que hacer** por aquí: queda el intermediario.
- **Sin probar:** una operadora real, Firefox, Safari y Android.

### Pruebas reales: móvil con datos, 2026-12-25

Un Android con Chrome y sin wifi, sin abrir puertos ni usar intermediario. Una sola pasada en cada sitio. Media en Mbps:

| Camino | Portátil, por wifi | Clúster, red del pod | Clúster, red del nodo |
|---|---|---|---|
| **¿Conexión directa?** | Sí, en 0,5 s | **No** | **Sí, en 0,2 s** |
| Bajada, 1 conexión | 4 | – | 11 |
| Bajada, 4 conexiones | sin medir | – | 10 |
| **Bajada, 8 conexiones** | **31** | – | **50** (69 en el mejor segundo) |
| Bajada, 16 conexiones | sin medir | – | 9 |
| Bajada, 24 conexiones | 18 | – | sin medir |
| Subida, 8 conexiones | 12 | – | 12 |
| Por un túnel de Cloudflare | 11 | 35 | 48 |
| Lo que daba el móvil contra Cloudflare | sin medir | 30 | 21 |

- **El P2P ya no parece el límite:** con 8 conexiones igualó o superó lo que daba el móvil contra Cloudflare. La red móvil varía mucho de un minuto a otro, así que las cifras sueltas son orientativas.
- **Más conexiones no siempre es mejor.** Con 16 la respuesta subió a 350 ms, y con 24 a 290. El número tiene que ajustarse solo, vigilando ese retraso.
- **Algunas conexiones no se abren:** 7 de 8, 14 de 16 y 20 de 24. Las partes se reparten entre las que sí funcionan.
- **Falta** saber hasta dónde llega con un dispositivo más rápido, en otra fibra.

### Las transferencias, en un servicio aparte

Solo la red del nodo (`hostNetwork`) permite la conexión directa, pero ahí Kubernetes no aplica las `NetworkPolicy`. Por eso conviene separar:

- **La web y la API**, en la red normal de pods, protegidas como las demás.
- **Un servicio de transferencias** en la red del nodo, lo más pequeño posible: mueve partes entre Block IO y el dispositivo, y nada más. Sin base de datos y sin sesiones.
- **Solo hace lo que la API le firma:** "este dispositivo puede bajar estas partes de este fichero, hasta tal hora".
- **No escucha peticiones de nadie:** es él quien se conecta a la API y espera encargos. Los puertos UDP de cada conexión directa sí quedan en el nodo, cifrados y solo mientras dura.

### Navegador o aplicación

Un navegador solo puede hacer esto con WebRTC. Una aplicación puede usar QUIC, y la diferencia es enorme.

Medido en el portátil con una red simulada, sin límite de ancho de banda. Descarga, una pasada, en Mbps:

| Camino | 20 ms de ida y vuelta | 40 ms y 0,1 % de pérdidas |
|---|---|---|
| WebRTC, 1 conexión, sin ajustar | 22 | 5 |
| WebRTC, 1 conexión, ajustado | 90 | 7 |
| WebRTC, 8 conexiones, ajustado | 222 | 88 |
| WebRTC, 24 conexiones, ajustado | 270 | 179 |
| QUIC nativo, 1 conexión (Cubic) | 390 | 73 |
| **QUIC nativo, 1 conexión (BBR)** | **2.208** | **2.243** |

- **Aquí tu idea de los chunks en paralelo vuelve a ser la clave:** en el navegador, pasar de 1 a 24 conexiones multiplica la velocidad por 3 en la primera red y por 25 en la segunda.
- De subida, WebRTC con 8 conexiones dio 278 y 92 Mbps.
- Chrome 129 y `node-datachannel`. Incluso sin distancia, WebRTC se quedó en unos 330 Mbps.
- BBR apenas frena cuando se pierden datos. En una red real el límite será la fibra, no esas cifras.
- **Otro navegador no lo arregla:** todos tienen solo WebRTC. Chrome tiene una API de *sockets* directos, pero [solo para aplicaciones aisladas en ChromeOS][sockets].

### Qué camino se usa

| Desde | Camino | Para qué |
|---|---|---|
| **La web, en cualquier navegador** | WebRTC, con varias conexiones | Usarlo en cualquier sitio, sin instalar nada |
| **Una aplicación** | QUIC, con [iroh][iroh] | Velocidad máxima, ficheros enormes, escribir directo al disco |
| **Si no logran verse** | Ninguno: se avisa | No gastar dinero |

- **iroh** es una librería en Rust, como Block IO, con licencia MIT o Apache. Hace el *hole punching* y cifra. También se usa desde Node. En el navegador [solo funciona con intermediario][iroh-web], por eso la web necesita WebRTC.
- **La aplicación es Tauri:** la misma web de Angular en una ventana, con un núcleo en Rust. Sirve para escritorio y móvil. Electron también valdría, pero pesa más.
- **Sin intermediario de pago.** El TURN de Cloudflare da 1.000 GB gratis al mes, pero después [no se corta: cobra 0,05 $ por GB][turn], y solo ofrece [avisos por correo][alerts]. Queda descartado.
- **Si no hay conexión directa, se dice claro:** "esta red no permite conectar con Vitral, prueba con otra wifi o con datos". Si hay instaladores publicados, se ofrece también la aplicación.
- **La aplicación ayuda, pero no lo garantiza:** choca con la misma red. Su ventaja es que iroh tiene [intermediarios públicos gratuitos, con velocidad limitada][iroh-relay]. Los datos pasan cifrados.
- **Primero la web, después la aplicación.** El código de transferencias pide "la parte 7 del fichero X" y no sabe por qué camino llega.

En los dos casos, bajar desde fuera nunca irá más rápido que la subida de tu fibra.

### La aplicación, hecha

Una ventana (Tauri) que carga la web de siempre. Lo que cambia es quién mueve los bytes: Rust, del disco a la red, sin pasar por la página.

- **Otro servicio junto al de los navegadores**, también en Rust: `vitral-service`. Mismas firmas, misma API interna, misma imagen.
- **BBR en lugar de Cubic.** Simulado con la librería real, en Mbps:

| Red simulada | Cubic (lo normal) | BBR (lo elegido) |
|---|---|---|
| 300 Mbps, 20 ms, con pérdidas | 51 | **263** |
| 100 Mbps, 50 ms, 1 % de pérdidas | 42 | **87** |
| Sin límite, 40 ms, 0,1 % de pérdidas | 520 | **968** |

- **La aplicación entera, sin distancia:** 76 MB/s de subida y 64 de bajada, con un portátil de 2017 haciendo de los dos extremos. El límite era su procesador. Guardando en su disco, 39.
- **No abre puertos:** UPnP va desactivado. Y las direcciones no se publican en el servicio de nombres de iroh: solo las da la API, a quien ha entrado.
- **Cada dispositivo tiene su pase**, firmado por la API para su clave. El pase de otro no sirve.
- **Vitral reparte sus instaladores**, en la portada, en los ajustes y en el menú de la cuenta. Primero el del dispositivo, según su navegador, y después el resto. En un Mac o un iPhone no se recomienda ninguno, porque no hay. Siempre se puede elegir cualquiera: el menú abre la lista, no descarga.
  - Están en las releases de GitHub, y se descargan de allí. Vitral solo pregunta cuáles hay, cada 10 minutos como mucho. Por el túnel de Cloudflare no pasa ninguno: no es para repartir ficheros.
- **La página nunca ve rutas del disco**, solo un identificador de lo que eliges. Y solo la dirección de Vitral puede pedir algo a la aplicación.
- **Se entra con tu navegador, no dentro de la aplicación** ([RFC 8252][rfc8252]). Ahí están tus contraseñas, tus passkeys y tu sesión, y la aplicación nunca ve una contraseña:
  1. Abre `/auth/login` en el navegador, con un puerto suyo y la huella de un secreto que se guarda.
  2. Al terminar, el navegador le entrega en ese puerto, que solo alcanza ese equipo, un código de un solo uso que dura un minuto.
  3. La aplicación cambia el código y su secreto por su propia sesión. El código sin el secreto no sirve.
- **Cerrar sesión en la aplicación** cierra solo la suya. La de Ory es del navegador.
- **La ventana no lleva el borde del sistema.** Lo pone Vitral en su cabecera: se arrastra desde ella, y con doble clic se maximiza. Una página que no carga, o de antes de esto, no tiene esos botones: si en cinco segundos no dice que los pinta, vuelve el borde del sistema, para que siempre se pueda cerrar.
- **En Linux depende del servicio nuevo:** su ventana (WebKitGTK) no tiene WebRTC.
- **En Linux se cambia de pantalla sin movimiento:** con él, WebKitGTK perdía la cabecera, y con ella los botones de la ventana.
- **El AppImage se apunta solo en el menú** cada vez que se abre, con su icono: es un fichero suelto y nadie más lo hace. Si se borra, desaparece del menú. Si se mueve, basta con abrirlo una vez.
- **Ajustes dice las versiones** de la web que está abierta, del servidor y de la aplicación. Si las dos primeras no coinciden, ofrece recargar.

### La de Android

El mismo Rust y la misma web. Cambia lo que Android hace a su manera. Android 14 o posterior.

- **No hay rutas, hay direcciones prestadas.** Se elige con la ventana de ficheros de Android, sin pedir permiso para ver tus fotos. La aplicación solo alcanza lo que eliges, y lo recuerda para seguir tras cerrarse.
- **Lo descargado va a Descargas**, y no aparece hasta que está entero. Si se abandona, Android lo borra en una semana.
- **Sigue sin mirarla.** Es una [transferencia iniciada por el usuario][uidt]: Android la mantiene con la pantalla apagada y a cambio exige una notificación, con el progreso. Al terminar, avisa.
- **Compartir → Vitral**, desde la galería o cualquier aplicación, con uno o varios ficheros. Android [borra la ubicación de las fotos][original] antes de darlas, sin decirlo. Con su permiso llegan idénticas, y se pregunta si quitarla como siempre.
- **Se entra con el navegador del móvil**, igual que en el escritorio. En lugar de un puerto, la vuelta es la dirección `dev.xuty.vitral:/login`. Otra aplicación podría quedarse con ella, pero el código no sirve sin el secreto.
- **Al cambiar de wifi a datos sigue**, con la misma conexión y directa en las dos.
- **Permiso de red local, solo desde Android 17 y solo si Vitral está en tu misma red.** Android lo llama «dispositivos cercanos». [Sin él][lan], los datos salen a Internet y vuelven por un intermediario: visto en un móvil real, con 410 ms en lugar de 20. Desde fuera de casa no hace falta, y no se pide.

**Las partes van por turnos**, en los dos sentidos y en todos los sistemas. Antes avanzaban varias a la vez y, con una red lenta, un corte las perdía todas: 27 MB en una prueba. Ahora sale una detrás de otra, y mientras tanto se guardan las que ya han llegado.

**Los intermediarios (relays).** Hace falta uno para que los dos lados se pongan en contacto. Después los datos van directos y, solo si no se puede, pasan por él, cifrados. Por defecto se usan los públicos de iroh; `RELAY_URLS` pone otros. Un relay **tiene que poder alcanzarse desde fuera**, así que una Raspberry Pi en casa, sin puertos abiertos, no sirve: tendría que estar en otro sitio con un puerto abierto.

### Descartado

- **Abrir un puerto.** Sería lo más sencillo, pero decidiste mantener cero puertos.
- **UPnP**, que abre el puerto solo. Es lo mismo por la puerta de atrás: hay que comprobar que iroh no lo use, y desactivarlo.

## 6. PostgreSQL o MongoDB

**PostgreSQL.** La rigidez se evita con una columna `jsonb`: lo que todos los ficheros comparten son columnas, y lo que depende del tipo va libre.

Probado con 200.000 ficheros, la mitad de un mismo usuario, y 300 etiquetas:

| Consulta | PostgreSQL, etiquetas en lista | PostgreSQL, tabla intermedia | MongoDB |
|---|---|---|---|
| Regla amplia, primera página | **1,1 ms** | 2,3 ms | 129 ms |
| Regla anidada con exclusiones, primera página | **12 ms** | 57 ms | 178 ms |
| Regla poco frecuente, primera página | **3,0 ms** | 140 ms | 3,2 ms |
| Sin clasificar, con 40 carpetas | **64 ms** | - | 474 ms |
| Buscar por un metadato libre | 2,1 ms | - | **1,2 ms** |

- Todas devolvieron lo mismo en las tres. Mediana de 15 repeticiones, con PostgreSQL 16 y MongoDB 8.2.
- Mongo podría mejorar con otros índices. No he buscado los óptimos.
- **Un tipo de fichero nuevo, con metadatos que nadie había declarado, entró y se pudo buscar sin migrar nada.**

Lo que decide no es solo la velocidad: cuotas, ciclos y borrados necesitan transacciones. Además, PostgreSQL ya está en tu clúster.

### Tablas

| Tabla | Qué guarda |
|---|---|
| `files` | Dueño, nombre, descripción, tamaño, tipo, fechas, `tag_ids int[]`, blob, `ready` (si ya se preparó), `trashed_at`, `original_name`, `path`, `metadata jsonb`, `location` (cómo quitarle la ubicación) y `search_text`, que calcula PostgreSQL |
| `tags` | Dueño, nombre (único por dueño), color |
| `folders` | Dueño, padre, nombre, `rule jsonb` |
| `uploads`, `upload_parts` | Subidas a medias y los blobs de cada parte. También lo que se escribe mientras suben, y `original_name`, para reconocer el fichero aunque se renombre |
| `blob_deletions` | Blobs pendientes de borrar en Block IO |
| `users` | Quién ha entrado, y sus límites propios (`quota`, `max_file`, `max_links`) |
| `applications` | Qué dueño tiene cada [aplicación](#aplicaciones) en `users` |
| `profiles` | Título y límites de cada perfil. Qué da y quién lo tiene está en Keto |
| `activity`, `access_seen` | Quién cambió qué, y lo último que se vio en Keto, para saber qué ha cambiado |

El precio de la lista: PostgreSQL no vigila que cada etiqueta exista. Al borrar una, hay que quitarla de sus ficheros en la misma transacción.

## 7. Hablar con Block IO

Directo por HTTP, detrás de una interfaz propia, por si algún día cambia.

- **Primero el blob, después la base de datos.** Un corte deja un blob suelto, nunca un fichero que apunta a nada.
- **Al borrar, al revés:** se quita el fichero y se apunta el blob en `blob_deletions`, en la misma transacción. Un proceso lo borra y reintenta.
- **Limpieza periódica:** compara `GET /blobs` con la base de datos y borra los sueltos con más de 24 h. No toca las partes de subidas vivas.
- **Cada blob lleva dueño, nombre y fecha** en sus metadatos, para recuperar algo si se pierde la base de datos. Las etiquetas no: cambian, y esos metadatos no se pueden modificar.
- Admite 64 transferencias a la vez. Un `503 TOO_MANY_TRANSFERS` se reintenta.

**La API S3** podrá vivir aquí, como propones: es quien conoce a los usuarios. Queda un choque por resolver: en S3 cada nombre es único, y aquí no.
El diseño de Block IO la describe como una pieza aparte sin usuarios; habrá que actualizarlo.

## 8. Usuarios y cuotas

- **OAuth2 con Hydra**, y las pantallas de Bia. El servidor guarda la sesión, y el navegador nunca ve los tokens.
- **Entra quien tenga `use` sobre `Application:vitral`** en Keto. El modelo actual ya lo permite.
- **Cada fichero es de su dueño, y eso está en PostgreSQL.** Nada por fichero en Keto, tampoco al compartir con un enlace.
- **La cuota cuenta lo que pesa el fichero**, no lo que ocupa tras deduplicar. Si no, dependería de lo que suban los demás.
- Se reserva al empezar a subir, y cuentan la papelera y las subidas a medias. Hay además un límite total, menor que el disco.
- **20 GB por persona y 80 GB entre todos**, para empezar. Se cambian en la pantalla de administración, también persona a persona.
- **Cerrar sesión cierra también la de Ory.**

### Permisos

**Quién puede qué está en Keto, y se cambia a través de Bia. Cuánto, en PostgreSQL.** Keto responde sí o no: no sabe de gigas.

| Permiso | Deja | En Keto |
|---|---|---|
| Entrar | Entrar, descargar y ordenar lo suyo. Sin él, los demás no valen nada | `Application:vitral` → `use` |
| Subir ficheros | Empezar subidas nuevas. Lo que ya estaba en marcha puede terminar | `Resource:vitral/uploads` → `update` |
| Compartir con enlaces | Crear y cambiar enlaces. Ver y cerrar los suyos puede siempre | `Resource:vitral/sharing` → `update` |
| Personas y sus límites | Ver / gestionar | `Resource:vitral/people` → `read` / `update` |
| Espacio de todos | Ver / gestionar | `Resource:vitral/storage` → `read` / `update` |
| Enlaces de todos | Ver / cerrar | `Resource:vitral/links` → `read` / `update` |
| Reclamaciones | Ver / responder | `Resource:vitral/claims` → `read` / `update` |
| Actividad | Ver | `Resource:vitral/activity` → `read` |
| Repartir perfiles | Dar y quitar perfiles, y ver a las personas | `Application:vitral` → `manageMembers` |
| Administrarlo todo | Todo lo anterior, y cambiar los perfiles | `Application:vitral` → `configure` |

**Un perfil junta permisos**, y es un rol de Keto: `Role:vitral/<nombre>`. Una persona puede tener varios, y se suman. `npm run grant-access` crea los primeros, que luego se cambian o se borran en Administración:

| Perfil | Deja |
|---|---|
| Usuario | Entrar, subir y compartir |
| Sin enlaces | Entrar y subir |
| Solo lectura | Entrar |
| Moderación | Entrar, y gestionar enlaces y reclamaciones |
| Soporte | Entrar, gestionar personas y ver el espacio |
| Administración | Todo |

- **El servidor de Vitral solo lee los permisos.** Los cambia el navegador llamando a Bia, con la sesión de quien está delante. Un fallo de Vitral no puede dar permisos a nadie.
- **En la aplicación los perfiles se ven, pero no se cambian:** se entra con el navegador, y la sesión de Bia se queda en él. Lo dice, y manda allí.
- **Nadie da ni quita un permiso que no tiene**, y nadie puede quitarse a sí mismo la administración. Lo vigila Bia, con una API que sirve para cualquier aplicación.
- **Un cambio tarda 30 segundos como mucho**, y si se hace desde Vitral es inmediato.
- Si Keto no responde, no entra nadie.
- **La propiedad de los ficheros no está en Keto**, y administrar no enseña los ficheros de nadie.

### Límites

Espacio, tamaño del fichero más grande y enlaces abiertos a la vez. Para cada uno cuenta lo primero que diga algo:

1. Lo puesto a esa persona.
2. El más generoso de sus perfiles.
3. El de todos.

### Aplicaciones

Otra aplicación puede guardar sus ficheros en Vitral, con sus etiquetas, carpetas y cuota. La primera es Surco, para la música.

```mermaid
sequenceDiagram
    participant N as Navegador
    participant A as Otra aplicación
    participant H as Hydra
    participant V as API de Vitral
    participant T as Transferencias
    A->>H: Su secreto (client_credentials)
    H-->>A: Token firmado, solo para Vitral
    N->>A: Quiero este fichero
    A->>V: Token, y On-Behalf-Of: ana
    V->>V: Firma del token, y permiso en Keto
    V-->>A: Permiso para ana, 5 minutos
    A-->>N: Permiso
    N->>T: Partes, por WebRTC
```

- **Entra con una cuenta de servicio de Hydra**, sin cookie ni persona. Vitral comprueba la firma con las claves públicas, quién lo emitió, que sea para `vitral`, que no haya caducado y que no sea el token de una persona.
- **Quién puede entrar sigue en Keto**, con un perfil, como `ServiceAccount:<cliente>`. Quitárselo tarda 30 segundos en notarse.
- **Tiene su propio espacio.** Nunca ve los ficheros de una persona, y ninguna ve los suyos. La tabla `applications` le da un dueño propio la primera vez que entra.
- **Hay cosas que solo hace una persona**, tenga el perfil que tenga: administrar, compartir, vaciar la papelera, borrar para siempre y quitar la ubicación. Con un token, la cookie ni se mira.
- **Dice para quién pide** cada conexión, también por QUIC para su propia aplicación, y cada subida o descarga, con un nombre que Vitral no conoce (`On-Behalf-Of`). El permiso de uno no sirve en la conexión de otro.
- **Sabe cuánto le queda**, con `GET /api/quota`: su espacio, lo que ocupa y lo que todavía cabe. Si el disco de todos se acaba antes que el suyo, manda el disco.
- **Elige el tamaño de las partes** al descargar, de 16 KiB a 16 MiB. Las pequeñas llegan antes, para reproducir algo.
- **`POST /api/files/search`** pregunta con una regla sin guardarla en ninguna carpeta. También sirve a las personas.

En el clúster se da de alta [con manifiestos](despliegue.md#dar-de-alta-otra-aplicación), y en local con `npm run add-application`. Lo que necesita para hablar con Vitral es el paquete `@litline/vitral`: el cliente de la API y, en `@litline/vitral/transfer`, las transferencias del navegador.

Medido con Hydra, Keto, PostgreSQL y Block IO reales en local, y una aplicación con 20.000 ficheros y 2.500 carpetas: listarlas tarda 0,1 s, una regla suelta unos 35 ms, y un permiso de descarga menos de 10 ms.

### Administración

Cada apartado aparece solo si tienes su permiso.

| Apartado | Qué permite |
|---|---|
| Personas | Quién ha entrado y quién podría, y las [aplicaciones](#aplicaciones), que se distinguen. La ficha de cada una: perfiles, qué puede con ellos, límites propios y cerrar todos sus enlaces |
| Perfiles | Qué da cada uno, en una tabla. Crear, cambiar y borrar, solo con "Administrarlo todo" |
| Espacio | Los límites de todos, y ver si el disco se llenaría antes |
| Enlaces | Los de todos, sin decir cómo se abren. Cerrarlos, con un motivo |
| Reclamaciones | [Responderlas](#reclamar-derechos-de-autor) |
| Actividad | Quién cambió qué, durante un año. Lo hecho en Bia también sale, pero sin saber quién fue |

## 9. Compartir

Un enlace que abre cualquiera, sin cuenta, y que enseña unos ficheros concretos. Decidido el 2026-12-27.

**Hecho**, a falta de verlo desplegado ([fases 6 y 7](#11-fases)).

**Cómo encaja con Ory.** Quién entra en Vitral y quién lo administra lo siguen diciendo Bia y Keto. Quien abre un enlace no tiene cuenta, así que no hay identidad que Ory pueda reconocer: el permiso es el propio secreto.

- El enlace y sus ficheros viven en PostgreSQL, como la propiedad de los ficheros y los límites.
- Crear enlaces es un [permiso](#permisos) de Keto. Al abrir uno se le pregunta si su dueño puede entrar y compartir todavía.
- Compartir con una persona que tiene cuenta sí pasaría por Ory: su identidad es la de Kratos.

### Una foto fija

Compartir `Música/Ariete` con 5 canciones guarda **la lista de esas 5** y sus subcarpetas, no la regla ni una copia de los bytes. No gasta espacio.

| Qué pasa después | Qué ve quien tiene el enlace |
|---|---|
| Entra una sexta canción en la carpeta | Sigue viendo 5. Vitral te dice que hay una nueva, y tú decides si añadirla al mismo enlace o que no te la vuelva a ofrecer |
| Una canción cambia de etiquetas y sale de la carpeta | La sigue viendo. Vitral te avisa, y tú decides si quitarla o dejarla |
| La quitas del enlace | Desaparece, y no se te vuelve a ofrecer como nueva |
| La tiras a la papelera | Desaparece. Si la recuperas, vuelve |
| La borras del todo | Desaparece para siempre |
| Renombras el fichero | El nombre nuevo |
| Cambias, renombras o borras la carpeta | Lo mismo que antes: el enlace guarda su título y sus subcarpetas |

- **Se puede compartir** una carpeta, un fichero o varios elegidos. Lo que está en "Por preparar" no entra.
- **Cada fichero sale una sola vez**, en la subcarpeta más profunda que le toque, aunque en Vitral se vea en varias. Así la página y el ZIP dicen lo mismo.
- **La etiqueta "compartido con X" queda descartada para esto:** una etiqueta cambia sola, y una foto fija no.

### El enlace

```
https://<vitral>/s/<identificador>#<secreto>
```

- **El secreto va detrás de `#`**, y el navegador no manda esa parte al pedir una página. No queda en los registros de Cloudflare, ni lo recibe quien prepara la vista previa de un chat, que enseña la de siempre, sin decir qué hay dentro.
- **Contraseña opcional**, para mandarla por otro lado. Se guarda con `scrypt`, y tras 10 fallos en 15 minutos ese enlace espera.
- **No es cifrado de extremo a extremo**, como el de Mega: el servidor puede leer los ficheros.
- **Dura 30 días** si no se cambia. Se puede ampliar, acortar o dejar sin fecha.
- **Se puede volver a copiar**, así que el secreto se guarda: cifrado con una clave del servidor, y aparte su huella para comprobarlo.
- **Varios enlaces de lo mismo**, cada uno con una nota privada ("para Ana"), para revocar uno sin tocar los demás.
- **Los buscadores no lo guardan:** la página lleva `noindex`.

### Revocar

1. **Al momento nadie nuevo entra**, ni se da ningún permiso más.
2. **Lo que se está bajando se corta en unos 5 minutos.** El servicio de transferencias se fía de la firma y no pregunta, así que los permisos de un enlace duran 5 minutos y no 1 hora. El cliente ya sabe pedir otro cuando caduca.
3. **No se deshace.** Para volver a compartir, se crea otro enlace.

Lo mismo ocurre si caduca o si le cambias la contraseña.

**Si te quitan el permiso de compartir, o el de entrar, tus enlaces quedan en pausa**: dejan de abrirse, y vuelven si te lo dan otra vez. Cerrarlos para siempre es otro botón de Administración.

Un enlace caducado, revocado, vacío o inventado enseña la misma página: "ya no está disponible".

**Lo que ya se descargó no se recupera.** La pantalla lo dice al revocar.

### Qué se enseña

| Quien abre el enlace ve | Nunca ve |
|---|---|
| Título, subcarpetas, nombre, tamaño y tipo de cada fichero, y hasta cuándo dura | Etiquetas, descripción, ruta de tu disco, metadatos, y quién lo comparte |

- **El contenido sí se entrega tal cual.** Una foto lleva dentro su cámara, y su ubicación si la conserva. Antes de crear el enlace se dice cuántas la tienen y se ofrece quitarla.
- **Tú ves** cuántas veces se ha abierto y cuándo fue la última. No se guarda quién. Cuenta cada vez que se carga la página, también si eres tú.

### Quién puede compartir

Quien tenga un perfil que lo permita, como "Usuario" ([permisos](#permisos)). Puede haber además un máximo de enlaces abiertos.

### Reclamar derechos de autor

La página de cada enlace lleva un botón, **"Reclamar derechos de autor"**. No hace falta cuenta ni saber la contraseña.

1. **Quien reclama rellena** su nombre, su correo, qué obra es, por qué es suya, qué ficheros del enlace, si los ve, y declara que lo que dice es cierto. La dirección del enlace va sola.
2. **Recibe en pantalla una dirección privada** para ver que ha llegado y qué se decide. Vitral no manda correos.
3. **Quien administra lo ve en Administrar → Reclamaciones**, y en el menú sale cuántas esperan.
4. **Decide:** cerrar el enlace, o rechazar la reclamación. En los dos casos escribe el motivo.

**Al cerrar un enlace:**

- Se cierra como al revocar, y quien lo creó no puede reabrirlo. Ve el motivo en "Compartidos".
- **Los ficheros siguen en su Vitral.** Solo dejan de estar compartidos.
- **Los ficheros reclamados no se pueden volver a compartir**, ni en otro enlace. Quien administra puede levantarlo. Volver a subirlos lo esquiva: si alguien insiste, se le quita el permiso de compartir.

**Lo que hay que respetar:**

- **Una reclamación no cierra nada sola.** Si no, cualquiera podría tirar los enlaces de otro.
- **Quien administra ve los nombres de los ficheros de ese enlace** y quién lo creó, solo si hay una reclamación. Es la única excepción a "no enseña los ficheros de nadie". No puede abrirlos.
- **Con límite:** 3 abiertas por enlace y 20 al día en total. Las siguientes se rechazan diciéndolo.
- **Los datos de quien reclama** solo los ve quien administra, y se borran un año después de decidir. A quien creó el enlace se le dice el motivo, no quién reclamó.
- **El mismo formulario sirve para otro contenido ilegal**, con un campo de motivo. En ese caso el nombre y el correo no son obligatorios.

Los campos salen de la norma europea de servicios digitales: el [artículo 16][dsa16] dice qué debe poder llevar un aviso, que se confirme que ha llegado y que se comunique la decisión;
el [17][dsa17], que se explique a quien se le retira algo. Leídos en una copia no oficial. **No está comprobado si obligan a un Vitral personal**, ni si confirmar en pantalla basta. Antes de abrirlo a cualquiera, consúltalo con alguien que sepa de leyes.

### Descargar

- **Fichero a fichero**, con lo que ya hay.
- **Todo en un ZIP**, que monta el navegador de quien descarga. Por el servidor no pasa nada distinto.
  - **Sin comprimir.** Fotos, vídeo y música ya lo están, y así se sabe de antemano el tamaño y el sitio de cada fichero: las partes pueden llegar desordenadas y seguir tras un corte.
  - La suma de control de cada fichero (CRC) no se sabe hasta que llega entero, así que va detrás de él. La de cada parte se calcula al llegar y luego se juntan, sin leer nada dos veces.
  - Aguanta más de 4 GB (ZIP64). Si dos ficheros se llaman igual en el mismo sitio, el segundo es `canción (2).mp3`. Lo que Windows no admite en un nombre se cambia por `_`.
  - Los permisos se piden de cien en cien, y solo los de lo que va a bajar pronto: duran 5 minutos.
  - Si se cierra la página, hay que empezar de nuevo. Un corte de red o una pausa no.
  - Necesita el mismo sitio en el dispositivo que cualquier descarga grande ([sección 4](#guardar-en-el-dispositivo)).
  - Si un fichero se quita del enlace a mitad, el ZIP falla y lo dice. Nunca se entrega uno incompleto como si estuviera entero, y se puede empezar otro con lo que queda.

### Abrirse a desconocidos

Hoy todas las rutas de ficheros y conexiones exigen haber entrado. Esto es la primera puerta sin cuenta.

- **Rutas aparte**, `/api/shared`, que solo saben leer lo que está en ese enlace. Las de siempre no cambian.
- **La conexión directa no se da hasta abrir el enlace**, con su contraseña si la tiene.
- **Sitio reservado para quien tiene cuenta.** El servicio de los navegadores admite 120 conexiones, y cada uno abre hasta 12: con 10 desconocidos se llena. Reparto:

| | Conexiones |
|---|---|
| Cada visitante | 8, en lugar de 12 |
| Cada enlace, entre todos sus visitantes | 40 |
| Cada persona de otra [aplicación](#aplicaciones) | 16 |
| Todos los enlaces y las aplicaciones, juntos | 80. Las otras 40 quedan para quien tiene cuenta |

- Si no hay sitio se dice "hay mucha gente descargando", y se reintenta solo.

**Lo que no tiene arreglo sin pagar un intermediario:**

- **Quien abre un enlace puede ver la IP pública de tu casa.** La conexión es directa. Hoy solo la ve quien tiene cuenta, y Cloudflare la esconde del resto. No abre ningún puerto, pero dice por dónde estás y permite saturar tu fibra.
- **Algunas redes no permiten la conexión directa.** A esa persona la web solo puede decirle que pruebe con otra.

**iPhone y Mac siguen sin soporte**, pero con enlaces públicos llegarán. La página se lo dice, y les deja intentarlo.

### Las pantallas

| Dónde | Qué cambia |
|---|---|
| Carpeta, fichero o selección | Botón "Compartir". Pide título, duración, contraseña y nota, avisa de las ubicaciones, y acaba en el enlace con "Copiar" |
| Compartidos, en el menú | Todos tus enlaces: qué son, cuánto les queda, cuántas veces se han abierto, y si hay algo nuevo por añadir. Desde aquí se cambian y se revocan |
| Detalle de un fichero | En qué enlaces está |
| Página del enlace | Sin menú ni sesión: título, lista, "Descargar todo", y al pie "Reclamar derechos de autor" |
| Administrar | Apartados "Enlaces" y "Reclamaciones" |

El color solo señala: aviso si está a punto de caducar, error si se cerró por una reclamación. En el móvil, "Compartidos" cabe en la barra de abajo.

### Tablas nuevas

| Tabla | Qué guarda |
|---|---|
| `shares` | Dueño, título, nota, carpeta de origen (para avisar de lo nuevo), huella y copia cifrada del secreto, contraseña, caducidad, cuándo y por qué se cerró, y cuántas veces se ha abierto y la última |
| `share_files` | Enlace, fichero, subcarpeta en la que sale, si lo has quitado, y si lo dejas aunque ya no esté en la carpeta (`kept`). Al borrar un fichero se va con él |
| `claims`, `claim_files` | Enlace, quién reclama, qué dice, qué se decidió, si bloquea (`blocking`), y qué ficheros |

### Más adelante

Compartir con una persona que tiene cuenta, "guardar en mi Vitral", abrir los enlaces en la aplicación, ver u oír sin descargar, y que otros suban ficheros a un enlace tuyo.

## 10. Código

Mismo stack y organización que Bia: Angular con SSR y [Litline](https://github.com/litline/design), Express, Inversify, contrato OpenAPI con cliente tipado, y Vitest.

- **Dos programas:** la web con su API, y el servicio de transferencias. Van en la misma imagen, para que siempre tengan la misma versión.
- Traducir una regla a SQL es una función pura, y lo que más pruebas llevará.

## 11. Fases

| Fase | Resultado | Se da por buena cuando |
|---|---|---|
| 0 | Pruebas de riesgo: P2P real, y guardar ficheros grandes | ✅ Conexión directa del móvil con el clúster. ✅ 5 GB guardados en Chrome y Firefox de escritorio, y en Chrome para Android. **Terminada** |
| 1 | Entrar, subir, bajar, cuotas, administración y despliegue de pruebas | ✅ Un fichero de 10 GB fue y volvió idéntico, con tres cortes en cada sentido. **Terminada**, a falta de desplegar |
| 2 | Etiquetas, editor, carpetas, raíz y papelera | ✅ Cada regla de la sección 2 tiene su prueba, y el SQL y el navegador dicen lo mismo con reglas al azar. **Terminada** |
| 3 | Reanudar tras cerrar, subir carpetas, metadatos, quitar la ubicación de las fotos | ✅ Una carpeta con fotos, vídeo, música y un PDF llegó idéntica y clasificada, y una subida y una bajada siguieron tras cerrar la página. **Terminada**, a falta de ver el permiso de Chrome y las fotos de Android en un equipo real |
| 4 | Aplicación para Linux y Windows, con QUIC. Después, Android | ✅ En Linux: carpetas, cortes, pausas y descargas, con contenido idéntico. ✅ En un móvil real con Android 17: entrar, subir, bajar, compartir, segundo plano y paso de wifi a datos. **Falta** medirla contra la web en una red real, y probar Windows |
| 5 | En el clúster, de verdad | Lo usas tú a diario. **Con copias de seguridad antes de guardar algo único** |
| 6 | [Enlaces](#9-compartir): crear, abrir, caducar y revocar, con contraseña, límites y reclamaciones. Descarga de ficheros sueltos | ✅ Un fichero nuevo en la carpeta no aparece en el enlace. ✅ Una bajada en pausa ya no sigue a los 5 minutos de revocar. ✅ Con los enlaces llenos queda sitio para quien tiene cuenta, en las pruebas automáticas. **Falta** verlo desplegado: desde otra red, y con una bajada larga en marcha |
| 7 | Descargar todo en un ZIP, avisos de lo nuevo y lo reetiquetado, y veces que se abre | ✅ Un ZIP de 4,4 GB con 152 ficheros, nombres repetidos, el servicio de transferencias caído a mitad y una pausa, se abrió con `unzip` y `7z`, y su contenido es idéntico. **Falta** probarlo desplegado, en Firefox, en Android y con los programas de Windows y Mac |
| 8 | [Permisos](#permisos) por partes, perfiles, límites por perfil, y la administración nueva | ✅ Con Bia y Keto reales en local, cuatro cuentas con perfiles distintos solo pudieron lo suyo, y ninguna darse más. **Falta** desplegarlo |
| 9 | [Aplicaciones](#aplicaciones): cuentas de servicio, permisos para otra persona, preguntar con una regla y el paquete `@litline/vitral` | ✅ Con Ory y Block IO reales en local: el permiso de una persona no sirvió en la conexión de otra, ni la aplicación pudo administrar o vaciar la papelera. **Falta** desplegarlo y publicar el paquete |

### En el clúster

En su propio *namespace*, `vitral`. Los manifiestos y los pasos están en [despliegue.md](despliegue.md).

- El servicio de transferencias usa la red del nodo (`hostNetwork`). Desde ahí llega a Block IO y a un puerto interno de la API que ningún pod alcanza.
- De los pods, solo la API llega a Block IO, para borrar y limpiar.
- Block IO pide una clave (`ACCESS_TOKEN`). Con un servicio en la red del nodo dejó de ser opcional.
- **Faltan las copias de seguridad**, de la base de datos y de Block IO: esperan a los SSD nuevos. Hasta entonces, nada único.

[cf-terms]: https://www.cloudflare.com/service-specific-terms-application-services/
[cf-video]: https://developers.cloudflare.com/fundamentals/reference/policies-compliances/delivering-videos-with-cloudflare/
[punch]: https://arxiv.org/pdf/2510.27500v1
[sockets]: https://developer.chrome.com/docs/iwa/direct-sockets
[rfc8252]: https://www.rfc-editor.org/rfc/rfc8252
[uidt]: https://developer.android.com/develop/background-work/background-tasks/uidt
[original]: https://developer.android.com/training/data-storage/shared/media
[lan]: https://developer.android.com/privacy-and-security/local-network-permission
[hyperdht]: https://github.com/holepunchto/hyperdht
[iroh]: https://github.com/n0-computer/iroh
[iroh-web]: https://docs.iroh.computer/languages/wasm-browser.md
[alerts]: https://developers.cloudflare.com/billing/manage/budget-alerts/
[iroh-relay]: https://iroh.computer/blog/v1
[turn]: https://developers.cloudflare.com/realtime/sfu/platform/pricing/
[dsa16]: https://www.eu-digital-services-act.com/Digital_Services_Act_Article_16.html
[dsa17]: https://www.eu-digital-services-act.com/Digital_Services_Act_Article_17.html
