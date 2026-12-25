import { getCountryName, IDENTITY_DOCUMENTS, type IdentityDocumentId } from "@/features/kyc/identityDocuments";

/** Plain-words labels for the staff review screens. */

export function documentLabel(document: string | null): string {
  if (!document) return "Not chosen";
  return document in IDENTITY_DOCUMENTS ? IDENTITY_DOCUMENTS[document as IdentityDocumentId].label : document;
}

export function countryLabel(code: string | null): string {
  return code ? getCountryName(code) : "Not given";
}

export function selfieLabel(source: "camera" | "upload" | null): string {
  if (source === "camera") return "Live camera";
  if (source === "upload") return "Uploaded photo";
  return "None";
}

/** "25 Dec 2026, 14:05" in Ghana time (GMT). */
export function dateTimeLabel(value: string | null): string {
  if (!value) return "Not sent";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Accra",
  }).format(new Date(value));
}

/** "15 Apr 1993" (a date of birth has no time zone). */
export function dateLabel(value: string | null): string {
  if (!value) return "Not given";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${value}T00:00:00Z`),
  );
}

export function genderLabel(value: string | null): string {
  if (value === "male") return "Male";
  if (value === "female") return "Female";
  return "Not given";
}
