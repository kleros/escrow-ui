import type { Terms, TermsToken } from "model/Terms";

export type ParsedTerms = Omit<Terms, "sender" | "receiver" | "token">;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isAbsent = (value: unknown) =>
  value === undefined || value === null || value === "";

//Real terms store these fields as text. A number is shown as written, as it was before this check.
const text = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : typeof value === "string"
      ? value
      : undefined;

/**
 * Reads a terms (MetaEvidence) file. Returns null if it is not a JSON object.
 * Each field is kept only when it has the expected type, so one wrong field cannot break the page.
 */
export function parseTerms(content: unknown): ParsedTerms | null {
  if (!isRecord(content)) return null;

  const fileURI = content.fileURI;
  const extraData = isRecord(content.extraData) ? content.extraData : {};
  const dueDate = extraData["Due Date (Local Time)"];
  const isValidDueDate =
    typeof dueDate === "string" && !Number.isNaN(new Date(dueDate).getTime());

  return {
    title: text(content.title),
    description: text(content.description),
    subCategory: text(content.subCategory),
    amount: text(content.amount),
    fileURI: typeof fileURI === "string" && fileURI ? fileURI : undefined,
    fileURIBroken: !isAbsent(fileURI) && typeof fileURI !== "string",
    dueDate: isValidDueDate ? dueDate : undefined,
    dueDateBroken: !isAbsent(dueDate) && !isValidDueDate,
  };
}

/**
 * Builds the terms the app shows for one escrow, from its terms file and the escrow's data on the contract.
 * Returns null when the file is not a JSON object, so the escrow can't be shown.
 * The token is the one the contract holds; any token the file names is ignored.
 */
export function toTerms(
  content: unknown,
  sender: string,
  receiver: string,
  token: TermsToken | undefined
): Terms | null {
  const terms = parseTerms(content);
  if (!terms) return null;

  return { ...terms, sender, receiver, token };
}
