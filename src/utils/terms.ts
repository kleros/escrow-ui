import type { Terms, TermsToken } from "model/Terms";

export type ParsedTerms = Omit<Terms, "sender" | "receiver" | "token"> & {
  token?: TermsToken;
};

export const ETH_TOKEN: TermsToken = { ticker: "ETH", decimals: 18 };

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

//Real token terms store decimals as a number (18) or as a digits-only string ("6").
//Anything else, or a value no ERC-20 token can have, is not usable.
const parseDecimals = (value: unknown) => {
  const decimals =
    typeof value === "string" && /^\d{1,3}$/.test(value)
      ? Number(value)
      : value;
  return typeof decimals === "number" &&
    Number.isInteger(decimals) &&
    decimals >= 0 &&
    decimals <= 255
    ? decimals
    : undefined;
};

const parseToken = (value: unknown): TermsToken | undefined => {
  if (!isRecord(value)) return undefined;
  const ticker = typeof value.ticker === "string" ? value.ticker : undefined;
  const decimals = parseDecimals(value.decimals);
  return ticker && decimals !== undefined ? { ticker, decimals } : undefined;
};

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
    token: parseToken(content.token),
  };
}

/**
 * Builds the terms the app shows for one escrow, from its terms file and its parties on the contract.
 * Returns null when the escrow can't be shown, as before: the file is not a JSON object, or it is a token escrow
 * whose file has no usable token, so its amounts can't be shown.
 */
export function toTerms(
  content: unknown,
  sender: string,
  receiver: string,
  isEthContract: boolean
): Terms | null {
  const terms = parseTerms(content);
  if (!terms) return null;

  //An ETH escrow contract only holds ETH, whatever token the file names.
  const token = isEthContract ? ETH_TOKEN : terms.token;
  if (!token) return null;

  return { ...terms, sender, receiver, token };
}
