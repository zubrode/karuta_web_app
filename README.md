# Karuta Dōjō 🎴

Aplicación web interactiva para estudiar y jugar al **Kyōgi Karuta** (el tradicional juego de cartas poéticas japonés) en dos idiomas: el mazo clásico **Ogura Hyakunin Isshu** (japonés) y una antología personalizada de **100 poemas clásicos en español**.

## ✨ Características principales

### 1. Dos mazos biculturales (200 cartas en total)
- **🇯🇵 Mazo Japonés (*Hyakunin Isshu*):** 100 poemas tradicionales con disposición vertical de competición (3 columnas de 5 caracteres en hiragana), *kimariji*, *romaji*, traducción y recitado en audio.
- **🇪🇸 Mazo Español (*Clásicos en Español*):** 100 estrofas clásicas con identificación de *kimariji*, tipografía adaptativa según la longitud del poema, contexto literario y recitado en audio.

### 2. Modo Estudio (Sistema de Repetición Espaciada - SRS)
Entrena la asociación entre el verso inicial (*Kami-no-ku*) y la carta del tablero (*Torifuda*) con un sistema de cajones tipo Anki:
- **Flashcards reversibles** con recitado de audio integrado (atajos `R` para repetir, `S` para detener, `Espacio` para girar y `1–4` para clasificar).
- **Tres modos de sesión:**
  - *Programadas:* repasos pendientes del día según tu curva de memoria.
  - *Todas las cartas:* bucle continuo barajado sin alterar tu progreso.
  - *Por nivel (Cajones):* entrena únicamente las cartas en *Otra vez*, *Difícil*, *Bien* o *Fácil*.
- **Persistencia local:** tu progreso se guarda automáticamente en `localStorage`.

### 3. Modo Partida (Kyōgi Karuta contra IA)
Simulación fiel del reglamento y ritmo de una partida oficial en un tablero de **3 filas × 16 columnas (48 posiciones por bando)**:
- **5 niveles de rival (Clases E → A):** desde principiante (~6.5 s de reacción) hasta Maestro / Dan (~1.8 s), con menor tasa de error en cartas muertas (*karafuda*) conforme sube el rango.
- **Fase de *Draft* y memorización:** elección manual de cartas boca abajo esparcidas al azar (o reparto rápido) y colocación arrastrando sobre el tatami.
- **Mecánicas oficiales:**
  - *Okurifuda* (envío de carta al rival) al robar o ante un *otetsuki* del oponente.
  - *Otetsuki* (falta por tocar una carta incorrecta o una carta muerta).
  - Reorganización táctica del campo (hasta 5 cambios por partida).
- **Modal de aprendizaje tras cada punto:** cuando alguien se lleva una carta, se muestra en el centro sobre fondo semitransparente con su autor, contexto y posibilidad de girarla para ver ambos versos antes de pulsar **«Continuar»**.
- **Lupa de lectura y giro del rival:** vista previa ampliada al pasar el ratón y opción de girar el campo rival en las pausas.

## 🛠️ Tecnologías utilizadas
- **Frontend:** React, TypeScript, Vite y Tailwind CSS.
- **Audio y datos:** Scripts en Python para la generación de recitados y estructuración de los poemas en `src/data/poems.json`.