import { useState, useEffect, useRef, useCallback } from 'react';
import type { DeckId, Poem } from '../types/karuta';
import { TorifudaCard } from './TorifudaCard';
import { shufflePoems } from '../utils/srsEngine';

// Estructura oficial de 3 filas x 16 columnas = 48 huecos por jugador
const ROWS_COUNT = 3;
const COLS_PER_ROW = 16;
const TOTAL_SLOTS = ROWS_COUNT * COLS_PER_ROW;
const MAX_REARRANGES = 5;
const FLASH_DURATION_MS = 1200;

type LocalPlayer = 'p1' | 'p2';

type LocalMatchPhase =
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
  takenBy: LocalPlayer | null;
  leftPct: number;
  topPct: number;
  tiltDeg: number;
  zIndex: number;
}

interface CardFlashState {
  poemId: string;
  color: 'green' | 'red';
}

interface TapClaimState {
  tappedPoem: Poem;
  cardOwner: LocalPlayer;
}

interface TakenCardModalState {
  poem: Poem;
  taker: LocalPlayer;
  title: string;
  onContinue: () => void;
}

interface LocalMatchBoardProps {
  deck: DeckId;
  poems: Poem[];
  onExit: () => void;
}

export function LocalMatchBoard({ deck, poems, onExit }: LocalMatchBoardProps) {
  const [cardsPerSide, setCardsPerSide] = useState<number>(25);
  const [totalReadingCards, setTotalReadingCards] = useState<number>(poems.length);
  const [phase, setPhase] = useState<LocalMatchPhase>('setup');

  // Fase de Draft (cartas esparcidas al azar)
  const [draftPool, setDraftPool] = useState<DraftCard[]>([]);
  const [draftTurn, setDraftTurn] = useState<LocalPlayer>('p1');
  const [pendingPlacementPoem, setPendingPlacementPoem] = useState<Poem | null>(null);

  // Campos de 3 filas x 16 columnas (48 huecos por bando)
  const [p1Slots, setP1Slots] = useState<(Poem | null)[]>(() =>
    Array(TOTAL_SLOTS).fill(null)
  );
  const [p2Slots, setP2Slots] = useState<(Poem | null)[]>(() =>
    Array(TOTAL_SLOTS).fill(null)
  );

  // Mazo de lectura
  const [readingDeck, setReadingDeck] = useState<Poem[]>([]);
  const [readingIndex, setReadingIndex] = useState<number>(0);

  // Estado de ronda, parpadeo y confirmaciones
  const [roundResolved, setRoundResolved] = useState<boolean>(false);
  const [isFlashing, setIsFlashing] = useState<boolean>(false);
  const [cardFlash, setCardFlash] = useState<CardFlashState | null>(null);
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  // Confirmación doble para avanzar a la siguiente lectura
  const [p1ReadyNext, setP1ReadyNext] = useState<boolean>(false);
  const [p2ReadyNext, setP2ReadyNext] = useState<boolean>(false);

  // Pregunta rápida «¿Quién tocó primero?» para distinguir a J1 y J2 en la misma tablet
  const [tapClaim, setTapClaim] = useState<TapClaimState | null>(null);

  // Envío y recepción de carta (Okurifuda) por el centro
  const [sendingBy, setSendingBy] = useState<LocalPlayer | null>(null);
  const [receivingBy, setReceivingBy] = useState<LocalPlayer | null>(null);
  const [centerSentPoem, setCenterSentPoem] = useState<Poem | null>(null);

  // Rotación independiente de las cartas del rival (para verlas del derecho)
  const [rotateP2ForP1, setRotateP2ForP1] = useState<boolean>(false);
  const [rotateP1ForP2, setRotateP1ForP2] = useState<boolean>(false);

  // Lupa (hover en PC, pulsación larga en el lado opuesto en tablet/móvil)
  const [hoveredPreview, setHoveredPreview] = useState<{
    poem: Poem;
    rect: DOMRect;
    owner: LocalPlayer;
    source: 'hover' | 'touch';
  } | null>(null);

  const [bannerMessage, setBannerMessage] = useState<string>('');
  const [bannerTone, setBannerTone] = useState<'neutral' | 'good' | 'bad' | 'warn'>('neutral');

  // Modal de carta ganada + confirmación doble para Continuar
  const [takenCardModal, setTakenCardModal] = useState<TakenCardModalState | null>(null);
  const [isModalFlipped, setIsModalFlipped] = useState<boolean>(false);
  const [p1ModalReady, setP1ModalReady] = useState<boolean>(false);
  const [p2ModalReady, setP2ModalReady] = useState<boolean>(false);

  // Cambios / Reorganizaciones independientes (5 por jugador)
  const [p1RearrangesLeft, setP1RearrangesLeft] = useState<number>(MAX_REARRANGES);
  const [p2RearrangesLeft, setP2RearrangesLeft] = useState<number>(MAX_REARRANGES);
  const [p1RearrangeRequested, setP1RearrangeRequested] = useState<boolean>(false);
  const [p2RearrangeRequested, setP2RearrangeRequested] = useState<boolean>(false);
  const [rearrangingPlayers, setRearrangingPlayers] = useState<LocalPlayer[]>([]);
  const [showRearrangeAlert, setShowRearrangeAlert] = useState<boolean>(false);

  // Stats y fin de partida / revancha
  const [p1Otetsuki, setP1Otetsuki] = useState<number>(0);
  const [p2Otetsuki, setP2Otetsuki] = useState<number>(0);
  const [winner, setWinner] = useState<LocalPlayer | null>(null);
  const [rematchRequestedBy, setRematchRequestedBy] = useState<LocalPlayer | null>(null);

  // Arrastre universal
  const [dragSource, setDragSource] = useState<
    | { type: 'pending'; owner: LocalPlayer; poem: Poem }
    | { type: 'incoming'; owner: LocalPlayer; poem: Poem }
    | { type: 'slot'; owner: LocalPlayer; slotIndex: number; poem: Poem }
    | null
  >(null);
  const [pointerPos, setPointerPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [hoveredSlot, setHoveredSlot] = useState<{ owner: LocalPlayer; index: number } | null>(null);
  const [isOverDropZone, setIsOverDropZone] = useState<boolean>(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const rearrangeAlertTimerRef = useRef<number | null>(null);
  const p1BoardRef = useRef<HTMLDivElement | null>(null);
  const p2BoardRef = useRef<HTMLDivElement | null>(null);
  const p1SlotRefs = useRef<(HTMLDivElement | null)[]>([]);
  const p2SlotRefs = useRef<(HTMLDivElement | null)[]>([]);
  const dropZoneRef = useRef<HTMLDivElement | null>(null);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef<boolean>(false);

  const p1RearrangeRequestedRef = useRef<boolean>(false);
  const p2RearrangeRequestedRef = useRef<boolean>(false);
  const isPlayingAudioRef = useRef<boolean>(false);
  const roundResolvedRef = useRef<boolean>(false);
  const phaseRef = useRef<LocalMatchPhase>('setup');

  const isJapanese = deck === 'jp';
  const isRef = deck === 'ref';

  const deckTheme = isJapanese
    ? {
        btn: 'bg-[#1b6b3a] hover:bg-[#14522c]',
        btnSolid: 'bg-[#1b6b3a]',
        kimarijiText: 'font-jp text-emerald-950',
        frame: 'karuta-frame-jp',
        divider: 'border-emerald-900/20',
      }
    : isRef
    ? {
        btn: 'bg-[#b5892e] hover:bg-[#967022]',
        btnSolid: 'bg-[#b5892e]',
        kimarijiText: 'font-es text-[#8a651a]',
        frame: 'karuta-frame-ref',
        divider: 'border-[#b5892e]/30',
      }
    : {
        btn: 'bg-[#8b1e24] hover:bg-[#6e161b]',
        btnSolid: 'bg-[#8b1e24]',
        kimarijiText: 'font-es text-red-950',
        frame: 'karuta-frame-es',
        divider: 'border-red-900/20',
      };

  const activeP1Cards = p1Slots.filter((c): c is Poem => c !== null);
  const activeP2Cards = p2Slots.filter((c): c is Poem => c !== null);

  useEffect(() => {
    p1RearrangeRequestedRef.current = p1RearrangeRequested;
  }, [p1RearrangeRequested]);

  useEffect(() => {
    p2RearrangeRequestedRef.current = p2RearrangeRequested;
  }, [p2RearrangeRequested]);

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
    taker: LocalPlayer,
    title: string,
    onContinue: () => void
  ) => {
    setHoveredPreview(null);
    setIsModalFlipped(false);
    setP1ModalReady(false);
    setP2ModalReady(false);
    setTakenCardModal({ poem, taker, title, onContinue });
  };

  const handlePlayerModalContinue = (who: LocalPlayer) => {
    if (!takenCardModal) return;
    const nextP1Ready = who === 'p1' ? true : p1ModalReady;
    const nextP2Ready = who === 'p2' ? true : p2ModalReady;

    setP1ModalReady(nextP1Ready);
    setP2ModalReady(nextP2Ready);

    if (nextP1Ready && nextP2Ready) {
      const continueFn = takenCardModal.onContinue;
      setTakenCardModal(null);
      setIsModalFlipped(false);
      setP1ModalReady(false);
      setP2ModalReady(false);
      continueFn();
    }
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

  const getSlotsFor = (who: LocalPlayer) => (who === 'p1' ? p1Slots : p2Slots);
  const setSlotsFor = (who: LocalPlayer, next: (Poem | null)[]) => {
    if (who === 'p1') setP1Slots(next);
    else setP2Slots(next);
  };

  const getOther = (who: LocalPlayer): LocalPlayer => (who === 'p1' ? 'p2' : 'p1');
  const getLabel = (who: LocalPlayer) => (who === 'p1' ? 'Jugador 1' : 'Jugador 2');

  // 1. Iniciar Draft
  const startDraftPhase = () => {
    clearTimers();
    stopAudio();
    setRotateP2ForP1(false);
    setRotateP1ForP2(false);
    setHoveredPreview(null);
    setTakenCardModal(null);
    setIsModalFlipped(false);
    setP1ModalReady(false);
    setP2ModalReady(false);
    setTapClaim(null);
    setSendingBy(null);
    setReceivingBy(null);
    setCenterSentPoem(null);
    setP1ReadyNext(false);
    setP2ReadyNext(false);
    setRematchRequestedBy(null);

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
    setP1Slots(Array(TOTAL_SLOTS).fill(null));
    setP2Slots(Array(TOTAL_SLOTS).fill(null));
    setPendingPlacementPoem(null);
    setDraftTurn('p1');
    setP1Otetsuki(0);
    setP2Otetsuki(0);
    setP1RearrangesLeft(MAX_REARRANGES);
    setP2RearrangesLeft(MAX_REARRANGES);
    setP1RearrangeRequested(false);
    setP2RearrangeRequested(false);
    p1RearrangeRequestedRef.current = false;
    p2RearrangeRequestedRef.current = false;
    setRearrangingPlayers([]);
    setShowRearrangeAlert(false);
    setWinner(null);
    setPhase('draft');
    showBanner('Turno de Jugador 1: elige una carta boca abajo', 'neutral');
  };

  const handleQuickDeal = () => {
    const remaining = shufflePoems(
      draftPool.filter((d) => d.takenBy === null).map((d) => d.poem)
    );
    const currentP1 = [...activeP1Cards];
    const currentP2 = [...activeP2Cards];

    if (pendingPlacementPoem) {
      if (draftTurn === 'p1') currentP1.push(pendingPlacementPoem);
      else currentP2.push(pendingPlacementPoem);
    }

    remaining.forEach((poem, idx) => {
      if (currentP1.length < cardsPerSide && (idx % 2 === 0 || currentP2.length >= cardsPerSide)) {
        currentP1.push(poem);
      } else {
        currentP2.push(poem);
      }
    });

    const nextP1 = buildBalancedSlots(currentP1);
    const nextP2 = buildBalancedSlots(currentP2);
    setPendingPlacementPoem(null);
    finishDraftAndEnterMemorize(nextP1, nextP2);
  };

  const handlePickDraftCard = (index: number) => {
    if (phase !== 'draft' || pendingPlacementPoem !== null) return;
    const target = draftPool[index];
    if (!target || target.takenBy !== null) return;

    setDraftPool((prev) =>
      prev.map((item, idx) =>
        idx === index ? { ...item, takenBy: draftTurn } : item
      )
    );
    setPendingPlacementPoem(target.poem);
    showBanner(
      `${getLabel(draftTurn)}: coloca la carta en tu tablero`,
      'warn'
    );
  };

  const placePendingCardAtSlot = (owner: LocalPlayer, slotIdx: number) => {
    if (!pendingPlacementPoem || owner !== draftTurn) return;

    const currentSlots = getSlotsFor(owner);
    const existingCard = currentSlots[slotIdx];
    const nextSlots = [...currentSlots];
    nextSlots[slotIdx] = pendingPlacementPoem;
    setSlotsFor(owner, nextSlots);

    if (existingCard !== null) {
      setPendingPlacementPoem(existingCard);
      showBanner(
        `${getLabel(owner)}: recoloca la carta que estaba en esa posición`,
        'warn'
      );
      return;
    }

    setPendingPlacementPoem(null);

    const nextP1 = owner === 'p1' ? nextSlots : p1Slots;
    const nextP2 = owner === 'p2' ? nextSlots : p2Slots;
    const stillLeft = draftPool.some((d) => d.takenBy === null);

    if (!stillLeft) {
      finishDraftAndEnterMemorize(nextP1, nextP2);
      return;
    }

    const nextTurn = getOther(draftTurn);
    setDraftTurn(nextTurn);
    showBanner(
      `Turno de ${getLabel(nextTurn)}: elige una carta boca abajo`,
      'neutral'
    );
  };

  const finishDraftAndEnterMemorize = (
    finalP1Slots: (Poem | null)[],
    finalP2Slots: (Poem | null)[]
  ) => {
    const p1Cards = finalP1Slots.filter((c): c is Poem => c !== null);
    const p2Cards = finalP2Slots.filter((c): c is Poem => c !== null);

    const inPlayIds = new Set([...p1Cards, ...p2Cards].map((p) => p.id));
    const maxDeadCards = Math.max(0, totalReadingCards - (p1Cards.length + p2Cards.length));
    const deadCards = shufflePoems(poems.filter((p) => !inPlayIds.has(p.id))).slice(
      0,
      maxDeadCards
    );
    const fullReadingOrder = shufflePoems([...p1Cards, ...p2Cards, ...deadCards]);

    setP1Slots(finalP1Slots);
    setP2Slots(finalP2Slots);
    setReadingDeck(fullReadingOrder);
    setReadingIndex(0);
    setRotateP2ForP1(false);
    setRotateP1ForP2(false);
    setHoveredPreview(null);
    setTakenCardModal(null);
    setPhase('memorize');
    showBanner(
      'Tiempo de memorización. Cuando ambos estén listos, que J1 pulse "Listo para comenzar".',
      'warn'
    );
  };

  const beginMatchPlay = () => {
    setRotateP2ForP1(false);
    setRotateP1ForP2(false);
    setHoveredPreview(null);
    setTakenCardModal(null);
    setPhase('playing');
    startReadingRound(0, p1Slots, p2Slots, readingDeck);
  };

  const enterRearrangingPhase = useCallback(() => {
    clearTimers();
    stopAudio();

    const activeRearrangers: LocalPlayer[] = [];
    if (p1RearrangeRequestedRef.current) {
      activeRearrangers.push('p1');
      setP1RearrangesLeft((r) => Math.max(0, r - 1));
    }
    if (p2RearrangeRequestedRef.current) {
      activeRearrangers.push('p2');
      setP2RearrangesLeft((r) => Math.max(0, r - 1));
    }

    setP1RearrangeRequested(false);
    setP2RearrangeRequested(false);
    p1RearrangeRequestedRef.current = false;
    p2RearrangeRequestedRef.current = false;

    setRearrangingPlayers(activeRearrangers);
    setPhase('rearranging');
    phaseRef.current = 'rearranging';
    setShowRearrangeAlert(true);

    const whoText =
      activeRearrangers.length === 2
        ? '¡Ambos jugadores pueden reorganizar!'
        : activeRearrangers[0] === 'p1'
        ? '¡Cambio de Jugador 1!'
        : '¡Cambio de Jugador 2!';
    showBanner(`${whoText} Arrastra tus cartas para reorganizarlas.`, 'warn');

    rearrangeAlertTimerRef.current = window.setTimeout(() => {
      setShowRearrangeAlert(false);
    }, 2400);
  }, [clearTimers, stopAudio]);

  const handleRequestRearrange = (who: LocalPlayer) => {
    const left = who === 'p1' ? p1RearrangesLeft : p2RearrangesLeft;
    const alreadyRequested = who === 'p1' ? p1RearrangeRequested : p2RearrangeRequested;
    if (left <= 0 || alreadyRequested) return;

    if (who === 'p1') {
      setP1RearrangeRequested(true);
      p1RearrangeRequestedRef.current = true;
    } else {
      setP2RearrangeRequested(true);
      p2RearrangeRequestedRef.current = true;
    }

    if (!isPlayingAudioRef.current) {
      enterRearrangingPhase();
      return;
    }

    showBanner(
      `Cambio pedido por ${getLabel(who)}: al terminar la lectura podrá reorganizar`,
      'warn'
    );
  };

  const handleSkipAudio = () => {
    if (!isPlayingAudioRef.current || phaseRef.current !== 'playing') return;

    const activePoem = readingDeck[readingIndex];
    const isInPlay = activePoem
      ? activeP1Cards.some((c) => c.id === activePoem.id) ||
        activeP2Cards.some((c) => c.id === activePoem.id)
      : false;

    stopAudio();

    if (isInPlay) {
      showBanner('¡La carta está en el tablero! Tócala antes que tu rival', 'warn');
      return;
    }

    clearTimers();

    if (p1RearrangeRequestedRef.current || p2RearrangeRequestedRef.current) {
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
    nextP1: (Poem | null)[],
    nextP2: (Poem | null)[]
  ): boolean => {
    const p1Count = nextP1.filter(Boolean).length;
    const p2Count = nextP2.filter(Boolean).length;

    if (p1Count === 0) {
      clearTimers();
      stopAudio();
      setWinner('p1');
      setRematchRequestedBy(null);
      setPhase('finished');
      showBanner('🏆 ¡Victoria de Jugador 1!', 'good');
      return true;
    }
    if (p2Count === 0) {
      clearTimers();
      stopAudio();
      setWinner('p2');
      setRematchRequestedBy(null);
      setPhase('finished');
      showBanner('🏆 ¡Victoria de Jugador 2!', 'good');
      return true;
    }
    return false;
  };

  const startReadingRound = (
    idx: number,
    currentP1: (Poem | null)[],
    currentP2: (Poem | null)[],
    deckOrder: Poem[]
  ) => {
    clearTimers();
    stopAudio();
    setShowRearrangeAlert(false);
    setRotateP2ForP1(false);
    setRotateP1ForP2(false);
    setHoveredPreview(null);
    setTakenCardModal(null);
    setTapClaim(null);
    setRearrangingPlayers([]);
    setP1ReadyNext(false);
    setP2ReadyNext(false);

    if (checkVictory(currentP1, currentP2)) return;

    const p1Cards = currentP1.filter((c): c is Poem => c !== null);
    const p2Cards = currentP2.filter((c): c is Poem => c !== null);

    if (idx >= deckOrder.length) {
      const remainingInPlay = shufflePoems([...p1Cards, ...p2Cards]);
      setReadingDeck(remainingInPlay);
      setReadingIndex(0);
      startReadingRound(0, currentP1, currentP2, remainingInPlay);
      return;
    }

    const activePoem = deckOrder[idx];
    setReadingIndex(idx);
    setRoundResolved(false);
    roundResolvedRef.current = false;
    setHighlightedId(null);
    setPhase('playing');
    phaseRef.current = 'playing';
    showBanner(`Lectura ${idx + 1} • ¡Escuchad con atención!`, 'neutral');

    const audio = new Audio(activePoem.audio.src);
    audio.volume = 1;
    audioRef.current = audio;
    setIsPlayingAudio(true);
    isPlayingAudioRef.current = true;

    audio.onended = () => {
      setIsPlayingAudio(false);
      isPlayingAudioRef.current = false;

      const isInPlay =
        p1Cards.some((c) => c.id === activePoem.id) ||
        p2Cards.some((c) => c.id === activePoem.id);

      setRoundResolved((alreadyResolved) => {
        if (alreadyResolved) return true;

        if (!isInPlay) {
          if (
            (p1RearrangeRequestedRef.current || p2RearrangeRequestedRef.current) &&
            phaseRef.current === 'playing'
          ) {
            roundResolvedRef.current = true;
            enterRearrangingPhase();
            return true;
          }
          showBanner('Carta muerta (Karafuda) — Pulsa "Listo, siguiente lectura"', 'neutral');
          roundResolvedRef.current = true;
          return true;
        }

        showBanner(
          p1RearrangeRequestedRef.current || p2RearrangeRequestedRef.current
            ? '¡La carta está en el tablero! Cogedla antes de hacer el cambio'
            : '¡La carta está en el tablero! El primero en tocarla gana',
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
  };

  // Paso 1 al tocar una carta: pausar ronda y preguntar quién la tocó primero
  const handleCardTap = (tappedPoem: Poem, cardOwner: LocalPlayer) => {
    if (phase !== 'playing' || roundResolved || isFlashing || takenCardModal || tapClaim) {
      return;
    }

    clearTimers();
    lowerAudioVolume();
    setRoundResolved(true);
    roundResolvedRef.current = true;
    setHoveredPreview(null);
    setTapClaim({ tappedPoem, cardOwner });
    showBanner('Confirmad quién tocó primero la carta', 'warn');
  };

  // Paso 2: resolver el punto una vez confirmado quién tocó
  const resolveTapClaim = (toucher: LocalPlayer) => {
    if (!tapClaim) return;
    const { tappedPoem, cardOwner } = tapClaim;
    const activePoem = readingDeck[readingIndex];
    setTapClaim(null);
    if (!activePoem) return;

    const isCorrect = tappedPoem.id === activePoem.id;
    const other = getOther(toucher);

    triggerCardFlash(tappedPoem.id, isCorrect ? 'green' : 'red', () => {
      setHighlightedId(activePoem.id);

      if (isCorrect) {
        if (cardOwner === toucher) {
          // Defensa propia
          const nextSlots = getSlotsFor(toucher).map((c) =>
            c?.id === tappedPoem.id ? null : c
          );
          const nextP1 = toucher === 'p1' ? nextSlots : p1Slots;
          const nextP2 = toucher === 'p2' ? nextSlots : p2Slots;

          openTakenCardModal(
            tappedPoem,
            toucher,
            `¡${getLabel(toucher)} defendió su carta!`,
            () => {
              setSlotsFor(toucher, nextSlots);
              if (!checkVictory(nextP1, nextP2)) {
                if (
                  (p1RearrangeRequestedRef.current || p2RearrangeRequestedRef.current) &&
                  !isPlayingAudioRef.current
                ) {
                  enterRearrangingPhase();
                } else {
                  showBanner(
                    `¡${getLabel(toucher)} defendió su carta! Pulsa "Listo, siguiente lectura"`,
                    'good'
                  );
                }
              }
            }
          );
        } else {
          // Robo de carta -> el que roba envía una carta suya al centro (Okurifuda)
          const nextOtherSlots = getSlotsFor(other).map((c) =>
            c?.id === tappedPoem.id ? null : c
          );
          const nextP1 = other === 'p1' ? nextOtherSlots : p1Slots;
          const nextP2 = other === 'p2' ? nextOtherSlots : p2Slots;

          openTakenCardModal(
            tappedPoem,
            toucher,
            `¡${getLabel(toucher)} robó una carta a ${getLabel(other)}!`,
            () => {
              setSlotsFor(other, nextOtherSlots);
              if (!checkVictory(nextP1, nextP2)) {
                setSendingBy(toucher);
                setPhase('sending');
                phaseRef.current = 'sending';
                showBanner(
                  `${getLabel(toucher)}: arrastra una carta tuya al centro para enviársela a ${getLabel(other)}`,
                  'good'
                );
              }
            }
          );
        }
        return;
      }

      // OTETSUKI (falta): el rival gana la carta en juego (si existe) y el infractor recibe una carta
      if (toucher === 'p1') setP1Otetsuki((o) => o + 1);
      else setP2Otetsuki((o) => o + 1);

      const p1HasActive = p1Slots.some((c) => c?.id === activePoem.id);
      const p2HasActive = p2Slots.some((c) => c?.id === activePoem.id);
      const isCardInPlay = p1HasActive || p2HasActive;

      let nextP1 = [...p1Slots];
      let nextP2 = [...p2Slots];

      if (isCardInPlay) {
        if (p1HasActive) nextP1 = nextP1.map((c) => (c?.id === activePoem.id ? null : c));
        if (p2HasActive) nextP2 = nextP2.map((c) => (c?.id === activePoem.id ? null : c));
      }

      openTakenCardModal(
        activePoem,
        other,
        isCardInPlay
          ? `¡Otetsuki de ${getLabel(toucher)}! ${getLabel(other)} se lleva la carta y envía una`
          : `¡Otetsuki de ${getLabel(toucher)} en carta muerta! ${getLabel(other)} le envía una carta`,
        () => {
          setP1Slots(nextP1);
          setP2Slots(nextP2);
          if (!checkVictory(nextP1, nextP2)) {
            setSendingBy(other);
            setPhase('sending');
            phaseRef.current = 'sending';
            showBanner(
              `${getLabel(other)}: arrastra una carta tuya al centro para enviársela a ${getLabel(toucher)}`,
              'bad'
            );
          }
        }
      );
    });
  };

  const handlePlayerReadyNext = (who: LocalPlayer) => {
    const nextP1Ready = who === 'p1' ? true : p1ReadyNext;
    const nextP2Ready = who === 'p2' ? true : p2ReadyNext;

    setP1ReadyNext(nextP1Ready);
    setP2ReadyNext(nextP2Ready);

    if (nextP1Ready && nextP2Ready) {
      clearTimers();
      stopAudio();
      setShowRearrangeAlert(false);
      setP1ReadyNext(false);
      setP2ReadyNext(false);

      if (p1RearrangeRequestedRef.current || p2RearrangeRequestedRef.current) {
        enterRearrangingPhase();
        return;
      }

      startReadingRound(readingIndex + 1, p1Slots, p2Slots, readingDeck);
    }
  };

  // --- DETECCIÓN DE HUECOS EN AMBOS TABLEROS ---
  const detectHoveredSlot = (
    clientX: number,
    clientY: number,
    allowedOwner?: LocalPlayer
  ): { owner: LocalPlayer; index: number } | null => {
    const owners: LocalPlayer[] = allowedOwner ? [allowedOwner] : ['p1', 'p2'];

    for (const owner of owners) {
      const boardEl = owner === 'p1' ? p1BoardRef.current : p2BoardRef.current;
      const refs = owner === 'p1' ? p1SlotRefs.current : p2SlotRefs.current;
      if (!boardEl) continue;

      const boardRect = boardEl.getBoundingClientRect();
      if (
        clientX < boardRect.left - 24 ||
        clientX > boardRect.right + 24 ||
        clientY < boardRect.top - 24 ||
        clientY > boardRect.bottom + 24
      ) {
        continue;
      }

      let bestIdx: number | null = null;
      let bestDist = Infinity;

      for (let i = 0; i < TOTAL_SLOTS; i++) {
        const el = refs[i];
        if (!el) continue;
        const rect = el.getBoundingClientRect();

        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          return { owner, index: i };
        }

        const cx = (rect.left + rect.right) / 2;
        const cy = (rect.top + rect.bottom) / 2;
        const dist = Math.hypot(clientX - cx, clientY - cy);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }

      if (bestIdx !== null) return { owner, index: bestIdx };
    }

    return null;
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
    owner: LocalPlayer,
    poem: Poem
  ) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setPointerPos({ x: e.clientX, y: e.clientY });
    setDragSource({ type, owner, poem });
    setHoveredPreview(null);
    setHoveredSlot(null);
  };

  const handleStartDragSlot = (
    e: React.PointerEvent<HTMLDivElement>,
    owner: LocalPlayer,
    slotIndex: number,
    poem: Poem
  ) => {
    const canDragRearrange =
      phase === 'draft' ||
      (phase === 'rearranging' && rearrangingPlayers.includes(owner));
    const canDragSend = phase === 'sending' && sendingBy === owner;

    if (!canDragRearrange && !canDragSend) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    setPointerPos({ x: e.clientX, y: e.clientY });
    setDragSource({ type: 'slot', owner, slotIndex, poem });
    setHoveredPreview(null);
    setHoveredSlot(null);
    setIsOverDropZone(false);
  };

  const handleBoardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragSource) return;
    setPointerPos({ x: e.clientX, y: e.clientY });

    if (phase === 'sending') {
      setIsOverDropZone(checkDropZoneCollision(e.clientX, e.clientY));
    } else {
      setHoveredSlot(detectHoveredSlot(e.clientX, e.clientY, dragSource.owner));
    }
  };

  const handleBoardPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragSource) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignorar si ya fue liberado
    }

    if (phase === 'sending' && dragSource.type === 'slot' && sendingBy === dragSource.owner) {
      if (checkDropZoneCollision(e.clientX, e.clientY)) {
        const sender = dragSource.owner;
        const receiver = getOther(sender);
        const nextSenderSlots = [...getSlotsFor(sender)];
        nextSenderSlots[dragSource.slotIndex] = null;
        setSlotsFor(sender, nextSenderSlots);

        const nextP1 = sender === 'p1' ? nextSenderSlots : p1Slots;
        const nextP2 = sender === 'p2' ? nextSenderSlots : p2Slots;

        if (!checkVictory(nextP1, nextP2)) {
          setCenterSentPoem(dragSource.poem);
          setSendingBy(null);
          setReceivingBy(receiver);
          setPhase('receiving');
          phaseRef.current = 'receiving';
          showBanner(
            `${getLabel(receiver)}: recoge la carta del centro y colócala en tu tablero`,
            'warn'
          );
        }
      }
    } else {
      const target = detectHoveredSlot(e.clientX, e.clientY, dragSource.owner);
      if (target && target.owner === dragSource.owner) {
        if (dragSource.type === 'pending') {
          placePendingCardAtSlot(dragSource.owner, target.index);
        } else if (dragSource.type === 'incoming') {
          placeIncomingCardAtSlot(dragSource.owner, target.index);
        } else if (dragSource.type === 'slot' && dragSource.slotIndex !== target.index) {
          const nextSlots = [...getSlotsFor(dragSource.owner)];
          const temp = nextSlots[target.index];
          nextSlots[target.index] = dragSource.poem;
          nextSlots[dragSource.slotIndex] = temp;
          setSlotsFor(dragSource.owner, nextSlots);
        }
      }
    }

    setDragSource(null);
    setHoveredSlot(null);
    setIsOverDropZone(false);
  };

  const placeIncomingCardAtSlot = (owner: LocalPlayer, slotIdx: number) => {
    if (receivingBy !== owner || !centerSentPoem) return;
    const currentSlots = getSlotsFor(owner);
    if (currentSlots[slotIdx] !== null) return;

    const nextSlots = [...currentSlots];
    nextSlots[slotIdx] = centerSentPoem;
    setSlotsFor(owner, nextSlots);
    setCenterSentPoem(null);
    setReceivingBy(null);

    if (p1RearrangeRequestedRef.current || p2RearrangeRequestedRef.current) {
      enterRearrangingPhase();
    } else {
      setPhase('playing');
      phaseRef.current = 'playing';
      showBanner('Carta colocada • Pulsa "Listo, siguiente lectura"', 'neutral');
    }
  };

  const renderScaledDraggedMiniCard = (poem: Poem, rotate180: boolean) => (
    <div className="relative w-12 h-[4.25rem] sm:w-[3.4rem] sm:h-[4.8rem] flex items-center justify-center overflow-visible">
      <div
        style={{
          transform: `scale(0.56) ${rotate180 ? 'rotate(180deg)' : ''}`,
          transformOrigin: 'center center',
        }}
        className="w-[5.2rem] h-[7.4rem] sm:w-[5.8rem] sm:h-[8.3rem] shrink-0"
      >
        <TorifudaCard poem={poem} size="board" isHighlighted={true} />
      </div>
    </div>
  );

  // Renderiza la cuadrícula 3x16 de cada jugador
  const renderFieldGrid = (slots: (Poem | null)[], owner: LocalPlayer) => {
    const canRearrange =
      phase === 'draft' ||
      (phase === 'rearranging' && rearrangingPlayers.includes(owner));
    const canSend = phase === 'sending' && sendingBy === owner;
    const isPlacingSingleCard =
      (phase === 'draft' && draftTurn === owner && pendingPlacementPoem !== null) ||
      (phase === 'receiving' && receivingBy === owner && centerSentPoem !== null);

    // En local, J2 (arriba) ve sus cartas al derecho (rotate-180 desde la vista de J1).
    // Cada jugador puede pulsar su propio botón "Rotar tablero" para ver las del rival al derecho.
    const isCardOpponentRotated =
      owner === 'p2' ? !rotateP2ForP1 : rotateP1ForP2;

    return (
      <div
        ref={owner === 'p1' ? p1BoardRef : p2BoardRef}
        className="grid grid-cols-16 grid-rows-3 gap-0.5 sm:gap-1 w-full h-full"
      >
        {slots.map((poem, idx) => {
          const isSlotHovered =
            dragSource !== null &&
            hoveredSlot?.owner === owner &&
            hoveredSlot.index === idx;
          const isBeingDragged =
            dragSource?.type === 'slot' &&
            dragSource.owner === owner &&
            dragSource.slotIndex === idx;
          const activeFlash =
            poem && cardFlash?.poemId === poem.id ? cardFlash.color : null;

          if (!poem) {
            return (
              <div
                key={`empty-${owner}-${idx}`}
                ref={(el) => {
                  if (owner === 'p1') p1SlotRefs.current[idx] = el;
                  else p2SlotRefs.current[idx] = el;
                }}
                onClick={() => {
                  if (phase === 'draft' && draftTurn === owner && pendingPlacementPoem) {
                    placePendingCardAtSlot(owner, idx);
                  } else if (phase === 'receiving' && receivingBy === owner && centerSentPoem) {
                    placeIncomingCardAtSlot(owner, idx);
                  }
                }}
                className={`w-full h-full rounded-[3px] border transition-colors ${
                  isPlacingSingleCard || canRearrange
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
              ref={(el) => {
                if (owner === 'p1') p1SlotRefs.current[idx] = el;
                else p2SlotRefs.current[idx] = el;
              }}
              onMouseEnter={(e) => {
                if (!dragSource && !takenCardModal && !tapClaim && !longPressTriggeredRef.current) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setHoveredPreview((prev) => {
                    if (prev?.source === 'touch') return prev;
                    return { poem, rect, owner, source: 'hover' };
                  });
                }
              }}
              onMouseLeave={() => {
                if (longPressTriggeredRef.current) return;
                cancelLongPress();
                setHoveredPreview(null);
              }}
              onClick={() => {
                if (longPressTriggeredRef.current) {
                  longPressTriggeredRef.current = false;
                  return;
                }
                if (phase === 'draft' && draftTurn === owner && pendingPlacementPoem) {
                  placePendingCardAtSlot(owner, idx);
                }
              }}
              onPointerDown={(e) => {
                if (e.pointerType !== 'mouse' && !dragSource && !takenCardModal && !tapClaim) {
                  longPressTriggeredRef.current = false;
                  const rect = e.currentTarget.getBoundingClientRect();
                  cancelLongPress();
                  longPressTimerRef.current = window.setTimeout(() => {
                    longPressTriggeredRef.current = true;
                    setHoveredPreview({ poem, rect, owner, source: 'touch' });
                  }, 350);
                }

                if (canRearrange || canSend) {
                  handleStartDragSlot(e, owner, idx, poem);
                }
              }}
              onPointerMove={(e) => {
                if (dragSource) cancelLongPress();
                handleBoardPointerMove(e);
              }}
              onPointerUp={(e) => {
                cancelLongPress();
                if (longPressTriggeredRef.current) setHoveredPreview(null);
                handleBoardPointerUp(e);
              }}
              onPointerCancel={() => {
                cancelLongPress();
                setHoveredPreview(null);
                longPressTriggeredRef.current = false;
              }}
              style={{
                touchAction: canRearrange || canSend ? 'none' : 'manipulation',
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
                canRearrange || canSend ? 'cursor-grab active:cursor-grabbing' : ''
              } ${canSend ? 'ring-2 ring-amber-500 rounded-[3px]' : ''}`}
            >
              <TorifudaCard
                poem={poem}
                size="board"
                isOpponent={isCardOpponentRotated}
                isHighlighted={highlightedId === poem.id || activeFlash !== null}
                onClick={
                  phase === 'playing' &&
                  !roundResolved &&
                  !isFlashing &&
                  !takenCardModal &&
                  !tapClaim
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
        {renderScaledDraggedMiniCard(dragSource.poem, dragSource.owner === 'p2')}
      </div>
    );
  };

  const renderHoveredPreviewCard = () => {
    if (!hoveredPreview || dragSource || takenCardModal || tapClaim) return null;

    const cardW = 192;
    const cardH = 256;
    const margin = 12;

    let left: number;
    let top: number;

    if (hoveredPreview.source === 'touch') {
      left = (window.innerWidth - cardW) / 2;
      const targetCenterY =
        hoveredPreview.owner === 'p1'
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

    const rotateForViewer =
      hoveredPreview.owner === 'p2' ? !rotateP2ForP1 : rotateP1ForP2;

    return (
      <div
        style={{ left: `${left}px`, top: `${top}px` }}
        className="fixed z-50 pointer-events-none drop-shadow-2xl transition-opacity duration-100"
      >
        <TorifudaCard
          poem={hoveredPreview.poem}
          size="normal"
          isOpponent={rotateForViewer}
        />
      </div>
    );
  };

  // Micro-modal enfrentado: ¿Quién tocó primero?
  const renderTapClaimModal = () => {
    if (!tapClaim) return null;
    return (
      <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex flex-col items-center justify-between py-10 px-4">
        <button
          type="button"
          onClick={() => resolveTapClaim('p2')}
          className="rotate-180 w-full max-w-sm py-5 rounded-2xl bg-sky-700 hover:bg-sky-600 text-white font-black text-xl shadow-2xl border-2 border-sky-200/70 cursor-pointer active:scale-95 transition"
        >
          ✋ ¡La toqué yo! (Jugador 2)
        </button>

        <div className="bg-[#fcf8ee] px-6 py-4 rounded-2xl border-2 border-stone-500 shadow-xl text-center">
          <p className="font-es text-lg font-bold text-stone-900">
            ¿Quién tocó la carta primero?
          </p>
        </div>

        <button
          type="button"
          onClick={() => resolveTapClaim('p1')}
          className="w-full max-w-sm py-5 rounded-2xl bg-emerald-700 hover:bg-emerald-600 text-white font-black text-xl shadow-2xl border-2 border-emerald-200/70 cursor-pointer active:scale-95 transition"
        >
          ✋ ¡La toqué yo! (Jugador 1)
        </button>
      </div>
    );
  };

  const renderTakenCardModal = () => {
    if (!takenCardModal) return null;
    const { poem, taker, title } = takenCardModal;
    const isJP = poem.deck === 'jp';
    const isRefPoem = poem.deck === 'ref';

    const renderPanel = (viewer: LocalPlayer) => {
      const isReady = viewer === 'p1' ? p1ModalReady : p2ModalReady;
      const otherLabel = viewer === 'p1' ? 'J2' : 'J1';

      return (
        <div
          className={`flex-1 min-w-0 bg-[#fcf8ee] rounded-2xl border-2 border-stone-500/50 shadow-2xl p-4 sm:p-5 flex flex-col gap-3 max-h-[88vh] overflow-y-auto ${
            viewer === 'p2' ? 'rotate-180' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-stone-300 pb-2">
            <div>
              <span
                className={`inline-block text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded mb-1 ${
                  taker === 'p1'
                    ? 'bg-emerald-800 text-white'
                    : 'bg-sky-800 text-white'
                }`}
              >
                Punto para {getLabel(taker)}
              </span>
              <h3 className="font-es text-base sm:text-lg font-bold text-stone-900 leading-tight">
                {title}
              </h3>
            </div>
            <span className="text-[11px] font-bold text-stone-500 shrink-0">
              #{String(poem.number).padStart(3, '0')}
            </span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <div
              onClick={() => setIsModalFlipped((prev) => !prev)}
              className="cursor-pointer transition-transform hover:scale-[1.02]"
            >
              {!isModalFlipped ? (
                <TorifudaCard
                  poem={poem}
                  size="normal"
                  showKimariji={true}
                  showRomaji={isJP}
                />
              ) : (
                <div
                  className={`w-48 h-64 rounded-[3px] bg-washi text-stone-900 p-3 flex flex-col justify-between shadow-md ${deckTheme.frame}`}
                >
                  <div className={`text-center border-b pb-1 ${deckTheme.divider}`}>
                    <span className="text-[9px] font-bold uppercase tracking-wider text-stone-600">
                      {isRefPoem ? 'Primera mitad' : 'Kami-no-ku'}
                    </span>
                  </div>
                  <div className="my-auto flex flex-col items-center justify-center text-center gap-1.5 px-1">
                    {poem.kamiNoKu.lines.map((line, i) => (
                      <p
                        key={i}
                        className={
                          isJP
                            ? 'font-jp text-lg font-bold text-stone-900 leading-snug'
                            : 'font-es text-sm font-semibold text-stone-900 leading-snug'
                        }
                      >
                        {line}
                      </p>
                    ))}
                    {isJP && poem.kamiNoKu.romaji && (
                      <p className="text-[10px] text-emerald-950/80 mt-1">
                        {poem.kamiNoKu.romaji}
                      </p>
                    )}
                  </div>
                  <div className={`text-center border-t pt-1 text-[9px] italic text-stone-600 ${deckTheme.divider}`}>
                    Pulsa para volver
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setIsModalFlipped((prev) => !prev)}
              className="px-3 py-1 rounded-lg bg-stone-200 hover:bg-stone-300 text-stone-800 text-[11px] font-bold cursor-pointer transition"
            >
              {isModalFlipped ? '↺ Ver segunda mitad' : '↻ Girar carta'}
            </button>
          </div>

          <div className="flex flex-col gap-2 text-xs">
            <div className="bg-stone-200/60 rounded-lg p-2.5 border border-stone-300/70">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-500">
                {isRefPoem ? 'Origen' : 'Autor'}
              </span>
              <p className="font-es font-bold text-stone-900">
                {poem.author.name}
                {poem.author.nativeName ? ` (${poem.author.nativeName})` : ''}
              </p>
            </div>

            <div className="bg-stone-200/60 rounded-lg p-2.5 border border-stone-300/70">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-500">
                Kimariji
              </span>
              <p className={`font-bold ${deckTheme.kimarijiText}`}>
                {isJP ? poem.kimariji.text : poem.kimariji.display}
              </p>
            </div>

            {poem.notes && (
              <div className="bg-amber-50/90 rounded-lg p-2.5 border border-amber-200/90">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-900">
                  {isRefPoem ? 'Significado' : 'Contexto'}
                </span>
                <p className="text-stone-800 leading-snug mt-0.5">{poem.notes}</p>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={isReady}
            onClick={() => handlePlayerModalContinue(viewer)}
            className={`mt-auto w-full py-2.5 rounded-xl text-white font-bold text-sm shadow-lg transition ${
              isReady
                ? 'bg-emerald-700 cursor-default'
                : `${deckTheme.btn} cursor-pointer active:scale-95`
            }`}
          >
            {isReady ? `✓ Listo (esperando a ${otherLabel})` : 'Continuar →'}
          </button>
        </div>
      );
    };

    return (
      <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4">
        <div className="w-full max-w-5xl flex flex-row items-stretch gap-3 sm:gap-5">
          {renderPanel('p1')}
          {renderPanel('p2')}
        </div>
      </div>
    );
  };

  // --- PANTALLA 1: CONFIGURACIÓN ---
  if (phase === 'setup') {
    return (
      <section className="flex-1 flex items-center justify-center px-4 overflow-hidden">
        <div className="w-full max-w-xl bg-[#fcf8ee]/95 backdrop-blur-sm rounded-2xl border-2 border-stone-400/40 shadow-xl p-5 sm:p-7 flex flex-col gap-4">
          <div className="text-center">
            <h2 className="font-es text-2xl sm:text-3xl font-bold text-stone-900">
              Multijugador Local (2 Jugadores)
            </h2>
            <p className="text-xs sm:text-sm text-stone-600 mt-1">
              Coloca la tablet plana entre ambos jugadores. El tablero superior está orientado para el Jugador 2.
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

          <div className="flex gap-2 mt-1">
            <button
              type="button"
              onClick={onExit}
              className="px-4 py-3.5 rounded-xl bg-stone-300 hover:bg-stone-400 text-stone-900 font-bold text-sm cursor-pointer transition"
            >
              ← Volver
            </button>
            <button
              type="button"
              onClick={startDraftPhase}
              className={`flex-1 py-3.5 rounded-xl text-white font-bold text-base shadow-lg transition cursor-pointer active:scale-95 ${deckTheme.btn}`}
            >
              Preparar Tatami 3×16 →
            </button>
          </div>
        </div>
      </section>
    );
  }

  // --- PANTALLA 2: DRAFT ALTERNO ---
  if (phase === 'draft') {
    return (
      <section className="flex-1 flex flex-col justify-between max-w-[96rem] w-full mx-auto px-2 sm:px-4 py-1 overflow-hidden">
        {renderFloatingDraggedCard()}
        {renderHoveredPreviewCard()}

        {/* Tablero J2 arriba */}
        <div className="relative z-10 h-[31vh] flex flex-col justify-center shrink-0 bg-stone-900/5 p-1 rounded-xl border border-stone-500/25">
          {renderFieldGrid(p2Slots, 'p2')}
        </div>

        {/* Zona central de cartas boca abajo o carta a colocar */}
        <div className="relative flex-1 min-h-0 my-1 rounded-xl border border-stone-500/20 bg-[#fcf8ee]/80 flex items-center justify-between px-3 gap-2">
          <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-stone-800 text-amber-100 shrink-0">
            J1: {activeP1Cards.length}/{cardsPerSide} • J2: {activeP2Cards.length}/{cardsPerSide}
          </span>

          {pendingPlacementPoem ? (
            <div className="flex items-center gap-3">
              <div
                onPointerDown={(e) =>
                  handleStartDragFloatingCard(e, 'pending', draftTurn, pendingPlacementPoem)
                }
                onPointerMove={handleBoardPointerMove}
                onPointerUp={handleBoardPointerUp}
                style={{ touchAction: 'none' }}
                className={`w-16 h-[5.75rem] sm:w-20 sm:h-[7.2rem] cursor-grab active:cursor-grabbing shrink-0 shadow-xl ${
                  draftTurn === 'p2' ? 'rotate-180' : ''
                } ${dragSource?.type === 'pending' ? 'opacity-25' : 'opacity-100'}`}
              >
                <TorifudaCard poem={pendingPlacementPoem} size="board" isHighlighted={true} />
              </div>
              <span className="text-xs font-bold text-stone-900 max-w-[160px]">
                {getLabel(draftTurn)}: arrástrala a tu tablero
              </span>
            </div>
          ) : (
            <div className="relative flex-1 h-full">
              {draftPool.map((item, idx) => {
                if (item.takenBy !== null) return null;
                return (
                  <button
                    key={item.poem.id}
                    type="button"
                    onClick={() => handlePickDraftCard(idx)}
                    style={{
                      left: `${item.leftPct}%`,
                      top: `${item.topPct}%`,
                      transform: `translate(-50%, -50%) rotate(${item.tiltDeg}deg)`,
                      zIndex: item.zIndex,
                    }}
                    className="absolute w-9 h-12 sm:w-12 sm:h-16 rounded-[3px] karuta-back-green hover:scale-125 hover:!z-40 cursor-pointer flex items-center justify-center shadow-md"
                  >
                    <span className="font-jp text-amber-100/80 text-xs font-bold select-none">
                      歌
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={handleQuickDeal}
            className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer shrink-0 transition"
          >
            ⚡ Reparto rápido
          </button>
        </div>

        {/* Tablero J1 abajo */}
        <div className="relative z-10 h-[31vh] flex flex-col justify-center shrink-0 bg-stone-900/5 p-1 rounded-xl border border-stone-500/25">
          {renderFieldGrid(p1Slots, 'p1')}
        </div>
      </section>
    );
  }

  // --- PANTALLA 3: TABLERO DE PARTIDA LOCAL ---
  const showCenterReadyButton =
    !takenCardModal &&
    !tapClaim &&
    !showRearrangeAlert &&
    !isPlayingAudio &&
    !isFlashing &&
    ((phase === 'playing' && roundResolved) || phase === 'rearranging');

  const renderFinishedBannerFor = (viewer: LocalPlayer) => {
    if (!winner) return null;
    const isWinner = winner === viewer;
    const other = getOther(viewer);
    const iRequested = rematchRequestedBy === viewer;
    const otherRequested = rematchRequestedBy === other;

    return (
      <div
        className={`flex items-center gap-2 sm:gap-3 bg-[#fcf8ee] px-4 py-1.5 rounded-xl border-2 border-stone-800 shadow-lg ${
          viewer === 'p2' ? 'rotate-180' : ''
        }`}
      >
        <span
          className={`text-xs sm:text-sm font-extrabold ${
            isWinner ? 'text-emerald-800' : 'text-rose-800'
          }`}
        >
          {isWinner ? '🏆 ¡Victoria!' : '😔 Derrota'}
        </span>

        {rematchRequestedBy === null ? (
          <button
            type="button"
            onClick={() => setRematchRequestedBy(viewer)}
            className={`px-3 py-1 rounded-lg text-white text-xs font-bold cursor-pointer transition active:scale-95 ${deckTheme.btnSolid}`}
          >
            Revancha
          </button>
        ) : iRequested ? (
          <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-[11px] font-bold">
            ⏳ Esperando respuesta...
          </span>
        ) : otherRequested ? (
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-stone-800">
              ¿Revancha?
            </span>
            <button
              type="button"
              onClick={startDraftPhase}
              className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-bold cursor-pointer transition"
            >
              Sí
            </button>
            <button
              type="button"
              onClick={() => {
                clearTimers();
                stopAudio();
                onExit();
              }}
              className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-[11px] font-bold cursor-pointer transition"
            >
              No
            </button>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <section className="relative flex-1 flex flex-col justify-between max-w-[96rem] w-full mx-auto px-2 sm:px-4 py-1 overflow-hidden">
      {renderFloatingDraggedCard()}
      {renderHoveredPreviewCard()}
      {renderTapClaimModal()}
      {renderTakenCardModal()}

      {showRearrangeAlert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center pointer-events-none bg-stone-950/35 backdrop-blur-[1px]">
          <div className="bg-[#fcf8ee] border-4 border-amber-600 px-8 py-6 rounded-3xl shadow-2xl text-center animate-bounce mx-4">
            <span className="block text-2xl sm:text-4xl font-black text-stone-900 tracking-tight">
              🔄 ¡Tiempo de cambios!
            </span>
          </div>
        </div>
      )}

      {/* BARRA DE JUGADOR 2 (ARRIBA, ROTADA 180°, SIN SALTAR NI SALIR) */}
      <div className="rotate-180 flex flex-wrap items-center justify-between gap-2 px-3 py-1 bg-[#fcf8ee]/95 rounded-lg border border-stone-400/40 text-xs shrink-0">
        <span className="font-bold text-stone-900">
          J2: <strong>{activeP2Cards.length}</strong> cartas • Faltas: <strong>{p2Otetsuki}</strong>
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setRotateP1ForP2((prev) => !prev)}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition ${
              rotateP1ForP2
                ? 'bg-sky-700 text-white'
                : 'bg-stone-700 hover:bg-stone-600 text-amber-50'
            }`}
          >
            {rotateP1ForP2 ? '↻ Vista normal' : '↺ Rotar tablero'}
          </button>

          {phase === 'playing' && (
            <button
              type="button"
              disabled={p2RearrangesLeft === 0 || p2RearrangeRequested}
              onClick={() => handleRequestRearrange('p2')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                p2RearrangeRequested
                  ? 'bg-amber-500 text-stone-950 cursor-default'
                  : p2RearrangesLeft === 0
                  ? 'bg-stone-300 text-stone-500 cursor-not-allowed'
                  : 'bg-amber-700 hover:bg-amber-600 text-white cursor-pointer'
              }`}
            >
              {p2RearrangeRequested ? '⏳ Pedido' : `🔄 Cambio (${p2RearrangesLeft})`}
            </button>
          )}
        </div>
      </div>

      {/* CAMPO DE JUGADOR 2 (3x16) */}
      <div className="relative z-10 flex-1 min-h-0 py-1">
        {renderFieldGrid(p2Slots, 'p2')}
      </div>

      {/* FRANJA CENTRAL DEL TATAMI */}
      <div className="relative z-30 h-20 sm:h-24 flex items-center justify-center shrink-0 my-0.5">
        {phase === 'sending' && sendingBy ? (
          <div
            ref={dropZoneRef}
            className={`w-full max-w-xl h-12 rounded-xl border-2 border-dashed flex items-center justify-center px-4 text-xs sm:text-sm font-bold transition-all ${
              isOverDropZone
                ? 'border-emerald-500 bg-emerald-700 text-white scale-105 shadow-lg'
                : 'border-amber-700 bg-amber-100/95 text-amber-950 animate-pulse'
            }`}
          >
            {isOverDropZone
              ? '¡Suelta aquí la carta para enviarla!'
              : `${getLabel(sendingBy)}: arrastra aquí una carta de tu campo para enviarla`}
          </div>
        ) : phase === 'receiving' && receivingBy && centerSentPoem ? (
          <div
            className={`flex items-center gap-4 bg-[#fcf8ee]/95 px-4 py-1.5 rounded-2xl border-2 border-rose-700 shadow-2xl ${
              receivingBy === 'p2' ? 'rotate-180' : ''
            }`}
          >
            <div
              onPointerDown={(e) =>
                handleStartDragFloatingCard(e, 'incoming', receivingBy, centerSentPoem)
              }
              onPointerMove={handleBoardPointerMove}
              onPointerUp={handleBoardPointerUp}
              style={{ touchAction: 'none' }}
              className={`w-16 h-[5.75rem] sm:w-20 sm:h-[7.2rem] cursor-grab active:cursor-grabbing shrink-0 shadow-xl ${
                dragSource?.type === 'incoming' ? 'opacity-25' : 'opacity-100'
              }`}
            >
              <TorifudaCard poem={centerSentPoem} size="board" isHighlighted={true} />
            </div>
            <div className="text-left">
              <span className="block text-xs font-extrabold text-rose-900 uppercase">
                Carta para {getLabel(receivingBy)}
              </span>
              <span className="block text-xs text-stone-700 font-medium">
                Arrástrala a un hueco libre de tu tablero
              </span>
            </div>
          </div>
        ) : phase === 'memorize' ? (
          <button
            type="button"
            onClick={beginMatchPlay}
            className="px-7 py-3 rounded-2xl bg-emerald-800 hover:bg-emerald-700 text-white text-base sm:text-lg font-black shadow-xl cursor-pointer transition-transform hover:scale-105 active:scale-95"
          >
            Listo para comenzar ▶
          </button>
        ) : phase === 'finished' && winner ? (
          <div className="flex flex-col items-center justify-center gap-1.5 w-full">
            {renderFinishedBannerFor('p2')}
            {renderFinishedBannerFor('p1')}
          </div>
        ) : showCenterReadyButton ? (
          <div className="flex flex-col items-center justify-center gap-1.5 w-full">
            <button
              type="button"
              disabled={p2ReadyNext}
              onClick={() => handlePlayerReadyNext('p2')}
              className={`rotate-180 px-6 py-1.5 sm:px-8 sm:py-2 rounded-xl text-sm sm:text-base font-black tracking-wide shadow-md border-2 transition-transform flex items-center gap-2 ${
                p2ReadyNext
                  ? 'bg-emerald-700 border-emerald-200/70 text-white cursor-default'
                  : 'bg-[#b91c1c] hover:bg-[#991b1b] border-red-200/60 text-white cursor-pointer hover:scale-105 active:scale-95'
              }`}
            >
              <span>
                {p2ReadyNext
                  ? '✓ J2 listo (esperando a J1)'
                  : 'Listo, siguiente lectura (J2)'}
              </span>
              {!p2ReadyNext && <span>▶</span>}
            </button>

            <button
              type="button"
              disabled={p1ReadyNext}
              onClick={() => handlePlayerReadyNext('p1')}
              className={`px-6 py-1.5 sm:px-8 sm:py-2 rounded-xl text-sm sm:text-base font-black tracking-wide shadow-md border-2 transition-transform flex items-center gap-2 ${
                p1ReadyNext
                  ? 'bg-emerald-700 border-emerald-200/70 text-white cursor-default'
                  : 'bg-[#b91c1c] hover:bg-[#991b1b] border-red-200/60 text-white cursor-pointer hover:scale-105 active:scale-95'
              }`}
            >
              <span>
                {p1ReadyNext
                  ? '✓ J1 listo (esperando a J2)'
                  : 'Listo, siguiente lectura (J1)'}
              </span>
              {!p1ReadyNext && <span>▶</span>}
            </button>
          </div>
        ) : (
          <div className="w-full flex items-center justify-center gap-3 px-2">
            <div className="h-[2px] flex-1 bg-stone-700/25" />
            <div className="flex flex-col items-center gap-1">
              <span
                className={`rotate-180 px-3 py-0.5 rounded-lg text-[11px] sm:text-xs font-bold uppercase tracking-wider text-center flex items-center gap-2 ${
                  bannerTone === 'good'
                    ? 'bg-emerald-800 text-white'
                    : bannerTone === 'bad'
                    ? 'bg-rose-800 text-white'
                    : bannerTone === 'warn'
                    ? 'bg-amber-600 text-white'
                    : 'text-stone-700/90'
                }`}
              >
                {readingDeck.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-black/15 text-[10px] font-extrabold shrink-0">
                    {readingIndex + 1}/{readingDeck.length}
                  </span>
                )}
                <span>
                  {bannerMessage || (isPlayingAudio ? '🔊 Escuchando recitación...' : 'Línea central')}
                </span>
              </span>
              <span
                className={`px-3 py-0.5 rounded-lg text-[11px] sm:text-xs font-bold uppercase tracking-wider text-center flex items-center gap-2 ${
                  bannerTone === 'good'
                    ? 'bg-emerald-800 text-white'
                    : bannerTone === 'bad'
                    ? 'bg-rose-800 text-white'
                    : bannerTone === 'warn'
                    ? 'bg-amber-600 text-white'
                    : 'text-stone-700/90'
                }`}
              >
                {readingDeck.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-black/15 text-[10px] font-extrabold shrink-0">
                    {readingIndex + 1}/{readingDeck.length}
                  </span>
                )}
                <span>
                  {bannerMessage || (isPlayingAudio ? '🔊 Escuchando recitación...' : 'Línea central')}
                </span>
              </span>
            </div>
            <div className="h-[2px] flex-1 bg-stone-700/25" />
          </div>
        )}
      </div>

      {/* CAMPO DE JUGADOR 1 / HOST (3x16) */}
      <div className="relative z-10 flex-1 min-h-0 py-1">
        {renderFieldGrid(p1Slots, 'p1')}
      </div>

      {/* BARRA DE JUGADOR 1 / HOST (ABAJO: incluye Saltar audio y Salir) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1 bg-[#fcf8ee]/95 rounded-lg border border-stone-400/40 text-xs shrink-0">
        <span className="font-bold text-stone-900">
          J1 (Host): <strong>{activeP1Cards.length}</strong> cartas • Faltas: <strong>{p1Otetsuki}</strong>
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setRotateP2ForP1((prev) => !prev)}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition ${
              rotateP2ForP1
                ? 'bg-sky-700 text-white'
                : 'bg-stone-700 hover:bg-stone-600 text-amber-50'
            }`}
          >
            {rotateP2ForP1 ? '↻ Vista normal' : '↺ Rotar tablero'}
          </button>

          {phase === 'playing' && isPlayingAudio && (
            <button
              type="button"
              onClick={handleSkipAudio}
              className="px-2.5 py-1 rounded-lg bg-sky-800 hover:bg-sky-700 text-white text-xs font-bold cursor-pointer transition"
            >
              ⏭ Saltar audio
            </button>
          )}

          {phase === 'playing' && (
            <button
              type="button"
              disabled={p1RearrangesLeft === 0 || p1RearrangeRequested}
              onClick={() => handleRequestRearrange('p1')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                p1RearrangeRequested
                  ? 'bg-amber-500 text-stone-950 cursor-default'
                  : p1RearrangesLeft === 0
                  ? 'bg-stone-300 text-stone-500 cursor-not-allowed'
                  : 'bg-amber-700 hover:bg-amber-600 text-white cursor-pointer'
              }`}
            >
              {p1RearrangeRequested ? '⏳ Pedido' : `🔄 Cambio (${p1RearrangesLeft})`}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              clearTimers();
              stopAudio();
              onExit();
            }}
            className="px-2.5 py-1 rounded-lg bg-stone-300 hover:bg-stone-400 text-stone-800 text-xs font-bold cursor-pointer"
          >
            Salir
          </button>
        </div>
      </div>
    </section>
  );
}