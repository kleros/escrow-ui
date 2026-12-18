import type { Evidence } from "model/Evidence";

/**
 * Checks evidence JSON fetched from IPFS. A party writes it, so any field can be any JSON value.
 *
 * Returns null, the same as evidence that failed to load, when the JSON is not an object (an
 * array, a primitive or null). Otherwise each field the app reads is checked on its own, so one
 * bad field never hides the other. A `name` that is not a string is dropped, because turning it
 * into text could throw (e.g. `{"toString":1}`).
 *
 * A non-empty string `fileURI` is kept as is; the page checks the link when it renders it.
 * Older evidence was plain text with no file: when `fileURI` is absent, null or "", the result
 * links to the evidence JSON itself (`jsonURI`), so that text stays reachable. A `fileURI` of
 * any other type is dropped, which leaves no link.
 */
export function parseEvidence(
  content: unknown,
  jsonURI: string
): Evidence | null {
  if (typeof content !== "object" || content === null || Array.isArray(content))
    return null;

  const { name, fileURI } = content as Record<string, unknown>;
  return {
    name: typeof name === "string" ? name : undefined,
    fileURI: fileLink(fileURI, jsonURI),
  };
}

function fileLink(fileURI: unknown, jsonURI: string): string | undefined {
  if (fileURI === undefined || fileURI === null || fileURI === "")
    return jsonURI;
  return typeof fileURI === "string" ? fileURI : undefined;
}
