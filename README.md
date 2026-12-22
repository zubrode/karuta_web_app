# Karuta Dōjō 🎴

Aplicación web interactiva para estudiar y jugar al **Kyōgi Karuta** (el tradicional juego de cartas poéticas japonés) con tres mazos temáticos: el clásico **Ogura Hyakunin Isshu** (japonés), una antología de **100 poemas clásicos en español** y una colección de **100 refranes populares** españoles.

## ✨ Características principales

### 1. Tres mazos disponibles (300 cartas en total)
- **🇯🇵 Mazo Japonés (*Hyakunin Isshu*):** 100 poemas tradicionales con disposición vertical de competición (3 columnas de 5 caracteres en hiragana), *kimariji*, *romaji*, traducción y recitado en audio.
- **🇪🇸 Mazo Español (*Clásicos en Español*):** 100 estrofas clásicas con identificación de *kimariji*, tipografía adaptativa según la longitud del poema, contexto literario y recitado en audio.
- **🪙 Mazo Refranes (*Sabiduría Popular*):** 100 refranes tradicionales, pícaros y castizos con estética dorada/ocre, significado popular, *kimariji* y recitado en audio.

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
- **Lupa de lectura y giro del rival:** vista previa ampliada al pasar el ratón y opción de girar el campo rival en las pausas.

## 🛠️ Tecnologías utilizadas
- **Frontend:** React, TypeScript, Vite y Tailwind CSS.
- **Audio y datos:** Scripts en Python (`scripts/build_karuta_data.py`) para la generación de recitados (Gemini TTS / `edge-tts`), cálculo de *kimariji* y estructuración de mazos en `src/data/decks/`.