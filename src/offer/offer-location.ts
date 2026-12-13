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

export function normalisePostcode(postcode: string) {
  const compact = postcode.toUpperCase().replace(/\s+/g, "");
  return compact.length > 3 ? `${compact.slice(0, -3)} ${compact.slice(-3)}` : compact;
}

// West Midlands postcode areas, whose districts are all numeric.
const NUMERIC_DISTRICT_AREAS = ["WV", "WS", "DY", "CV", "WR", "ST", "TF", "B"];
const OCR_DIGITS: Record<string, string> = { O: "0", I: "1", L: "1" };

/**
 * Fixes common OCR misreads in a West Midlands postcode ("WVi0 8QR" -> "WV10 8QR"):
 * O -> 0 and I/L -> 1 in the district and in the first character of the inward code.
 * Returns null when nothing would change.
 */
export function correctOcrPostcode(postcode: string): string | null {
  const compact = postcode.toUpperCase().replace(/\s+/g, "");
  const area = NUMERIC_DISTRICT_AREAS.find((code) => compact.startsWith(code));
  if (!area) return null;
  const fix = (value: string) => value.replace(/[OIL]/g, (letter) => OCR_DIGITS[letter] ?? letter);
  const hasInward = compact.length >= area.length + 4;
  const district = compact.slice(area.length, hasInward ? -3 : undefined);
  const inward = hasInward ? compact.slice(-3) : "";
  const corrected = area + fix(district) + (inward ? fix(inward[0] ?? "") + inward.slice(1) : "");
  const result = normalisePostcode(corrected);
  return result === normalisePostcode(compact) ? null : result;
}

/**
 * Places a postcode from an offer card on the map. Uber still prints some
 * retired postcodes (e.g. DY10 1DB, retired 2021), so a 404 that carries the
 * retired postcode's position is used, and failing that the district centre.
 */
export async function resolveOfferPostcode(postcode: string, signal?: AbortSignal, fetchImpl: FetchLike = fetch): Promise<ResolvedPoint | null> {
  const found = await resolveExactPostcode(postcode, signal, fetchImpl);
  if (found) return found;
  const corrected = correctOcrPostcode(postcode);
  return corrected ? resolveExactPostcode(corrected, signal, fetchImpl) : null;
}

async function resolveExactPostcode(postcode: string, signal: AbortSignal | undefined, fetchImpl: FetchLike): Promise<ResolvedPoint | null> {
  const normalised = normalisePostcode(postcode);
  if (!normalised) return null;
  const init: RequestInit = { headers: { Accept: "application/json" } };
  if (signal) init.signal = signal;

  const response = await fetchImpl(`${POSTCODES_IO}/postcodes/${encodeURIComponent(normalised)}`, init);
  if (response.ok || response.status === 404) {
    const body = await response.json() as PostcodesIoBody;
    const found = point(body.result, "postcode") ?? point(body.terminated, "retired-postcode");
    if (found) return found;
  }

  const outcode = normalised.split(" ")[0];
  if (!outcode) return null;
  const district = await fetchImpl(`${POSTCODES_IO}/outcodes/${encodeURIComponent(outcode)}`, init);
  if (!district.ok) return null;
  return point((await district.json() as PostcodesIoBody).result, "district");
}

/** Great-circle distance in miles, used when no driving route is available. */
export function straightLineMiles(from: ResolvedPoint, to: ResolvedPoint) {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const dLat = radians(to.latitude - from.latitude);
  const dLon = radians(to.longitude - from.longitude);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
