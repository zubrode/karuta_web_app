export type DeckId = 'jp' | 'es' | 'ref';

export interface PoemAuthor {
  name: string;
  nativeName?: string; // Opcional: solo para japonés (ej. "天智天皇")
  work?: string;       // Opcional: obra de procedencia en español (ej. "La vida es sueño")
}

export interface PoemKimariji {
  text: string;        // Normalizado en minúsculas y sin signos (para validar colisiones)
  display: string;     // Cómo se muestra visualmente al estudiante (ej. "¿Qué es la")
  length: number;      // Nº de sílabas (JP) o palabras (ES) necesarias para identificarlo
}

export interface PoemStanza {
  lines: string[];     // Versos tal como se leen o imprimen en la carta
  kana?: string;       // Opcional: lectura fonética en hiragana (solo JP)
  romaji?: string;     // Opcional: transcripción fonética (solo JP)
}

export interface PoemAudio {
  src: string;         // Ruta pública del archivo MP3 (ej. "/audio/es/es-001.mp3")
  durationMs: number;  // Duración total del audio en milisegundos
}

export interface Poem {
  id: string;          // Ej. "jp-001" o "es-001"
  deck: DeckId;
  number: number;      // Del 1 al 100
  author: PoemAuthor;
  kimariji: PoemKimariji;
  kamiNoKu: PoemStanza;  // Parte que se recita (3 versos en JP, 2 versos en ES)
  shimoNoKu: PoemStanza; // Parte escrita en la carta torifuda (2 versos en JP y ES)
  notes?: string;        // Traducción (JP) o contexto literario (ES)
  audio: PoemAudio;
}