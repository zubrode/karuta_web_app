import type { CSSProperties } from 'react';
import type { Poem } from '../types/karuta';

interface TorifudaCardProps {
  poem: Poem;
  onClick?: (poem: Poem) => void;
  showRomaji?: boolean;
  showKimariji?: boolean;
  isHighlighted?: boolean;
  size?: 'normal' | 'study' | 'board';
  isOpponent?: boolean;
}

/**
 * Divide el hiragana del shimo-no-ku en 3 columnas exactas de 5 caracteres,
 * replicando la disposición oficial de una Torifuda de competición.
 */
function splitIntoKarutaColumns(kana?: string, fallbackLines?: string[]): string[] {
  if (!kana) return fallbackLines ?? [];
  const clean = kana.replace(/\s+/g, '');
  const cols: string[] = [];
  for (let i = 0; i < clean.length; i += 5) {
    cols.push(clean.slice(i, i + 5));
  }
  return cols;
}

/**
 * Ajusta dinámicamente el tamaño de fuente y el interlineado en las cartas en español
 * tanto en el tablero (board) como en la lupa (normal) para maximizar la legibilidad
 * según la longitud de cada poema sin recortar versos.
 */
function getSpanishTextStyle(
  lines: string[],
  size: 'normal' | 'study' | 'board'
): CSSProperties {
  const totalChars = lines.join(' ').length;
  const maxLineLen = Math.max(...lines.map((l) => l.length), 1);
  const maxWordLen = Math.max(
    ...lines.flatMap((l) => l.split(/\s+/)).map((w) => w.length),
    1
  );

  if (size === 'board') {
    // Cartas muy largas (muchas líneas o muchos caracteres)
    if (totalChars > 105 || lines.length >= 5 || maxLineLen > 28) {
      return { fontSize: 'clamp(7px, 0.62vw, 9.5px)', lineHeight: 1.03 };
    }
    // Cartas largas
    if (totalChars > 80 || lines.length === 4 || maxLineLen > 22) {
      return { fontSize: 'clamp(7.8px, 0.68vw, 10.5px)', lineHeight: 1.06 };
    }
    // Cartas medianas
    if (totalChars > 55 || maxLineLen > 17) {
      return { fontSize: 'clamp(8.5px, 0.74vw, 11.5px)', lineHeight: 1.08 };
    }
    // Cartas cortas
    return { fontSize: 'clamp(9.5px, 0.82vw, 12.5px)', lineHeight: 1.12 };
  }

  // Modo 'normal' (lupa ampliada)
  if (size === 'normal') {
    if (totalChars > 115 || lines.length >= 5 || maxLineLen > 34) {
      return { fontSize: '15.5px', lineHeight: 1.18 };
    }
    if (totalChars > 85 || lines.length >= 4 || maxLineLen > 28) {
      return { fontSize: '17.5px', lineHeight: 1.2 };
    }
    if (maxWordLen >= 13) {
      return { fontSize: '18.5px', lineHeight: 1.22 };
    }
    if (totalChars > 50) {
      return { fontSize: '19.5px', lineHeight: 1.24 };
    }
    return { fontSize: '22px', lineHeight: 1.26 };
  }

  return {};
}

export function TorifudaCard({
  poem,
  onClick,
  showRomaji = false,
  showKimariji = false,
  isHighlighted = false,
  size = 'normal',
  isOpponent = false,
}: TorifudaCardProps) {
  const isJapanese = poem.deck === 'jp';
  const isRef = poem.deck === 'ref';

  const sizeClasses =
    size === 'study'
      ? 'w-72 h-[23.5rem] sm:w-80 sm:h-[26rem]'
      : size === 'board'
      ? 'w-full h-full'
      : 'w-52 h-[17.5rem] sm:w-56 sm:h-[19rem]';

  const frameClass =
    size === 'board'
      ? isJapanese
        ? 'karuta-frame-jp-board'
        : isRef
        ? 'karuta-frame-ref-board'
        : 'karuta-frame-es-board'
      : isJapanese
      ? 'karuta-frame-jp'
      : isRef
      ? 'karuta-frame-ref'
      : 'karuta-frame-es';

  const dividerClass = isJapanese
    ? 'border-emerald-900/20'
    : isRef
    ? 'border-[#b5892e]/30'
    : 'border-red-900/20';

  const kimarijiBadgeClass = isJapanese
    ? 'bg-emerald-900/10 text-emerald-950'
    : isRef
    ? 'bg-amber-900/10 text-[#6e5013]'
    : 'bg-red-900/10 text-red-950';

  const jpColumns = isJapanese
    ? splitIntoKarutaColumns(poem.shimoNoKu.kana, poem.shimoNoKu.lines)
    : [];

  return (
    <div
      lang={isJapanese ? 'ja' : 'es'}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={() => onClick?.(poem)}
      onKeyDown={(e) => {
        if (onClick && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick(poem);
        }
      }}
      className={`
        relative flex flex-col justify-between
        ${sizeClasses}
        rounded-[3px] bg-washi text-stone-900
        ${frameClass}
        transition-transform duration-150
        ${onClick ? 'active:scale-95 cursor-pointer' : ''}
        ${isHighlighted ? 'ring-4 ring-amber-400 scale-[1.03]' : ''}
        ${isOpponent ? 'rotate-180' : ''}
      `}
    >
      <div
        className={`w-full h-full flex flex-col justify-between overflow-hidden ${
          size === 'board' ? 'px-1 py-0.5' : 'px-3.5 py-2.5'
        }`}
      >
        {showKimariji && size !== 'board' && (
          <div className={`flex justify-center border-b pb-1 mb-1 ${dividerClass}`}>
            <span className={`text-xs font-semibold px-2.5 py-0.5 rounded ${kimarijiBadgeClass}`}>
              Kimariji:{' '}
              <strong className={isJapanese ? 'font-jp text-sm' : 'font-es text-sm'}>
                {isJapanese ? poem.kimariji.text : poem.kimariji.display}
              </strong>
            </span>
          </div>
        )}

        <div
          className={`my-auto flex-1 w-full flex items-center justify-center overflow-hidden ${
            size === 'board' ? 'py-0' : 'py-1.5'
          }`}
        >
          {isJapanese ? (
            <div
              style={{ writingMode: 'vertical-rl' }}
              className={`font-jp w-full h-full flex flex-col justify-center items-center font-bold text-stone-900 ${
                size === 'study'
                  ? 'gap-7 sm:gap-9 text-[36px] sm:text-[42px]'
                  : size === 'board'
                  ? 'gap-0.5 sm:gap-1 text-[10px] sm:text-[13px]'
                  : 'gap-4 sm:gap-5 text-[22px] sm:text-[25px]'
              }`}
            >
              {jpColumns.map((col, colIndex) => (
                <div
                  key={colIndex}
                  className="h-full flex flex-row justify-between items-center leading-none"
                >
                  {Array.from(col).map((char, charIndex) => (
                    <span key={charIndex}>{char}</span>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div
              style={
                size === 'board' || size === 'normal'
                  ? getSpanishTextStyle(poem.shimoNoKu.lines, size)
                  : undefined
              }
              className={`font-es w-full flex flex-col justify-center items-center text-center ${
                size === 'board' ? 'gap-[1px] px-[2px]' : 'gap-2 px-1'
              }`}
            >
              {poem.shimoNoKu.lines.map((line, index) => (
                <p
                  key={index}
                  className={
                    size === 'board'
                      ? 'w-full font-semibold text-stone-900 break-words hyphens-auto'
                      : size === 'normal'
                      ? 'w-full font-semibold text-stone-900'
                      : 'text-2xl sm:text-[27px] font-semibold leading-snug text-stone-900'
                  }
                >
                  {line}
                </p>
              ))}
            </div>
          )}
        </div>

        {size !== 'board' && (
          <div className={`border-t pt-1.5 mt-1 text-center flex flex-col gap-0.5 ${dividerClass}`}>
            {isJapanese && showRomaji && poem.shimoNoKu.romaji && (
              <p className="text-[11px] font-medium text-emerald-950/80 leading-tight">
                {poem.shimoNoKu.romaji}
              </p>
            )}
            <p className="text-[11px] italic text-stone-600 leading-tight">
              — {poem.author.name}
              {poem.author.nativeName ? ` (${poem.author.nativeName})` : ''}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}