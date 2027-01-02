import { useState, useEffect, useRef, useCallback } from 'react';
import type { DeckId, Poem } from '../types/karuta';
import { TorifudaCard } from './TorifudaCard';
import { shufflePoems } from '../utils/srsEngine';

export type BotRank = 'E' | 'D' | 'C' | 'B' | 'A';

interface BotRankConfig {
  rank: BotRank;
  title: string;
  subtitle: string;
  baseReactionMs: number;
  perKimarijiUnitMs: number;
  defenseBonus: number;
  deadCardErrorRate: number;
  badgeClass: string;
}

const BOT_RANKS: BotRankConfig[] = [
  {
    rank: 'E',
    title: 'Clase E • Principiante',
    subtitle: 'Muy pausado, ideal para aprender (~9.5 s)',
    baseReactionMs: 8200,
    perKimarijiUnitMs: 420,
    defenseBonus: 0.98,
    deadCardErrorRate: 0.24,
    badgeClass: 'bg-stone-700 text-stone-100',
  },
  {
    rank: 'D',
    title: 'Clase D • Iniciado',
    subtitle: 'Lectura tranquila (~7.6 s)',
    baseReactionMs: 6525,
    perKimarijiUnitMs: 360,
    defenseBonus: 0.95,
    deadCardErrorRate: 0.18,
    badgeClass: 'bg-emerald-800 text-emerald-50',
  },
  {
    rank: 'C',
    title: 'Clase C • Intermedio',
    subtitle: 'Ritmo cómodo y equilibrado (~5.7 s)',
    baseReactionMs: 4850,
    perKimarijiUnitMs: 295,
    defenseBonus: 0.91,
    deadCardErrorRate: 0.12,
    badgeClass: 'bg-sky-800 text-sky-50',
  },
  {
    rank: 'B',
    title: 'Clase B • Avanzado',
    subtitle: 'Reconoce kimariji con soltura (~3.9 s)',
    baseReactionMs: 3175,
    perKimarijiUnitMs: 235,
    defenseBonus: 0.87,
    deadCardErrorRate: 0.07,
    badgeClass: 'bg-amber-700 text-amber-50',
  },
  {
    rank: 'A',
    title: 'Clase A • Maestro (Dan)',
    subtitle: 'Desafío exigente (~2.0 s)',
    baseReactionMs: 1500,
    perKimarijiUnitMs: 170,
    defenseBonus: 0.83,
    deadCardErrorRate: 0.03,
    badgeClass: 'bg-rose-800 text-rose-50',
  },
];

// Estructura oficial de 3 filas x 16 columnas = 48 huecos por jugador
const ROWS_COUNT = 3;
const COLS_PER_ROW = 16;
const TOTAL_SLOTS = ROWS_COUNT * COLS_PER_ROW;
const MAX_REARRANGES = 5;
const FLASH_DURATION_MS = 2000;
const getRandom = () => Math.random();

type MatchPhase =
  | 'setup'
  | 'draft'
  | 'memorize'
  | 'playing'
  | 'sending'
  | 'receiving'
  | 'rearranging'
  | 'finished';

interface DraftCard {
  poem: Poem;
  takenBy: 'player' | 'bot' | null;
  leftPct: number;
  topPct: number;
  tiltDeg: number;
  zIndex: number;
}

interface CardFlashState {
  poemId: string;
  color: 'green' | 'red';
}

interface TakenCardModalState {
  poem: Poem;
  taker: 'player' | 'bot';
  title: string;
  onContinue: () => void;
}

interface MatchBoardProps {
  deck: DeckId;
  poems: Poem[];
}

export function MatchBoard({ deck, poems }: MatchBoardProps) {
  const [botRank, setBotRank] = useState<BotRank>('C');
  const [cardsPerSide, setCardsPerSide] = useState<number>(25);
  const [totalReadingCards, setTotalReadingCards] = useState<number>(poems.length);
  const [phase, setPhase] = useState<MatchPhase>('setup');

  // Fase de Draft (cartas esparcidas al azar)
  const [draftPool, setDraftPool] = useState<DraftCard[]>([]);
  const [pendingPlacementPoem, setPendingPlacementPoem] = useState<Poem | null>(null);
  const [isPlayerDraftTurn, setIsPlayerDraftTurn] = useState<boolean>(true);

  // Carta enviada por el rival esperando en el centro
  const [incomingBotPoem, setIncomingBotPoem] = useState<Poem | null>(null);

  // Campos de 3 filas x 16 columnas (48 huecos por bando)
  const [playerSlots, setPlayerSlots] = useState<(Poem | null)[]>(() =>
    Array(TOTAL_SLOTS).fill(null)
  );
  const [botSlots, setBotSlots] = useState<(Poem | null)[]>(() =>
    Array(TOTAL_SLOTS).fill(null)
  );

  // Mazo de lectura
  const [readingDeck, setReadingDeck] = useState<Poem[]>([]);
  const [readingIndex, setReadingIndex] = useState<number>(0);

  // Estado de ronda, parpadeo de 2s, giro del campo rival y vista previa (lupa sobre la carta)
  const [roundResolved, setRoundResolved] = useState<boolean>(false);
  const [isFlashing, setIsFlashing] = useState<boolean>(false);
  const [cardFlash, setCardFlash] = useState<CardFlashState | null>(null);
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);
  const [flipOpponentField, setFlipOpponentField] = useState<boolean>(false);
  const [hoveredPreview, setHoveredPreview] = useState<{
    poem: Poem;
    rect: DOMRect;
    owner: 'player' | 'bot';
    source: 'hover' | 'touch';
  } | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string>('');
  const [bannerTone, setBannerTone] = useState<'neutral' | 'good' | 'bad' | 'warn'>('neutral');
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  // Modal de carta ganada (estudio de autor, contexto y reverso)
  const [takenCardModal, setTakenCardModal] = useState<TakenCardModalState | null>(null);
  const [isModalFlipped, setIsModalFlipped] = useState<boolean>(false);

  // Cambios / Reorganizaciones (5 por jugador)
  const [rearrangesLeft, setRearrangesLeft] = useState<number>(MAX_REARRANGES);
  const [rearrangeRequested, setRearrangeRequested] = useState<boolean>(false);
  const [showRearrangeAlert, setShowRearrangeAlert] = useState<boolean>(false);

  // Stats
  const [playerOtetsuki, setPlayerOtetsuki] = useState<number>(0);
  const [botOtetsuki, setBotOtetsuki] = useState<number>(0);
  const [winner, setWinner] = useState<'player' | 'bot' | null>(null);

  // Arrastre universal: carta grande en el centro, compacta al arrastrar
  const [dragSource, setDragSource] = useState<
    | { type: 'pending'; poem: Poem }
    | { type: 'incoming'; poem: Poem }
    | { type: 'slot'; slotIndex: number; poem: Poem }
    | null
  >(null);
  const [pointerPos, setPointerPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [hoveredSlotIndex, setHoveredSlotIndex] = useState<number | null>(null);
  const [isOverDropZone, setIsOverDropZone] = useState<boolean>(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const botTimerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const rearrangeAlertTimerRef = useRef<number | null>(null);
  const playerBoardRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef<(HTMLDivElement | null)[]>([]);
  const dropZoneRef = useRef<HTMLDivElement | null>(null);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef<boolean>(false);

  const rearrangeRequestedRef = useRef<boolean>(false);
  const isPlayingAudioRef = useRef<boolean>(false);
  const roundResolvedRef = useRef<boolean>(false);
  const phaseRef = useRef<MatchPhase>('setup');

  const isJapanese = deck === 'jp';
  const isRef = deck === 'ref';

  const deckTheme = isJapanese
    ? {
        btn: 'bg-[#1b6b3a] hover:bg-[#14522c]',
        btnSolid: 'bg-[#1b6b3a]',
        rankSelected: 'border-[#1b6b3a] bg-[#1b6b3a] text-white shadow-md scale-[1.03]',
        kimarijiText: 'font-jp text-emerald-950',
        frame: 'karuta-frame-jp',
        divider: 'border-emerald-900/20',
      }
    : isRef
    ? {
        btn: 'bg-[#b5892e] hover:bg-[#967022]',
        btnSolid: 'bg-[#b5892e]',
        rankSelected: 'border-[#b5892e] bg-[#b5892e] text-white shadow-md scale-[1.03]',
        kimarijiText: 'font-es text-[#8a651a]',
        frame: 'karuta-frame-ref',
        divider: 'border-[#b5892e]/30',
      }
    : {
        btn: 'bg-[#8b1e24] hover:bg-[#6e161b]',
        btnSolid: 'bg-[#8b1e24]',
        rankSelected: 'border-[#8b1e24] bg-[#8b1e24] text-white shadow-md scale-[1.03]',
        kimarijiText: 'font-es text-red-950',
        frame: 'karuta-frame-es',
        divider: 'border-red-900/20',
      };

  const currentBotConfig = BOT_RANKS.find((b) => b.rank === botRank) ?? BOT_RANKS[2];

  const activePlayerCards = playerSlots.filter((c): c is Poem => c !== null);
  const activeBotCards = botSlots.filter((c): c is Poem => c !== null);

  useEffect(() => {
    rearrangeRequestedRef.current = rearrangeRequested;
  }, [rearrangeRequested]);

  useEffect(() => {
    isPlayingAudioRef.current = isPlayingAudio;
  }, [isPlayingAudio]);

  useEffect(() => {
    roundResolvedRef.current = roundResolved;
  }, [roundResolved]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (botTimerRef.current) {
      window.clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    if (flashTimerRef.current) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
    if (rearrangeAlertTimerRef.current) {
      window.clearTimeout(rearrangeAlertTimerRef.current);
      rearrangeAlertTimerRef.current = null;
    }
    cancelLongPress();
    setIsFlashing(false);
    setCardFlash(null);
  }, [cancelLongPress]);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setIsPlayingAudio(false);
    isPlayingAudioRef.current = false;
  }, []);

  const lowerAudioVolume = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.volume = 0.28;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
      stopAudio();
    };
  }, [clearTimers, stopAudio]);

  const showBanner = (
    text: string,
    tone: 'neutral' | 'good' | 'bad' | 'warn' = 'neutral'
  ) => {
    setBannerMessage(text);
    setBannerTone(tone);
  };

  const openTakenCardModal = (
    poem: Poem,
    taker: 'player' | 'bot',
    title: string,
    onContinue: () => void
  ) => {
    setHoveredPreview(null);
    setIsModalFlipped(false);
    setTakenCardModal({ poem, taker, title, onContinue });
  };

  const triggerCardFlash = (
    poemId: string,
    color: 'green' | 'red',
    onComplete: () => void
  ) => {
    if (flashTimerRef.current) {
      window.clearTimeout(flashTimerRef.current);
    }
    setIsFlashing(true);
    setCardFlash({ poemId, color });
    flashTimerRef.current = window.setTimeout(() => {
      flashTimerRef.current = null;
      setIsFlashing(false);
      setCardFlash(null);
      onComplete();
    }, FLASH_DURATION_MS);
  };

  const buildBalancedSlots = (cards: Poem[]): (Poem | null)[] => {
    const slots: (Poem | null)[] = Array(TOTAL_SLOTS).fill(null);
    const preferredOrder: number[] = [];

    for (let offset = 0; offset < COLS_PER_ROW / 2; offset++) {
      for (const row of [2, 1, 0]) {
        preferredOrder.push(row * COLS_PER_ROW + offset);
        preferredOrder.push(row * COLS_PER_ROW + (COLS_PER_ROW - 1 - offset));
      }
    }

    cards.slice(0, TOTAL_SLOTS).forEach((poem, idx) => {
      slots[preferredOrder[idx]] = poem;
    });
    return slots;
  };

  // 1. Iniciar Draft con cartas esparcidas y superpuestas al azar en el tatami
  const startDraftPhase = () => {
    clearTimers();
    stopAudio();
    setFlipOpponentField(false);
    setHoveredPreview(null);
    setTakenCardModal(null);
    setIsModalFlipped(false);

    const poolSize = cardsPerSide * 2;
    const selected = shufflePoems(poems).slice(0, poolSize);

    const cols = 10;
    const rows = Math.ceil(poolSize / cols);
    const initialDraft: DraftCard[] = selected.map((poem, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const baseLeft = 8 + (c / Math.max(1, cols - 1)) * 84;
      const baseTop = 16 + (r / Math.max(1, rows - 1)) * 64;
      const jitterX = (Math.random() - 0.5) * 7.5;
      const jitterY = (Math.random() - 0.5) * 14;

      return {
        poem,
        takenBy: null,
        leftPct: Math.max(4, Math.min(92, baseLeft + jitterX)),
        topPct: Math.max(10, Math.min(76, baseTop + jitterY)),
        tiltDeg: Math.round((Math.random() - 0.5) * 110),
        zIndex: Math.floor(Math.random() * 20) + 1,
      };
    });

    setDraftPool(initialDraft);
    setPlayerSlots(Array(TOTAL_SLOTS).fill(null));
    setBotSlots(Array(TOTAL_SLOTS).fill(null));
    setPendingPlacementPoem(null);
    setIncomingBotPoem(null);
    setIsPlayerDraftTurn(true);
    setPlayerOtetsuki(0);
    setBotOtetsuki(0);
    setRearrangesLeft(MAX_REARRANGES);
    setRearrangeRequested(false);
    rearrangeRequestedRef.current = false;
    setShowRearrangeAlert(false);
    setWinner(null);
    setPhase('draft');
    showBanner('Elige una carta boca abajo del montón del tatami', 'neutral');
  };

  const handleQuickDeal = () => {
    const remaining = shufflePoems(
      draftPool.filter((d) => d.takenBy === null).map((d) => d.poem)
    );
    const currentP = [...activePlayerCards];
    if (pendingPlacementPoem) {
      currentP.push(pendingPlacementPoem);
    }
    const currentB = [...activeBotCards];

    remaining.forEach((poem, idx) => {
      if (currentP.length < cardsPerSide && (idx % 2 === 0 || currentB.length >= cardsPerSide)) {
        currentP.push(poem);
      } else {
        currentB.push(poem);
      }
    });

    const pSlots = buildBalancedSlots(currentP);
    const bSlots = buildBalancedSlots(currentB);
    setPendingPlacementPoem(null);
    finishDraftAndEnterMemorize(pSlots, bSlots);
  };

  const handlePickDraftCard = (index: number) => {
    if (phase !== 'draft' || !isPlayerDraftTurn || pendingPlacementPoem !== null) return;
    const target = draftPool[index];
    if (!target || target.takenBy !== null) return;

    const updatedPool = draftPool.map((item, idx) =>
      idx === index ? { ...item, takenBy: 'player' as const } : item
    );
    setDraftPool(updatedPool);
    setPendingPlacementPoem(target.poem);
    showBanner(
      'Arrastra la carta a cualquier hueco (si hay otra carta, pasará al centro para recolocarla)',
      'warn'
    );
  };

  const placePendingCardAtSlot = (slotIdx: number) => {
    if (!pendingPlacementPoem) return;

    const existingCard = playerSlots[slotIdx];
    const nextPlayerSlots = [...playerSlots];
    nextPlayerSlots[slotIdx] = pendingPlacementPoem;
    setPlayerSlots(nextPlayerSlots);

    if (existingCard !== null) {
      setPendingPlacementPoem(existingCard);
      showBanner(
        'Carta sustituida: ahora coloca en otro hueco la carta que estaba en esa posición',
        'warn'
      );
      return;
    }

    setPendingPlacementPoem(null);
    setIsPlayerDraftTurn(false);
    showBanner('El rival está eligiendo su carta...', 'neutral');

    window.setTimeout(() => {
      const availableIndices = draftPool
        .map((item, idx) => (item.takenBy === null ? idx : -1))
        .filter((idx) => idx !== -1);

      if (availableIndices.length === 0) {
        finishDraftAndEnterMemorize(nextPlayerSlots, botSlots);
        return;
      }

      const botPickIdx =
        availableIndices[Math.floor(Math.random() * availableIndices.length)];
      const botPickedPoem = draftPool[botPickIdx].poem;

      const afterBotPool = draftPool.map((item, idx) =>
        idx === botPickIdx ? { ...item, takenBy: 'bot' as const } : item
      );
      setDraftPool(afterBotPool);

      const nextBotCards = [...activeBotCards, botPickedPoem];
      const nextBotSlots = buildBalancedSlots(nextBotCards);
      setBotSlots(nextBotSlots);

      const stillLeft = afterBotPool.some((item) => item.takenBy === null);
      if (!stillLeft) {
        finishDraftAndEnterMemorize(nextPlayerSlots, nextBotSlots);
      } else {
        const placedCount = nextPlayerSlots.filter(Boolean).length;
        setIsPlayerDraftTurn(true);
        showBanner(
          `Tu turno: elige otra carta (${placedCount}/${cardsPerSide} colocadas)`,
          'neutral'
        );
      }
    }, 240);
  };

  const finishDraftAndEnterMemorize = (
    finalPlayerSlots: (Poem | null)[],
    finalBotSlots: (Poem | null)[]
  ) => {
    const pCards = finalPlayerSlots.filter((c): c is Poem => c !== null);
    const bCards = finalBotSlots.filter((c): c is Poem => c !== null);

    const inPlayIds = new Set([...pCards, ...bCards].map((p) => p.id));
    const maxDeadCards = Math.max(0, totalReadingCards - (pCards.length + bCards.length));
    const deadCards = shufflePoems(poems.filter((p) => !inPlayIds.has(p.id))).slice(
      0,
      maxDeadCards
    );
    const fullReadingOrder = shufflePoems([...pCards, ...bCards, ...deadCards]);

    setPlayerSlots(finalPlayerSlots);
    setBotSlots(finalBotSlots);
    setReadingDeck(fullReadingOrder);
    setReadingIndex(0);
    setFlipOpponentField(false);
    setHoveredPreview(null);
    setTakenCardModal(null);
    setPhase('memorize');
    showBanner(
      'Tiempo de memorización (cartas bloqueadas). Pulsa "Listo para comenzar" cuando estés preparado.',
      'warn'
    );
  };

  const beginMatchPlay = () => {
    setFlipOpponentField(false);
    setHoveredPreview(null);
    setTakenCardModal(null);
    setPhase('playing');
    startReadingRound(0, playerSlots, botSlots, readingDeck);
  };

  const enterRearrangingPhase = useCallback(() => {
    clearTimers();
    stopAudio();
    setRearrangeRequested(false);
    rearrangeRequestedRef.current = false;
    setRearrangesLeft((r) => Math.max(0, r - 1));
    setPhase('rearranging');
    phaseRef.current = 'rearranging';
    setShowRearrangeAlert(true);
    showBanner(
      '¡Haz tus cambios ahora! Arrastra tus cartas para reorganizarlas.',
      'warn'
    );

    rearrangeAlertTimerRef.current = window.setTimeout(() => {
      setShowRearrangeAlert(false);
    }, 2800);
  }, [clearTimers, stopAudio]);

  const handleRequestRearrange = () => {
    if (rearrangesLeft <= 0 || rearrangeRequested) return;

    if (!isPlayingAudioRef.current) {
      enterRearrangingPhase();
      return;
    }

    setRearrangeRequested(true);
    rearrangeRequestedRef.current = true;
    showBanner(
      'Cambio pedido: espera a que termine la lectura actual para hacer tus cambios',
      'warn'
    );
  };

  const handleSkipAudio = () => {
    if (!isPlayingAudioRef.current || phaseRef.current !== 'playing') return;

    const activePoem = readingDeck[readingIndex];
    const isInPlay = activePoem
      ? activePlayerCards.some((c) => c.id === activePoem.id) ||
        activeBotCards.some((c) => c.id === activePoem.id)
      : false;

    stopAudio();

    if (isInPlay) {
      // No cancelamos el temporizador del bot ni resolvemos la ronda:
      // solo cortamos el audio y seguimos esperando a que alguien coja la carta.
      showBanner('¡La carta está en el tablero! Cógela antes de que se la lleve el rival', 'warn');
      return;
    }

    clearTimers();

    if (rearrangeRequestedRef.current) {
      setRoundResolved(true);
      roundResolvedRef.current = true;
      enterRearrangingPhase();
      return;
    }

    setRoundResolved(true);
    roundResolvedRef.current = true;
    showBanner('Recitado saltado (Carta muerta) • Pulsa "Listo, siguiente lectura"', 'neutral');
  };

  const checkVictory = (
    pSlots: (Poem | null)[],
    bSlots: (Poem | null)[]
  ): boolean => {
    const pCount = pSlots.filter(Boolean).length;
    const bCount = bSlots.filter(Boolean).length;

    if (pCount === 0) {
      clearTimers();
      stopAudio();
      setWinner('player');
      setPhase('finished');
      showBanner('¡Victoria! Has vaciado tu campo por completo', 'good');
      return true;
    }
    if (bCount === 0) {
      clearTimers();
      stopAudio();
      setWinner('bot');
      setPhase('finished');
      showBanner('El rival ha vaciado su campo primero', 'bad');
      return true;
    }
    return false;
  };

  const pickRandomBotCardToSend = (
    slots: (Poem | null)[]
  ): { sentCard: Poem | null; nextBotSlots: (Poem | null)[] } => {
    const filledIndices = slots
      .map((c, i) => (c !== null ? i : -1))
      .filter((i) => i !== -1);

    if (filledIndices.length === 0) {
      return { sentCard: null, nextBotSlots: [...slots] };
    }

    const chosenIdx =
      filledIndices[Math.floor(getRandom() * filledIndices.length)];
    const sentCard = slots[chosenIdx];
    const nextBotSlots = [...slots];
    nextBotSlots[chosenIdx] = null;

    return { sentCard, nextBotSlots };
  };

  const startReadingRound = (
    idx: number,
    currentPSlots: (Poem | null)[],
    currentBSlots: (Poem | null)[],
    deckOrder: Poem[]
  ) => {
    clearTimers();
    stopAudio();
    setShowRearrangeAlert(false);
    setFlipOpponentField(false);
    setHoveredPreview(null);
    setTakenCardModal(null);

    if (checkVictory(currentPSlots, currentBSlots)) return;

    const pCards = currentPSlots.filter((c): c is Poem => c !== null);
    const bCards = currentBSlots.filter((c): c is Poem => c !== null);

    if (idx >= deckOrder.length) {
      const remainingInPlay = shufflePoems([...pCards, ...bCards]);
      setReadingDeck(remainingInPlay);
      setReadingIndex(0);
      startReadingRound(0, currentPSlots, currentBSlots, remainingInPlay);
      return;
    }

    const activePoem = deckOrder[idx];
    setReadingIndex(idx);
    setRoundResolved(false);
    roundResolvedRef.current = false;
    setHighlightedId(null);
    setPhase('playing');
    phaseRef.current = 'playing';
    showBanner(`Lectura ${idx + 1} • ¡Escucha con atención!`, 'neutral');

    const audio = new Audio(activePoem.audio.src);
    audio.volume = 1;
    audioRef.current = audio;
    setIsPlayingAudio(true);
    isPlayingAudioRef.current = true;

    audio.onended = () => {
      setIsPlayingAudio(false);
      isPlayingAudioRef.current = false;

      const isInPlay =
        pCards.some((c) => c.id === activePoem.id) ||
        bCards.some((c) => c.id === activePoem.id);

      setRoundResolved((alreadyResolved) => {
        if (alreadyResolved) return true;

        if (!isInPlay) {
          if (rearrangeRequestedRef.current && phaseRef.current === 'playing') {
            roundResolvedRef.current = true;
            enterRearrangingPhase();
            return true;
          }
          showBanner('Carta muerta (Karafuda) — Pulsa "Listo, siguiente lectura"', 'neutral');
          roundResolvedRef.current = true;
          return true;
        }

        // Si la carta SÍ está en el tablero, no entramos al cambio todavía:
        // seguimos esperando a que la cojas tú o el rival.
        showBanner(
          rearrangeRequestedRef.current
            ? '¡La carta está en el tablero! Cógela antes de hacer tu cambio'
            : '¡La carta está en el tablero! Cógela antes de que se la lleve el rival',
          'warn'
        );
        roundResolvedRef.current = false;
        return false;
      });
    };

    audio.onerror = () => {
      setIsPlayingAudio(false);
      isPlayingAudioRef.current = false;
    };
    audio.play().catch(() => {
      setIsPlayingAudio(false);
      isPlayingAudioRef.current = false;
    });

    const inBotField = bCards.some((c) => c.id === activePoem.id);
    const inPlayerField = pCards.some((c) => c.id === activePoem.id);

    if (inBotField || inPlayerField) {
      const kLen = Math.max(1, activePoem.kimariji.length || 2);
      const jitter = 0.88 + getRandom() * 0.24;
      let reactionMs =
        (currentBotConfig.baseReactionMs + kLen * currentBotConfig.perKimarijiUnitMs) *
        jitter;

      if (inBotField) {
        reactionMs *= currentBotConfig.defenseBonus;
      }

      botTimerRef.current = window.setTimeout(() => {
        handleBotTakesCard(activePoem, currentPSlots, currentBSlots);
      }, Math.round(reactionMs));
    } else if (getRandom() < currentBotConfig.deadCardErrorRate) {
      const fakeTime = currentBotConfig.baseReactionMs + 900;
      botTimerRef.current = window.setTimeout(() => {
        if (roundResolvedRef.current) return;
        roundResolvedRef.current = true;
        setRoundResolved(true);
        lowerAudioVolume();

        const allInPlay = [...pCards, ...bCards];
        const randomMistakenCard =
          allInPlay[Math.floor(Math.random() * allInPlay.length)];

        if (randomMistakenCard) {
          showBanner('El rival ha tocado una carta...', 'warn');
          triggerCardFlash(randomMistakenCard.id, 'red', () => {
            openTakenCardModal(
              randomMistakenCard,
              'bot',
              '¡Otetsuki del rival en carta muerta!',
              () => {
                setBotOtetsuki((o) => o + 1);
                setPhase('sending');
                phaseRef.current = 'sending';
                showBanner(
                  '¡Otetsuki del rival! Arrastra una carta tuya al centro para enviársela',
                  'good'
                );
              }
            );
          });
        } else {
          setBotOtetsuki((o) => o + 1);
          setPhase('sending');
          phaseRef.current = 'sending';
          showBanner(
            '¡Otetsuki del rival en carta muerta! Arrastra una carta tuya al centro para enviársela',
            'good'
          );
        }
      }, fakeTime);
    }
  };

  const handleBotTakesCard = (
    targetPoem: Poem,
    currentPSlots: (Poem | null)[],
    currentBSlots: (Poem | null)[]
  ) => {
    if (roundResolvedRef.current) return;
    roundResolvedRef.current = true;
    setRoundResolved(true);
    lowerAudioVolume();
    showBanner('El rival ha pulsado una carta...', 'warn');

    triggerCardFlash(targetPoem.id, 'red', () => {
      setHighlightedId(targetPoem.id);

      const botSlotIdx = currentBSlots.findIndex((c) => c?.id === targetPoem.id);
      if (botSlotIdx !== -1) {
        const nextBSlots = [...currentBSlots];
        nextBSlots[botSlotIdx] = null;

        openTakenCardModal(
          targetPoem,
          'bot',
          'El rival defendió su carta',
          () => {
            setBotSlots(nextBSlots);
            if (!checkVictory(currentPSlots, nextBSlots)) {
              if (rearrangeRequestedRef.current && !isPlayingAudioRef.current) {
                enterRearrangingPhase();
              } else if (rearrangeRequestedRef.current) {
                showBanner(
                  'El rival defendió su carta • Esperando fin de lectura para tus cambios...',
                  'warn'
                );
              } else {
                showBanner('El rival defendió su carta • Pulsa "Listo, siguiente lectura"', 'bad');
              }
            }
          }
        );
      } else {
        const playerSlotIdx = currentPSlots.findIndex((c) => c?.id === targetPoem.id);
        if (playerSlotIdx !== -1) {
          const nextPSlots = [...currentPSlots];
          nextPSlots[playerSlotIdx] = null;
          const { sentCard, nextBotSlots } = pickRandomBotCardToSend(currentBSlots);

          openTakenCardModal(
            targetPoem,
            'bot',
            '¡El rival robó tu carta!',
            () => {
              setBotSlots(nextBotSlots);
              setPlayerSlots(nextPSlots);

              if (!checkVictory(nextPSlots, nextBotSlots) && sentCard) {
                setIncomingBotPoem(sentCard);
                setPhase('receiving');
                phaseRef.current = 'receiving';
                showBanner(
                  '¡El rival robó tu carta y te envió esta! Arrástrala a un hueco de tu tablero',
                  'bad'
                );
              }
            }
          );
        }
      }
    });
  };

  const placeIncomingBotCardAtSlot = (slotIdx: number) => {
    if (!incomingBotPoem || playerSlots[slotIdx] !== null) return;

    const nextPSlots = [...playerSlots];
    nextPSlots[slotIdx] = incomingBotPoem;
    setPlayerSlots(nextPSlots);
    setIncomingBotPoem(null);

    if (rearrangeRequestedRef.current) {
      enterRearrangingPhase();
    } else {
      setPhase('playing');
      phaseRef.current = 'playing';
      showBanner('Carta colocada • Pulsa el botón rojo "Listo, siguiente lectura"', 'neutral');
    }
  };

  const handleCardTap = (tappedPoem: Poem, owner: 'player' | 'bot') => {
    if (phase !== 'playing' || roundResolved || isFlashing || takenCardModal) return;

    const activePoem = readingDeck[readingIndex];
    if (!activePoem) return;

    clearTimers();
    lowerAudioVolume();
    setRoundResolved(true);
    roundResolvedRef.current = true;
    showBanner('Comprobando carta pulsada...', 'neutral');

    triggerCardFlash(tappedPoem.id, 'green', () => {
      // 1. ACIERTO
      if (tappedPoem.id === activePoem.id) {
        setHighlightedId(tappedPoem.id);

        if (owner === 'player') {
          const nextPSlots = playerSlots.map((c) =>
            c?.id === tappedPoem.id ? null : c
          );

          openTakenCardModal(
            tappedPoem,
            'player',
            '¡Carta defendida! (-1 en tu campo)',
            () => {
              setPlayerSlots(nextPSlots);
              if (!checkVictory(nextPSlots, botSlots)) {
                if (rearrangeRequestedRef.current && !isPlayingAudioRef.current) {
                  enterRearrangingPhase();
                } else if (rearrangeRequestedRef.current) {
                  showBanner(
                    '¡Carta defendida! Esperando fin de lectura para tus cambios...',
                    'warn'
                  );
                } else {
                  showBanner('¡Carta defendida! Pulsa "Listo, siguiente lectura"', 'good');
                }
              }
            }
          );
        } else {
          const nextBSlots = botSlots.map((c) =>
            c?.id === tappedPoem.id ? null : c
          );

          openTakenCardModal(
            tappedPoem,
            'player',
            '¡Carta robada al rival!',
            () => {
              setBotSlots(nextBSlots);
              if (!checkVictory(playerSlots, nextBSlots)) {
                setPhase('sending');
                phaseRef.current = 'sending';
                showBanner(
                  '¡Carta robada! Arrastra una de tus cartas al centro para enviársela',
                  'good'
                );
              }
            }
          );
        }
        return;
      }

      // 2. OTETSUKI
      setPlayerOtetsuki((o) => o + 1);
      setHighlightedId(activePoem.id);

      const playerHasActive = playerSlots.some((c) => c?.id === activePoem.id);
      const botHasActive = botSlots.some((c) => c?.id === activePoem.id);
      const isCardInPlay = playerHasActive || botHasActive;

      if (!isCardInPlay) {
        const { sentCard, nextBotSlots } = pickRandomBotCardToSend(botSlots);

        openTakenCardModal(
          activePoem,
          'bot',
          '¡Otetsuki! La lectura era carta muerta (Karafuda)',
          () => {
            setBotSlots(nextBotSlots);
            if (!checkVictory(playerSlots, nextBotSlots) && sentCard) {
              setIncomingBotPoem(sentCard);
              setPhase('receiving');
              phaseRef.current = 'receiving';
              showBanner(
                '¡Otetsuki en carta muerta! El rival te envía una carta: colócala en tu tablero',
                'bad'
              );
            }
          }
        );
        return;
      }

      let nextPSlots = [...playerSlots];
      let tempBSlots = [...botSlots];

      if (playerHasActive) {
        nextPSlots = nextPSlots.map((c) => (c?.id === activePoem.id ? null : c));
      } else if (botHasActive) {
        tempBSlots = tempBSlots.map((c) => (c?.id === activePoem.id ? null : c));
      }

      openTakenCardModal(
        activePoem,
        'bot',
        '¡Otetsuki! Esta era la carta correcta',
        () => {
          setPlayerSlots(nextPSlots);
          if (checkVictory(nextPSlots, tempBSlots)) {
            setBotSlots(tempBSlots);
            return;
          }
          const { sentCard, nextBotSlots } = pickRandomBotCardToSend(tempBSlots);
          setBotSlots(nextBotSlots);
          if (!checkVictory(nextPSlots, nextBotSlots) && sentCard) {
            setIncomingBotPoem(sentCard);
            setPhase('receiving');
            phaseRef.current = 'receiving';
            showBanner(
              '¡Otetsuki! El rival gana la carta en juego y además te envía esta',
              'bad'
            );
          }
        }
      );
    });
  };

  const handleReadyNextReading = () => {
    clearTimers();
    stopAudio();
    setShowRearrangeAlert(false);

    if (rearrangeRequestedRef.current) {
      enterRearrangingPhase();
      return;
    }

    startReadingRound(readingIndex + 1, playerSlots, botSlots, readingDeck);
  };

  // --- DETECCIÓN EXACTA DE LOS 48 HUECOS DEL TABLERO PROPIO ---
  const detectHoveredSlot = (clientX: number, clientY: number): number | null => {
    const boardEl = playerBoardRef.current;
    if (!boardEl) return null;

    const boardRect = boardEl.getBoundingClientRect();
    if (
      clientX < boardRect.left - 24 ||
      clientX > boardRect.right + 24 ||
      clientY < boardRect.top - 24 ||
      clientY > boardRect.bottom + 24
    ) {
      return null;
    }

    let bestIdx: number | null = null;
    let bestDist = Infinity;

    for (let i = 0; i < TOTAL_SLOTS; i++) {
      const el = slotRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();

      if (
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      ) {
        return i;
      }

      const cx = (rect.left + rect.right) / 2;
      const cy = (rect.top + rect.bottom) / 2;
      const dist = Math.hypot(clientX - cx, clientY - cy);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }

    return bestIdx;
  };

  const checkDropZoneCollision = (clientX: number, clientY: number): boolean => {
    const el = dropZoneRef.current;
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return (
      clientX >= rect.left - 32 &&
      clientX <= rect.right + 32 &&
      clientY >= rect.top - 32 &&
      clientY <= rect.bottom + 32
    );
  };

  const handleStartDragFloatingCard = (
    e: React.PointerEvent<HTMLDivElement>,
    type: 'pending' | 'incoming',
    poem: Poem
  ) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setPointerPos({ x: e.clientX, y: e.clientY });
    setDragSource({ type, poem });
    setHoveredPreview(null);
    setHoveredSlotIndex(null);
  };

  const handleStartDragSlot = (
    e: React.PointerEvent<HTMLDivElement>,
    slotIndex: number,
    poem: Poem
  ) => {
    if (
      phase !== 'rearranging' &&
      phase !== 'sending' &&
      phase !== 'draft'
    ) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setPointerPos({ x: e.clientX, y: e.clientY });
    setDragSource({ type: 'slot', slotIndex, poem });
    setHoveredPreview(null);
    setHoveredSlotIndex(null);
    setIsOverDropZone(false);
  };

  const handleBoardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragSource) return;
    setPointerPos({ x: e.clientX, y: e.clientY });

    if (phase === 'sending') {
      setIsOverDropZone(checkDropZoneCollision(e.clientX, e.clientY));
    } else {
      setHoveredSlotIndex(detectHoveredSlot(e.clientX, e.clientY));
    }
  };

  const handleBoardPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragSource) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignorar si ya fue liberado
    }

    if (phase === 'sending' && dragSource.type === 'slot') {
      const droppedCenter = checkDropZoneCollision(e.clientX, e.clientY);
      if (droppedCenter) {
        completeSendCard(dragSource.slotIndex, dragSource.poem);
      }
    } else {
      const targetSlot = detectHoveredSlot(e.clientX, e.clientY);
      if (targetSlot !== null) {
        if (dragSource.type === 'pending') {
          placePendingCardAtSlot(targetSlot);
        } else if (dragSource.type === 'incoming') {
          if (playerSlots[targetSlot] === null) {
            placeIncomingBotCardAtSlot(targetSlot);
          }
        } else if (dragSource.type === 'slot' && dragSource.slotIndex !== targetSlot) {
          const nextSlots = [...playerSlots];
          const temp = nextSlots[targetSlot];
          nextSlots[targetSlot] = dragSource.poem;
          nextSlots[dragSource.slotIndex] = temp;
          setPlayerSlots(nextSlots);
        }
      }
    }

    setDragSource(null);
    setHoveredSlotIndex(null);
    setIsOverDropZone(false);
  };

  const pickSideWeightedBotEmptySlot = (slots: (Poem | null)[]): number => {
    const emptyIndices = slots
      .map((c, i) => (c === null ? i : -1))
      .filter((i) => i !== -1);

    if (emptyIndices.length === 0) return -1;

    const weighted = emptyIndices.map((idx) => {
      const row = Math.floor(idx / COLS_PER_ROW);
      const col = idx % COLS_PER_ROW;

      // Distancia al lateral más cercano: 0 en los extremos (col 0 o 15), 7 en el centro
      const distFromEdge = Math.min(col, COLS_PER_ROW - 1 - col);

      // Peso alto en los bordes (ej. 8^2 = 64 en col 0/15 frente a 1^2 = 1 en col 7/8)
      const edgeScore = Math.pow(COLS_PER_ROW / 2 - distFromEdge, 2);

      // Ligera preferencia por sus filas delanteras/laterales (en el bot son 0 y 1)
      const rowBonus = row === 0 ? 1.25 : row === 1 ? 1.05 : 0.85;

      return { idx, weight: edgeScore * rowBonus };
    });

    const totalWeight = weighted.reduce((acc, item) => acc + item.weight, 0);
    let r = getRandom() * totalWeight;

    for (const item of weighted) {
      r -= item.weight;
      if (r <= 0) return item.idx;
    }

    return weighted[weighted.length - 1].idx;
  };

  const completeSendCard = (fromSlotIdx: number, sentPoem: Poem) => {
    const nextPSlots = [...playerSlots];
    nextPSlots[fromSlotIdx] = null;

    const emptyBotIdx = pickSideWeightedBotEmptySlot(botSlots);
    const nextBSlots = [...botSlots];
    if (emptyBotIdx !== -1) {
      nextBSlots[emptyBotIdx] = sentPoem;
    }

    setPlayerSlots(nextPSlots);
    setBotSlots(nextBSlots);

    if (checkVictory(nextPSlots, nextBSlots)) return;

    if (rearrangeRequestedRef.current) {
      enterRearrangingPhase();
    } else {
      setPhase('playing');
      phaseRef.current = 'playing';
      showBanner('Carta enviada (Okurifuda) • Pulsa "Listo, siguiente lectura"', 'good');
    }
  };

  // Carta en miniatura escalada SOLO durante el arrastre para colocarla con precisión sin recortes
  const renderScaledDraggedMiniCard = (poem: Poem) => (
    <div className="relative w-12 h-[4.25rem] sm:w-[3.4rem] sm:h-[4.8rem] flex items-center justify-center overflow-visible">
      <div
        style={{ transform: 'scale(0.56)', transformOrigin: 'center center' }}
        className="w-[5.2rem] h-[7.4rem] sm:w-[5.8rem] sm:h-[8.3rem] shrink-0"
      >
        <TorifudaCard poem={poem} size="board" isHighlighted={true} />
      </div>
    </div>
  );

  // Renderiza la cuadrícula oficial de 3 filas x 16 columnas (48 huecos)
  const renderFieldGrid = (
    slots: (Poem | null)[],
    owner: 'player' | 'bot'
  ) => {
    const canRearrangePlayer =
      owner === 'player' &&
      (phase === 'draft' || phase === 'rearranging');
    const isPlacingSingleCard =
      owner === 'player' &&
      ((phase === 'draft' && pendingPlacementPoem !== null) ||
        (phase === 'receiving' && incomingBotPoem !== null));

    return (
      <div
        ref={owner === 'player' ? playerBoardRef : undefined}
        className="grid grid-cols-16 grid-rows-3 gap-0.5 sm:gap-1 w-full h-full"
      >
        {slots.map((poem, idx) => {
          const isSlotHovered =
            owner === 'player' && dragSource !== null && hoveredSlotIndex === idx;
          const isBeingDragged =
            owner === 'player' &&
            dragSource?.type === 'slot' &&
            dragSource.slotIndex === idx;
          const activeFlash =
            poem && cardFlash?.poemId === poem.id ? cardFlash.color : null;

          if (!poem) {
            return (
              <div
                key={`empty-${owner}-${idx}`}
                ref={
                  owner === 'player'
                    ? (el) => {
                        slotRefs.current[idx] = el;
                      }
                    : undefined
                }
                onClick={() => {
                  if (owner !== 'player') return;
                  if (phase === 'draft' && pendingPlacementPoem) {
                    placePendingCardAtSlot(idx);
                  } else if (phase === 'receiving' && incomingBotPoem) {
                    placeIncomingBotCardAtSlot(idx);
                  }
                }}
                className={`w-full h-full rounded-[3px] border transition-colors ${
                  owner === 'player' && (isPlacingSingleCard || canRearrangePlayer)
                    ? isSlotHovered
                      ? 'border-2 border-amber-500 bg-amber-400/55 shadow-inner'
                      : 'border-dashed border-stone-700/35 bg-stone-900/5 hover:bg-amber-300/25 cursor-pointer'
                    : 'border-transparent'
                }`}
              />
            );
          }

          return (
            <div
              key={poem.id}
              ref={
                owner === 'player'
                  ? (el) => {
                      slotRefs.current[idx] = el;
                    }
                  : undefined
              }
              onMouseEnter={(e) => {
                if (!dragSource && !takenCardModal && !longPressTriggeredRef.current) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setHoveredPreview((prev) => {
                    // Si ya está abierta en modo táctil (lupa en el lado opuesto), no la movemos
                    if (prev?.source === 'touch') return prev;
                    return {
                      poem,
                      rect,
                      owner,
                      source: 'hover',
                    };
                  });
                }
              }}
              onMouseLeave={() => {
                // En táctil, el cierre lo controla onPointerUp / onPointerCancel
                if (longPressTriggeredRef.current) return;
                cancelLongPress();
                setHoveredPreview(null);
              }}
              onClick={() => {
                if (longPressTriggeredRef.current) {
                  longPressTriggeredRef.current = false;
                  return;
                }
                if (owner === 'player' && phase === 'draft' && pendingPlacementPoem) {
                  placePendingCardAtSlot(idx);
                }
              }}
              onPointerDown={(e) => {
                // Solo activamos pulsación larga en pantallas táctiles o lápiz (en ratón ya va con hover)
                if (e.pointerType !== 'mouse' && !dragSource && !takenCardModal) {
                  longPressTriggeredRef.current = false;
                  const rect = e.currentTarget.getBoundingClientRect();
                  cancelLongPress();
                  longPressTimerRef.current = window.setTimeout(() => {
                    longPressTriggeredRef.current = true;
                    setHoveredPreview({
                      poem,
                      rect,
                      owner,
                      source: 'touch',
                    });
                  }, 350);
                }

                if (owner === 'player' && (canRearrangePlayer || phase === 'sending')) {
                  handleStartDragSlot(e, idx, poem);
                }
              }}
              onPointerMove={(e) => {
                if (dragSource) {
                  cancelLongPress();
                }
                if (owner === 'player') {
                  handleBoardPointerMove(e);
                }
              }}
              onPointerUp={(e) => {
                cancelLongPress();
                if (longPressTriggeredRef.current) {
                  setHoveredPreview(null);
                }
                if (owner === 'player') {
                  handleBoardPointerUp(e);
                }
              }}
              onPointerCancel={() => {
                cancelLongPress();
                setHoveredPreview(null);
                longPressTriggeredRef.current = false;
              }}
              style={{
                touchAction:
                  owner === 'player' && (canRearrangePlayer || phase === 'sending')
                    ? 'none'
                    : 'manipulation',
              }}
              className={`w-full h-full relative transition-opacity duration-150 ${
                isBeingDragged ? 'opacity-25' : 'opacity-100'
              } ${
                activeFlash === 'green'
                  ? 'z-30 ring-4 ring-emerald-400 bg-emerald-400/50 rounded-[3px] animate-pulse scale-105 shadow-xl'
                  : activeFlash === 'red'
                  ? 'z-30 ring-4 ring-rose-500 bg-rose-500/50 rounded-[3px] animate-pulse scale-105 shadow-xl'
                  : ''
              } ${
                isSlotHovered
                  ? 'ring-3 ring-amber-400 bg-amber-300/30 rounded-[3px]'
                  : ''
              } ${
                owner === 'player' && (canRearrangePlayer || phase === 'sending')
                  ? 'cursor-grab active:cursor-grabbing'
                  : ''
              } ${
                owner === 'player' && phase === 'sending'
                  ? 'ring-2 ring-amber-500 rounded-[3px]'
                  : ''
              }`}
            >
              <TorifudaCard
                poem={poem}
                size="board"
                isOpponent={owner === 'bot' && !flipOpponentField}
                isHighlighted={highlightedId === poem.id || activeFlash !== null}
                onClick={
                  phase === 'playing' && !roundResolved && !isFlashing && !takenCardModal
                    ? (p) => {
                        if (longPressTriggeredRef.current) {
                          longPressTriggeredRef.current = false;
                          return;
                        }
                        handleCardTap(p, owner);
                      }
                    : undefined
                }
              />

              {activeFlash === 'green' && (
                <div className="absolute inset-0 bg-emerald-400/35 border-2 border-emerald-300 rounded-[3px] pointer-events-none animate-ping" />
              )}
              {activeFlash === 'red' && (
                <div className="absolute inset-0 bg-rose-500/35 border-2 border-rose-300 rounded-[3px] pointer-events-none animate-ping" />
              )}
            </div>
          );
        })}
      </div>
    );
  };

  // Al arrastrar se vuelve pequeña para colocarla con precisión en cualquier celda
  const renderFloatingDraggedCard = () => {
    if (!dragSource) return null;
    return (
      <div
        style={{
          left: `${pointerPos.x}px`,
          top: `${pointerPos.y}px`,
          transform: 'translate(-50%, -50%) scale(1.06)',
        }}
        className="fixed z-50 pointer-events-none drop-shadow-2xl"
      >
        {renderScaledDraggedMiniCard(dragSource.poem)}
      </div>
    );
  };

  // Vista previa grande (lupa):
  // - En ordenador (hover): centrada sobre la carta real.
  // - En tablet/móvil (touch): centrada horizontalmente y en el lado opuesto al que se pulsa.
  const renderHoveredPreviewCard = () => {
    if (!hoveredPreview || dragSource || takenCardModal) return null;

    const cardW = 192; // equivale a w-48 (size="normal")
    const cardH = 256; // equivale a h-64 (size="normal")
    const margin = 12;

    let left: number;
    let top: number;

    if (hoveredPreview.source === 'touch') {
      left = (window.innerWidth - cardW) / 2;
      // Si pulsas tu carta (abajo), se muestra en el lado del rival (arriba) y viceversa
      const targetCenterY =
        hoveredPreview.owner === 'player'
          ? window.innerHeight * 0.28
          : window.innerHeight * 0.72;
      top = Math.max(
        margin,
        Math.min(window.innerHeight - cardH - margin, targetCenterY - cardH / 2)
      );
    } else {
      const centerX = hoveredPreview.rect.left + hoveredPreview.rect.width / 2;
      const centerY = hoveredPreview.rect.top + hoveredPreview.rect.height / 2;

      left = Math.max(
        margin,
        Math.min(window.innerWidth - cardW - margin, centerX - cardW / 2)
      );
      top = Math.max(
        margin,
        Math.min(window.innerHeight - cardH - margin, centerY - cardH / 2)
      );
    }

    return (
      <div
        style={{ left: `${left}px`, top: `${top}px` }}
        className="fixed z-50 pointer-events-none drop-shadow-2xl transition-opacity duration-100"
      >
        <TorifudaCard
          poem={hoveredPreview.poem}
          size="normal"
          isOpponent={false}
        />
      </div>
    );
  };

  // Modal de estudio cuando un jugador se lleva una carta (fondo negro semitransparente)
  const renderTakenCardModal = () => {
    if (!takenCardModal) return null;
    const { poem, taker, title, onContinue } = takenCardModal;
    const isJP = poem.deck === 'jp';
    const isRefPoem = poem.deck === 'ref';

    return (
      <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4">
        <div className="w-full max-w-3xl bg-[#fcf8ee] rounded-2xl border-2 border-stone-500/50 shadow-2xl p-5 sm:p-7 flex flex-col gap-5 max-h-[92vh] overflow-y-auto">
          {/* Cabecera del resultado */}
          <div className="flex items-center justify-between gap-3 border-b border-stone-300 pb-3">
            <div>
              <span
                className={`inline-block text-xs font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-md mb-1 ${
                  taker === 'player'
                    ? 'bg-emerald-800 text-white'
                    : 'bg-rose-800 text-white'
                }`}
              >
                {taker === 'player' ? 'Punto para ti' : 'Punto del rival'}
              </span>
              <h3 className="font-es text-lg sm:text-2xl font-bold text-stone-900">
                {title}
              </h3>
            </div>
            <span className="text-xs font-bold text-stone-500 shrink-0">
              #{String(poem.number).padStart(3, '0')}
            </span>
          </div>

          {/* Carta girable + Autor y contexto */}
          <div className="flex flex-col sm:flex-row items-center gap-6">
            {/* Carta interactiva (clic para girar) */}
            <div className="flex flex-col items-center gap-2 shrink-0">
              <div
                onClick={() => setIsModalFlipped((prev) => !prev)}
                className="cursor-pointer transition-transform hover:scale-[1.02]"
                title="Pulsa para girar la carta y ver el otro verso"
              >
                {!isModalFlipped ? (
                  <TorifudaCard
                    poem={poem}
                    size="study"
                    showKimariji={true}
                    showRomaji={isJP}
                  />
                ) : (
                  <div
                    className={`w-72 h-[23.5rem] sm:w-80 sm:h-[26rem] rounded-[3px] bg-washi text-stone-900 p-4 flex flex-col justify-between shadow-md ${deckTheme.frame}`}
                  >
                    <div
                      className={`text-center border-b pb-1.5 ${deckTheme.divider}`}
                    >
                      <span className="text-[11px] font-bold uppercase tracking-wider text-stone-600">
                        {isRefPoem ? 'Primera mitad' : 'Verso superior (Kami-no-ku)'}
                      </span>
                    </div>

                    <div className="my-auto flex flex-col items-center justify-center text-center gap-2 px-2">
                      {poem.kamiNoKu.lines.map((line, i) => (
                        <p
                          key={i}
                          className={
                            isJP
                              ? 'font-jp text-2xl sm:text-[26px] font-bold text-stone-900 leading-relaxed'
                              : 'font-es text-xl sm:text-2xl font-semibold text-stone-900 leading-snug'
                          }
                        >
                          {line}
                        </p>
                      ))}
                      {isJP && poem.kamiNoKu.romaji && (
                        <p className="text-xs text-emerald-950/80 mt-2">
                          {poem.kamiNoKu.romaji}
                        </p>
                      )}
                    </div>

                    <div
                      className={`text-center border-t pt-1.5 text-[11px] italic text-stone-600 ${deckTheme.divider}`}
                    >
                      {isRefPoem
                        ? 'Pulsa la carta para volver a la segunda mitad'
                        : 'Pulsa la carta para volver al verso inferior'}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsModalFlipped((prev) => !prev)}
                className="px-3.5 py-1.5 rounded-lg bg-stone-200 hover:bg-stone-300 text-stone-800 text-xs font-bold cursor-pointer transition"
              >
                {isModalFlipped
                  ? isRefPoem
                    ? '↺ Ver segunda mitad'
                    : '↺ Ver verso inferior (Shimo-no-ku)'
                  : isRefPoem
                  ? '↻ Girar y ver primera mitad'
                  : '↻ Girar y ver verso superior (Kami-no-ku)'}
              </button>
            </div>

            {/* Autor, obra, kimariji y contexto */}
            <div className="flex-1 flex flex-col gap-3 w-full">
              <div className="bg-stone-200/60 rounded-xl p-3.5 border border-stone-300/70">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-stone-500">
                  {isRefPoem ? 'Origen' : 'Autor y obra'}
                </span>
                <p className="font-es text-lg font-bold text-stone-900 mt-0.5">
                  {poem.author.name}
                  {poem.author.nativeName ? ` (${poem.author.nativeName})` : ''}
                </p>
                {!isRefPoem && poem.author.work && (
                  <p className="text-sm italic text-stone-700 mt-0.5">
                    «{poem.author.work}»
                  </p>
                )}
              </div>

              <div className="bg-stone-200/60 rounded-xl p-3.5 border border-stone-300/70">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-stone-500">
                  Kimariji (sílaba / comienzo clave)
                </span>
                <p className={`text-base font-bold mt-0.5 ${deckTheme.kimarijiText}`}>
                  {isJP ? poem.kimariji.text : poem.kimariji.display}
                </p>
              </div>

              {poem.notes && (
                <div className="bg-amber-50/90 rounded-xl p-3.5 border border-amber-200/90">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-amber-900">
                    {isRefPoem ? 'Significado' : 'Contexto'}
                  </span>
                  <p className="text-sm text-stone-800 leading-relaxed mt-1">
                    {poem.notes}
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setTakenCardModal(null);
                  setIsModalFlipped(false);
                  onContinue();
                }}
                className={`mt-auto w-full py-3 rounded-xl text-white font-bold text-base shadow-lg cursor-pointer transition active:scale-95 ${deckTheme.btn}`}
              >
                Continuar →
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // --- PANTALLA 1: CONFIGURACIÓN DE PARTIDA ---
  if (phase === 'setup') {
    return (
      <section className="flex-1 flex items-center justify-center px-4 overflow-hidden">
        <div className="w-full max-w-xl bg-[#fcf8ee]/95 backdrop-blur-sm rounded-2xl border-2 border-stone-400/40 shadow-xl p-5 sm:p-7 flex flex-col gap-4">
          <div className="text-center">
            <h2 className="font-es text-2xl sm:text-3xl font-bold text-stone-900">
              Partida de Kyōgi Karuta
            </h2>
            <p className="text-xs sm:text-sm text-stone-600 mt-1">
              Tablero oficial de 3×16 posiciones. Elige rango del rival y cartas por bando.
            </p>
          </div>

          <div>
            <span className="block text-xs font-bold uppercase tracking-wider text-stone-600 mb-2">
              Nivel del Rival (Clases Oficiales E → A)
            </span>
            <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
              {BOT_RANKS.map((cfg) => {
                const selected = botRank === cfg.rank;
                return (
                  <button
                    key={cfg.rank}
                    type="button"
                    onClick={() => setBotRank(cfg.rank)}
                    className={`py-2.5 px-1 rounded-xl border-2 flex flex-col items-center justify-center transition cursor-pointer ${
                      selected
                        ? deckTheme.rankSelected
                        : 'border-stone-300 bg-white/80 text-stone-800 hover:border-stone-400'
                    }`}
                  >
                    <span className="text-[10px] uppercase opacity-80">Clase</span>
                    <span className="text-xl font-black leading-tight">{cfg.rank}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-stone-700 font-medium mt-1.5 text-center bg-stone-200/60 py-1.5 px-3 rounded-lg">
              <strong>{currentBotConfig.title}:</strong> {currentBotConfig.subtitle}
            </p>
          </div>

          <div>
            <span className="block text-xs font-bold uppercase tracking-wider text-stone-600 mb-2">
              Cartas por jugador (25 = Oficial Torneo)
            </span>
            <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
              {[6, 8, 12, 16, 25].map((count) => {
                const selected = cardsPerSide === count;
                return (
                  <button
                    key={count}
                    type="button"
                    onClick={() => {
                      setCardsPerSide(count);
                      const minTotal = count * 2;
                      if (totalReadingCards < minTotal) {
                        setTotalReadingCards(Math.min(poems.length, minTotal));
                      }
                    }}
                    className={`py-2 rounded-xl border-2 text-xs sm:text-sm font-bold transition cursor-pointer ${
                      selected
                        ? 'border-stone-900 bg-stone-900 text-amber-50'
                        : 'border-stone-300 bg-white/80 text-stone-800 hover:border-stone-400'
                    }`}
                  >
                    {count}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="block text-xs font-bold uppercase tracking-wider text-stone-600 mb-2">
              Cartas totales en el mazo (incluye muertas / karafuda)
            </span>
            <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
              {[12, 20, 40, 60, poems.length]
                .filter((val, idx, arr) => arr.indexOf(val) === idx && val <= poems.length)
                .map((total) => {
                  const minRequired = cardsPerSide * 2;
                  const disabled = total < minRequired;
                  const selected = totalReadingCards === total;
                  return (
                    <button
                      key={total}
                      type="button"
                      disabled={disabled}
                      onClick={() => setTotalReadingCards(total)}
                      className={`py-2 rounded-xl border-2 text-xs sm:text-sm font-bold transition ${
                        disabled
                          ? 'border-stone-200 bg-stone-100 text-stone-400 cursor-not-allowed'
                          : selected
                          ? 'border-stone-900 bg-stone-900 text-amber-50 cursor-pointer'
                          : 'border-stone-300 bg-white/80 text-stone-800 hover:border-stone-400 cursor-pointer'
                      }`}
                    >
                      {total}
                    </button>
                  );
                })}
            </div>
            <p className="text-[11px] text-stone-500 mt-1">
              {cardsPerSide * 2} en juego + {Math.max(0, totalReadingCards - cardsPerSide * 2)} cartas muertas (karafuda).
            </p>
          </div>

          <button
            type="button"
            onClick={startDraftPhase}
            className={`w-full py-3.5 rounded-xl text-white font-bold text-base shadow-lg transition cursor-pointer active:scale-95 mt-1 ${deckTheme.btn}`}
          >
            Preparar Tatami 3×16 y Elegir Cartas →
          </button>
        </div>
      </section>
    );
  }

  // --- PANTALLA 2: ELECCIÓN ESPARCIDA AL AZAR + COLOCACIÓN EN TABLERO 3x16 ---
  if (phase === 'draft') {
    return (
      <section className="flex-1 flex flex-col justify-between max-w-[96rem] w-full mx-auto px-2.5 sm:px-5 py-1.5 overflow-hidden">
        {renderFloatingDraggedCard()}
        {renderHoveredPreviewCard()}

        <div className="relative z-20 flex items-center justify-between gap-2 bg-[#fcf8ee] px-3 py-1.5 rounded-xl border border-stone-400/50 shadow-sm shrink-0">
          <div className="flex items-center gap-2 text-xs font-bold">
            <span className="px-2.5 py-1 rounded-lg bg-emerald-900 text-white">
              Tú: {activePlayerCards.length}/{cardsPerSide}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-stone-800 text-amber-100">
              Rival: {activeBotCards.length}/{cardsPerSide}
            </span>
          </div>

          <span className="text-xs sm:text-sm font-bold text-stone-900 text-center truncate">
            {bannerMessage}
          </span>

          <button
            type="button"
            onClick={handleQuickDeal}
            className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer shrink-0 transition"
          >
            ⚡ Reparto rápido
          </button>
        </div>

        <div
          className={`relative flex-1 min-h-0 my-1 rounded-xl border border-stone-500/20 bg-stone-900/5 ${
            pendingPlacementPoem ? 'z-30 overflow-visible' : 'z-10 overflow-hidden'
          }`}
        >
          {pendingPlacementPoem ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-[#fcf8ee]/90 rounded-xl px-6 py-2">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-900 text-center">
                Arrastra esta carta a cualquier hueco (si la pones encima de otra, la anterior volverá aquí)
              </span>
              <div
                onPointerDown={(e) =>
                  handleStartDragFloatingCard(e, 'pending', pendingPlacementPoem)
                }
                onPointerMove={handleBoardPointerMove}
                onPointerUp={handleBoardPointerUp}
                style={{ touchAction: 'none' }}
                className={`w-20 h-[7.2rem] sm:w-24 sm:h-[8.6rem] cursor-grab active:cursor-grabbing shrink-0 shadow-xl ${
                  dragSource?.type === 'pending' ? 'opacity-25' : 'opacity-100'
                }`}
              >
                <TorifudaCard poem={pendingPlacementPoem} size="board" isHighlighted={true} />
              </div>
            </div>
          ) : (
            <div className="relative w-full h-full">
              {draftPool.map((item, idx) => {
                if (item.takenBy !== null) return null;
                return (
                  <button
                    key={item.poem.id}
                    type="button"
                    disabled={!isPlayerDraftTurn}
                    onClick={() => handlePickDraftCard(idx)}
                    style={{
                      left: `${item.leftPct}%`,
                      top: `${item.topPct}%`,
                      transform: `translate(-50%, -50%) rotate(${item.tiltDeg}deg)`,
                      zIndex: item.zIndex,
                    }}
                    className={`absolute w-10 h-14 sm:w-13 sm:h-[4.5rem] rounded-[3px] transition-transform duration-150 flex items-center justify-center shadow-md ${
                      isPlayerDraftTurn
                        ? 'karuta-back-green hover:scale-125 hover:!z-40 cursor-pointer'
                        : 'karuta-back-green opacity-85 cursor-wait'
                    }`}
                  >
                    <span className="font-jp text-amber-100/80 text-xs font-bold select-none">
                      歌
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="relative z-10 h-[42vh] flex flex-col justify-center shrink-0 bg-stone-900/5 p-1.5 rounded-xl border border-stone-500/25">
          {renderFieldGrid(playerSlots, 'player')}
        </div>
      </section>
    );
  }

  // --- PANTALLA 3: TABLERO DE PARTIDA ---
  const showCenterReadyButton =
    !takenCardModal &&
    !showRearrangeAlert &&
    !rearrangeRequested &&
    !isPlayingAudio &&
    !isFlashing &&
    ((phase === 'playing' && roundResolved) || phase === 'rearranging');

  const canFlipOpponent =
    !takenCardModal &&
    (phase === 'memorize' ||
      phase === 'rearranging' ||
      (phase === 'playing' && roundResolved && !isPlayingAudio && !isFlashing));

  return (
    <section className="relative flex-1 flex flex-col justify-between max-w-[96rem] w-full mx-auto px-2 sm:px-4 py-1.5 overflow-hidden">
      {renderFloatingDraggedCard()}
      {renderHoveredPreviewCard()}
      {renderTakenCardModal()}

      {/* CARTEL GRANDE CENTRAL SUPERPUESTO CUANDO EMPIEZA EL TIEMPO DE CAMBIOS */}
      {showRearrangeAlert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center pointer-events-none bg-stone-950/35 backdrop-blur-[1px]">
          <div className="bg-[#fcf8ee] border-4 border-amber-600 px-8 py-6 rounded-3xl shadow-2xl text-center animate-bounce mx-4">
            <span className="block text-3xl sm:text-5xl font-black text-stone-900 tracking-tight">
              🔄 ¡Haz tus cambios ahora!
            </span>
            <span className="block text-sm sm:text-base font-bold text-amber-900 mt-2">
              Reorganiza tus cartas en el tablero 3×16
            </span>
          </div>
        </div>
      )}

      {/* BARRA SUPERIOR */}
      <div className="flex items-center justify-between gap-2 bg-[#fcf8ee]/95 px-3 py-1.5 rounded-xl border border-stone-400/40 shadow-sm shrink-0">
        <div className="flex items-center gap-2 text-xs">
          <span className={`px-2.5 py-1 rounded font-bold ${currentBotConfig.badgeClass}`}>
            Rival Clase {botRank}: {activeBotCards.length}
          </span>
          <span className="hidden sm:inline text-stone-500">
            (Faltas: {botOtetsuki})
          </span>
        </div>

        <div
          className={`px-3 py-1 rounded-lg text-xs sm:text-sm font-bold text-center truncate max-w-[46%] flex items-center justify-center gap-2 ${
            bannerTone === 'good'
              ? 'bg-emerald-800 text-white'
              : bannerTone === 'bad'
              ? 'bg-rose-800 text-white'
              : bannerTone === 'warn'
              ? 'bg-amber-600 text-white'
              : 'bg-stone-200/80 text-stone-900'
          }`}
        >
          {readingDeck.length > 0 && phase !== 'memorize' && (
            <span className="px-1.5 py-0.5 rounded bg-black/15 text-[11px] font-extrabold shrink-0">
              {readingIndex + 1}/{readingDeck.length}
            </span>
          )}
          <span className="truncate">{bannerMessage}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {canFlipOpponent && (
            <button
              type="button"
              onClick={() => setFlipOpponentField((prev) => !prev)}
              title="Girar las cartas del rival para leerlas del derecho"
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                flipOpponentField
                  ? 'bg-sky-700 hover:bg-sky-600 text-white'
                  : 'bg-stone-700 hover:bg-stone-600 text-amber-50'
              }`}
            >
              {flipOpponentField ? '↻ Vista real rival' : '↺ Leer rival'}
            </button>
          )}

          {phase === 'memorize' && (
            <button
              type="button"
              onClick={beginMatchPlay}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer shadow-sm"
            >
              Listo para comenzar ▶
            </button>
          )}

          {phase === 'playing' && isPlayingAudio && (
            <button
              type="button"
              onClick={handleSkipAudio}
              title="Cortar el audio en curso y pasar a la pausa entre recitados"
              className="px-3 py-1.5 rounded-lg bg-sky-800 hover:bg-sky-700 text-white text-xs font-bold cursor-pointer transition"
            >
              ⏭ Saltar audio
            </button>
          )}

          {phase === 'playing' && (
            <button
              type="button"
              disabled={rearrangesLeft === 0 || rearrangeRequested}
              onClick={handleRequestRearrange}
              title="Pedir reorganización de cartas al terminar esta lectura (máx. 5)"
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                rearrangeRequested
                  ? 'bg-amber-500 text-stone-950 cursor-default'
                  : rearrangesLeft === 0
                  ? 'bg-stone-300 text-stone-500 cursor-not-allowed'
                  : 'bg-amber-700 hover:bg-amber-600 text-white cursor-pointer'
              }`}
            >
              {rearrangeRequested
                ? '⏳ Cambio pedido'
                : `🔄 Cambio (${rearrangesLeft})`}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              clearTimers();
              stopAudio();
              setFlipOpponentField(false);
              setHoveredPreview(null);
              setTakenCardModal(null);
              setPhase('setup');
            }}
            className="px-2.5 py-1.5 rounded-lg bg-stone-300 hover:bg-stone-400 text-stone-800 text-xs font-bold cursor-pointer"
          >
            Salir
          </button>
        </div>
      </div>

      {/* CAMPO DEL RIVAL (3 FILAS x 16 COLUMNAS) */}
      <div className="relative z-10 flex-1 min-h-0 py-1">
        {renderFieldGrid(botSlots, 'bot')}
      </div>

      {/* FRANJA CENTRAL DEL TATAMI */}
      <div className="relative z-30 h-20 sm:h-24 flex items-center justify-center shrink-0 my-0.5">
        {phase === 'sending' ? (
          <div
            ref={dropZoneRef}
            className={`w-full max-w-xl h-12 rounded-xl border-2 border-dashed flex items-center justify-center px-4 text-xs sm:text-sm font-bold transition-all ${
              isOverDropZone
                ? 'border-emerald-500 bg-emerald-700 text-white scale-105 shadow-lg'
                : 'border-amber-700 bg-amber-100/95 text-amber-950 animate-pulse'
            }`}
          >
            {isOverDropZone
              ? '¡Suelta ahora para enviar la carta al rival!'
              : '⬆ Arrastra aquí una de tus cartas de abajo para enviársela al rival ⬆'}
          </div>
        ) : phase === 'receiving' && incomingBotPoem ? (
          <div className="flex items-center gap-4 bg-[#fcf8ee]/95 px-4 py-1.5 rounded-2xl border-2 border-rose-700 shadow-2xl">
            <div
              onPointerDown={(e) =>
                handleStartDragFloatingCard(e, 'incoming', incomingBotPoem)
              }
              onPointerMove={handleBoardPointerMove}
              onPointerUp={handleBoardPointerUp}
              style={{ touchAction: 'none' }}
              className={`w-20 h-[7.2rem] sm:w-24 sm:h-[8.6rem] cursor-grab active:cursor-grabbing shrink-0 shadow-xl ${
                dragSource?.type === 'incoming' ? 'opacity-25' : 'opacity-100'
              }`}
            >
              <TorifudaCard poem={incomingBotPoem} size="board" isHighlighted={true} />
            </div>
            <div className="text-left">
              <span className="block text-xs font-extrabold text-rose-900 uppercase">
                Carta enviada por el rival
              </span>
              <span className="block text-xs text-stone-700 font-medium">
                Arrástrala (o toca un hueco libre) para colocarla en tu tablero
              </span>
            </div>
          </div>
        ) : phase === 'finished' ? (
          <div className="flex items-center gap-3 bg-[#fcf8ee] px-5 py-2 rounded-xl border-2 border-stone-800 shadow-lg">
            <span className="text-sm sm:text-base font-extrabold text-stone-900">
              {winner === 'player' ? '🏆 ¡Has ganado la partida!' : '🎌 Victoria del rival'}
            </span>
            <button
              type="button"
              onClick={startDraftPhase}
              className={`px-3.5 py-1.5 rounded-lg text-white text-xs font-bold cursor-pointer ${deckTheme.btnSolid}`}
            >
              Revancha
            </button>
          </div>
        ) : showCenterReadyButton ? (
          <button
            type="button"
            onClick={handleReadyNextReading}
            className="px-7 py-3 sm:px-9 sm:py-3.5 rounded-2xl bg-[#b91c1c] hover:bg-[#991b1b] text-white text-base sm:text-lg font-black tracking-wide shadow-xl border-2 border-red-200/60 cursor-pointer transition-transform hover:scale-105 active:scale-95 flex items-center gap-2.5"
          >
            <span>Listo, siguiente lectura</span>
            <span className="text-xl">▶</span>
          </button>
        ) : (
          <div className="w-full flex items-center gap-3 px-2">
            <div className="h-[2px] flex-1 bg-stone-700/25" />
            <span className="text-[11px] font-bold uppercase tracking-widest text-stone-700/80 flex items-center gap-2">
              {phase === 'memorize'
                ? 'Memorizando posiciones • Cartas bloqueadas'
                : isFlashing
                ? '⚡ Carta pulsada...'
                : isPlayingAudio
                ? '🔊 Escuchando recitación...'
                : 'Línea central'}
            </span>
            <div className="h-[2px] flex-1 bg-stone-700/25" />
          </div>
        )}
      </div>

      {/* CAMPO PROPIO (3 FILAS x 16 COLUMNAS) */}
      <div className="relative z-10 flex-1 min-h-0 py-1">
        {renderFieldGrid(playerSlots, 'player')}
      </div>

      {/* BARRA INFERIOR */}
      <div className="flex items-center justify-between px-3 py-1 bg-[#fcf8ee]/85 rounded-lg border border-stone-400/30 text-xs shrink-0">
        <span className="font-bold text-stone-900">
          Tu campo: {activePlayerCards.length} cartas • Cambios restantes: {rearrangesLeft}/{MAX_REARRANGES}
        </span>
        <span className="text-stone-600">
          Faltas (Otetsuki): <strong>{playerOtetsuki}</strong>
        </span>
      </div>
    </section>
  );
}