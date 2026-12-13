import "server-only";

/**
 * Cliente de la agenda pública de DentalOps.
 *
 * Solo servidor: la clave secreta (dops_sk_...) identifica a esta cuenta y la
 * API la rechaza si el request llega con cabecera Origin, es decir si alguna vez
 * termina en el navegador. Por eso ningún valor de aquí lleva prefijo
 * NEXT_PUBLIC_ y todas las llamadas pasan por route handlers.
 */

const API_URL = process.env.DENTALOPS_API_URL;
const SECRET_KEY = process.env.DENTALOPS_BOOKING_SECRET;

export type DentalOpsResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; message: string; configured: boolean };

export type BookingService = {
  id: string;
  name: string;
  durationMin: number;
  price: number;
  /**
   * Agrupacion y orden definidos por el profesional en su cuenta. Hoy la API no
   * los envia y el sitio deduce las categorias del nombre; apenas empiecen a
   * llegar, mandan estos y la heuristica deja de usarse.
   */
  category?: string | null;
  categoryOrder?: number | null;
  sortOrder?: number | null;
};

export type AvailabilityDay = {
  date: string;
  slots: string[];
};

export type BookingProfile = {
  slug: string;
  clinicName: string;
  dentistName: string | null;
  specialty: string | null;
  phone: string | null;
  address: string | null;
  timeZone: string;
};

export type PatientLookup = {
  found: boolean;
  /**
   * Telefono y correo llegan enmascarados: alcanzan para que el paciente
   * reconozca lo suyo y confirme, pero no para cosechar contactos probando RUT.
   */
  patient?: {
    id: string;
    firstName: string;
    phoneMasked: string | null;
    emailMasked: string | null;
    hasPhone: boolean;
    hasEmail: boolean;
  };
};

export type BookingRequestPayload = {
  serviceId: string;
  preferredDate: string;
  preferredTime: string;
  notes?: string;
  source?: string;
  customer: {
    rut: string;
    firstName: string;
    lastName: string;
    /** Vacio = conservar el de la ficha. Obligatorio si la ficha es nueva. */
    phone?: string;
    email?: string;
    /** Solo al crear ficha; una existente ya los tiene. */
    birthdate?: string;
    insurance?: string;
  };
};

export type BookingConfirmation = {
  ok: true;
  appointmentId: string;
  patientId: string;
  isNewPatient: boolean;
  startTime: string;
  date: string;
  time: string;
  status: string;
};

export const isConfigured = (): boolean => Boolean(API_URL && SECRET_KEY);

type ApiError = { message?: string | string[]; errors?: { validation?: string[] } };

const readError = async (response: Response): Promise<string> => {
  try {
    const payload = (await response.json()) as ApiError;
    const validation = payload.errors?.validation;
    if (validation?.length) return validation.join(". ");
    if (Array.isArray(payload.message)) return payload.message.join(". ");
    if (payload.message) return payload.message;
  } catch {
    // Respuesta sin cuerpo JSON: caemos al mensaje genérico de abajo.
  }
  return "No pudimos completar la operacion. Intenta nuevamente.";
};

const call = async <T>(
  path: string,
  init: RequestInit = {},
): Promise<DentalOpsResult<T>> => {
  if (!API_URL || !SECRET_KEY) {
    return {
      ok: false,
      status: 503,
      configured: false,
      message:
        "La agenda aun no esta conectada. Define DENTALOPS_API_URL y DENTALOPS_BOOKING_SECRET.",
    };
  }

  try {
    const response = await fetch(`${API_URL}/public/booking${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        "X-Booking-Key": SECRET_KEY,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
      cache: "no-store",
    });

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        configured: true,
        message: await readError(response),
      };
    }

    return { ok: true, data: (await response.json()) as T };
  } catch {
    return {
      ok: false,
      status: 502,
      configured: true,
      message: "No hubo conexion con el sistema de agenda. Intenta nuevamente.",
    };
  }
};

export const getProfile = () => call<BookingProfile>("/profile");

export const getServices = () => call<{ services: BookingService[] }>("/services");

export const getAvailability = (params: {
  from: string;
  to: string;
  serviceId?: string;
}) => {
  const query = new URLSearchParams({ from: params.from, to: params.to });
  if (params.serviceId) query.set("serviceId", params.serviceId);
  return call<{ from: string; to: string; timeZone: string; days: AvailabilityDay[] }>(
    `/availability?${query.toString()}`,
  );
};

export const lookupPatient = (rut: string) =>
  call<PatientLookup>(`/patient-lookup?rut=${encodeURIComponent(rut)}`);

export const requestAppointment = (payload: BookingRequestPayload) =>
  call<BookingConfirmation>("/request", {
    method: "POST",
    body: JSON.stringify(payload),
  });
