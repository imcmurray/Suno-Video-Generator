/** The value if it is one non-empty string, otherwise null. Performs no cast. */
export function getSingleParam(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}
