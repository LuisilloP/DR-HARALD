"use client";

import {
  FormEvent,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Image from "next/image";
import Link from "next/link";
import {
  RiArrowDownSLine,
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiCalendarScheduleLine,
  RiCheckFill,
  RiCheckboxCircleFill,
  RiCloseLine,
  RiErrorWarningLine,
  RiPulseLine,
  RiSearchLine,
  RiStethoscopeLine,
  RiTimerLine,
  RiTimeLine,
  RiUser3Line,
  RiUserAddLine,
  RiUserFollowLine,
} from "react-icons/ri";
import { CONTACT, DOCTOR } from "@/lib/constants";

/* ─── Types ─── */

type BookingFormData = {
  serviceId: string;
  preferredDate: string;
  preferredTime: string;
  notes: string;
};

/** "" = the patient has not answered whether they are already registered. */
type PatientMode = "" | "existing" | "guest";

type LookupState =
  | "idle"
  | "loading"
  | "found"
  | "not-found"
  | "unavailable"
  | "error";

type PatientLookupResponse = {
  ok: boolean;
  configured: boolean;
  found: boolean;
  message?: string;
  /**
   * Solo nombre de pila: la API no entrega apellido, telefono ni correo a partir
   * de un RUT, para que nadie pueda barrer el registro de pacientes.
   */
  patient?: {
    id: string;
    rut: string;
    firstName: string;
    phoneMasked: string | null;
    emailMasked: string | null;
    hasPhone: boolean;
    hasEmail: boolean;
  };
};

type ClientFormData = {
  rut: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  birthdate: string;
  insurance: string;
};

/**
 * Datos de contacto de una ficha existente. Solo llegan enmascarados; mientras
 * el paciente los de por buenos, el campo va vacio y el backend conserva el
 * guardado. Si elige cambiarlo, se abre el input y manda el nuevo.
 */
type MaskedContact = {
  phoneMasked: string | null;
  emailMasked: string | null;
  hasPhone: boolean;
  hasEmail: boolean;
};

/** Previsiones que se ofrecen al crear ficha. */
const INSURANCE_OPTIONS = [
  "Fonasa",
  "Isapre",
  "Particular",
] as const;

type BookingApiResponse = {
  ok: boolean;
  message: string;
};

/** Servicio reservable tal como lo publica DentalOps. `id` es el UUID de catalogo. */
type BookingServiceOption = {
  id: string;
  title: string;
  durationMin: number;
  price: number;
  /** Agrupacion que manda la agenda. Ausente hoy: se deduce del nombre. */
  category: string | null;
  categoryOrder: number | null;
  sortOrder: number | null;
};

type ServicesApiResponse = {
  ok: boolean;
  configured: boolean;
  message?: string;
  services: Array<{
    id: string;
    name: string;
    durationMin: number;
    price: number;
    category?: string | null;
    categoryOrder?: number | null;
    sortOrder?: number | null;
  }>;
};

type AvailabilityApiResponse = {
  ok: boolean;
  configured: boolean;
  message?: string;
  days: Array<{ date: string; slots: string[] }>;
};

type RemoteState = "idle" | "loading" | "ready" | "error";

type WeekDayAvailability = {
  id: string;
  isoDate: string;
  dayShort: string;
  dayNumber: string;
  monthShort: string;
  slots: string[];
  isPast: boolean;
};

/* ─── Constants ─── */

const STEPS = ["Servicio", "Semana y hora", "Datos cliente", "Confirmar"] as const;

/* ─── Helpers ─── */

/**
 * DentalOps no expone categoria por servicio, asi que se deduce del nombre. El
 * orden manda: gana la primera regla que calce, y lo que no calza cae en "Otros".
 * Es solo presentacion, el id que viaja al backend no cambia.
 */
const SERVICE_CATEGORIES: { id: string; label: string; test: RegExp }[] = [
  { id: "urgencias", label: "Urgencias", test: /urgencia/ },
  { id: "consultas", label: "Consultas y controles", test: /consulta|control/ },
  {
    id: "prevencion",
    label: "Prevencion e higiene",
    test: /limpieza|profilaxis|fluorizacion|sellante/,
  },
  { id: "estetica", label: "Estetica dental", test: /blanqueamiento|carilla/ },
  { id: "restauracion", label: "Restauraciones", test: /resina/ },
  { id: "endodoncia", label: "Endodoncia", test: /endodoncia|pulpotomia/ },
  {
    id: "periodoncia",
    label: "Periodoncia",
    test: /curetaje|raspado|destartraje/,
  },
  {
    id: "cirugia",
    label: "Cirugia y extracciones",
    test: /extraccion|frenectomia|gingivectomia|quirurgic/,
  },
  {
    id: "protesis",
    label: "Implantes y protesis",
    test: /implante|protesis|puente|corona/,
  },
  {
    id: "ortodoncia",
    label: "Ortodoncia",
    test: /bracket|alineador|retenedor|ortodonc/,
  },
  {
    id: "pediatria",
    label: "Odontopediatria",
    test: /pediatric|mantenedor/,
  },
  { id: "radiografias", label: "Radiografias", test: /radiografia/ },
];

const OTHER_CATEGORY = { id: "otros", label: "Otros tratamientos" };

/** Lowercase without accents, so "Protesis" y "Prótesis" calzan igual. */
const normalizeText = (value: string): string =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const categoryIdFor = (title: string): string => {
  const normalized = normalizeText(title);
  const match = SERVICE_CATEGORIES.find((category) =>
    category.test.test(normalized),
  );
  return match ? match.id : OTHER_CATEGORY.id;
};

/** Time bands keep a 33-slot day readable instead of one long column. */
const SLOT_BANDS = [
  { id: "manana", label: "Manana", endHour: 12 },
  { id: "tarde", label: "Tarde", endHour: 18 },
  { id: "noche", label: "Tarde-noche", endHour: 24 },
];

const groupSlotsByBand = (
  slots: string[],
): { id: string; label: string; slots: string[] }[] =>
  SLOT_BANDS.map((band, index) => {
    const startHour = index === 0 ? 0 : SLOT_BANDS[index - 1].endHour;
    return {
      id: band.id,
      label: band.label,
      slots: slots.filter((slot) => {
        const hour = Number(slot.slice(0, 2));
        return hour >= startHour && hour < band.endHour;
      }),
    };
  }).filter((band) => band.slots.length > 0);

const formatPrice = (value: number): string =>
  new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0,
  }).format(value);

const isValidEmail = (value: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/** Chilean RUT check digit (modulus 11). */
const isValidRut = (value: string): boolean => {
  const clean = value.replace(/[^0-9kK]/g, "").toUpperCase();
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

const sanitizeRut = (value: string): string =>
  value
    .replace(/\./g, "")
    .replace(/\s+/g, "")
    .replace(/-/g, "")
    .toUpperCase();

/** Formats a RUT string as XX.XXX.XXX-X while the user types. */
const formatRut = (raw: string): string => {
  const clean = raw.replace(/[^0-9kK]/g, "").toUpperCase();
  if (clean.length === 0) return "";
  if (clean.length === 1) return clean;

  const body = clean.slice(0, -1);
  const verifier = clean.slice(-1);

  // Add dots every 3 digits from right to left
  const reversed = body.split("").reverse();
  const chunks: string[] = [];
  for (let i = 0; i < reversed.length; i += 3) {
    chunks.push(reversed.slice(i, i + 3).reverse().join(""));
  }
  const formatted = chunks.reverse().join(".");

  return `${formatted}-${verifier}`;
};

const SLOT_TIMER_SECONDS = 5 * 60; // 5 minutes

/** Weeks the patient can browse forward from the current one. */
const MAX_WEEKS_AHEAD = 8;

/** text-base on mobile keeps iOS from zooming in on focus. */
const FIELD_CLASS =
  "mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-3 text-base outline-hidden transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-200 sm:px-4 sm:text-sm";

const normalizePhone = (value: string): string => {
  const digits = value.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("56")) return `+${digits}`;
  if (digits.startsWith("9") && digits.length === 9) return `+56${digits}`;
  if (digits.length === 8) return `+569${digits}`;
  return `+${digits}`;
};

/** Local YYYY-MM-DD, without the UTC shift of toISOString(). */
const toIsoDate = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const startOfToday = (): Date => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
};

/** Monday of the week the given date belongs to. */
const startOfWeek = (date: Date): Date => {
  const monday = new Date(date);
  const weekDay = monday.getDay();
  monday.setDate(monday.getDate() + (weekDay === 0 ? -6 : 1 - weekDay));
  monday.setHours(0, 0, 0, 0);
  return monday;
};

/**
 * Los 7 dias de la semana, sin horas todavia: las horas reales llegan despues
 * desde /api/booking/disponibilidad y se inyectan por fecha. Este armazon existe
 * para que el calendario pueda pintarse mientras la consulta viaja.
 */
const buildWeekSkeleton = (
  weekOffset: number,
  slotsByDate: Record<string, string[]> = {},
): WeekDayAvailability[] => {
  const today = startOfToday();
  const monday = startOfWeek(today);
  monday.setDate(monday.getDate() + weekOffset * 7);

  const dayFormatter = new Intl.DateTimeFormat("es-CL", { weekday: "short" });
  const monthFormatter = new Intl.DateTimeFormat("es-CL", { month: "short" });

  return Array.from({ length: 7 }, (_, index) => {
    const current = new Date(monday);
    current.setDate(monday.getDate() + index);

    const isPast = current.getTime() < today.getTime();
    const isoDate = toIsoDate(current);

    return {
      id: isoDate,
      isoDate,
      dayShort: dayFormatter.format(current).replace(".", ""),
      dayNumber: String(current.getDate()),
      monthShort: monthFormatter.format(current).replace(".", ""),
      slots: isPast ? [] : (slotsByDate[isoDate] ?? []),
      isPast,
    };
  });
};

const formatWeekRange = (days: WeekDayAvailability[]): string => {
  if (days.length === 0) return "";
  const formatter = new Intl.DateTimeFormat("es-CL", {
    day: "numeric",
    month: "short",
  });
  const first = formatter
    .format(new Date(`${days[0].isoDate}T00:00:00`))
    .replace(".", "");
  const last = formatter
    .format(new Date(`${days[days.length - 1].isoDate}T00:00:00`))
    .replace(".", "");
  return `${first} - ${last}`;
};

const formatHumanDate = (isoDate: string): string => {
  if (!isoDate) return "Sin seleccionar";
  const date = new Date(`${isoDate}T00:00:00`);
  return new Intl.DateTimeFormat("es-CL", {
    weekday: "short",
    day: "2-digit",
    month: "short",
  })
    .format(date)
    .replace(".", "");
};

const initialClientData: ClientFormData = {
  rut: "",
  firstName: "",
  lastName: "",
  phone: "",
  email: "",
  birthdate: "",
  insurance: "",
};

/* ─── Main Component ─── */

export default function BookingPage() {
  const [weekOffset, setWeekOffset] = useState(0);

  // Catalogo reservable, tal como lo publica DentalOps.
  const [services, setServices] = useState<BookingServiceOption[]>([]);
  const [servicesState, setServicesState] = useState<RemoteState>("idle");
  const [servicesError, setServicesError] = useState("");

  // Horas libres de la semana visible, indexadas por fecha ISO.
  const [slotsByDate, setSlotsByDate] = useState<Record<string, string[]>>({});
  const [availabilityState, setAvailabilityState] = useState<RemoteState>("idle");
  const [availabilityError, setAvailabilityError] = useState("");
  /** Se incrementa para forzar una recarga de horas (p. ej. tras un 409). */
  const [availabilityRefresh, setAvailabilityRefresh] = useState(0);

  const [selectedDayId, setSelectedDayId] = useState<string>("");
  const [formData, setFormData] = useState<BookingFormData>({
    serviceId: "",
    preferredDate: "",
    preferredTime: "",
    notes: "",
  });
  const [clientData, setClientData] = useState<ClientFormData>(initialClientData);
  const [activeBandId, setActiveBandId] = useState("");
  const [serviceQuery, setServiceQuery] = useState("");
  const [openCategoryId, setOpenCategoryId] = useState("");
  const [patientMode, setPatientMode] = useState<PatientMode>("");
  const [lookupState, setLookupState] = useState<LookupState>("idle");
  const [lookupMessage, setLookupMessage] = useState("");
  const [maskedContact, setMaskedContact] = useState<MaskedContact | null>(null);
  const [editingPhone, setEditingPhone] = useState(false);
  const [editingEmail, setEditingEmail] = useState(false);
  const [isClientModalOpen, setIsClientModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [slotTimerSeconds, setSlotTimerSeconds] = useState(0);
  const [timerResetKey, setTimerResetKey] = useState(0);

  const calendarScrollRef = useRef<HTMLDivElement>(null);
  const didOpenFirstCategory = useRef(false);
  const timerIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ─── Catalogo de servicios ───────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    setServicesState("loading");

    void (async () => {
      try {
        const response = await fetch("/api/booking/servicios");
        const payload = (await response.json()) as ServicesApiResponse;
        if (cancelled) return;

        if (!payload.ok || !payload.services?.length) {
          setServices([]);
          setServicesState("error");
          setServicesError(
            payload.message ||
              "No pudimos cargar los servicios. Recarga la pagina o llamanos.",
          );
          return;
        }

        setServices(
          payload.services.map((service, index) => ({
            id: service.id,
            title: service.name,
            durationMin: service.durationMin,
            price: service.price,
            category: service.category?.trim() || null,
            categoryOrder: service.categoryOrder ?? null,
            // Sin sortOrder se respeta el orden en que llego la lista.
            sortOrder: service.sortOrder ?? index,
          })),
        );
        setServicesState("ready");
        setServicesError("");
      } catch {
        if (cancelled) return;
        setServicesState("error");
        setServicesError("No hubo conexion con la agenda. Intenta nuevamente.");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // ─── Disponibilidad de la semana visible ─────────────────────────────────
  // Depende del servicio: la duracion cambia que bloques caben en el dia.
  useEffect(() => {
    const week = buildWeekSkeleton(weekOffset);
    const from = week[0].isoDate;
    const to = week[week.length - 1].isoDate;

    let cancelled = false;
    setAvailabilityState("loading");

    void (async () => {
      try {
        const query = new URLSearchParams({ from, to });
        if (formData.serviceId) query.set("serviceId", formData.serviceId);

        const response = await fetch(`/api/booking/disponibilidad?${query}`);
        const payload = (await response.json()) as AvailabilityApiResponse;
        if (cancelled) return;

        if (!payload.ok) {
          setSlotsByDate({});
          setAvailabilityState("error");
          setAvailabilityError(
            payload.message || "No pudimos cargar las horas disponibles.",
          );
          return;
        }

        setSlotsByDate(
          Object.fromEntries((payload.days ?? []).map((day) => [day.date, day.slots])),
        );
        setAvailabilityState("ready");
        setAvailabilityError("");
      } catch {
        if (cancelled) return;
        setSlotsByDate({});
        setAvailabilityState("error");
        setAvailabilityError("No hubo conexion con la agenda. Intenta nuevamente.");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [weekOffset, formData.serviceId, availabilityRefresh]);

  /**
   * Cuando llegan las horas, deja preseleccionado el primer dia con cupo. Si la
   * hora elegida ya no esta (alguien la tomo, o cambio el servicio y su
   * duracion), se suelta para que el paciente elija otra en vez de enviar una
   * que el backend va a rechazar.
   */
  useEffect(() => {
    if (availabilityState !== "ready") return;

    const week = buildWeekSkeleton(weekOffset, slotsByDate);
    const daysWithSlots = week.filter((day) => day.slots.length > 0);

    setSelectedDayId((current) => {
      if (current && week.some((day) => day.id === current && day.slots.length > 0)) {
        return current;
      }
      return daysWithSlots[0]?.id ?? "";
    });

    setFormData((prev) => {
      if (!prev.preferredDate) {
        const first = daysWithSlots[0];
        return first ? { ...prev, preferredDate: first.isoDate } : prev;
      }

      const stillOffered = slotsByDate[prev.preferredDate];
      if (stillOffered === undefined) return prev; // otra semana: no se toca
      if (prev.preferredTime && !stillOffered.includes(prev.preferredTime)) {
        return { ...prev, preferredTime: "" };
      }
      return prev;
    });
  }, [availabilityState, slotsByDate, weekOffset]);

  // Start / reset timer when a time slot is selected
  useEffect(() => {
    // Clear any existing timer
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }

    if (!formData.preferredTime) {
      setSlotTimerSeconds(0);
      return;
    }

    // Start countdown
    setSlotTimerSeconds(SLOT_TIMER_SECONDS);
    timerIntervalRef.current = setInterval(() => {
      setSlotTimerSeconds((prev) => {
        if (prev <= 1) {
          if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
          timerIntervalRef.current = null;
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
    };
  }, [formData.preferredTime, formData.preferredDate, timerResetKey]);

  const weekAvailability = useMemo(
    () => buildWeekSkeleton(weekOffset, slotsByDate),
    [weekOffset, slotsByDate],
  );

  const selectedService = useMemo(
    () => services.find((service) => service.id === formData.serviceId),
    [services, formData.serviceId],
  );

  const selectedDay = useMemo(
    () => weekAvailability.find((day) => day.id === selectedDayId) ?? null,
    [selectedDayId, weekAvailability],
  );

  const weekRangeLabel = useMemo(
    () => formatWeekRange(weekAvailability),
    [weekAvailability],
  );
  const hasWeekSlots = weekAvailability.some((day) => day.slots.length > 0);
  /** The pick lives in another week: it is kept, not discarded. */
  const isSelectionOutsideWeek =
    Boolean(formData.preferredDate) && selectedDay === null;
  const weekLabel =
    weekOffset === 0
      ? "Esta semana"
      : weekOffset === 1
        ? "Proxima semana"
        : `En ${weekOffset} semanas`;

  // "Otro servicio" ya no existe como opcion: el backend solo acepta servicios de
  // su catalogo, y ofrecer uno que no puede agendarse rompe la reserva al final.
  // Lo que no calce se describe en el campo de comentarios.
  const resolvedServiceName = selectedService?.title ?? "";

  const isSearchingServices = serviceQuery.trim().length > 0;

  const serviceGroups = useMemo(() => {
    const query = normalizeText(serviceQuery.trim());
    const matches = query
      ? services.filter((service) =>
          normalizeText(service.title).includes(query),
        )
      : services;

    // Si la agenda ya manda categorias, esas mandan: cada profesional las
    // ordena segun su especialidad y el sitio no tiene que adivinar nada.
    const hasApiCategories = services.some((service) => service.category);

    if (hasApiCategories) {
      const byCategory = new Map<
        string,
        { id: string; label: string; order: number; services: BookingServiceOption[] }
      >();

      for (const service of matches) {
        const label = service.category || OTHER_CATEGORY.label;
        const existing = byCategory.get(label);

        if (existing) {
          existing.services.push(service);
          // Una categoria vale lo que su miembro mejor posicionado.
          existing.order = Math.min(
            existing.order,
            service.categoryOrder ?? Number.MAX_SAFE_INTEGER,
          );
          continue;
        }

        byCategory.set(label, {
          id: label,
          label,
          order: service.categoryOrder ?? Number.MAX_SAFE_INTEGER,
          services: [service],
        });
      }

      return [...byCategory.values()]
        .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, "es"))
        .map((group) => ({
          id: group.id,
          label: group.label,
          services: [...group.services].sort(
            (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
          ),
        }));
    }

    const buckets = [...SERVICE_CATEGORIES, OTHER_CATEGORY].map((category) => ({
      id: category.id,
      label: category.label,
      services: matches.filter(
        (service) => categoryIdFor(service.title) === category.id,
      ),
    }));

    return buckets.filter((group) => group.services.length > 0);
  }, [services, serviceQuery]);

  const matchingServicesCount = useMemo(
    () => serviceGroups.reduce((total, group) => total + group.services.length, 0),
    [serviceGroups],
  );

  const slotBands = useMemo(
    () => groupSlotsByBand(selectedDay?.slots ?? []),
    [selectedDay],
  );

  const activeBand =
    slotBands.find((band) => band.id === activeBandId) ?? slotBands[0] ?? null;

  const isStep1Ready = Boolean(selectedService);
  const isStep2Ready = Boolean(formData.preferredDate && formData.preferredTime);
  const normalizedPhone = normalizePhone(clientData.phone);
  const rutDigits = sanitizeRut(clientData.rut);
  const isRutComplete = rutDigits.length >= 8;
  const isRutValid = isValidRut(rutDigits);
  /** Full form shows for a new patient, or once the lookup has been attempted. */
  const showClientFields =
    patientMode === "guest" ||
    (patientMode === "existing" &&
      lookupState !== "idle" &&
      lookupState !== "loading");
  /**
   * Ficha encontrada: el telefono y el correo guardados valen como completos
   * mientras el paciente no los reemplace, porque el sitio nunca los vio en
   * claro. Solo se validan los campos que realmente escribio.
   */
  const hasExistingRecord = lookupState === "found" && maskedContact !== null;
  const keepsStoredPhone =
    hasExistingRecord && !editingPhone && (maskedContact?.hasPhone ?? false);
  const keepsStoredEmail =
    hasExistingRecord && !editingEmail && (maskedContact?.hasEmail ?? false);

  const isPhoneReady =
    keepsStoredPhone || normalizedPhone.replace(/\D/g, "").length >= 11;
  const isEmailReady = keepsStoredEmail || isValidEmail(clientData.email.trim());

  // Nacimiento y prevision solo al crear ficha: una existente ya los tiene, y
  // el resto de la ficha clinica se completa en la consulta con el doctor.
  const needsNewRecordFields = patientMode === "guest" || lookupState === "not-found";
  const isBirthdateReady =
    !needsNewRecordFields || /^\d{4}-\d{2}-\d{2}$/.test(clientData.birthdate);
  const isInsuranceReady = !needsNewRecordFields || clientData.insurance !== "";

  const isStep3Ready =
    patientMode !== "" &&
    showClientFields &&
    isRutValid &&
    clientData.firstName.trim().length >= 2 &&
    clientData.lastName.trim().length >= 2 &&
    isPhoneReady &&
    isEmailReady &&
    isBirthdateReady &&
    isInsuranceReady;
  const isStep4Ready = Boolean(successMessage);

  const completedSteps = [isStep1Ready, isStep2Ready, isStep3Ready, isStep4Ready]
    .filter(Boolean).length;
  const progressValue = (completedSteps / STEPS.length) * 100;
  const ctaLabel = submitting
    ? "Enviando reserva..."
    : isStep3Ready
      ? "Revisar y confirmar reserva"
      : "Completar datos del cliente";

  /* ─── Handlers ─── */

  const handleInputChange = (key: keyof BookingFormData, value: string): void => {
    setFormData((prev) => ({ ...prev, [key]: value }));
    setError("");
    setSuccessMessage("");
  };

  const handleClientChange = (key: keyof ClientFormData, value: string): void => {
    const finalValue = key === "rut" ? formatRut(value) : value;
    setClientData((prev) => ({ ...prev, [key]: finalValue }));

    // Editing the RUT invalidates whatever the previous lookup returned.
    if (key === "rut") {
      setLookupState("idle");
      setLookupMessage("");
      setMaskedContact(null);
      setEditingPhone(false);
      setEditingEmail(false);
    }

    setModalError("");
    setError("");
    setSuccessMessage("");
  };

  const selectPatientMode = (mode: PatientMode): void => {
    setPatientMode(mode);
    setLookupState("idle");
    setLookupMessage("");
    setMaskedContact(null);
    setEditingPhone(false);
    setEditingEmail(false);
    setModalError("");
  };

  const resetPatientMode = (): void => {
    setPatientMode("");
    setLookupState("idle");
    setLookupMessage("");
    setMaskedContact(null);
    setEditingPhone(false);
    setEditingEmail(false);
    setModalError("");
    setClientData(initialClientData);
  };

  const handlePatientLookup = async (): Promise<void> => {
    if (!isRutValid) {
      setLookupState("error");
      setLookupMessage("Revisa el RUT: el digito verificador no cuadra.");
      return;
    }

    setLookupState("loading");
    setLookupMessage("");
    setModalError("");

    try {
      const response = await fetch(
        `/api/pacientes?rut=${encodeURIComponent(rutDigits)}`,
      );
      const payload = (await response.json()) as PatientLookupResponse;

      if (!response.ok || !payload.ok) {
        setLookupState("error");
        setLookupMessage(
          payload.message || "No pudimos consultar tu ficha. Intenta nuevamente.",
        );
        return;
      }

      if (!payload.configured) {
        setLookupState("unavailable");
        setLookupMessage(
          payload.message ||
            "La busqueda de fichas aun no esta conectada. Completa tus datos.",
        );
        return;
      }

      if (!payload.found || !payload.patient) {
        setLookupState("not-found");
        setLookupMessage(
          payload.message ||
            "No encontramos una ficha con ese RUT. Completa tus datos y la creamos.",
        );
        return;
      }

      const patient = payload.patient;
      setClientData((prev) => ({
        ...prev,
        firstName: patient.firstName || prev.firstName,
        // Vacios a proposito: el backend conserva los guardados mientras el
        // paciente no elija cambiarlos.
        phone: "",
        email: "",
      }));
      setMaskedContact({
        phoneMasked: patient.phoneMasked,
        emailMasked: patient.emailMasked,
        hasPhone: patient.hasPhone,
        hasEmail: patient.hasEmail,
      });
      setEditingPhone(!patient.hasPhone);
      setEditingEmail(!patient.hasEmail);
      setLookupState("found");
      setLookupMessage("");
    } catch {
      setLookupState("error");
      setLookupMessage(
        "No hubo conexion con el sistema de fichas. Intenta nuevamente.",
      );
    }
  };

  const handleServiceSelect = (serviceId: string): void => {
    handleInputChange("serviceId", serviceId);
    setServiceQuery("");
  };

  const clearServiceSelection = (): void => {
    setFormData((prev) => ({
      ...prev,
      serviceId: "",
      preferredTime: "",
    }));
    setError("");
    setSuccessMessage("");
  };

  const handleSelectDay = (day: WeekDayAvailability): void => {
    setSelectedDayId(day.id);
    setFormData((prev) => ({
      ...prev,
      preferredDate: day.isoDate,
      preferredTime: "",
    }));
    setError("");
    setSuccessMessage("");
  };

  const handleSelectTime = (slot: string): void => {
    handleInputChange("preferredTime", slot);
  };

  const timerMinutes = Math.floor(slotTimerSeconds / 60);
  const timerSecs = slotTimerSeconds % 60;
  const timerDisplay = `${timerMinutes}:${String(timerSecs).padStart(2, "0")}`;
  const isTimerExpired = formData.preferredTime !== "" && slotTimerSeconds === 0;
  const isTimerActive = formData.preferredTime !== "" && slotTimerSeconds > 0;

  /**
   * Keeps the band tab pointing somewhere real: the band holding the chosen
   * time, the one the patient was already browsing, or the first with slots.
   */
  useEffect(() => {
    if (slotBands.length === 0) {
      setActiveBandId("");
      return;
    }

    const bandWithSelection = formData.preferredTime
      ? slotBands.find((band) => band.slots.includes(formData.preferredTime))
      : undefined;

    setActiveBandId((previous) => {
      if (bandWithSelection) return bandWithSelection.id;
      if (slotBands.some((band) => band.id === previous)) return previous;
      return slotBands[0].id;
    });
  }, [slotBands, formData.preferredTime]);

  /** The first group starts open, be it from the API or from the fallback. */
  useEffect(() => {
    if (didOpenFirstCategory.current || serviceGroups.length === 0) return;
    didOpenFirstCategory.current = true;
    setOpenCategoryId(serviceGroups[0].id);
  }, [serviceGroups]);

  /** Without this the strip can sit on another day than the slots below it. */
  useEffect(() => {
    const container = calendarScrollRef.current;
    if (!container || !selectedDayId) return;

    const card = container.querySelector<HTMLElement>(
      `[data-day-id="${selectedDayId}"]`,
    );
    if (!card) return;

    const centered =
      card.offsetLeft - (container.clientWidth - card.clientWidth) / 2;
    container.scrollTo({ left: Math.max(0, centered), behavior: "smooth" });
  }, [selectedDayId, weekAvailability]);

  const scrollCalendar = useCallback((direction: "left" | "right") => {
    const container = calendarScrollRef.current;
    if (!container) return;
    const scrollAmount = container.clientWidth * 0.7;
    container.scrollBy({
      left: direction === "left" ? -scrollAmount : scrollAmount,
      behavior: "smooth",
    });
  }, []);

  const goToWeek = useCallback((direction: -1 | 1): void => {
    setWeekOffset((prev) => {
      const next = prev + direction;
      if (next < 0 || next > MAX_WEEKS_AHEAD) return prev;
      return next;
    });
    setError("");
    setSuccessMessage("");
  }, []);

  const openClientModal = (): void => {
    if (!isStep1Ready || !isStep2Ready) {
      setError("Primero selecciona servicio, dia y hora.");
      return;
    }
    setError("");
    setModalError("");
    setIsClientModalOpen(true);
  };

  const handleConfirmReservation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!selectedService || !isStep1Ready || !isStep2Ready) {
      setModalError("Faltan datos de servicio o agenda.");
      return;
    }

    if (patientMode === "") {
      setModalError("Indica si eres paciente nuevo o ya estas registrado.");
      return;
    }

    if (!isRutValid) {
      setModalError("El RUT no es valido. Revisa el digito verificador.");
      return;
    }

    if (!isStep3Ready) {
      setModalError("Completa RUT, nombre, apellido, telefono y email validos.");
      return;
    }

    setSubmitting(true);
    setError("");
    setSuccessMessage("");

    try {
      const response = await fetch("/api/reservas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Solo los campos que acepta la API: su validacion corre con
        // forbidNonWhitelisted y rechaza el request entero por un campo de mas.
        body: JSON.stringify({
          serviceId: formData.serviceId,
          preferredDate: formData.preferredDate,
          preferredTime: formData.preferredTime,
          notes: formData.notes,
          source: "web-reservas",
          isExistingPatient: hasExistingRecord,
          customer: {
            rut: sanitizeRut(clientData.rut),
            firstName: clientData.firstName.trim(),
            lastName: clientData.lastName.trim(),
            // Vacio = conservar el guardado. El sitio nunca vio el valor real,
            // asi que solo manda lo que el paciente escribio de nuevo.
            phone: keepsStoredPhone ? "" : normalizedPhone,
            email: keepsStoredEmail ? "" : clientData.email.trim(),
            birthdate: needsNewRecordFields ? clientData.birthdate : undefined,
            insurance: needsNewRecordFields ? clientData.insurance : undefined,
          },
        }),
      });

      const payload = (await response.json()) as BookingApiResponse;

      if (!response.ok || !payload.ok) {
        const message =
          payload.message ||
          "No pudimos procesar tu reserva. Intenta nuevamente en unos minutos.";

        // 409 = alguien tomo la hora mientras se llenaba el formulario. Se cierra
        // el modal y se sueltan fecha/hora para que el calendario se recargue.
        if (response.status === 409) {
          setIsClientModalOpen(false);
          setFormData((prev) => ({ ...prev, preferredTime: "" }));
          setAvailabilityRefresh((prev) => prev + 1);
        }

        setError(message);
        setModalError(response.status === 409 ? "" : message);
        return;
      }

      setSuccessMessage(
        payload.message ||
          "Reserva enviada correctamente. Te contactaremos para confirmar.",
      );
      setIsClientModalOpen(false);
    } catch {
      setModalError(
        "No hubo conexion con el servidor de reservas. Intentalo nuevamente.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  /* ─── Render ─── */

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-slate-100 text-slate-900">
      {/* Decorative blobs */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-28 top-16 h-72 w-72 rounded-full bg-cyan-300/25 blur-3xl" />
        <div className="absolute -right-20 top-1/3 h-80 w-80 rounded-full bg-emerald-300/20 blur-3xl" />
        <div className="absolute -bottom-24 left-1/3 h-72 w-72 rounded-full bg-sky-200/20 blur-3xl" />
      </div>

      <div className="relative z-10">
        {/* Header */}
        <header className="border-b border-slate-200/70 bg-white/90 backdrop-blur">
          <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:px-6 sm:py-4 lg:px-8">
            <Link href="/" className="inline-flex min-w-0 items-center gap-2.5 sm:gap-3">
              <Image
                src="/images/logo_v1.png"
                alt="Logo Dr. Harald Ziller"
                width={44}
                height={44}
                className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 bg-white p-1 sm:h-11 sm:w-11"
              />
              <div className="min-w-0 leading-tight">
                <p className="truncate text-sm font-semibold text-slate-900">
                  {DOCTOR.name}
                </p>
                <p className="hidden text-xs text-slate-600 sm:block">
                  Reserva online de consultas
                </p>
              </div>
            </Link>
            <Link
              href={CONTACT.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-100 sm:px-4 sm:py-2 sm:text-sm"
            >
              WhatsApp
            </Link>
          </div>
        </header>

        {/* Main content */}
        <main className="mx-auto w-full max-w-6xl px-4 py-5 pb-36 sm:px-6 sm:py-8 sm:pb-10 lg:px-8 lg:py-10">
          <section className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_24px_70px_-24px_rgba(15,23,42,0.35)] sm:rounded-3xl">
            {/* Hero banner */}
            <div className="bg-linear-to-r from-cyan-600 via-teal-600 to-emerald-600 px-4 py-6 text-white sm:px-8 sm:py-7">
              <p className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em]">
                <RiPulseLine />
                Agenda clinica
              </p>
              <h1 className="mt-3 text-xl font-semibold leading-tight sm:mt-4 sm:text-4xl">
                Reserva tu consulta en pocos pasos
              </h1>
              <p className="mt-2 max-w-2xl text-xs text-cyan-50 sm:mt-3 sm:text-base">
                Flujo simple: servicio, agenda semanal, datos del cliente y confirmacion.
              </p>
            </div>

            {/* Progress bar + steps */}
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-4 sm:px-8 sm:py-5">
              <div className="mb-3 flex items-center justify-between text-xs font-medium text-slate-600">
                <span>Progreso de tu reserva</span>
                <span>{Math.round(progressValue)}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-linear-to-r from-cyan-500 via-teal-500 to-emerald-500 transition-all duration-300"
                  style={{ width: `${progressValue}%` }}
                />
              </div>
              <div className="mt-4 grid grid-cols-4 gap-1.5 sm:gap-3">
                {STEPS.map((step, index) => {
                  const isReady = index < completedSteps;
                  const stepNumber = index + 1;
                  return (
                    <div
                      key={step}
                      className="flex flex-col items-center gap-1 rounded-lg border border-slate-200 bg-white px-1 py-2 sm:flex-row sm:gap-2 sm:rounded-xl sm:px-2.5 sm:py-2.5 md:p-3"
                    >
                      <span
                        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold sm:h-7 sm:w-7 sm:text-xs ${
                          isReady
                            ? "bg-emerald-500 text-white"
                            : "bg-slate-200 text-slate-600"
                        }`}
                      >
                        {isReady ? <RiCheckFill /> : stepNumber}
                      </span>
                      <span className="line-clamp-1 text-center text-[9px] font-medium leading-tight text-slate-700 sm:text-left sm:text-sm">
                        {step}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Content grid: main + aside */}
            <div className="grid gap-5 px-4 py-5 sm:px-8 sm:py-7 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_360px]">
              {/* Left column */}
              <div className="min-w-0 space-y-8">
                {/* ─── SERVICE SECTION ─── */}
                <section className="min-w-0">
                  <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900 sm:text-xl">
                    <RiStethoscopeLine className="shrink-0 text-cyan-600" />
                    Servicio
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-600">
                    Todas las opciones son consultas. Selecciona una.
                  </p>

                  {servicesState === "loading" ? (
                    <div className="mt-4 grid gap-2.5 sm:grid-cols-2 sm:gap-3">
                      {[0, 1, 2, 3].map((key) => (
                        <div
                          key={key}
                          className="h-20 animate-pulse rounded-xl border border-slate-200 bg-slate-100 sm:rounded-2xl"
                        />
                      ))}
                    </div>
                  ) : servicesState === "error" ? (
                    <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 sm:rounded-2xl sm:p-4">
                      <RiErrorWarningLine className="mt-0.5 shrink-0 text-amber-600" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-amber-900">
                          No pudimos cargar los servicios
                        </p>
                        <p className="mt-0.5 text-sm text-amber-800">
                          {servicesError} Tambien puedes llamarnos al {CONTACT.phone}.
                        </p>
                      </div>
                    </div>
                  ) : !selectedService ? (
                    <div className="mt-4">
                      {/* Search: the fastest route when the list runs long */}
                      <div className="relative">
                        <RiSearchLine className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="search"
                          value={serviceQuery}
                          onChange={(event) => setServiceQuery(event.target.value)}
                          className="block w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-9 text-base outline-hidden transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-200 sm:text-sm"
                          placeholder="Buscar servicio (ej: limpieza, endodoncia)"
                          aria-label="Buscar servicio"
                        />
                        {isSearchingServices ? (
                          <button
                            type="button"
                            onClick={() => setServiceQuery("")}
                            className="absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                            aria-label="Limpiar busqueda"
                          >
                            <RiCloseLine />
                          </button>
                        ) : null}
                      </div>

                      <p className="mt-2 text-xs text-slate-500">
                        {isSearchingServices
                          ? `${matchingServicesCount} de ${services.length} servicios`
                          : `${services.length} servicios disponibles. Abre una categoria o busca por nombre.`}
                      </p>

                      {serviceGroups.length === 0 ? (
                        <p className="mt-3 rounded-xl border border-dashed border-slate-300 px-3 py-6 text-center text-sm text-slate-500">
                          Sin resultados para{" "}
                          <span className="font-semibold">{serviceQuery}</span>.
                        </p>
                      ) : (
                        <div className="mt-3 space-y-2">
                          {serviceGroups.map((group) => {
                            // While searching every matching group stays open.
                            const isOpen =
                              isSearchingServices || openCategoryId === group.id;

                            return (
                              <div
                                key={group.id}
                                className="overflow-hidden rounded-xl border border-slate-200"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenCategoryId(
                                      openCategoryId === group.id ? "" : group.id,
                                    )
                                  }
                                  aria-expanded={isOpen}
                                  className="flex w-full items-center justify-between gap-2 bg-slate-50 px-3 py-2.5 text-left transition hover:bg-slate-100"
                                >
                                  <span className="min-w-0 truncate text-sm font-semibold text-slate-800">
                                    {group.label}
                                  </span>
                                  <span className="flex shrink-0 items-center gap-2">
                                    <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                                      {group.services.length}
                                    </span>
                                    <RiArrowDownSLine
                                      className={`text-lg text-slate-500 transition-transform ${
                                        isOpen ? "rotate-180" : ""
                                      }`}
                                    />
                                  </span>
                                </button>

                                {isOpen ? (
                                  <ul className="divide-y divide-slate-100 border-t border-slate-200">
                                    {group.services.map((service) => (
                                      <li key={service.id}>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleServiceSelect(service.id)
                                          }
                                          className="flex w-full items-center justify-between gap-3 bg-white px-3 py-2.5 text-left transition hover:bg-cyan-50/70 active:bg-cyan-100/70"
                                        >
                                          <span className="min-w-0">
                                            <span className="block text-sm font-medium leading-snug text-slate-900">
                                              {service.title}
                                            </span>
                                            <span className="mt-0.5 block text-xs text-slate-500">
                                              {service.durationMin} min
                                              {service.price > 0
                                                ? ` - ${formatPrice(service.price)}`
                                                : ""}
                                            </span>
                                          </span>
                                          <RiArrowRightSLine className="shrink-0 text-lg text-slate-400" />
                                        </button>
                                      </li>
                                    ))}
                                  </ul>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-4 rounded-xl border border-cyan-300 bg-linear-to-r from-cyan-50 to-emerald-50 p-3 sm:rounded-2xl sm:p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-700 sm:text-xs">
                        Servicio seleccionado
                      </p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="min-w-0 text-sm font-semibold text-slate-900 sm:text-lg">
                          {selectedService.title}
                        </p>
                        <button
                          type="button"
                          onClick={clearServiceSelection}
                          className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-cyan-500 hover:text-cyan-700 sm:rounded-xl sm:px-4 sm:py-2 sm:text-sm"
                        >
                          Cambiar
                        </button>
                      </div>

                      <p className="mt-2 text-xs text-slate-600 sm:text-sm">
                        Duracion {selectedService.durationMin} min
                        {selectedService.price > 0
                          ? ` - ${formatPrice(selectedService.price)}`
                          : ""}
                      </p>
                    </div>
                  )}
                </section>

                {/* ─── CALENDAR SECTION ─── */}
                <section className="min-w-0">
                  <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900 sm:text-xl">
                    <RiCalendarScheduleLine className="shrink-0 text-cyan-600" />
                    Disponibilidad de la semana
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-600">
                    Selecciona dia y luego una hora disponible.
                  </p>

                  {/* Week switcher */}
                  <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 sm:rounded-2xl sm:p-2.5">
                    <button
                      type="button"
                      onClick={() => goToWeek(-1)}
                      disabled={weekOffset === 0}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-cyan-400 hover:text-cyan-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 sm:px-3 sm:text-sm"
                    >
                      <RiArrowLeftSLine className="text-base" />
                      <span className="hidden sm:inline">Semana anterior</span>
                      <span className="sm:hidden">Antes</span>
                    </button>

                    <div className="min-w-0 text-center">
                      <p className="truncate text-xs font-semibold text-slate-900 sm:text-sm">
                        {weekRangeLabel}
                      </p>
                      <p className="text-[10px] text-slate-500 sm:text-xs">{weekLabel}</p>
                    </div>

                    <button
                      type="button"
                      onClick={() => goToWeek(1)}
                      disabled={weekOffset >= MAX_WEEKS_AHEAD}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-cyan-400 hover:text-cyan-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 sm:px-3 sm:text-sm"
                    >
                      <span className="hidden sm:inline">Semana siguiente</span>
                      <span className="sm:hidden">Despues</span>
                      <RiArrowRightSLine className="text-base" />
                    </button>
                  </div>

                  {/* Calendar with arrow buttons */}
                  <div className="mt-4">
                    <div className="flex items-center gap-1.5">
                      {/* Left arrow */}
                      <button
                        type="button"
                        onClick={() => scrollCalendar("left")}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-cyan-400 hover:text-cyan-700 active:scale-95 sm:h-9 sm:w-9"
                        aria-label="Desplazar calendario a la izquierda"
                      >
                        <RiArrowLeftSLine className="text-lg" />
                      </button>

                      {/* Scrollable day cards */}
                      <div
                        ref={calendarScrollRef}
                        className="flex min-w-0 flex-1 snap-x snap-mandatory gap-2 overflow-x-auto scroll-smooth pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                      >
                        {weekAvailability.map((day) => {
                          const isSelected = selectedDayId === day.id;
                          const isDisabled = day.slots.length === 0;

                          return (
                            <button
                              key={day.id}
                              type="button"
                              onClick={() => handleSelectDay(day)}
                              disabled={isDisabled}
                              data-day-id={day.id}
                              className={`min-w-[70px] shrink-0 snap-start rounded-xl border p-2 text-center transition active:scale-[0.97] sm:min-w-[100px] sm:rounded-2xl sm:p-3 ${
                                isDisabled
                                  ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"
                                  : isSelected
                                    ? "border-cyan-500 bg-cyan-50 text-cyan-800 shadow-md shadow-cyan-100"
                                    : "border-slate-200 bg-white text-slate-700 hover:border-cyan-300"
                              }`}
                            >
                              <p className="text-[10px] font-semibold uppercase sm:text-xs">
                                {day.dayShort}
                              </p>
                              <p className="mt-0.5 text-lg font-bold sm:mt-1 sm:text-2xl">
                                {day.dayNumber}
                              </p>
                              <p className="text-[10px] uppercase sm:text-xs">
                                {day.monthShort}
                              </p>
                              <p className="mt-1 text-[10px] font-medium sm:mt-2 sm:text-xs">
                                {day.isPast
                                  ? "Pasado"
                                  : isDisabled
                                    ? "Sin cupos"
                                    : `${day.slots.length} cupos`}
                              </p>
                            </button>
                          );
                        })}
                      </div>

                      {/* Right arrow */}
                      <button
                        type="button"
                        onClick={() => scrollCalendar("right")}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-cyan-400 hover:text-cyan-700 active:scale-95 sm:h-9 sm:w-9"
                        aria-label="Desplazar calendario a la derecha"
                      >
                        <RiArrowRightSLine className="text-lg" />
                      </button>
                    </div>
                  </div>

                  {/* Available time slots */}
                  <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:mt-5 sm:rounded-2xl sm:p-4">
                    <p className="text-sm font-semibold leading-snug text-slate-800">
                      Horas disponibles{" "}
                      {selectedDay
                        ? `(${formatHumanDate(selectedDay.isoDate)})`
                        : ""}
                    </p>
                    {availabilityState === "loading" ? (
                      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {[0, 1, 2, 3, 4, 5].map((key) => (
                          <div
                            key={key}
                            className="h-10 animate-pulse rounded-lg bg-slate-200 sm:rounded-xl"
                          />
                        ))}
                      </div>
                    ) : availabilityState === "error" ? (
                      <p className="mt-3 flex items-start gap-2 text-sm text-amber-800">
                        <RiErrorWarningLine className="mt-0.5 shrink-0 text-amber-600" />
                        {availabilityError}
                      </p>
                    ) : selectedDay && selectedDay.slots.length > 0 ? (
                      <div className="mt-3">
                        {/* One band at a time: a full day is too long to scroll */}
                        {slotBands.length > 1 ? (
                          <div
                            role="tablist"
                            aria-label="Franja horaria"
                            className="flex gap-1 rounded-xl bg-slate-200/70 p-1"
                          >
                            {slotBands.map((band) => {
                              const isActive = activeBand?.id === band.id;
                              return (
                                <button
                                  key={band.id}
                                  type="button"
                                  role="tab"
                                  aria-selected={isActive}
                                  onClick={() => setActiveBandId(band.id)}
                                  className={`flex-1 rounded-lg px-2 py-2 text-xs font-semibold transition sm:text-sm ${
                                    isActive
                                      ? "bg-white text-slate-900 shadow-sm"
                                      : "text-slate-600 hover:text-slate-900"
                                  }`}
                                >
                                  {band.label}
                                  <span
                                    className={`ml-1.5 tabular-nums ${
                                      isActive ? "text-cyan-600" : "text-slate-400"
                                    }`}
                                  >
                                    {band.slots.length}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        ) : null}

                        <div className="mt-2.5 grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                          {activeBand?.slots.map((slot) => {
                            const isSelected = formData.preferredTime === slot;
                            return (
                              <button
                                key={slot}
                                type="button"
                                onClick={() => handleSelectTime(slot)}
                                className={`rounded-lg border py-2.5 text-center text-[13px] font-semibold tabular-nums transition active:scale-[0.97] ${
                                  isSelected
                                    ? "border-emerald-500 bg-emerald-500 text-white"
                                    : "border-slate-300 bg-white text-slate-700 hover:border-cyan-400 hover:text-cyan-700"
                                }`}
                              >
                                {slot}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : isSelectionOutsideWeek ? (
                      <p className="mt-3 text-sm text-slate-500">
                        Tu hora elegida ({formatHumanDate(formData.preferredDate)}
                        {formData.preferredTime ? ` - ${formData.preferredTime}` : ""}){" "}
                        esta en otra semana y sigue reservada. Elige un dia de esta
                        semana solo si quieres cambiarla.
                      </p>
                    ) : !hasWeekSlots ? (
                      <p className="mt-3 text-sm text-slate-500">
                        No hay horas en esta semana. Prueba con la semana siguiente.
                      </p>
                    ) : (
                      <p className="mt-3 text-sm text-slate-500">
                        No hay horas en este dia. Selecciona otro.
                      </p>
                    )}
                  </div>

                  {/* Timer badge */}
                  {isTimerActive ? (
                    <div className="mt-3 flex items-center gap-2 rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2 sm:rounded-xl">
                      <span className="relative flex h-2.5 w-2.5 shrink-0">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-400 opacity-75" />
                        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-cyan-500" />
                      </span>
                      <RiTimerLine className="shrink-0 text-sm text-cyan-600" />
                      <p className="text-xs font-medium text-cyan-800 sm:text-sm">
                        Hora reservada por <span className="font-bold tabular-nums">{timerDisplay}</span> min
                      </p>
                    </div>
                  ) : isTimerExpired ? (
                    <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 sm:rounded-xl">
                      <RiTimerLine className="shrink-0 text-sm text-amber-600" />
                      <p className="text-xs font-medium text-amber-800 sm:text-sm">
                        El tiempo expiro.
                        <button
                          type="button"
                          onClick={() => setTimerResetKey((k) => k + 1)}
                          className="ml-1 font-bold text-amber-900 underline underline-offset-2 transition hover:text-amber-700"
                        >
                          Renovar 5 min
                        </button>
                      </p>
                    </div>
                  ) : null}

                  {/* Notes */}
                  <label className="mt-4 block space-y-1 text-sm">
                    <span className="font-medium text-slate-700">
                      Comentarios adicionales
                    </span>
                    <textarea
                      value={formData.notes}
                      onChange={(event) => handleInputChange("notes", event.target.value)}
                      rows={3}
                      className="block w-full resize-y rounded-lg border border-slate-300 px-3 py-2.5 text-base outline-hidden transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-200 sm:rounded-xl sm:text-sm"
                      placeholder="Escribe brevemente el motivo de consulta."
                    />
                  </label>

                  <p className="mt-4 flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-medium leading-snug text-slate-600 sm:inline-flex sm:px-4 sm:text-xs">
                    <RiUser3Line className="shrink-0 text-sm text-cyan-600" />
                    <span>Los datos del cliente se piden al final, en el modal.</span>
                  </p>
                </section>
              </div>

              {/* ─── RIGHT SIDEBAR / SUMMARY ─── */}
              <aside className="min-w-0 h-fit rounded-xl border border-slate-200 bg-slate-50 p-2 sm:rounded-2xl sm:p-4 lg:sticky lg:top-6">
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white sm:rounded-2xl">
                  <div className="bg-slate-900 px-4 py-3 text-white sm:py-4">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-cyan-300 sm:text-[11px]">
                      Resumen de reserva
                    </p>
                    <p className="mt-1.5 break-words text-sm font-semibold leading-tight sm:mt-2 sm:text-lg">
                      {resolvedServiceName || "Selecciona un servicio"}
                    </p>
                    <p className="mt-1 break-words text-[11px] text-slate-300 sm:text-sm">
                      {formData.preferredDate && formData.preferredTime
                        ? `${formatHumanDate(formData.preferredDate)} - ${formData.preferredTime}`
                        : "Sin fecha ni hora seleccionada"}
                    </p>
                  </div>
                  <div className="divide-y divide-slate-200">
                    <SummaryLine
                      label="Paciente"
                      value={
                        clientData.firstName || clientData.lastName
                          ? `${clientData.firstName} ${clientData.lastName}`.trim()
                          : "Se solicitara al finalizar"
                      }
                    />
                    <SummaryLine
                      label="RUT"
                      value={clientData.rut || "Se solicitara al finalizar"}
                    />
                    <SummaryLine
                      label="Telefono"
                      value={normalizedPhone || "Se solicitara al finalizar"}
                    />
                    <SummaryLine
                      label="Estado"
                      value={isStep2Ready ? "Agenda seleccionada" : "Pendiente de agenda"}
                    />
                  </div>
                </div>

                <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 sm:mt-4 sm:rounded-xl sm:p-3">
                  <p className="text-xs font-medium text-emerald-800">Confirmacion manual</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-emerald-700 sm:text-xs">
                    La hora queda solicitada y luego se confirma por telefono o WhatsApp.
                  </p>
                </div>

                {error ? (
                  <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 sm:mt-4">
                    {error}
                  </p>
                ) : null}

                {successMessage ? (
                  <p className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 sm:mt-4">
                    {successMessage}
                  </p>
                ) : null}

                <button
                  type="button"
                  onClick={openClientModal}
                  disabled={!isStep1Ready || !isStep2Ready || submitting}
                  className="mt-4 hidden w-full items-center justify-center gap-2 rounded-xl bg-linear-to-r from-cyan-600 to-emerald-600 px-4 py-3 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 lg:inline-flex"
                >
                  <RiTimeLine className="text-base" />
                  {ctaLabel}
                </button>
              </aside>
            </div>
          </section>
        </main>

        {/* Fixed bottom CTA (mobile/tablet only) */}
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 shadow-[0_-10px_30px_-20px_rgba(15,23,42,0.5)] backdrop-blur lg:hidden">
          <div className="mx-auto w-full max-w-6xl px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2.5">
            <button
              type="button"
              onClick={openClientModal}
              disabled={!isStep1Ready || !isStep2Ready || submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-linear-to-r from-cyan-600 to-emerald-600 px-4 py-3.5 text-sm font-semibold text-white transition active:scale-[0.98] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RiTimeLine className="text-base" />
              {ctaLabel}
            </button>
          </div>
        </div>

        {/* Client data modal */}
        {isClientModalOpen ? (
          <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/50 sm:items-center sm:p-4">
            <div className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl shadow-slate-900/35 sm:max-h-[90dvh] sm:rounded-2xl">
              {/* Header (fixed while the fields scroll) */}
              <div className="shrink-0 border-b border-slate-200 px-4 pb-3 pt-3 sm:px-7 sm:pb-4 sm:pt-5">
                <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 sm:hidden" />
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-slate-900 sm:text-2xl">
                      {patientMode === "" ? "Antes de continuar" : "Datos del paciente"}
                    </h2>
                    <p className="mt-0.5 truncate text-xs text-slate-500 sm:text-sm">
                      {formatHumanDate(formData.preferredDate)} - {formData.preferredTime}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsClientModalOpen(false)}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
                    aria-label="Cerrar modal"
                  >
                    <RiCloseLine className="text-xl" />
                  </button>
                </div>
              </div>

              {patientMode === "" ? (
                /* ─── Step 3a: registered patient or first visit ─── */
                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-7 sm:py-5">
                  <p className="text-sm text-slate-600">
                    Te has atendido antes con el {DOCTOR.name}? Asi sabemos si
                    buscamos tu ficha o creamos una nueva.
                  </p>

                  <div className="mt-4 space-y-3">
                    <button
                      type="button"
                      onClick={() => selectPatientMode("existing")}
                      className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-left transition hover:-translate-y-0.5 hover:border-cyan-400 hover:shadow-md hover:shadow-cyan-100 active:scale-[0.99] sm:rounded-2xl sm:p-4"
                    >
                      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cyan-50 text-xl text-cyan-600">
                        <RiUserFollowLine />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-slate-900 sm:text-base">
                          Ya soy paciente
                        </span>
                        <span className="mt-0.5 block text-xs text-slate-500 sm:text-sm">
                          Me he atendido antes y tengo ficha. Buscamos tus datos
                          con el RUT.
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => selectPatientMode("guest")}
                      className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-left transition hover:-translate-y-0.5 hover:border-cyan-400 hover:shadow-md hover:shadow-cyan-100 active:scale-[0.99] sm:rounded-2xl sm:p-4"
                    >
                      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-xl text-emerald-600">
                        <RiUserAddLine />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-slate-900 sm:text-base">
                          Es mi primera vez
                        </span>
                        <span className="mt-0.5 block text-xs text-slate-500 sm:text-sm">
                          Nunca me he atendido aqui. Creamos tu ficha con los
                          datos que ingreses.
                        </span>
                      </span>
                    </button>
                  </div>

                  <p className="mt-4 text-[11px] leading-snug text-slate-500">
                    Si no estas seguro, elige primera vez: si ya tienes ficha, la
                    clinica las une al confirmar la hora.
                  </p>
                </div>
              ) : (
                /* ─── Step 3b: patient data ─── */
                <form
                  onSubmit={handleConfirmReservation}
                  className="flex min-h-0 flex-1 flex-col"
                >
                  <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-4 sm:px-7 sm:py-5">
                    {/* Chosen mode, with a way back */}
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="text-base text-cyan-600">
                          {patientMode === "existing" ? (
                            <RiUserFollowLine />
                          ) : (
                            <RiUserAddLine />
                          )}
                        </span>
                        <span className="truncate text-xs font-semibold text-slate-700 sm:text-sm">
                          {patientMode === "existing"
                            ? "Paciente registrado"
                            : "Paciente nuevo"}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={resetPatientMode}
                        className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-cyan-500 hover:text-cyan-700"
                      >
                        Cambiar
                      </button>
                    </div>

                    <FormField
                      label="RUT"
                      htmlFor="client-rut"
                      hint={
                        patientMode === "existing"
                          ? "Buscamos tu ficha con este RUT."
                          : "Con digito verificador."
                      }
                    >
                      <div
                        className={
                          patientMode === "existing"
                            ? "mt-1.5 flex flex-col gap-2 sm:flex-row"
                            : undefined
                        }
                      >
                        <input
                          id="client-rut"
                          value={clientData.rut}
                          onChange={(event) =>
                            handleClientChange("rut", event.target.value)
                          }
                          className={
                            patientMode === "existing"
                              ? `${FIELD_CLASS} mt-0 flex-1`
                              : FIELD_CLASS
                          }
                          placeholder="20.091.176-8"
                          autoComplete="off"
                          maxLength={12}
                          required
                        />
                        {patientMode === "existing" ? (
                          <button
                            type="button"
                            onClick={handlePatientLookup}
                            disabled={!isRutComplete || lookupState === "loading"}
                            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-cyan-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-cyan-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <RiSearchLine className="text-base" />
                            {lookupState === "loading"
                              ? "Buscando..."
                              : "Buscar ficha"}
                          </button>
                        ) : null}
                      </div>
                      {isRutComplete && !isRutValid ? (
                        <p className="mt-1 text-[11px] font-medium text-rose-600">
                          El digito verificador no cuadra.
                        </p>
                      ) : null}
                    </FormField>

                    {/* Lookup result */}
                    {patientMode === "existing" && lookupState === "found" ? (
                      <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5">
                        <RiCheckboxCircleFill className="mt-0.5 shrink-0 text-base text-emerald-600" />
                        <p className="text-xs leading-snug text-emerald-800 sm:text-sm">
                          Encontramos tu ficha
                          {clientData.firstName ? (
                            <>
                              {" "}
                              a nombre de{" "}
                              <span className="font-semibold">
                                {clientData.firstName} {clientData.lastName}
                              </span>
                            </>
                          ) : null}
                          . Confirma tus datos de contacto mas abajo.
                        </p>
                      </div>
                    ) : null}

                    {patientMode === "existing" && lookupMessage ? (
                      <div
                        className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 ${
                          lookupState === "error"
                            ? "border-rose-200 bg-rose-50"
                            : "border-amber-200 bg-amber-50"
                        }`}
                      >
                        <RiErrorWarningLine
                          className={`mt-0.5 shrink-0 text-base ${
                            lookupState === "error"
                              ? "text-rose-600"
                              : "text-amber-600"
                          }`}
                        />
                        <p
                          className={`text-xs leading-snug sm:text-sm ${
                            lookupState === "error"
                              ? "text-rose-700"
                              : "text-amber-800"
                          }`}
                        >
                          {lookupMessage}
                        </p>
                      </div>
                    ) : null}

                    {patientMode === "existing" && lookupState === "idle" ? (
                      <p className="text-xs leading-snug text-slate-500">
                        Ingresa tu RUT y presiona <strong>Buscar ficha</strong>. Si
                        no aparece, igual puedes seguir completando tus datos.
                      </p>
                    ) : null}

                    {showClientFields ? (
                      <>
                        <div className="grid gap-3.5 sm:grid-cols-2">
                          <FormField label="Nombre" htmlFor="client-first-name">
                            <input
                              id="client-first-name"
                              value={clientData.firstName}
                              onChange={(event) =>
                                handleClientChange("firstName", event.target.value)
                              }
                              className={FIELD_CLASS}
                              placeholder="Luis"
                              autoComplete="given-name"
                              required
                            />
                          </FormField>

                          <FormField label="Apellido" htmlFor="client-last-name">
                            <input
                              id="client-last-name"
                              value={clientData.lastName}
                              onChange={(event) =>
                                handleClientChange("lastName", event.target.value)
                              }
                              className={FIELD_CLASS}
                              placeholder="Araya"
                              autoComplete="family-name"
                              required
                            />
                          </FormField>
                        </div>

                        {keepsStoredPhone ? (
                          <StoredContactField
                            label="Telefono"
                            masked={maskedContact?.phoneMasked ?? ""}
                            onChange={() => setEditingPhone(true)}
                          />
                        ) : (
                          <FormField
                            label="Telefono"
                            htmlFor="client-phone"
                            hint="Celular sin el codigo de pais."
                          >
                            <div className="mt-1.5 flex overflow-hidden rounded-xl border border-slate-300 transition focus-within:border-cyan-500 focus-within:ring-2 focus-within:ring-cyan-200">
                              <span className="inline-flex shrink-0 items-center border-r border-slate-300 bg-slate-50 px-3 text-sm font-semibold text-slate-600 sm:px-4">
                                +56
                              </span>
                              <input
                                id="client-phone"
                                type="tel"
                                inputMode="numeric"
                                value={clientData.phone}
                                onChange={(event) =>
                                  handleClientChange("phone", event.target.value)
                                }
                                className="min-w-0 flex-1 px-3 py-3 text-base outline-hidden sm:px-4 sm:text-sm"
                                placeholder="9 1234 5678"
                                autoComplete="tel"
                                required
                              />
                            </div>
                          </FormField>
                        )}

                        {keepsStoredEmail ? (
                          <StoredContactField
                            label="Correo electronico"
                            masked={maskedContact?.emailMasked ?? ""}
                            onChange={() => setEditingEmail(true)}
                          />
                        ) : (
                          <FormField
                            label="Correo electronico"
                            htmlFor="client-email"
                            hint="Aqui te llega la confirmacion de la hora."
                          >
                            <input
                              id="client-email"
                              type="email"
                              inputMode="email"
                              value={clientData.email}
                              onChange={(event) =>
                                handleClientChange("email", event.target.value)
                              }
                              className={FIELD_CLASS}
                              placeholder="nombre@correo.cl"
                              autoComplete="email"
                              required
                            />
                          </FormField>
                        )}

                        {needsNewRecordFields ? (
                          <div className="grid gap-3.5 sm:grid-cols-2">
                            <FormField
                              label="Fecha de nacimiento"
                              htmlFor="client-birthdate"
                            >
                              <input
                                id="client-birthdate"
                                type="date"
                                value={clientData.birthdate}
                                max={toIsoDate(new Date())}
                                onChange={(event) =>
                                  handleClientChange("birthdate", event.target.value)
                                }
                                className={FIELD_CLASS}
                                autoComplete="bday"
                                required
                              />
                            </FormField>

                            <FormField label="Prevision" htmlFor="client-insurance">
                              <select
                                id="client-insurance"
                                value={clientData.insurance}
                                onChange={(event) =>
                                  handleClientChange("insurance", event.target.value)
                                }
                                className={FIELD_CLASS}
                                required
                              >
                                <option value="">Selecciona</option>
                                {INSURANCE_OPTIONS.map((option) => (
                                  <option key={option} value={option}>
                                    {option}
                                  </option>
                                ))}
                              </select>
                            </FormField>
                          </div>
                        ) : null}
                      </>
                    ) : null}

                    {modalError ? (
                      <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                        {modalError}
                      </p>
                    ) : null}
                  </div>

                  {/* Footer (always reachable, respects the phone home bar) */}
                  <div className="shrink-0 border-t border-slate-200 bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 sm:px-7 sm:pb-5 sm:pt-4">
                    <button
                      type="submit"
                      disabled={submitting || !showClientFields}
                      className="flex w-full items-center justify-center rounded-xl bg-emerald-500 px-4 py-3.5 text-base font-semibold text-white transition hover:bg-emerald-600 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {submitting ? "Confirmando..." : "Confirmar reserva"}
                    </button>
                    <p className="mt-2 text-center text-[11px] leading-snug text-slate-500">
                      La hora queda solicitada y se confirma por telefono o WhatsApp.
                    </p>
                  </div>
                </form>
              )}
            </div>
          </div>
        ) : null}

        {/* Success confirmation overlay */}
        {successMessage ? (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-white/95 p-6 backdrop-blur-sm">
            <div className="w-full max-w-md text-center">
              <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-100 sm:h-24 sm:w-24">
                <RiCheckboxCircleFill className="text-5xl text-emerald-500 sm:text-6xl" />
              </div>
              <h2 className="mt-5 text-2xl font-bold text-slate-900 sm:text-3xl">
                ¡Reserva confirmada!
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
                {successMessage}
              </p>

              <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left sm:p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Detalle de la reserva</p>
                <div className="mt-3 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Servicio</span>
                    <span className="font-medium text-slate-900">{resolvedServiceName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Fecha</span>
                    <span className="font-medium text-slate-900">{formatHumanDate(formData.preferredDate)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Hora</span>
                    <span className="font-medium text-slate-900">{formData.preferredTime}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Paciente</span>
                    <span className="font-medium text-slate-900">{clientData.firstName} {clientData.lastName}</span>
                  </div>
                </div>
              </div>

              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
                <Link
                  href="/"
                  className="inline-flex items-center justify-center rounded-xl bg-linear-to-r from-cyan-600 to-emerald-600 px-6 py-3 text-sm font-semibold text-white transition hover:brightness-110 active:scale-[0.98]"
                >
                  Volver al inicio
                </Link>
                <Link
                  href={CONTACT.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 px-6 py-3 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-100 active:scale-[0.98]"
                >
                  Escribir por WhatsApp
                </Link>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ─── Sub-components ─── */

type FormFieldProps = {
  label: string;
  htmlFor: string;
  hint?: string;
  children: ReactNode;
};

function FormField({ label, htmlFor, hint, children }: FormFieldProps) {
  return (
    <div className="min-w-0">
      <label
        htmlFor={htmlFor}
        className="block text-xs font-semibold text-slate-700 sm:text-sm"
      >
        {label} <span className="text-rose-500">*</span>
      </label>
      {children}
      {hint ? (
        <p className="mt-1 text-[11px] leading-snug text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

type StoredContactFieldProps = {
  label: string;
  masked: string;
  onChange: () => void;
};

/**
 * Dato de contacto que ya esta en la ficha del paciente. Se muestra
 * enmascarado: alcanza para reconocerlo, no para exponerlo a quien solo tecleo
 * un RUT. Si el paciente elige cambiarlo, el campo se convierte en un input
 * normal y ese valor nuevo reemplaza al guardado.
 */
function StoredContactField({ label, masked, onChange }: StoredContactFieldProps) {
  return (
    <div className="min-w-0">
      <p className="block text-xs font-semibold text-slate-700 sm:text-sm">{label}</p>
      <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 sm:px-4">
        <span className="flex min-w-0 items-center gap-2">
          <RiCheckboxCircleFill className="shrink-0 text-base text-emerald-600" />
          <span className="truncate text-sm text-slate-800">{masked}</span>
        </span>
        <button
          type="button"
          onClick={onChange}
          className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 transition hover:border-cyan-500 hover:text-cyan-700"
        >
          Cambiar
        </button>
      </div>
      <p className="mt-1 text-[11px] leading-snug text-slate-500">
        Lo tenemos de tu ficha. Si ya no lo usas, toca Cambiar.
      </p>
    </div>
  );
}

type SummaryRowProps = {
  label: string;
  value: string;
};

function SummaryLine({ label, value }: SummaryRowProps) {
  return (
    <div className="px-3 py-2.5 sm:px-4 sm:py-3">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500 sm:text-[11px] sm:tracking-[0.16em]">
        {label}
      </p>
      <p className="mt-0.5 break-words text-sm font-medium leading-snug text-slate-900 sm:mt-1">
        {value}
      </p>
    </div>
  );
}
