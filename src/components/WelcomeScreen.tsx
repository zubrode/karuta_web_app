interface WelcomeScreenProps {
  onEnter: () => void;
}

export function WelcomeScreen({ onEnter }: WelcomeScreenProps) {
  return (
    <main className="relative w-full h-screen overflow-hidden flex items-center justify-center bg-stone-950">
      {/* Imagen de fondo del dojo japonés */}
      <img
        src="/images/dojo-bg.jpg"
        alt="Sala tradicional japonesa con tatami y jardín"
        className="absolute inset-0 w-full h-full object-cover object-center scale-[1.01]"
      />

      {/* Velo cálido oscuro para dar profundidad y legibilidad */}
      <div className="absolute inset-0 bg-gradient-to-b from-stone-950/65 via-stone-950/45 to-stone-950/75" />

      {/* Tarjeta central estilo papel washi */}
      <div className="relative z-10 w-full max-w-xl mx-4 bg-[#fcf8ee]/92 backdrop-blur-sm border-2 border-stone-500/40 rounded-2xl shadow-2xl px-7 py-9 sm:px-10 sm:py-11 flex flex-col items-center text-center gap-5">
        {/* Emblema / subtítulo superior */}
        <div className="flex items-center gap-3 text-stone-600">
          <span className="h-[1px] w-8 bg-stone-500/50" />
          <span className="font-jp text-xs sm:text-sm font-bold tracking-[0.25em] uppercase">
            競技かるた • 詩 • 諺
          </span>
          <span className="h-[1px] w-8 bg-stone-500/50" />
        </div>

        {/* Título principal */}
        <div>
          <h1 className="font-es text-4xl sm:text-5xl font-black tracking-tight text-stone-900">
            Karuta Dōjō
          </h1>
          <p className="font-es text-sm sm:text-base italic text-stone-700 mt-1.5">
            Hyakunin Isshu, Poesía Clásica &amp; Refranero Español
          </p>
        </div>

        {/* Breve descripción */}
        <p className="text-xs sm:text-sm text-stone-700 leading-relaxed max-w-md">
          Estudia los poemas y refranes con recitado de audio y repetición
          espaciada, o enfréntate en el tatami oficial de 3×16 en una partida de
          Kyōgi Karuta.
        </p>

        {/* Botón de entrada */}
        <button
          type="button"
          onClick={onEnter}
          className="mt-2 px-9 py-3.5 rounded-xl bg-[#1b6b3a] hover:bg-[#14522c] text-[#fcf8ee] font-bold text-base tracking-wide shadow-lg border border-emerald-950/30 transition-all hover:scale-[1.03] active:scale-95 cursor-pointer flex items-center gap-2.5"
        >
          <span>Entrar al dojo</span>
          <span className="text-lg">→</span>
        </button>

        {/* Detalle inferior de los 3 mazos */}
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pt-2 text-[11px] font-semibold text-stone-600">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#1b6b3a]" />
            Mazo Japonés (100)
          </span>
          <span className="hidden sm:inline text-stone-400">•</span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#8b1e24]" />
            Mazo Español (100)
          </span>
          <span className="hidden sm:inline text-stone-400">•</span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#b5892e]" />
            Mazo Refranes (100)
          </span>
        </div>
      </div>
    </main>
  );
}