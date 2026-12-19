import type { AnkiRating } from '../components/StudyFlashcard';
import type { Poem } from '../types/karuta';

export interface CardSRSData {
  box: AnkiRating;        // Último cajón asignado (1-4)
  intervalDays: number;   // Intervalo actual en días
  dueDate: number;        // Timestamp (ms) de cuándo toca volver a estudiarla
  reps: number;           // Veces repasada
}

export type StudyMode = 'scheduled' | 'all' | 'level';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Calcula el siguiente estado SRS de una carta tras enviarla a un cajón (1-4).
 * Devuelve también `requeueToday: true` si debe volver al final de la sesión actual.
 */
export function calculateNextSRS(
  prev: CardSRSData | undefined,
  rating: AnkiRating,
  hardCountInSession: number,
  now: number = Date.now()
): { nextData: CardSRSData; requeueToday: boolean; label: string } {
  const currentInterval = prev?.intervalDays ?? 0;
  const reps = (prev?.reps ?? 0) + 1;

  // 1. OTRA VEZ: Siempre vuelve al final de la sesión actual
  if (rating === 1) {
    return {
      nextData: { box: 1, intervalDays: 0, dueDate: now, reps },
      requeueToday: true,
      label: 'Al final',
    };
  }

  // 2. DIFÍCIL: 1ª vez va al fondo de la sesión; 2ª vez se programa a 1 día
  if (rating === 2) {
    if (hardCountInSession === 0) {
      return {
        nextData: { box: 2, intervalDays: 0, dueDate: now, reps },
        requeueToday: true,
        label: 'Al final (1x)',
      };
    }
    return {
      nextData: { box: 2, intervalDays: 1, dueDate: now + 1 * DAY_MS, reps },
      requeueToday: false,
      label: '1 día',
    };
  }

  // 3. BIEN: 3d -> 7d -> 14d -> 30d -> 60d...
  if (rating === 3) {
    let nextDays = 3;
    if (currentInterval >= 30) nextDays = Math.round(currentInterval * 2);
    else if (currentInterval >= 14) nextDays = 30;
    else if (currentInterval >= 7) nextDays = 14;
    else if (currentInterval >= 3) nextDays = 7;

    return {
      nextData: { box: 3, intervalDays: nextDays, dueDate: now + nextDays * DAY_MS, reps },
      requeueToday: false,
      label: formatIntervalLabel(nextDays),
    };
  }

  // 4. FÁCIL: 7d -> 30d -> 90d -> 180d...
  let nextDays = 7;
  if (currentInterval >= 90) nextDays = 180;
  else if (currentInterval >= 30) nextDays = 90;
  else if (currentInterval >= 7) nextDays = 30;

  return {
    nextData: { box: 4, intervalDays: nextDays, dueDate: now + nextDays * DAY_MS, reps },
    requeueToday: false,
    label: formatIntervalLabel(nextDays),
  };
}

/**
 * Devuelve la etiqueta de tiempo que verá el usuario en cada cajón antes de pulsar
 */
export function getPreviewLabels(
  prev: CardSRSData | undefined,
  hardCountInSession: number
): Record<AnkiRating, string> {
  return {
    1: calculateNextSRS(prev, 1, hardCountInSession).label,
    2: calculateNextSRS(prev, 2, hardCountInSession).label,
    3: calculateNextSRS(prev, 3, hardCountInSession).label,
    4: calculateNextSRS(prev, 4, hardCountInSession).label,
  };
}

export function formatIntervalLabel(days: number): string {
  if (days < 7) return `${days} ${days === 1 ? 'día' : 'días'}`;
  if (days === 7) return '1 semana';
  if (days === 14) return '2 semanas';
  if (days === 30) return '1 mes';
  if (days === 90) return '3 meses';
  if (days === 180) return '6 meses';
  return `${Math.round(days / 30)} meses`;
}

/**
 * Baraja un array de cartas de forma imparcial (Algoritmo Fisher-Yates)
 */
export function shufflePoems(poems: Poem[]): Poem[] {
  const copy = [...poems];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}