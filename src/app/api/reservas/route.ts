import { NextResponse } from "next/server";
import { isConfigured, requestAppointment } from "@/lib/dentalops";

/**
 * Registra la hora en DentalOps.
 *
 * El payload se arma exactamente como lo espera la API: su ValidationPipe corre
 * con forbidNonWhitelisted, asi que cualquier campo de mas (serviceName,
 * createdAt, patientType…) hace fallar el request entero. Lo que el formulario
 * necesita y la API no recibe se queda aqui.
 */

type IncomingBody = {
  serviceId?: string;
  preferredDate?: string;
  preferredTime?: string;
  notes?: string;
  source?: string;
  customer?: {
    rut?: string;
    firstName?: string;
    lastName?: string;
    phone?: string;
    email?: string;
    birthdate?: string;
    insurance?: string;
  };
  /** true = ficha existente; el telefono puede venir vacio y se conserva. */
  isExistingPatient?: boolean;
};

const isValidEmail = (email: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const bad = (message: string) =>
  NextResponse.json({ ok: false, message }, { status: 400 });

export async function POST(request: Request) {
  let body: IncomingBody;

  try {
    body = (await request.json()) as IncomingBody;
  } catch {
    return bad("Formato de solicitud invalido.");
  }

  const serviceId = body.serviceId?.trim() ?? "";
  const customer = body.customer ?? {};
  const rut = (customer.rut ?? "").replace(/[^0-9kK]/g, "").toUpperCase();
  const firstName = customer.firstName?.trim() ?? "";
  const lastName = customer.lastName?.trim() ?? "";
  const phone = customer.phone?.trim() ?? "";
  const email = customer.email?.trim() ?? "";
  const preferredDate = body.preferredDate?.trim() ?? "";
  const preferredTime = body.preferredTime?.trim() ?? "";
  const notes = body.notes?.trim() ?? "";
  const birthdate = customer.birthdate?.trim() ?? "";
  const insurance = customer.insurance?.trim() ?? "";
  const isExistingPatient = body.isExistingPatient === true;

  // serviceId es el UUID del catalogo que entrega /api/booking/services.
  if (!serviceId) return bad("Selecciona un servicio valido.");
  if (rut.length < 8) return bad("Ingresa un RUT valido.");
  if (firstName.length < 2) return bad("Ingresa un nombre valido.");
  if (lastName.length < 2) return bad("Ingresa un apellido valido.");
  // Una ficha existente puede dejarlo vacio: el sitio solo vio la mascara y el
  // backend conserva el guardado. Una ficha nueva necesita telefono de verdad.
  if (phone && phone.replace(/\D/g, "").length < 8) return bad("Ingresa un telefono valido.");
  if (!isExistingPatient && !phone) return bad("Ingresa un telefono valido.");
  if (!isExistingPatient && !/^\d{4}-\d{2}-\d{2}$/.test(birthdate)) {
    return bad("Ingresa tu fecha de nacimiento.");
  }
  if (!isExistingPatient && !insurance) return bad("Selecciona tu prevision.");
  if (email && !isValidEmail(email)) return bad("El email no tiene un formato valido.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(preferredDate)) return bad("Selecciona una fecha valida.");
  if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(preferredTime)) return bad("Selecciona una hora valida.");

  if (!isConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "La agenda aun no esta conectada. Define DENTALOPS_API_URL y DENTALOPS_BOOKING_SECRET.",
      },
      { status: 503 },
    );
  }

  const result = await requestAppointment({
    serviceId,
    preferredDate,
    preferredTime,
    notes: notes || undefined,
    source: body.source?.trim() || "web",
    customer: {
      rut,
      firstName,
      lastName,
      phone: phone || undefined,
      email: email || undefined,
      // Solo viajan al crear ficha; en una existente el backend los ignora.
      birthdate: isExistingPatient ? undefined : birthdate,
      insurance: isExistingPatient ? undefined : insurance,
    },
  });

  if (!result.ok) {
    // 409 = la hora se tomó mientras el paciente llenaba el formulario.
    const status = result.status === 409 ? 409 : result.status === 429 ? 429 : 502;
    return NextResponse.json(
      {
        ok: false,
        message:
          status === 409
            ? "Esa hora acaba de ser tomada. Elige otro horario disponible."
            : result.message,
      },
      { status },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      message: "Reserva registrada. Te contactaremos para confirmar.",
      appointmentId: result.data.appointmentId,
      isNewPatient: result.data.isNewPatient,
      date: result.data.date,
      time: result.data.time,
    },
    { status: 201 },
  );
}
