// Franja de crédito al pie, igual a la de los demás sitios hechos por Aliado Digital.
export default function AliadoDigitalBanner() {
  return (
    <div
      className="border-t border-white/[0.07]"
      style={{
        background:
          "linear-gradient(112deg, rgba(215, 38, 61, 0.18) 0%, rgba(173, 31, 85, 0.12) 42%, rgba(11, 63, 150, 0.18) 100%), #151515",
      }}
    >
      <div className="mx-auto flex min-h-8 max-w-7xl flex-wrap items-center justify-center gap-1.5 px-3 py-1 sm:min-h-[2.15rem] sm:px-4">
        <span className="text-[0.56rem] font-semibold uppercase tracking-[0.08em] text-white/55 sm:text-[0.59rem]">
          Sitio web
        </span>
        <a
          href="https://aliadodigital.cl/"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[0.66rem] font-semibold tracking-[0.01em] text-[rgba(236,244,255,0.8)] transition-colors hover:text-[rgba(236,244,255,0.94)] sm:text-[0.69rem]"
        >
          Diseñado por Aliado Digital
        </a>
      </div>
    </div>
  );
}
