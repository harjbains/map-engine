import type { OfferLocation } from "./types.js";

export type ResolvedPoint = {
  latitude: number;
  longitude: number;
  /** How precisely the postcode was placed. */
  precision: "postcode" | "retired-postcode" | "district";
};

type PostcodesIoBody = {
  result?: { latitude?: number | null; longitude?: number | null } | null;
  terminated?: { latitude?: number | null; longitude?: number | null } | null;
};

type FetchLike = (url: string, init?: RequestInit) => Promise<Pick<Response, "ok" | "status" | "json">>;

const POSTCODES_IO = "https://api.postcodes.io";

function point(value: { latitude?: number | null; longitude?: number | null } | null | undefined, precision: ResolvedPoint["precision"]): ResolvedPoint | null {
  const latitude = value?.latitude;
  const longitude = value?.longitude;
  if (typeof latitude !== "number" || typeof longitude !== "number" || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { latitude, longitude, precision };
}

/** "dy101db" -> "DY10 1DB". A district-only code such as "WV14" or "DY3" is left whole. */
export function normalisePostcode(postcode: string) {
  const compact = postcode.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return compact.length >= 5 ? `${compact.slice(0, -3)} ${compact.slice(-3)}` : compact;
}

// West Midlands postcode areas, whose districts are all numeric.
const NUMERIC_DISTRICT_AREAS = ["WV", "WS", "DY", "CV", "WR", "ST", "TF", "B"];
const OCR_DIGITS: Record<string, string> = { O: "0", Q: "0", D: "0", I: "1", L: "1" };
const toDigits = (value: string) => value.replace(/[OQDIL]/g, (letter) => OCR_DIGITS[letter] ?? letter);
const toLetters = (value: string) => value.replace(/0/g, "O").replace(/1/g, "I").replace(/5/g, "S").replace(/8/g, "B");

/**
 * Fixes OCR misreads by position in a West Midlands postcode: the district and
 * the first inward character are digits, the last two inward characters are
 * letters. "wV6 OPQ" -> "WV6 0PQ", "WVi0 8QR" -> "WV10 8QR".
 * Returns null when nothing would change or the area isn't known.
 */
export function correctOcrPostcode(postcode: string): string | null {
  const compact = postcode.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const area = NUMERIC_DISTRICT_AREAS.find((code) => compact.startsWith(code));
  if (!area) return null;
  const rest = compact.slice(area.length);
  // Full postcode: district of 1-2 chars, then 3 inward chars. Otherwise district only.
  const full = rest.length >= 4 && rest.length <= 5;
  const district = full ? rest.slice(0, -3) : rest;
  if (district.length < 1 || district.length > 2) return null;
  const inward = full ? rest.slice(-3) : "";
  const corrected = area + toDigits(district) + (full ? toDigits(inward.slice(0, 1)) + toLetters(inward.slice(1)) : "");
  const result = normalisePostcode(corrected);
  return result === normalisePostcode(compact) ? null : result;
}

const POSTCODE_IN_TEXT = /\b((?:WV|WS|DY|CV|WR|ST|TF|B)[0-9OQDIL]{1,2})\s*([0-9OQDIL][A-Z0-9]{2})?\s*$/i;

/** A postcode at the end of an OCR address line ("58 Carter Road, Wolverhampton, wV6 OPQ"), corrected. */
export function postcodeFromText(text: string | null | undefined): string | null {
  const match = text?.trim().match(POSTCODE_IN_TEXT);
  if (!match?.[1]) return null;
  const raw = `${match[1]} ${match[2] ?? ""}`.trim();
  return correctOcrPostcode(raw) ?? normalisePostcode(raw);
}

/**
 * Places a postcode from an offer card on the map. Tries, in order: the postcode
 * as read, the OCR-corrected postcode, a retired postcode's old position (Uber
 * still prints some, e.g. DY10 1DB), and finally the district centre.
 */
export async function resolveOfferPostcode(postcode: string, signal?: AbortSignal, fetchImpl: FetchLike = fetch): Promise<ResolvedPoint | null> {
  const normalised = normalisePostcode(postcode);
  if (!normalised) return null;
  const corrected = correctOcrPostcode(normalised);
  const init: RequestInit = { headers: { Accept: "application/json" } };
  if (signal) init.signal = signal;

  // The district centre is fetched at the same time as the full postcode, so a miss costs no extra round trip.
  const outcode = (corrected ?? normalised).split(" ")[0];
  const districtLookup = outcode
    ? fetchImpl(`${POSTCODES_IO}/outcodes/${encodeURIComponent(outcode)}`, init)
      .then(async (district) => district.ok ? point((await district.json() as PostcodesIoBody).result, "district") : null)
      .catch(() => null)
    : Promise.resolve(null);

  for (const candidate of [normalised, corrected]) {
    if (!candidate || !candidate.includes(" ")) continue;
    const response = await fetchImpl(`${POSTCODES_IO}/postcodes/${encodeURIComponent(candidate)}`, init);
    if (!response.ok && response.status !== 404) continue;
    const body = await response.json() as PostcodesIoBody;
    const found = point(body.result, "postcode") ?? point(body.terminated, "retired-postcode");
    if (found) return found;
  }

  return districtLookup;
}

/** Great-circle distance in miles, used when no driving route is available. */
export function straightLineMiles(from: ResolvedPoint, to: ResolvedPoint) {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const dLat = radians(to.latitude - from.latitude);
  const dLon = radians(to.longitude - from.longitude);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** The postcode to show and place: as sent (OCR-corrected), or read from the end of the address line. */
export function displayPostcode(location: OfferLocation): string | null {
  if (location.postcode) return correctOcrPostcode(location.postcode) ?? location.postcode.toUpperCase();
  return postcodeFromText(location.name);
}

/** Map position for an offer location: its own lat/lon, else its postcode looked up. */
export async function placeOfferLocation(location: OfferLocation, signal?: AbortSignal): Promise<ResolvedPoint | null> {
  if (typeof location.lat === "number" && typeof location.lon === "number") return { latitude: location.lat, longitude: location.lon, precision: "postcode" };
  const postcode = displayPostcode(location);
  if (!postcode) return null;
  // Cached for the page's lifetime: fill-in updates and the JOB button re-place the same postcodes instantly.
  const key = postcode.toUpperCase();
  let lookup = placedPostcodes.get(key);
  if (!lookup) {
    lookup = resolveOfferPostcode(postcode).catch(() => null);
    placedPostcodes.set(key, lookup);
    void lookup.then((found) => { if (!found) placedPostcodes.delete(key); });
  }
  const found = await lookup;
  return signal?.aborted ? null : found;
}

const placedPostcodes = new Map<string, Promise<ResolvedPoint | null>>();
