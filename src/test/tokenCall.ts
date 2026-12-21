import {
  decodeFunctionData,
  encodeFunctionResult,
  erc20Abi,
  multicall3Abi,
  type Hex,
} from "viem";

//How a token answers symbol() and decimals(): the value it returns, or REVERTS.
//A function that throws fails the whole request, as a failed RPC request does.
export const REVERTS = Symbol("reverts");
export type TokenAnswers = Record<"symbol" | "decimals", () => unknown>;

//viem's call() for a token read: Multicall3's aggregate3 as the chain runs it for one token's reads, each read's
//result or that it reverted. Adds the reads made to `reads`, as "address.function".
export const tokenCall = (
  tokens: Record<string, TokenAnswers>,
  reads: string[],
  data: Hex
) =>
  Promise.resolve().then(() => ({
    data: encodeFunctionResult({
      abi: multicall3Abi,
      functionName: "aggregate3",
      result: decodeFunctionData({ abi: multicall3Abi, data }).args[0].map(
        ({ target, callData }) => {
          const { functionName } = decodeFunctionData({
            abi: erc20Abi,
            data: callData,
          }) as { functionName: "symbol" | "decimals" };
          reads.push(`${target}.${functionName}`);
          if (!tokens[target]) throw new Error(`No token at ${target}`);
          const value = tokens[target][functionName]();
          return value === REVERTS
            ? { success: false, returnData: "0x" as Hex }
            : {
                success: true,
                returnData: encodeFunctionResult({
                  abi: erc20Abi,
                  functionName,
                  result: value as never,
                }),
              };
        }
      ),
    }),
  }));
