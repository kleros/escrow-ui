import type { QueryClient } from "@tanstack/react-query";
import {
  decodeFunctionResult,
  encodeFunctionData,
  erc20Abi,
  getChainContractAddress,
  multicall3Abi,
  size,
  type Client,
  type Hex,
} from "viem";
import { call } from "viem/actions";
import { QUERY_KEYS } from "config/queryKeys";
import type { TermsToken } from "model/Terms";

//The ETH escrow contracts only hold ETH.
export const ETH_TERMS_TOKEN: TermsToken = { ticker: "ETH", decimals: 18 };

//Enough for a standard token's two reads (the whole call uses about 35,000 to 56,000 gas). It bounds the work a token's
//symbol() or decimals() can do, not the time: a plain loop stops in well under a second, while code that reads a lot of
//chain state can take a few seconds on some RPCs. Without it, a token can run until the RPC's own time limit.
//Below about 4,400,000, a token that uses up its gas in both reads would fail the whole request.
const TOKEN_READ_GAS = 10_000_000n;

type CallResult = { success: boolean; returnData: Hex };

//Undefined when symbol() reverted or returned something other than a non-blank string (e.g. MKR's bytes32).
function toSymbol({ success, returnData }: CallResult) {
  if (!success) return undefined;
  try {
    const symbol = decodeFunctionResult({
      abi: erc20Abi,
      functionName: "symbol",
      data: returnData,
    });
    return symbol.trim() !== "" ? symbol : undefined;
  } catch {
    return undefined;
  }
}

//Undefined when decimals() reverted or didn't return a uint8: exactly one 32-byte word holding 0 to 255.
//viem's decoder would read the first word of any reply (a string's offset, say) as the number, without a range check.
function toDecimals({ success, returnData }: CallResult) {
  if (!success || size(returnData) !== 32) return undefined;
  const decimals = BigInt(returnData);
  return decimals <= 255n ? Number(decimals) : undefined;
}

//Both reads go in one gas-limited Multicall3 call of their own, with each read allowed to fail. So what the token does
//(revert, use up its gas, ask for an off-chain lookup) comes back as that read's result, and only this token is affected.
//The client would otherwise batch them with other tokens' reads, and follow an off-chain lookup (CCIP-Read) to any URL
//the token names. If the call itself fails, this throws, so the failure isn't kept and the next read tries again. That
//is usually the RPC (down or rate limited); a token can also make its own call fail, e.g. by returning too much data.
async function readToken(
  client: Client,
  address: `0x${string}`
): Promise<TermsToken | null> {
  if (!client.chain) throw new Error("The client has no chain");
  const { data } = await call(client, {
    to: getChainContractAddress({
      chain: client.chain,
      contract: "multicall3",
    }),
    data: encodeFunctionData({
      abi: multicall3Abi,
      functionName: "aggregate3",
      args: [
        (["symbol", "decimals"] as const).map((functionName) => ({
          target: address,
          allowFailure: true,
          callData: encodeFunctionData({ abi: erc20Abi, functionName }),
        })),
      ],
    }),
    gas: TOKEN_READ_GAS,
  });
  //An empty reply can't be decoded, so it throws as a failed call does.
  const [symbol, decimals] = decodeFunctionResult({
    abi: multicall3Abi,
    functionName: "aggregate3",
    data: data ?? "0x",
  });

  const ticker = toSymbol(symbol);
  const value = toDecimals(decimals);
  return ticker !== undefined && value !== undefined
    ? { ticker, decimals: value }
    : null;
}

/**
 * The symbol and decimals a token escrow's token reports, read from the token itself.
 * Undefined when the token doesn't report both in the standard way, so the app shows that it couldn't load them.
 * Throws when the request fails, so the caller can retry; that failure is not kept.
 * The escrow list and the escrow page share each read. React-query keeps the answer for 5 minutes (its default),
 * then the token is read again when next needed.
 */
export async function fetchToken(
  queryClient: QueryClient,
  client: Client,
  address: `0x${string}`
): Promise<TermsToken | undefined> {
  const token = await queryClient.fetchQuery({
    queryKey: [QUERY_KEYS.token, client.chain?.id, address.toLowerCase()],
    queryFn: () => readToken(client, address),
    staleTime: Infinity,
  });
  return token ?? undefined;
}
