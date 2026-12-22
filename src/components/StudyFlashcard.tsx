import { useState, useEffect, useRef, useCallback } from 'react';
import type { Poem } from '../types/karuta';
import { TorifudaCard } from './TorifudaCard';

export type AnkiRating = 1 | 2 | 3 | 4;

interface StudyFlashcardProps {
  poem: Poem;
  currentRating?: AnkiRating;
  intervalLabels: Record<AnkiRating, string>;
  showDrawers?: boolean;
  onRate: (poemId: string, rating: AnkiRating) => void;
  onNext?: () => void;
}

const DRAWERS: {
  rating: AnkiRating;
  label: string;
  sublabel: string;
  bgClass: string;
  activeClass: string;
}[] = [
  {
    rating: 1,
    label: 'Otra vez',
    sublabel: 'Cajón 1',
    bgClass: 'border-rose-900 bg-rose-950/95 text-rose-50',
    activeClass: 'ring-4 ring-rose-400 -translate-y-1 bg-rose-800',
  },
  {
    rating: 2,
    label: 'Difícil',
    sublabel: 'Cajón 2',
    bgClass: 'border-amber-900 bg-amber-900/95 text-amber-50',
    activeClass: 'ring-4 ring-amber-400 -translate-y-1 bg-amber-700',
  },
  {
    rating: 3,
    label: 'Bien',
    sublabel: 'Cajón 3',
    bgClass: 'border-emerald-950 bg-emerald-900/95 text-emerald-50',
    activeClass: 'ring-4 ring-emerald-400 -translate-y-1 bg-emerald-700',
  },
  {
    rating: 4,
    label: 'Fácil',
    sublabel: 'Cajón 4',
    bgClass: 'border-sky-950 bg-sky-900/95 text-sky-50',
    activeClass: 'ring-4 ring-sky-400 -translate-y-1 bg-sky-700',
  },
];

export function StudyFlashcard({
  poem,
  currentRating,
  intervalLabels,
  showDrawers = true,
  onRate,
  onNext,
}: StudyFlashcardProps) {
  const [isFlipped, setIsFlipped] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);

  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [hoveredDrawer, setHoveredDrawer] = useState<AnkiRating | null>(null);

  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const hasDraggedRef = useRef(false);
  const drawerRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const isJapanese = poem.deck === 'jp';
  const isRef = poem.deck === 'ref';

  const theme = isJapanese
    ? {
        frame: 'karuta-frame-jp',
        border: 'border-emerald-900/35',
        divider: 'border-emerald-900/20',
        badge: 'bg-emerald-900/10 text-emerald-950',
        label: 'text-emerald-900/80',
        hint: 'text-emerald-900',
        button: 'bg-[#1b6b3a] hover:bg-[#14522c]',
        notesTitle: 'Traducción y sentido',
      }
    : isRef
    ? {
        frame: 'karuta-frame-ref',
        border: 'border-[#b5892e]/50',
        divider: 'border-[#b5892e]/30',
        badge: 'bg-amber-900/10 text-[#6e5013]',
        label: 'text-[#8a651a]',
        hint: 'text-[#8a651a]',
        button: 'bg-[#b5892e] hover:bg-[#967022]',
        notesTitle: 'Significado popular',
      }
    : {
        frame: 'karuta-frame-es',
        border: 'border-red-900/35',
        divider: 'border-red-900/20',
        badge: 'bg-red-900/10 text-red-950',
        label: 'text-red-900/80',
        hint: 'text-red-900',
        button: 'bg-[#8b1e24] hover:bg-[#6e161b]',
        notesTitle: 'Contexto literario',
      };

  const jpKamiKanaLines = isJapanese
    ? poem.kamiNoKu.kana
      ? poem.kamiNoKu.kana.split(' ')
      : poem.kamiNoKu.lines
    : [];

  const stopAudio = useCallback((e?: React.MouseEvent | React.PointerEvent) => {
    e?.stopPropagation();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  const playAudio = useCallback((e?: React.MouseEvent | React.PointerEvent) => {
    e?.stopPropagation();
    stopAudio();

    const audio = new Audio(poem.audio.src);
    audioRef.current = audio;
    setIsPlaying(true);

    audio.onended = () => setIsPlaying(false);
    audio.onerror = () => setIsPlaying(false);
    audio.play().catch(() => setIsPlaying(false));
  }, [poem.audio.src, stopAudio]);

  const skipToSecondReading = (e?: React.MouseEvent | React.PointerEvent) => {
    e?.stopPropagation();
    const audio = audioRef.current;
    if (!audio) return;

    const totalSec =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : (poem.audio.durationMs || 18000) / 1000;

    // La segunda lectura comienza justo tras la pausa central (~48% del audio)
    audio.currentTime = totalSec * 0.48;
    if (audio.paused) {
      audio.play().catch(() => setIsPlaying(false));
    }
  };

  // Detener el audio al desmontar el componente (por ejemplo, al cambiar de carta o pulsar "← Modos")
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
        audioRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        setIsFlipped((prev) => !prev);
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        playAudio();
      } else if (e.key.toLowerCase() === 's' && isPlaying) {
        e.preventDefault();
        stopAudio();
      } else if (isFlipped && showDrawers && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        onRate(poem.id, Number(e.key) as AnkiRating);
      } else if (isFlipped && !showDrawers && (e.key === 'Enter' || e.key === 'ArrowRight')) {
        e.preventDefault();
        onNext?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFlipped, isPlaying, showDrawers, poem.id, onRate, onNext, playAudio, stopAudio]);

  const detectHoveredDrawer = (clientX: number, clientY: number): AnkiRating | null => {
    for (const drawer of DRAWERS) {
      const el = drawerRefs.current[drawer.rating];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (
        clientX >= rect.left - 12 &&
        clientX <= rect.right + 12 &&
        clientY >= rect.top - 16 &&
        clientY <= rect.bottom + 12
      ) {
        return drawer.rating;
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    hasDraggedRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;

    if (!hasDraggedRef.current && Math.hypot(dx, dy) > 8) {
      hasDraggedRef.current = true;
      if (isFlipped && showDrawers) {
        setIsDragging(true);
      }
    }

    if (hasDraggedRef.current && isFlipped && showDrawers) {
      setDragOffset({ x: dx, y: dy });
      setHoveredDrawer(detectHoveredDrawer(e.clientX, e.clientY));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    e.currentTarget.releasePointerCapture(e.pointerId);

    const wasDrag = hasDraggedRef.current;
    dragStartRef.current = null;
    hasDraggedRef.current = false;

    if (!wasDrag) {
      setIsFlipped((prev) => !prev);
      return;
    }

    if (isFlipped && showDrawers && isDragging) {
      const targetDrawer = detectHoveredDrawer(e.clientX, e.clientY);
      setIsDragging(false);
      setDragOffset({ x: 0, y: 0 });
      setHoveredDrawer(null);

      if (targetDrawer) {
        onRate(poem.id, targetDrawer);
      }
    }
  };

  return (
    <div className="flex-1 flex flex-col justify-between w-full overflow-hidden">
      {/* ZONA CENTRAL: RECUADRO CONTEXTO/TRADUCCIÓN (IZQUIERDA) + CARTA CENTRADA */}
      <div className="flex-1 flex items-center justify-center w-full max-w-6xl mx-auto px-4 min-h-0">
        <div className="w-full grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-4 lg:gap-8">
          {/* Columna izquierda: Traducción (JP), Significado (REF) o Contexto (ES) visible SOLO tras girar */}
          <div className="flex justify-center md:justify-end order-2 md:order-1">
            {isFlipped && poem.notes && (
              <aside
                className={`w-full max-w-sm bg-[#fcf8ee]/95 backdrop-blur-sm border-2 rounded-xl p-4 sm:p-5 shadow-lg text-stone-800 ${theme.border}`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span
                    className={`block text-[11px] font-bold uppercase tracking-widest ${theme.label}`}
                  >
                    {theme.notesTitle}
                  </span>

                  <div className="flex items-center gap-1">
                    {!isPlaying ? (
                      <button
                        type="button"
                        onClick={playAudio}
                        title="Repetir audio (tecla R)"
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold text-white cursor-pointer transition ${theme.button}`}
                      >
                        ▶ Repetir
                      </button>
                    ) : (
                      <>
                        {isJapanese && (
                          <button
                            type="button"
                            onClick={skipToSecondReading}
                            title="Saltar a la 2.ª lectura"
                            className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-700 hover:bg-amber-600 text-white cursor-pointer transition"
                          >
                            ⏭ 2.ª
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={stopAudio}
                          title="Detener audio (tecla S)"
                          className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-stone-700 hover:bg-stone-600 text-white cursor-pointer transition"
                        >
                          ⏹
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <p className="font-es text-lg sm:text-xl leading-relaxed text-stone-900">
                  {poem.notes}
                </p>
                {!isRef && poem.author.work && (
                  <p className="mt-2 text-xs font-semibold text-red-950/80">
                    Obra: {poem.author.work}
                  </p>
                )}
              </aside>
            )}
          </div>

          {/* Columna central: Carta reversible y arrastrable */}
          <div className="flex justify-center order-1 md:order-2">
            <div
              lang={isJapanese ? 'ja' : 'es'}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              style={{
                transform: isDragging
                  ? `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) rotate(${dragOffset.x * 0.04}deg) scale(0.8)`
                  : 'translate3d(0, 0, 0)',
                touchAction: 'none',
              }}
              className={`perspective-1000 w-72 h-[23.5rem] sm:w-80 sm:h-[26rem] cursor-pointer select-none z-30 ${
                isDragging ? 'transition-none shadow-2xl' : 'transition-transform duration-300'
              }`}
            >
              <div
                className={`relative w-full h-full transition-transform duration-500 transform-style-3d ${
                  isFlipped ? 'rotate-y-180' : ''
                }`}
              >
                {/* CARA FRONTAL: YOMIFUDA */}
                <div
                  className={`backface-hidden absolute inset-0 rounded-[3px] bg-washi flex flex-col justify-between overflow-hidden ${theme.frame}`}
                >
                  <div className="p-3.5 pb-1 flex flex-col flex-1 justify-between overflow-hidden">
                    <div
                      className={`flex items-center justify-between gap-1.5 border-b pb-2 ${theme.divider}`}
                    >
                      <span
                        className={`text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded truncate ${theme.badge}`}
                      >
                        #{String(poem.number).padStart(3, '0')} • {isRef ? 'Inicio' : 'Kami-no-ku'}
                      </span>

                      <div className="flex items-center gap-1 shrink-0">
                        {!isPlaying ? (
                          <button
                            type="button"
                            onClick={playAudio}
                            className={`px-3 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer text-white ${theme.button}`}
                          >
                            <span>▶ Audio</span>
                          </button>
                        ) : (
                          <>
                            {isJapanese && (
                              <button
                                type="button"
                                onClick={skipToSecondReading}
                                title="Saltar a la segunda lectura"
                                className="px-2 py-1 rounded-full text-[11px] font-bold bg-amber-600 hover:bg-amber-700 text-white transition cursor-pointer"
                              >
                                ⏭ 2.ª
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={stopAudio}
                              title="Detener lectura"
                              className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-stone-800 hover:bg-stone-700 text-white transition cursor-pointer"
                            >
                              ⏹
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="my-auto flex-1 w-full flex flex-col items-center justify-center overflow-hidden py-2">
                      {isJapanese ? (
                        <div
                          style={{ writingMode: 'vertical-rl' }}
                          className="font-jp w-full h-full flex flex-col justify-center items-center gap-6 sm:gap-8 text-[26px] sm:text-[30px] font-bold tracking-[0.2em] leading-none text-stone-900 py-1"
                        >
                          {jpKamiKanaLines.map((line, i) => (
                            <p key={i} className="whitespace-nowrap">
                              {line}
                            </p>
                          ))}
                        </div>
                      ) : (
                        <div className="font-es w-full flex flex-col justify-center items-center text-center gap-3 px-1">
                          {poem.kamiNoKu.lines.map((line, i) => (
                            <p
                              key={i}
                              className="text-2xl sm:text-[27px] font-semibold leading-snug text-stone-900"
                            >
                              {line}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>

                    <div
                      className={`border-t pt-1.5 text-center flex flex-col gap-0.5 ${theme.divider}`}
                    >
                      {isJapanese && poem.kamiNoKu.romaji && (
                        <p className="text-[11px] font-medium text-stone-600 leading-tight">
                          {poem.kamiNoKu.romaji}
                        </p>
                      )}
                      <span className={`text-xs font-semibold ${theme.hint}`}>
                        Toca la carta para revelar la Torifuda ↻
                      </span>
                    </div>
                  </div>

                  {isJapanese ? (
                    <div className="w-full shrink-0">
                      <div className="h-2.5 bg-[#7a9a3b] border-t border-[#1b6b3a]/40" />
                      <div className="h-2.5 bg-[#d98a2b]" />
                    </div>
                  ) : isRef ? (
                    <div className="w-full shrink-0">
                      <div className="h-2 bg-[#8a651a]" />
                      <div className="h-2 bg-[#b5892e]" />
                    </div>
                  ) : (
                    <div className="w-full shrink-0">
                      <div className="h-2 bg-[#b5892e]" />
                      <div className="h-2 bg-[#8b1e24]" />
                    </div>
                  )}
                </div>

                {/* CARA TRASERA: SHIMO-NO-KU (TORIFUDA) */}
                <div className="backface-hidden rotate-y-180 absolute inset-0 flex flex-col items-center justify-center">
                  <TorifudaCard
                    poem={poem}
                    size="study"
                    showRomaji={true}
                    showKimariji={true}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="hidden md:block order-3" />
        </div>
      </div>

      {/* ZONA INFERIOR: CAJONES SRS O BOTÓN SIGUIENTE */}
      <div className="w-full px-3 sm:px-6 pt-2">
        {!isFlipped ? (
          <div className="max-w-xl mx-auto mb-3 text-center text-xs sm:text-sm text-stone-800 bg-white/70 py-2.5 px-4 rounded-xl border border-stone-400/30 shadow-sm">
            Escucha el recitado (<kbd className="px-1.5 py-0.5 bg-white rounded border text-xs">R</kbd>) y toca la carta (o{' '}
            <kbd className="px-1.5 py-0.5 bg-white rounded border text-xs">Espacio</kbd>) para
            girarla{showDrawers ? ' y guardarla en un cajón' : ''}.
          </div>
        ) : showDrawers ? (
          <div className="w-full">
            <p className="text-center text-[11px] font-bold uppercase tracking-widest text-stone-800 mb-1.5">
              Arrastra la carta a un cajón o pulsa 1 – 4{' '}
              {currentRating ? `• Actual: Cajón ${currentRating}` : ''}
            </p>

            <div className="grid grid-cols-4 gap-2 sm:gap-4 w-full">
              {DRAWERS.map((drawer) => {
                const isHovered = hoveredDrawer === drawer.rating;
                const isCurrent = currentRating === drawer.rating;

                return (
                  <button
                    key={drawer.rating}
                    ref={(el) => {
                      drawerRefs.current[drawer.rating] = el;
                    }}
                    type="button"
                    onClick={() => onRate(poem.id, drawer.rating)}
                    className={`
                      relative flex flex-col items-center justify-center
                      py-4 sm:py-5 px-2
                      rounded-t-2xl rounded-b-none
                      border-x-2 border-t-2 border-b-0 shadow-lg
                      transition-all duration-150 cursor-pointer
                      ${drawer.bgClass}
                      ${isHovered ? drawer.activeClass : 'hover:brightness-110'}
                      ${isCurrent && !isHovered ? 'ring-2 ring-white/85' : ''}
                    `}
                  >
                    <div className="w-12 sm:w-16 h-1.5 rounded-full bg-white/35 mb-1.5" />
                    <span className="text-base sm:text-lg font-bold leading-tight">
                      {drawer.label}
                    </span>
                    <span className="text-[11px] font-medium uppercase tracking-wider opacity-85 mt-0.5">
                      {intervalLabels[drawer.rating]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="max-w-md mx-auto mb-3">
            <button
              type="button"
              onClick={onNext}
              className={`w-full py-3.5 px-6 rounded-xl text-white font-bold text-base shadow-lg transition cursor-pointer active:scale-95 ${theme.button}`}
            >
              Siguiente carta →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}