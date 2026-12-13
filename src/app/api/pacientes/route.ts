import { NextResponse } from "next/server";
import { isConfigured, lookupPatient } from "@/lib/dentalops";

/**
 * Busca si el RUT ya tiene ficha en DentalOps.
 *
 * La API devuelve a propósito solo el nombre de pila: con el RUT solo, cualquiera
 * podria barrer el registro de pacientes, asi que telefono y correo no viajan y
 * el paciente los vuelve a escribir. El DV se valida aqui para no gastar una
 * llamada (y una unidad de rate limit) en un RUT mal tecleado.
 */

const LOOKUP_WINDOW_MS = 60_000;
const LOOKUP_MAX_HITS = 12;
const lookupHits = new Map<string, { count: number; resetAt: number }>();

const isRateLimited = (key: string): boolean => {
  const now = Date.now();
  const entry = lookupHits.get(key);

  if (!entry || now > entry.resetAt) {
    lookupHits.set(key, { count: 1, resetAt: now + LOOKUP_WINDOW_MS });
    return false;
  }

  entry.count += 1;
  return entry.count > LOOKUP_MAX_HITS;
};

const sanitizeRut = (value: string): string =>
  value.replace(/[^0-9kK]/g, "").toUpperCase();

/** Valida el digito verificador chileno (modulo 11). */
const isValidRut = (value: string): boolean => {
  const clean = sanitizeRut(value);
  if (clean.length < 8 || clean.length > 9) return false;

  const body = clean.slice(0, -1);
  const verifier = clean.slice(-1);
  if (!/^\d+$/.test(body)) return false;

  let sum = 0;
  let multiplier = 2;
  for (let index = body.length - 1; index >= 0; index -= 1) {
    sum += Number(body[index]) * multiplier;
    multiplier = multiplier === 7 ? 2 : multiplier + 1;
  }

  const remainder = 11 - (sum % 11);
  const expected =
    remainder === 11 ? "0" : remainder === 10 ? "K" : String(remainder);

  return expected === verifier;
};

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rut = sanitizeRut(searchParams.get("rut") ?? "");

  if (!isValidRut(rut)) {
    return NextResponse.json(
      {
        ok: false,
        configured: true,
        found: false,
        message: "El RUT no es valido. Revisa el numero y el digito verificador.",
      },
      { status: 400 },
    );
  }

  const clientKey =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";

  if (isRateLimited(clientKey)) {
    return NextResponse.json(
      {
        ok: false,
        configured: true,
        found: false,
        message: "Demasiadas busquedas seguidas. Espera un momento.",
      },
      { status: 429 },
    );
  }

  if (!isConfigured()) {
    return NextResponse.json(
      {
        ok: true,
        configured: false,
        found: false,
        message:
          "La busqueda de fichas aun no esta conectada. Completa tus datos y los validamos al confirmar.",
      },
      { status: 200 },
    );
  }

  const result = await lookupPatient(rut);

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        configured: result.configured,
        found: false,
        message: result.message,
      },
      { status: result.status === 429 ? 429 : 502 },
    );
  }

  if (!result.data.found || !result.data.patient) {
    return NextResponse.json(
      {
        ok: true,
        configured: true,
        found: false,
        message: "No encontramos una ficha con ese RUT.",
      },
      { status: 200 },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      configured: true,
      found: true,
      patient: {
        id: result.data.patient.id,
        rut,
        firstName: result.data.patient.firstName,
        phoneMasked: result.data.patient.phoneMasked,
        emailMasked: result.data.patient.emailMasked,
        hasPhone: result.data.patient.hasPhone,
        hasEmail: result.data.patient.hasEmail,
      },
    },
    { status: 200 },
  );
}
