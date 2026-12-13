import { NextResponse } from "next/server";
import { getAvailability, isConfigured } from "@/lib/dentalops";

const isDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value);

/**
 * Horas libres por dia. Salen del horario real del profesional cruzado con su
 * agenda, ya en zona horaria de la clinica y sin los bloques que se solapan con
 * citas existentes.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const serviceId = searchParams.get("serviceId") ?? undefined;

  if (!isDate(from) || !isDate(to)) {
    return NextResponse.json(
      { ok: false, days: [], message: "Rango de fechas invalido." },
      { status: 400 },
    );
  }

  if (!isConfigured()) {
    return NextResponse.json(
      { ok: false, configured: false, days: [], message: "Agenda no conectada." },
      { status: 200 },
    );
  }

  const result = await getAvailability({ from, to, serviceId });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, configured: true, days: [], message: result.message },
      { status: 502 },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      configured: true,
      timeZone: result.data.timeZone,
      days: result.data.days,
    },
    { status: 200 },
  );
}
