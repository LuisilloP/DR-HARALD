import { NextResponse } from "next/server";
import { getServices, isConfigured } from "@/lib/dentalops";

/**
 * Servicios reservables de la cuenta. Son los que el profesional tiene
 * configurados en DentalOps, no una lista del sitio: si aqui apareciera algo que
 * el backend no reconoce, la hora fallaria recien al confirmar.
 */
export async function GET() {
  if (!isConfigured()) {
    return NextResponse.json(
      { ok: false, configured: false, services: [], message: "Agenda no conectada." },
      { status: 200 },
    );
  }

  const result = await getServices();

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, configured: true, services: [], message: result.message },
      { status: 502 },
    );
  }

  return NextResponse.json(
    { ok: true, configured: true, services: result.data.services },
    { status: 200 },
  );
}
