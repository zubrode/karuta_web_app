import { useState, useEffect } from 'react';
import { allPoems } from './data/decks';
import type { DeckId } from './types/karuta';
import { StudyFlashcard, type AnkiRating } from './components/StudyFlashcard';
import { MatchBoard } from './components/MatchBoard';
import { LocalMatchBoard } from './components/LocalMatchBoard';
import { WelcomeScreen } from './components/WelcomeScreen';
import {
  type CardSRSData,
  type StudyMode,
  calculateNextSRS,
  getPreviewLabels,
  shufflePoems,
  formatIntervalLabel,
} from './utils/srsEngine';

const STORAGE_KEY = 'karuta_dual_srs_v2';
const getNow = () => Date.now();

type AppSection = 'home' | 'study' | 'match';

interface DeckCatalogItem {
  id: DeckId;
  flag: string;
  badge: string;
  title: string;
  subtitle: string;
  description: string;
  accentBg: string;
  accentHoverBorder: string;
  accentCardTint: string;
  accentText: string;
}

const DECK_CATALOG: DeckCatalogItem[] = [
  {
    id: 'es',
    flag: '🇪🇸',
    badge: 'Clásicos en Español',
    title: 'Mazo Español',
    subtitle: 'Poesía clásica • Versos iniciales y recitado',
    description:
      'Entrena y compite con estrofas en español, identificación rápida del comienzo y locución completa.',
    accentBg: 'bg-[#8b1e24]',
    accentHoverBorder: 'hover:border-[#8b1e24]',
    accentCardTint: 'bg-red-950/5 border-[#8b1e24]/45',
    accentText: 'text-[#8b1e24]',
  },
  {
    id: 'jp',
    flag: '🇯🇵',
    badge: 'Ogura Hyakunin Isshu',
    title: 'Mazo Japonés (日本語)',
    subtitle: '100 poemas clásicos • Kimariji y audio original',
    description:
      'La baraja tradicional de Kyōgi Karuta con sílabas decisivas (kimariji) y recitación tradicional.',
    accentBg: 'bg-[#1b6b3a]',
    accentHoverBorder: 'hover:border-[#1b6b3a]',
    accentCardTint: 'bg-emerald-950/5 border-[#1b6b3a]/45',
    accentText: 'text-[#1b6b3a]',
  },
  {
    id: 'ref',
    flag: '🪙',
    badge: 'Sabiduría Popular',
    title: 'Mazo Refranes',
    subtitle: '100 refranes • Clásicos, pícaros y castizos',
    description:
      'Refranero español tradicional y humor popular con lenguaje castizo, perfecto para reflejos rápidos.',
    accentBg: 'bg-[#b5892e]',
    accentHoverBorder: 'hover:border-[#b5892e]',
    accentCardTint: 'bg-amber-950/5 border-[#b5892e]/50',
    accentText: 'text-[#8a651a]',
  },
];

function RotateDeviceOverlay() {
  return (
    <div className="rotate-overlay fixed inset-0 z-[100] bg-[#d8cfa8] text-stone-900 flex-col items-center justify-center p-6 text-center gap-4">
      <span className="text-6xl animate-pulse">📱↻</span>
      <h2 className="font-es text-2xl font-bold">Gira tu dispositivo</h2>
      <p className="text-sm text-stone-700 max-w-xs">
        Karuta Dōjō se juega en horizontal para que el tablero de 3×16 cartas quepa cómodo y sea fácil de pulsar.
      </p>
    </div>
  );
}

function App() {
  const [hasEntered, setHasEntered] = useState(false);
  const [activeDeck, setActiveDeck] = useState<DeckId | null>(null);
  const [appSection, setAppSection] = useState<AppSection>('home');
  const [studyMode, setStudyMode] = useState<StudyMode | null>(null);
  const [selectedLevel, setSelectedLevel] = useState<AnkiRating>(1);
  const [matchMode, setMatchMode] = useState<'bot' | 'local' | null>(null);

  const [sessionQueue, setSessionQueue] = useState<string[]>([]);
  const [sessionHardCounts, setSessionHardCounts] = useState<Record<string, number>>({});
  const [roundCount, setRoundCount] = useState(1);
  const [now, setNow] = useState(() => getNow());

  const [srsMap, setSrsMap] = useState<Record<string, CardSRSData>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(srsMap));
    } catch (e) {
      console.warn('No se pudo guardar en localStorage:', e);
    }
  }, [srsMap]);

  // Intento de bloqueo automático en horizontal (Android / PWA instalada)
  useEffect(() => {
    const lockLandscape = () => {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (orientation: string) => Promise<void>;
      };
      orientation?.lock?.('landscape').catch(() => {
        // Silenciamos el error si el navegador o sistema no permiten bloquear la orientación
      });
    };

    lockLandscape();
    window.addEventListener('pointerdown', lockLandscape, { once: true });

    return () => {
      window.removeEventListener('pointerdown', lockLandscape);
    };
  }, []);

  // --- PANTALLA 0: PORTADA DEL DOJO ---
  if (!hasEntered) {
    return (
      <>
        <WelcomeScreen onEnter={() => setHasEntered(true)} />
        <RotateDeviceOverlay />
      </>
    );
  }

  const deckPoems = activeDeck ? allPoems.filter((p) => p.deck === activeDeck) : [];

  const duePoems = deckPoems.filter((p) => {
    const data = srsMap[p.id];
    return !data || data.dueDate <= now;
  });

  const levelCounts: Record<AnkiRating, number> = {
    1: deckPoems.filter((p) => srsMap[p.id]?.box === 1).length,
    2: deckPoems.filter((p) => srsMap[p.id]?.box === 2).length,
    3: deckPoems.filter((p) => srsMap[p.id]?.box === 3).length,
    4: deckPoems.filter((p) => srsMap[p.id]?.box === 4).length,
  };

  const handleSelectDeck = (deckId: DeckId) => {
    setNow(getNow());
    setActiveDeck(deckId);
    setAppSection('home');
    setStudyMode(null);
    setMatchMode(null);
  };

  const startSession = (mode: StudyMode, level?: AnkiRating) => {
    setStudyMode(mode);
    setSessionHardCounts({});
    setRoundCount(1);

    if (mode === 'scheduled') {
      const currentNow = getNow();
      setNow(currentNow);
      const pending = deckPoems.filter((p) => {
        const data = srsMap[p.id];
        return !data || data.dueDate <= currentNow;
      });
      setSessionQueue(shufflePoems(pending).map((p) => p.id));
    } else if (mode === 'all') {
      setSessionQueue(shufflePoems(deckPoems).map((p) => p.id));
    } else if (mode === 'level' && level) {
      setSelectedLevel(level);
      const filtered = deckPoems.filter((p) => srsMap[p.id]?.box === level);
      setSessionQueue(shufflePoems(filtered).map((p) => p.id));
    }
  };

  const handleRate = (poemId: string, rating: AnkiRating) => {
    const currentNow = getNow();
    setNow(currentNow);
    const hardCount = sessionHardCounts[poemId] ?? 0;
    const { nextData, requeueToday } = calculateNextSRS(
      srsMap[poemId],
      rating,
      hardCount,
      currentNow
    );

    setSrsMap((prev) => ({ ...prev, [poemId]: nextData }));

    if (rating === 2) {
      setSessionHardCounts((prev) => ({ ...prev, [poemId]: hardCount + 1 }));
    }

    setSessionQueue((prevQueue) => {
      const [, ...rest] = prevQueue;

      if (studyMode === 'scheduled') {
        return requeueToday ? [...rest, poemId] : rest;
      }

      if (studyMode === 'level') {
        return nextData.box === selectedLevel ? [...rest, poemId] : rest;
      }

      return rest;
    });
  };

  const handleNextFreeCard = () => {
    setSessionQueue((prevQueue) => {
      const [, ...rest] = prevQueue;
      if (rest.length === 0) {
        setRoundCount((r) => r + 1);
        return shufflePoems(deckPoems).map((p) => p.id);
      }
      return rest;
    });
  };

  const getNextDueText = (): string => {
    const futureDates = deckPoems
      .map((p) => srsMap[p.id]?.dueDate)
      .filter((d): d is number => Boolean(d && d > now));

    if (futureDates.length === 0) return 'Mañana';
    const nearest = Math.min(...futureDates);
    const diffDays = Math.max(1, Math.ceil((nearest - now) / (24 * 60 * 60 * 1000)));
    return `En ${formatIntervalLabel(diffDays)}`;
  };

  const currentPoemId = sessionQueue[0];
  const currentPoem = deckPoems.find((p) => p.id === currentPoemId);

  // --- PRIMER MENÚ: SELECTOR DE MAZOS ---
  if (activeDeck === null) {
    return (
      <main className="h-dvh overflow-y-auto bg-tatami flex flex-col justify-between pt-2 sm:pt-3">
        <header className="w-full max-w-[96rem] mx-auto px-3 sm:px-5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 bg-[#fcf8ee]/95 backdrop-blur-sm px-4 py-2 rounded-2xl shadow-sm border border-stone-400/40">
            <button
              type="button"
              onClick={() => setHasEntered(false)}
              className="px-3.5 py-2 rounded-xl bg-stone-200 hover:bg-stone-300 text-sm font-extrabold text-stone-900 cursor-pointer transition flex items-center gap-1.5 shadow-xs"
            >
              <span>← Inicio</span>
            </button>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold text-stone-900 leading-tight">
                Karuta Dōjō
              </h1>
              <p className="text-xs text-stone-600">
                Selección de mazo de entrenamiento y competición
              </p>
            </div>
          </div>
        </header>

        <section className="flex-1 flex items-center justify-center px-4 py-6">
          <div className="w-full max-w-6xl bg-[#fcf8ee]/95 backdrop-blur-sm rounded-3xl border-2 border-stone-400/40 shadow-2xl p-6 sm:p-10 flex flex-col gap-6">
            <div className="text-center">
              <span className="inline-block px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest bg-stone-800 text-amber-100 mb-2">
                Paso 1 • Barajas disponibles
              </span>
              <h2 className="font-es text-3xl sm:text-4xl font-bold text-stone-900">
                Elige el mazo con el que quieres jugar
              </h2>
              <p className="text-xs sm:text-sm text-stone-600 mt-1.5">
                Selecciona una baraja para pasar a elegir entre Modo Estudio (SRS) o Modo Partida en el tatami.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
              {DECK_CATALOG.map((deckItem) => {
                const count = allPoems.filter((p) => p.deck === deckItem.id).length;
                const dueCount = allPoems.filter((p) => {
                  if (p.deck !== deckItem.id) return false;
                  const data = srsMap[p.id];
                  return !data || data.dueDate <= now;
                }).length;

                return (
                  <button
                    key={deckItem.id}
                    type="button"
                    onClick={() => handleSelectDeck(deckItem.id)}
                    className={`group p-6 rounded-2xl border-2 text-left transition-all cursor-pointer shadow-md hover:shadow-xl hover:-translate-y-1 flex flex-col justify-between gap-4 ${deckItem.accentCardTint} ${deckItem.accentHoverBorder}`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <span className="text-4xl">{deckItem.flag}</span>
                        <div className="flex items-center gap-1.5">
                          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-stone-200 text-stone-800">
                            {count} cartas
                          </span>
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-bold text-white ${deckItem.accentBg}`}
                          >
                            {dueCount} hoy
                          </span>
                        </div>
                      </div>

                      <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500 block">
                        {deckItem.badge}
                      </span>
                      <h3 className="font-es text-2xl sm:text-3xl font-bold text-stone-900 mt-0.5">
                        {deckItem.title}
                      </h3>
                      <p className={`text-xs font-bold mt-1 ${deckItem.accentText}`}>
                        {deckItem.subtitle}
                      </p>
                      <p className="text-xs sm:text-sm text-stone-600 mt-2 leading-relaxed">
                        {deckItem.description}
                      </p>
                    </div>

                    <span
                      className={`inline-flex items-center justify-center w-full py-3 rounded-xl text-white font-bold text-sm transition group-hover:brightness-110 ${deckItem.accentBg}`}
                    >
                      Seleccionar este mazo →
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <RotateDeviceOverlay />
      </main>
    );
  }

  // --- SEGUNDO MENÚ Y PANTALLAS CON MAZO YA SELECCIONADO ---
  const currentDeckMeta =
    DECK_CATALOG.find((d) => d.id === activeDeck) ?? DECK_CATALOG[0];

  // Único botón de retroceso jerárquico hacia el menú inmediatamente anterior
  const getBackButtonConfig = (): { label: string; onClick: () => void } => {
    if (appSection === 'study' && studyMode !== null) {
      return {
        label: '← Modos',
        onClick: () => setStudyMode(null),
      };
    }
    if (appSection === 'match' && matchMode !== null) {
      return {
        label: '← Partida',
        onClick: () => setMatchMode(null),
      };
    }
    if (appSection === 'study' || appSection === 'match') {
      return {
        label: '← Modalidades',
        onClick: () => {
          setStudyMode(null);
          setMatchMode(null);
          setAppSection('home');
        },
      };
    }
    return {
      label: '← Mazos',
      onClick: () => {
        setStudyMode(null);
        setMatchMode(null);
        setAppSection('home');
        setActiveDeck(null);
      },
    };
  };

  const backButton = getBackButtonConfig();

  return (
    <main className="h-dvh overflow-hidden bg-tatami flex flex-col justify-between pt-2 sm:pt-3">
      {/* CABECERA CON UN ÚNICO BOTÓN HACIA EL MENÚ ANTERIOR */}
      <header className="w-full max-w-[96rem] mx-auto px-3 sm:px-5 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 bg-[#fcf8ee]/95 backdrop-blur-sm px-4 py-2 rounded-2xl shadow-sm border border-stone-400/40">
          <button
            type="button"
            onClick={backButton.onClick}
            className="px-3.5 py-2 rounded-xl bg-stone-200 hover:bg-stone-300 text-sm font-extrabold text-stone-900 cursor-pointer transition flex items-center gap-1.5 shadow-xs"
          >
            <span>{backButton.label}</span>
          </button>

          <div>
            <h1 className="text-base sm:text-lg font-extrabold text-stone-900 leading-tight">
              Karuta Dōjō{' '}
              {appSection === 'study'
                ? '— Estudio'
                : appSection === 'match'
                ? '— Partida'
                : ''}
            </h1>
            <p className="text-xs text-stone-600">
              {appSection === 'home' &&
                `Entrenamiento y competición (${currentDeckMeta.title})`}
              {appSection === 'match' &&
                (matchMode === null
                  ? `Elige tipo de partida • ${currentDeckMeta.title}`
                  : matchMode === 'bot'
                  ? `Contra Bot (IA) • ${currentDeckMeta.title}`
                  : `Multijugador Local • ${currentDeckMeta.title}`)}
              {appSection === 'study' &&
                studyMode === null &&
                `${currentDeckMeta.title} (${deckPoems.length} cartas)`}
              {appSection === 'study' &&
                studyMode === 'scheduled' &&
                `Programadas pendientes: ${sessionQueue.length}`}
              {appSection === 'study' &&
                studyMode === 'all' &&
                `Todas las cartas • Vuelta ${roundCount} (Quedan ${sessionQueue.length})`}
              {appSection === 'study' &&
                studyMode === 'level' &&
                `Nivel Cajón ${selectedLevel} (Quedan ${sessionQueue.length})`}
            </p>
          </div>
        </div>

        {/* Insignia del mazo activo con acceso rápido para cambiar de mazo */}
        {(appSection === 'home' || appSection === 'match' || studyMode === null) && (
          <button
            type="button"
            onClick={() => {
              setStudyMode(null);
              setMatchMode(null);
              setAppSection('home');
              setActiveDeck(null);
            }}
            title="Pulsa para cambiar de mazo"
            className="flex items-center gap-2 rounded-2xl bg-[#fcf8ee]/95 hover:bg-white px-4 py-2 shadow-sm border border-stone-400/40 cursor-pointer transition"
          >
            <span className="text-lg">{currentDeckMeta.flag}</span>
            <span className="text-sm font-extrabold text-stone-900">
              {currentDeckMeta.title}
            </span>
            <span className="text-xs font-bold text-stone-500 ml-1">⇄</span>
          </button>
        )}
      </header>

      {/* PANTALLA DE SELECCIÓN DE MODALIDAD (TRAS ELEGIR MAZO) */}
      {appSection === 'home' ? (
        <section className="flex-1 flex items-center justify-center px-4">
          <div className="w-full max-w-3xl bg-[#fcf8ee]/95 backdrop-blur-sm rounded-3xl border-2 border-stone-400/40 shadow-2xl p-6 sm:p-10 flex flex-col gap-6">
            <div className="text-center">
              <span className="inline-block px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest bg-stone-800 text-amber-100 mb-2">
                {currentDeckMeta.badge}
              </span>
              <h2 className="font-es text-3xl sm:text-4xl font-bold text-stone-900">
                Elige tu modalidad en el tatami
              </h2>
              <p className="text-xs sm:text-sm text-stone-600 mt-1.5">
                Memoriza las cartas con repetición espaciada o enfréntate al rival en una partida oficial.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
              <button
                type="button"
                onClick={() => {
                  setStudyMode(null);
                  setAppSection('study');
                }}
                className={`group p-6 sm:p-7 rounded-2xl border-2 text-left transition-all cursor-pointer shadow-md hover:shadow-xl hover:-translate-y-1 flex flex-col justify-between gap-4 ${currentDeckMeta.accentCardTint} ${currentDeckMeta.accentHoverBorder}`}
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-4xl">📚</span>
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-bold text-white ${currentDeckMeta.accentBg}`}
                    >
                      {duePoems.length} repasos hoy
                    </span>
                  </div>
                  <h3 className="font-es text-2xl sm:text-3xl font-bold text-stone-900">
                    Modo Estudio
                  </h3>
                  <p className="text-xs sm:text-sm text-stone-600 mt-1.5 leading-relaxed">
                    Entrena el vínculo entre el <em>Kami-no-ku</em> y la <em>Torifuda</em> con recitado, traducción, kimariji y cajones tipo Anki.
                  </p>
                </div>

                <span
                  className={`inline-flex items-center justify-center w-full py-3 rounded-xl text-white font-bold text-sm transition group-hover:brightness-110 ${currentDeckMeta.accentBg}`}
                >
                  Entrar a Estudiar →
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMatchMode(null);
                  setAppSection('match');
                }}
                className="group p-6 sm:p-7 rounded-2xl border-2 border-stone-400/60 hover:border-stone-900 bg-amber-950/5 text-left transition-all cursor-pointer shadow-md hover:shadow-xl hover:-translate-y-1 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-4xl">⚔️</span>
                    <span className="px-3 py-1 rounded-full text-xs font-bold bg-stone-900 text-amber-100">
                      IA o Local • 3×16
                    </span>
                  </div>
                  <h3 className="font-es text-2xl sm:text-3xl font-bold text-stone-900">
                    Modo Partida
                  </h3>
                  <p className="text-xs sm:text-sm text-stone-600 mt-1.5 leading-relaxed">
                    Elige cartas boca abajo, organiza tu tablero oficial de 3×16 y compite contra el bot o en modo local para 2 jugadores.
                  </p>
                </div>

                <span className="inline-flex items-center justify-center w-full py-3 rounded-xl bg-stone-900 group-hover:bg-stone-800 text-amber-50 font-bold text-sm transition">
                  Jugar Partida →
                </span>
              </button>
            </div>
          </div>
        </section>
      ) : appSection === 'match' ? (
        matchMode === null ? (
          <section className="flex-1 flex items-center justify-center px-4">
            <div className="w-full max-w-2xl bg-[#fcf8ee]/95 backdrop-blur-sm rounded-3xl border-2 border-stone-400/40 shadow-2xl p-6 sm:p-10 flex flex-col gap-6">
              <div className="text-center">
                <h2 className="font-es text-3xl font-bold text-stone-900">
                  Elige el tipo de partida
                </h2>
                <p className="text-xs sm:text-sm text-stone-600 mt-1.5">
                  Compite en solitario contra la IA o comparte la pantalla con otro jugador.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setMatchMode('bot')}
                  className="p-6 rounded-2xl border-2 border-stone-400/60 hover:border-stone-900 bg-amber-950/5 text-left transition cursor-pointer shadow-md hover:-translate-y-0.5 flex flex-col gap-2"
                >
                  <span className="text-4xl">🤖</span>
                  <h3 className="font-es text-2xl font-bold text-stone-900">
                    Contra Bot (IA)
                  </h3>
                  <p className="text-xs text-stone-600">
                    5 niveles de dificultad (Clases E → A) con tiempos de reacción realistas.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setMatchMode('local')}
                  className="p-6 rounded-2xl border-2 border-stone-400/60 hover:border-emerald-800 bg-emerald-950/5 text-left transition cursor-pointer shadow-md hover:-translate-y-0.5 flex flex-col gap-2"
                >
                  <span className="text-4xl">👥</span>
                  <h3 className="font-es text-2xl font-bold text-stone-900">
                    Multijugador Local
                  </h3>
                  <p className="text-xs text-stone-600">
                    2 jugadores cara a cara en la misma tablet, con rotación y cambios independientes.
                  </p>
                </button>
              </div>
            </div>
          </section>
        ) : matchMode === 'bot' ? (
          <MatchBoard key={activeDeck} deck={activeDeck} poems={deckPoems} />
        ) : (
          <LocalMatchBoard
            key={`${activeDeck}-local`}
            deck={activeDeck}
            poems={deckPoems}
            onExit={() => setMatchMode(null)}
          />
        )
      ) : studyMode === null ? (
        <section className="flex-1 flex items-center justify-center px-4">
          <div className="w-full max-w-xl bg-[#fcf8ee]/95 backdrop-blur-sm rounded-2xl border-2 border-stone-400/40 shadow-xl p-6 sm:p-8 flex flex-col gap-5">
            <div className="text-center">
              <h2 className="font-es text-2xl sm:text-3xl font-bold text-stone-900">
                ¿Cómo quieres estudiar hoy?
              </h2>
              <p className="text-xs sm:text-sm text-stone-600 mt-1">
                Elige entre tu sesión diaria espaciada, repaso completo o entrenamiento por cajón.
              </p>
            </div>

            <button
              type="button"
              onClick={() => startSession('scheduled')}
              className={`w-full flex items-center justify-between p-4 rounded-xl border-2 text-left transition cursor-pointer shadow-sm hover:scale-[1.01] ${currentDeckMeta.accentCardTint} ${currentDeckMeta.accentHoverBorder}`}
            >
              <div>
                <span className="text-base sm:text-lg font-bold text-stone-900 block">
                  📅 Programadas
                </span>
                <span className="text-xs text-stone-600">
                  Nuevas y repasos que tocan hoy según tu memoria
                </span>
              </div>
              <span
                className={`px-3 py-1.5 rounded-full text-xs font-bold text-white shrink-0 ${
                  duePoems.length === 0 ? 'bg-stone-500' : currentDeckMeta.accentBg
                }`}
              >
                {duePoems.length} hoy
              </span>
            </button>

            <button
              type="button"
              onClick={() => startSession('all')}
              className="w-full flex items-center justify-between p-4 rounded-xl border-2 border-stone-300 bg-white/80 hover:border-stone-500 text-left transition cursor-pointer shadow-sm hover:scale-[1.01]"
            >
              <div>
                <span className="text-base sm:text-lg font-bold text-stone-900 block">
                  🔄 Todas las cartas
                </span>
                <span className="text-xs text-stone-600">
                  Mazo completo barajado en bucle continuo sin alterar tu progreso
                </span>
              </div>
              <span className="px-3 py-1.5 rounded-full text-xs font-bold bg-stone-800 text-amber-50 shrink-0">
                {deckPoems.length} cartas
              </span>
            </button>

            <div className="pt-2 border-t border-stone-300">
              <span className="block text-xs font-bold uppercase tracking-wider text-stone-600 mb-2.5 text-center">
                O repasa un nivel concreto (Cajones)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {(
                  [
                    { level: 1, name: 'Otra vez', color: 'bg-rose-900 text-rose-50' },
                    { level: 2, name: 'Difícil', color: 'bg-amber-800 text-amber-50' },
                    { level: 3, name: 'Bien', color: 'bg-emerald-800 text-emerald-50' },
                    { level: 4, name: 'Fácil', color: 'bg-sky-800 text-sky-50' },
                  ] as const
                ).map((item) => {
                  const count = levelCounts[item.level];
                  return (
                    <button
                      key={item.level}
                      type="button"
                      disabled={count === 0}
                      onClick={() => startSession('level', item.level)}
                      className={`p-3 rounded-xl flex flex-col items-center justify-center transition shadow-sm ${
                        count === 0
                          ? 'bg-stone-200/70 text-stone-400 cursor-not-allowed'
                          : `${item.color} hover:brightness-110 cursor-pointer active:scale-95`
                      }`}
                    >
                      <span className="text-xs font-bold">{item.name}</span>
                      <span className="text-lg font-extrabold mt-0.5">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      ) : currentPoem ? (
        <StudyFlashcard
          key={currentPoem.id}
          poem={currentPoem}
          currentRating={srsMap[currentPoem.id]?.box}
          intervalLabels={getPreviewLabels(
            srsMap[currentPoem.id],
            sessionHardCounts[currentPoem.id] ?? 0
          )}
          showDrawers={studyMode !== 'all'}
          onRate={handleRate}
          onNext={handleNextFreeCard}
        />
      ) : (
        <section className="flex-1 flex items-center justify-center px-4">
          <div className="w-full max-w-md bg-[#fcf8ee]/95 rounded-2xl border-2 border-emerald-900/30 shadow-xl p-8 text-center flex flex-col items-center gap-4">
            <span className="text-4xl">🎋</span>
            <h2 className="font-es text-2xl font-bold text-stone-900">
              {studyMode === 'scheduled'
                ? '¡Sesión programada al día!'
                : 'No quedan cartas en este nivel'}
            </h2>
            <p className="text-sm text-stone-600">
              {studyMode === 'scheduled'
                ? `Has completado todos tus repasos pendientes. Próximo repaso programado: ${getNextDueText()}.`
                : 'Todas las cartas de este cajón han subido o cambiado de nivel.'}
            </p>
            <div className="flex gap-3 mt-2">
              <button
                type="button"
                onClick={() => setStudyMode(null)}
                className="px-4 py-2.5 rounded-xl bg-stone-800 text-white text-xs font-bold hover:bg-stone-700 cursor-pointer"
              >
                Volver a modos
              </button>
              <button
                type="button"
                onClick={() => startSession('all')}
                className="px-4 py-2.5 rounded-xl bg-emerald-800 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer"
              >
                Practicar todas
              </button>
            </div>
          </div>
        </section>
      )}

      <RotateDeviceOverlay />
    </main>
  );
}

export default App;