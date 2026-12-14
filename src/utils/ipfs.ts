import { IPFS_GATEWAY_URL } from "config/ipfs";
import { isSafeUrl, parseUrl } from "utils/urlValidation";

//CID shape check for CIDv0 and CIDv1 in base32 (the standard's default encoding).
const CID_REGEX = /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,199})([/?#]|$)/;

//Strips the common IPFS URI prefixes, leaving only the CID or CID/path.
const toIpfsPath = (uri: string) =>
  uri
    .trim()
    .replace(/^(?:ipfs:|fs:)\/*/, "")
    .replace(/^\/?(?:ipfs\/)?/, "");

// Fixed: IPFS references are rewritten onto this gateway, whatever VITE_IPFS_GATEWAY_URL says.
export const IMAGE_GATEWAY = "https://cdn.kleros.link";

const GATEWAY_ORIGIN = new URL(IMAGE_GATEWAY).origin;
const CID = /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,199})$/;

/** Returns `<gateway>/ipfs/<cid>[/path]` for IPFS references, or null for anything else. */
export const toGatewayUrl = (value: unknown): string | null => {
  if (typeof value !== "string" || value.length === 0) return null;
  let path = value.trim();
  if (path.startsWith("ipfs://")) {
    // Cut at the first "?" or "#" with search(), which is linear: a pattern like /[?#].*$/
    // backtracks quadratically on a long run of "?" followed by a newline.
    const rest = path.slice(7);
    const end = rest.search(/[?#]/);
    path = "/ipfs/" + (end === -1 ? rest : rest.slice(0, end));
  } else if (path.startsWith("ipfs/")) path = "/" + path;
  else if (/^https:\/\//i.test(path)) {
    try {
      const parsed = new URL(path);
      if (parsed.username || parsed.password) return null;
      path = parsed.pathname;
    } catch {
      return null;
    }
  }
  // The legacy double prefix that older NFT collections use.
  if (path.startsWith("/ipfs/ipfs/")) path = path.slice(5);
  // An encoded slash or backslash could be decoded by a server into a different path.
  if (/%(?:2f|5c)/i.test(path)) return null;
  const match = /^\/ipfs\/([^/?#]+)(\/[^?#]*)?$/.exec(path);
  if (!match || !CID.test(match[1])) return null;
  let url: URL;
  try {
    // Firefox throws on URLs longer than 1 MiB; such a reference is not linked.
    url = new URL(path, GATEWAY_ORIGIN);
  } catch {
    return null;
  }
  const segments = url.pathname.split("/");
  return url.origin === GATEWAY_ORIGIN && segments[1] === "ipfs" && segments[2] === match[1] ? url.href : null;
};

//Resolves a URI to an HTTP URL.
//IPFS URIs in any of their common forms resolve to the configured gateway. Absolute http(s) URLs are returned unchanged.
export const toHttpUrl = (uri: string | null | undefined) => {
  if (typeof uri !== "string" || uri.trim() === "") return undefined;
  if (/^https?:\/\//.test(uri.trim())) return uri.trim();
  return `${IPFS_GATEWAY_URL}/ipfs/${toIpfsPath(uri)}`;
};

//Evidence type URIs must be content-addressed.
export const isContentAddressed = (uri: string | null | undefined) =>
  typeof uri === "string" && CID_REGEX.test(toIpfsPath(uri));

//A stored reference as a gateway link when it is a valid IPFS reference, else null.
//The resolved path must stay under /ipfs/<cid>, since the browser resolves dot segments.
export const toStoredIpfsUrl = (uri: string | null | undefined) => {
  if (!isContentAddressed(uri)) return toGatewayUrl(uri);
  const href = toHttpUrl(uri);
  const url = parseUrl(href);
  const root = parseUrl(`${IPFS_GATEWAY_URL}/ipfs/${toIpfsPath(uri!).split(/[/?#]/)[0]}`);
  const isUnderCid =
    !!url &&
    !!root &&
    url.origin === root.origin &&
    (url.pathname === root.pathname || url.pathname.startsWith(`${root.pathname}/`));
  return isUnderCid && isSafeUrl(href) && !/%(?:2f|5c)/i.test(href!) ? url.href : toGatewayUrl(uri);
};

//Everything this app fetches from IPFS is evidence-type content, so non-content-addressed URIs are rejected.
export async function ipfsFetch(uri: string): Promise<unknown> {
  try {
    const url = toHttpUrl(uri);
    if (!url || !isContentAddressed(uri)) {
      throw new Error(`URI is not content-addressed: ${uri}`);
    }

    const response = await fetch(url);

    if (!response.ok) {
      throw new Error(`IPFS fetch failed with status ${response.status}`);
    }
    return await response.json();
  } catch (err) {
    console.error(`Failed to fetch IPFS content for uri ${uri}: ${err}`);
    throw err;
  }
}
