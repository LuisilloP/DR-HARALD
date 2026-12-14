import type { Metadata } from "next";
import { siteContent } from "@/lib/content";
import { CONTACT } from "@/lib/constants";

const siteUrl = siteContent.site.url;
const siteName = siteContent.site.name;
const siteDescription = siteContent.site.description;
const authorName = siteContent.doctor.name;
const seo = siteContent.seo;

const absoluteUrl = (path: string) => new URL(path, siteUrl).toString();

const logoUrl = absoluteUrl("/images/logo_v1.png");
const ogImageUrl = absoluteUrl(seo.ogImage);
const doctorPhotoUrl = absoluteUrl("/images/dr_harald.webp");
const socialLinks = Object.values(siteContent.socialMedia).filter(Boolean);

const physicianId = `${siteUrl}/#physician`;
const websiteId = `${siteUrl}/#website`;
const developerId = `${seo.developer.url}#organization`;

// Metadatos comunes a todo el sitio (el layout los aplica; cada página puede sobrescribirlos).
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: seo.title,
    template: `%s | ${authorName}`,
  },
  description: siteDescription,
  applicationName: siteName,
  authors: [{ name: authorName, url: siteUrl }],
  creator: seo.developer.name,
  publisher: authorName,
  category: "health",
  formatDetection: { email: false, address: false, telephone: false },
  openGraph: {
    type: "website",
    locale: "es_CL",
    url: siteUrl,
    siteName,
    title: seo.title,
    description: siteDescription,
    images: [
      {
        url: ogImageUrl,
        width: 1200,
        height: 630,
        alt: seo.ogImageAlt,
        type: "image/jpeg",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: seo.title,
    description: siteDescription,
    images: [{ url: ogImageUrl, alt: seo.ogImageAlt }],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  other: {
    designer: seo.developer.name,
    "geo.region": "CL-CO",
    "geo.placename": CONTACT.address.city,
    "geo.position": `${seo.geo.latitude};${seo.geo.longitude}`,
    ICBM: `${seo.geo.latitude}, ${seo.geo.longitude}`,
  },
};

const postalAddress = {
  "@type": "PostalAddress",
  streetAddress: CONTACT.address.street,
  addressLocality: CONTACT.address.city,
  addressRegion: CONTACT.address.region,
  postalCode: CONTACT.address.postalCode,
  addressCountry: CONTACT.address.countryCode,
};

// Schema JSON-LD (schema.org) para buscadores y asistentes de IA.
export const jsonLdSchema = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": ["Physician", "Dentist"],
      "@id": physicianId,
      name: authorName,
      alternateName: siteName,
      description: siteDescription,
      url: siteUrl,
      image: [doctorPhotoUrl, ogImageUrl],
      logo: logoUrl,
      telephone: CONTACT.phone,
      email: CONTACT.email,
      priceRange: "$$",
      address: postalAddress,
      geo: {
        "@type": "GeoCoordinates",
        latitude: seo.geo.latitude,
        longitude: seo.geo.longitude,
      },
      hasMap: CONTACT.address.googleMapsUrl,
      openingHoursSpecification: [
        {
          "@type": "OpeningHoursSpecification",
          dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
          opens: "08:00",
          closes: "19:00",
        },
      ],
      areaServed: seo.areaServed.map((name) => ({ "@type": "City", name })),
      medicalSpecialty: "https://schema.org/Dentistry",
      knowsAbout: siteContent.services.map((service) => service.title),
      availableService: siteContent.services.map((service) => ({
        "@type": "MedicalProcedure",
        name: service.title,
        description: service.description,
      })),
      alumniOf: [
        { "@type": "CollegeOrUniversity", name: "Universidad de Valparaíso" },
        { "@type": "CollegeOrUniversity", name: "Universidad de Chile" },
      ],
      sameAs: socialLinks,
    },
    {
      "@type": "FAQPage",
      "@id": `${siteUrl}/#faq`,
      mainEntity: siteContent.faqs.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: { "@type": "Answer", text: faq.answer },
      })),
    },
    {
      "@type": "WebSite",
      "@id": websiteId,
      url: siteUrl,
      name: siteName,
      description: siteDescription,
      inLanguage: "es-CL",
      publisher: { "@id": physicianId },
      creator: { "@id": developerId },
    },
    {
      "@type": "Organization",
      "@id": developerId,
      name: seo.developer.name,
      url: seo.developer.url,
    },
  ],
};
