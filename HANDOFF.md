# Parla: documento de traspaso

Este documento sirve para que otro asistente (u otra persona) entienda lo que hay hecho en Parla
y pueda seguir mejorándolo. Está al día con la **versión 0.4.0** (13 de octubre de 2026).

---

## 1. Qué es Parla

Un traductor de conversación en el que **cada persona usa su propio móvil**. Cada uno crea un perfil
(foto, nombre e idioma en el que habla), se une a una sesión con un código QR o un enlace, y lo que
dice o escribe cada uno le llega a los demás traducido a su idioma.

- Web (también para invitados sin la app): https://salcedoibiza.github.io/parla/
- App Android (APK de prueba): https://salcedoibiza.github.io/parla/parla.apk
- Código: https://github.com/salcedoibiza/parla (público)

**Sobre el dueño:** vive en Ibiza, habla español y no es programador. Prueba la app en su propio
Android y cuenta lo que falla o lo que quiere cambiar. Agradece explicaciones sencillas, sin
jerga, y que cada entrega sea algo que pueda instalar y probar (APK + web publicada).

---

## 2. Decisiones del dueño (respetarlas)

- **Gratis para todos, también para él:** nada de servicios de pago ni servidores propios con coste.
  Todo lo que se usa es gratuito (GitHub Pages, GitHub Actions, servidores MQTT públicos, traductor
  web de Google, ML Kit, modelos de Mozilla).
- **Sin registro obligatorio.** El perfil es de invitado; la cuenta con correo («Próximamente» en la
  app) solo serviría para usar el perfil en varios dispositivos. Hoy se pasa perfil e historial a
  otro móvil con un QR cifrado (Ajustes → Cuenta y dispositivos).
- **Android primero.** Si funciona bien, después iPhone.
- **Estilo moderno, minimalista y muy fácil de usar,** pero «no tan plano» (sombras, colores por modo).
- **Menú principal:** cinco rectángulos iguales, uno debajo de otro, con estos nombres exactos y sin
  subtítulo: «Modo conversación», «Modo discurso», «Modo escucha», «Modo lectura», «Unirse».
  La explicación de cada modo sale al entrar en él.
- Arriba a la izquierda, foto, nombre e idioma; arriba a la derecha, el menú (historial, idiomas sin
  conexión, compartir internet, ajustes, cuenta, acerca de, tema claro/oscuro).
- **Modo conversación:** hasta 6 personas. Mientras uno habla, los demás no pueden hablar (ven en
  directo lo que dice).
- **Modo discurso:** uno habla y el resto escucha, hasta 200 personas (profesores, guías turísticos).
  Para hablar, los oyentes «levantan la mano» y quien habla acepta o rechaza.
- **Modo escucha:** sin invitación. Traduce lo que suena alrededor (una película, una charla) y, si
  puede, distingue voces distintas.
- **Modo lectura:** como Google Lens: traduce en directo sobre la cámara, sin hacer foto.
- **Recibir:** por defecto **solo texto**; se puede cambiar de un toque a voz o a texto y voz.
- **Cada persona tiene su color** en todos los modos.
- Se puede usar en el mismo sitio o a distancia.
- Quien escanea el QR sin tener la app entra en la web con las mismas funciones (y un enlace para
  descargar la app).

---

## 3. Cómo está hecho

Una sola app web (Preact + htm, sin framework pesado) que sirve para la web y, metida en un
WebView, para Android. La capa Android añade lo que el navegador no da bien (voz, OCR y traducción
sin conexión de Google, permisos).

```
web/src/main.js            arranque
web/src/core/              lógica (sin interfaz)
web/src/ui/                pantallas (Preact + htm)
web/public/                index.html, iconos, manifest, mt-worker.js (motor Bergamot)
android/                   app Android (WebView + puente Java)
tools/                     compilación, firma y pruebas con móviles simulados
docs/                      web publicada en GitHub Pages (se genera, no se edita a mano)
.github/workflows/         compilación del APK en GitHub Actions
```

### Sesiones y mensajería (`core/session.js`, `core/transport.js`, `core/crypto.js`)
- Tiempo real con **MQTT sobre WebSocket** en servidores públicos gratuitos (EMQX, HiveMQ,
  Mosquitto, Shiftr en el puerto 443). Se prueban varios a la vez y gana el primero que responde.
- El **código de sesión** (8 caracteres, p. ej. `KX7P-Q2MA`) es la única llave: de él salen el canal y
  la clave **AES-GCM**. Los servidores solo ven datos cifrados.
- Temas del canal: `s` estado (retenido: anfitrión, turno, idiomas), `m` mensajes, `l` texto en
  directo mientras se habla, `h` peticiones al anfitrión (turno, mano levantada), `p/<uid>` presencia,
  `d/<uid>` mensajes directos (turno concedido, expulsión…).
- Si el anfitrión se va, otro móvil toma el relevo.
- Límites: `MAX_CONV = 6`, `MAX_TALK = 200`.

### Traducción (`core/translate.js`, `core/localtr.js`, `core/mt.js`)
- **Con internet:** el traductor web gratuito de Google (`translate.googleapis.com`, `client=gtx`;
  no es una API oficial). Alternativas si falla: el de Android, `clients5.google.com` y MyMemory.
- **Quien habla traduce** a todos los idiomas de la sesión y lo envía; mientras habla, va mandando
  la traducción en directo. Si alguna traducción tarda, el mensaje sale sin ella y la manda después
  (`trfix`). Quien recibe, si le falta su idioma, traduce por su cuenta.
- **En el dispositivo (al momento y sin internet):** `localtr.js` elige motor solo:
  - App Android: **ML Kit** de Google (ligero, ~30 MB por idioma; el inglés hace de puente).
  - Web, y en la app los idiomas que ML Kit no tiene (euskera, serbio): modelos de **Firefox
    Translations** de Mozilla con el motor **Bergamot** en WebAssembly (`mt.js` + `public/mt-worker.js`).
    Se descargan por idioma (40–100 MB) de la copia pública `midudev/firefox-translations` en
    Hugging Face y se guardan en Cache Storage. La lista de modelos (`core/mtindex-data.js`) se
    genera con `tools/mtindex.mjs` a partir del registro de Mozilla.
  - Lo del dispositivo sale primero y, con conexión, la traducción de Google lo sustituye.
- **Ojo con la memoria de Bergamot:** unos 250 MB por modelo cargado (una traducción entre dos
  idiomas que no son el inglés usa dos). Por eso en la app manda ML Kit, solo hay 2–3 modelos
  cargados a la vez y el motor se cierra a los 90 s sin uso. En móviles con poca memoria no se ofrece.

### Voz, lectura y escucha
- Dictado (`core/speech.js`): reconocimiento de voz de Android en la app; Web Speech API en la web.
- Lectura en voz alta (`core/tts.js`): voces del sistema.
- Modo lectura (`core/ocr.js`, `ui/read.js`): ML Kit Text Recognition en la app; Tesseract.js en la web.
- Modo escucha (`core/listen.js`, `core/voices.js`, `VoiceTracker.java`): dictado continuo y
  separación aproximada de voces por el tono (YIN). Separa bien voces muy distintas; dos voces
  parecidas pueden salir como una.

### Otros
- Estado y guardado local: `core/store.js` (localStorage). Historial solo en el dispositivo
  (`core/history.js`).
- Interfaz en español (las claves de `t()` son el texto en español). El inglés está escrito a mano en
  `core/i18n-en.js`; los demás idiomas se traducen solos la primera vez y se guardan.
  `node tools/keys.mjs missing` dice qué textos faltan en inglés.
- Diagnóstico: en «Acerca de Parla» hay un botón «Enviar» que comparte un registro de lo que ha pasado; si no conecta a una sesión, sale también un aviso con «Enviar diagnóstico».

### Android (`android/`)
- `MainActivity.java`: WebView que sirve la web desde `assets/www` en
  `https://appassets.androidplatform.net`, permisos, enlaces `parla://` y de la web. Si el sistema
  cierra la parte web por falta de memoria, se vuelve a crear.
- `Bridge.java`: puente `window.ParlaNative` (voz, TTS, compartir, vibrar, ML Kit…). Los eventos
  vuelven a la web con `window.__parlaNative(evento)`.
- `LocalTranslate.java` (ML Kit Translate), `Ocr.java` (ML Kit Text Recognition),
  `VoiceTracker.java` (tono de voz para el modo escucha).
- `minSdk 24`, `targetSdk 34`, `applicationId app.parla.talk`. La versión sale de `package.json`
  (`versionCode = mayor*10000 + menor*100 + parche`).

---

## 4. Compilar, probar, firmar y publicar

```bash
npm ci
node tools/build.mjs --dev                 # web de pruebas en web/dist
node tools/e2e.mjs                         # varios "móviles" en Chromium (broker y traductor locales)
node tools/e2e-mt.mjs <modelos-gz>         # traducción con modelos de Mozilla (carpeta <par>/<archivo>.gz)
```
Las pruebas usan Playwright con Chromium y `tools/testserver.mjs` (broker MQTT local, traductor
falso que añade `[idioma]` delante y web estática). `e2e.mjs` simula la parte Android con un
`ParlaNative` falso.

**APK:** se compila en **GitHub Actions** (`.github/workflows/android.yml`) en cada push a `main` que
toque `android/`, `web/src/`, `web/public/` o `package.json`. El APK sin firmar se deja en la rama
`apk-build` (con `STATUS`, `SOURCE_SHA` y `build.log`).

**Firma:** `node tools/sign.mjs` baja el APK de `apk-build` y lo firma (esquema v2) con
`tools/sign-v2.mjs`: solo hace falta Node, OpenSSL y keytool, no el SDK de Android.
- La clave **no está en el repositorio** (es público): va en `keys/parla-release.jks` con la
  contraseña en `keys/password.txt`, dentro del `Parla-proyecto.zip` que guarda el dueño.
- **Hay que firmar siempre con esa misma clave**; si no, la app no se instala encima de la anterior.
  (En la 0.4.0 se cambió de clave porque la anterior se perdió, y el dueño tuvo que desinstalar.)
  Huella SHA-256 del certificado: `EA:20:FF:E3:23:DD:F9:CF:CC:87:E3:F0:35:66:44:B0:BA:24:2D:7B:31:56:C6:4E:69:1E:C8:4B:28:22:F2:A5`.

**Publicar la web** (GitHub Pages sirve la carpeta `docs/` de `main`):
```bash
node tools/build.mjs --web-base=https://salcedoibiza.github.io/parla/ --apk-url=https://salcedoibiza.github.io/parla/parla.apk
# borrar el contenido de docs/ salvo parla.apk y .nojekyll, copiar web/dist/ a docs/
cp out/Parla-X.Y.Z.apk docs/parla.apk     # tras firmar
```

---

## 5. Limitaciones y riesgos conocidos

- **No se ha probado en un móvil real** lo de la 0.4.0 (solo con móviles simulados y en un navegador
  de escritorio real). El dueño sí probó versiones anteriores en su Android.
- El traductor web de Google que se usa **no es oficial**: es gratis, pero Google podría limitarlo.
- Los **servidores MQTT públicos** no garantizan capacidad. Con 200 oyentes simulados en un broker
  local funcionó (0,2 s), pero no se ha probado con 200 personas reales en los servidores públicos.
- La **copia de modelos de Hugging Face** es de un tercero; si desaparece, la web vuelve a traducir
  solo con internet (habría que apuntar `MT_HF` a otra copia).
- Bergamot pide bastante memoria (ver arriba).
- La «cuenta con correo» no existe todavía (sale como «Próximamente»).
- En el repositorio quedan ramas de pruebas vacías que se pueden borrar: `ci-models`,
  `models-info`, `mt-test` y `ci-test`.

---

## 6. Ideas pendientes (de más a menos útiles, según lo hablado)

1. **Dictado por voz sin internet** con [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)
   (Apache-2.0): reconocimiento en el móvil, y mejor separación de voces en el modo escucha.
2. Probar a fondo en móviles reales (memoria, batería, cortes de red) y corregir lo que salga.
3. Versión para **iPhone** (la web ya funciona en Safari; faltaría la app).
4. **Cuenta con correo** opcional para usar el mismo perfil en varios dispositivos, sin coste.
5. Modo **«Cara a cara»**: un solo móvil con la pantalla partida.
6. **Frases rápidas** ya traducidas («¿Puedes repetirlo?», «Más despacio»).
7. **Exportar el historial** a PDF.

---

## 7. Historial de versiones

- **0.1.0:** primera APK. Perfil, conversación de hasta 6 personas, modo «uno habla», lectura con foto, web para invitados.
- **0.2.0:** se arregla el «se queda cargando» (varios servidores a la vez), menú de 5 modos, modo escucha, lectura en directo con la cámara, diseño menos plano.
- **0.3.0 / 0.3.1:** mucha menos latencia (traducción mientras se habla), colores por persona, voces en escucha, OCR con ML Kit, traducción en el móvil con ML Kit e idiomas sin conexión.
- **0.4.0:** traducción sin conexión también en la web (modelos de Mozilla + Bergamot), euskera y serbio sin conexión en la app, recuperación si Android cierra la parte web, firma sin SDK, clave de firma nueva.
