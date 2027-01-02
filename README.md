# Karuta Dōjō 🎴

Aplicación web progresiva (**PWA**) interactiva para estudiar y jugar al **Kyōgi Karuta** (el tradicional juego de cartas poéticas japonés), diseñada para funcionar con fluidez tanto en **ordenador** como de forma **táctil en tablets y móviles**. Incluye tres mazos temáticos: el clásico **Ogura Hyakunin Isshu** (japonés), una antología de **100 poemas clásicos en español** y una colección de **100 refranes populares** españoles.

## ✨ Características principales

### 1. Tres mazos disponibles (300 cartas en total)
- **🇯🇵 Mazo Japonés (*Hyakunin Isshu*):** 100 poemas tradicionales con disposición vertical de competición (3 columnas de 5 caracteres en hiragana), *kimariji*, *romaji*, traducción y recitado en audio.
- **🇪🇸 Mazo Español (*Clásicos en Español*):** 100 estrofas clásicas con identificación de *kimariji*, tipografía adaptativa según la longitud del poema, contexto literario y recitado en audio.
- **🪙 Mazo Refranes (*Sabiduría Popular*):** 100 refranes tradicionales, pícaros y castizos con estética dorada/ocre, significado popular, *kimariji* y recitado en audio (repertorio revisado y optimizado para una lectura más rítmica y fluida).

### 2. Modo Estudio (Sistema de Repetición Espaciada - SRS)
Entrena la asociación entre el verso inicial (*Kami-no-ku* / inicio) y la carta del tablero (*Torifuda*) con un sistema de cajones tipo Anki:
- **Flashcards reversibles** con recitado de audio integrado (atajos `R` para repetir, `S` para detener, `Espacio` para girar y `1–4` para clasificar).
- **Tres modos de sesión:**
  - *Programadas:* repasos pendientes del día según tu curva de memoria.
  - *Todas las cartas:* bucle continuo barajado sin alterar tu progreso.
  - *Por nivel (Cajones):* entrena únicamente las cartas en *Otra vez*, *Difícil*, *Bien* o *Fácil*.
- **Persistencia local:** tu progreso se guarda automáticamente en `localStorage`.

### 3. Modo Partida (Kyōgi Karuta contra IA)
Simulación fiel del reglamento y ritmo de una partida oficial en un tablero de **3 filas × 16 columnas (48 posiciones por bando)**:
- **5 niveles de rival (Clases E → A):** desde principiante (~9.5 s de reacción base) hasta Maestro / Dan (~3.0 s), con menor tasa de error en cartas muertas (*karafuda*) conforme sube el rango.
- **Fase de *Draft* y memorización:** elección manual de cartas boca abajo esparcidas al azar (o reparto rápido) y colocación arrastrando sobre el tatami.
- **Mecánicas oficiales:**
  - *Okurifuda* (envío de carta al rival) al robar o ante un *otetsuki* del oponente, con colocación ponderada del bot que prioriza los laterales del tablero.
  - *Otetsuki* (falta por tocar una carta incorrecta o una carta muerta).
  - Resolución obligatoria de cartas en juego: la ronda no avanza (ni aparece el botón de siguiente lectura) mientras la carta recitada siga en el tablero.
  - Reorganización táctica del campo (hasta 5 cambios por partida).
- **Modal de aprendizaje tras cada punto:** cuando alguien se lleva una carta, se muestra en el centro sobre fondo semitransparente con su autor u origen, contexto/significado y posibilidad de girarla para ver ambas mitades antes de pulsar **«Continuar»**.
- **Lupa de lectura ampliada y giro del rival:**
  - En **ordenador**: vista previa ampliada instantánea al pasar el ratón (*hover*).
  - En **tablet / móvil**: vista previa mediante **pulsación larga (350 ms)** con cancelación segura al soltar o arrastrar para evitar *otetsuki* accidentales.
  - Tipografía optimizada en la lupa y visualización completa de nombres de autores largos.
  - Opción de girar el campo rival en las pausas.

### 4. Modo Multijugador Local (2 Jugadores en la misma tablet)
Enfrenta a dos jugadores cara a cara con la tablet colocada en horizontal entre ambos:
- **Tableros enfrentados 3×16:** el campo del Jugador 2 está rotado 180° de forma nativa, con controles propios e independientes en su extremo.
- **Rotación independiente y lupa orientada:** cada jugador puede activar **«Rotar tablero»** por su cuenta para leer las cartas del rival del derecho; la **lupa** respeta automáticamente la orientación exacta que tenía la carta al pulsarla.
- **Confirmación de toque («¿Quién tocó primero?»):** al tocar una carta, se muestra un aviso enfrentado para asignar el punto o la falta (*otetsuki*) al jugador correspondiente.
- **Cambios tácticos seguros (5 por jugador):** si un jugador solicita un cambio durante el recitado de una carta que **está en el tablero**, el sistema espera a que se resuelva la jugada (defensa, robo + envío o *otetsuki*) antes de abrir la fase de cambios.
- **Confirmaciones dobles sincronizadas:**
  - Tanto en el **modal de carta cogida** (*«Continuar»*) como en la franja central (**«Listo, siguiente lectura»**), ambos jugadores disponen de su propio botón y el juego espera a que los dos pulsen antes de avanzar.
- **Fin de partida y revancha:** pantalla de **Victoria / Derrota** orientada hacia ambos jugadores con solicitud de **Revancha** y confirmación mediante botones **Sí / No** para el rival.

### 5. Experiencia Táctil e Instalación como App (PWA)
- **Instalable en tablet y móvil:** configurada con `vite-plugin-pwa` en modo pantalla completa (`standalone`) y orientación horizontal (`landscape`), con iconos personalizados (`karuta192.png` y `karuta512.png`).
- **Soporte offline:** caché de recursos estáticos y almacenamiento en caché bajo demanda para los audios (`karuta-audio-cache` con estrategia *CacheFirst*).
- **Optimización táctil:** *Pointer Events* unificados para ratón, dedo y *stylus*, `viewport-fit=cover`, bloqueo de rebote de pantalla (`overscroll-behavior: none`) y eliminación del destello de pulsación en navegadores móviles.

## 🛠️ Tecnologías utilizadas
- **Frontend:** React, TypeScript, Vite, Tailwind CSS y `vite-plugin-pwa` (Workbox).
- **Audio y datos:** Scripts en Python (`scripts/build_karuta_data.py`) para la generación de recitados (Gemini TTS / `edge-tts`), cálculo de *kimariji* y estructuración de mazos en `src/data/decks/`.

## 🚀 Instalación y uso local
```bash
# Instalar dependencias
npm install

# Arrancar en modo desarrollo (accesible desde tablet/móvil en la misma red Wi-Fi)
npm run dev -- --host

# Compilar para producción (genera también el manifest y Service Worker)
npm run build