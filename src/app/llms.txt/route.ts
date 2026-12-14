// llms.txt: resumen en texto plano para asistentes de IA (ChatGPT, Perplexity,
// Gemini, Claude). Se genera en el build con los mismos datos del sitio, así que
// nunca queda desactualizado respecto de la página.
import { siteContent } from "@/lib/content";

export const dynamic = "force-static";

export function GET() {
  const { doctor, contact, site, seo, about, services, implants, faqs, partners, socialMedia } =
    siteContent;

  const lines = [
    `# ${doctor.name} - ${doctor.title} en ${doctor.location}`,
    "",
    `> ${site.description}`,
    "",
    `${doctor.fullTitle} en ${contact.address.city}, ${contact.address.region}, Chile. Atiende también a pacientes de ${seo.areaServed.filter((city) => city !== contact.address.city).join(", ")}.`,
    "",
    "## Datos de contacto",
    "",
    `- Dirección: ${contact.address.full}`,
    `- Teléfono y WhatsApp: ${contact.phone}`,
    `- Agendar por WhatsApp: ${contact.whatsappUrl}`,
    `- Correo: ${contact.email}`,
    `- Horario: ${contact.schedule.full}`,
    `- Mapa: ${contact.address.googleMapsUrl}`,
    `- Sitio web: ${site.url}`,
    ...Object.values(socialMedia)
      .filter(Boolean)
      .map((profile) => `- Red social: ${profile}`),
    "",
    "## Formación y experiencia",
    "",
    ...about.credentials.map((item) => `- ${item.title}: ${item.description}`),
    ...about.paragraphs.map((paragraph) => `- ${paragraph}`),
    "",
    "## Tratamientos",
    "",
    ...services.map((service) => `- ${service.title}: ${service.description}`),
    ...implants.map((implant) => `- ${implant.title}: ${implant.description}`),
    "",
    "## Convenios y centros asociados",
    "",
    `- ${partners.map((partner) => partner.name).join(", ")}`,
    "",
    "## Preguntas frecuentes",
    "",
    ...faqs.flatMap((faq) => [`### ${faq.question}`, "", faq.answer, ""]),
    "## Créditos",
    "",
    `- Sitio desarrollado por ${seo.developer.name} (${seo.developer.url})`,
    "",
  ];

  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
