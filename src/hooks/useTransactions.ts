import {
  MULTIPLE_ARBITRABLE_TOKEN_TRANSACTION_ADDRESS,
  MULTIPLE_ARBITRABLE_TRANSACTION_ADDRESS,
} from "config/contracts/addresses";
import { wagmiConfig } from "config/reown";
import { useAccount, useClient } from "wagmi";
import { multicall } from "wagmi/actions";
import {
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { MULTIPLE_ARBITRABLE_TRANSACTION_ABI } from "config/contracts/abi/multipleArbitrableTransaction";
import { MULTIPLE_ARBITRABLE_TOKEN_TRANSACTION_ABI } from "config/contracts/abi/mutlipleArbitrableTokenTransaction";
import { getLogs } from "viem/actions";
import { fetchBlockTimestamps, isEthContract } from "utils/common";
import { type Client } from "viem";
import { useMemo } from "react";
import { ipfsFetch } from "utils/ipfs";
import type { Terms, TermsToken } from "model/Terms";
import { toTerms } from "utils/terms";
import { ETH_TERMS_TOKEN, fetchToken } from "utils/token";
import {
  TransactionStatus,
  type ListedTransaction,
  type TransactionMini,
} from "model/Transaction";
import { mapTransactionStatus } from "utils/transaction";
import { QUERY_KEYS } from "config/queryKeys";
import { metaEvidenceEvent } from "config/contracts/events";

//An escrow as the contracts describe it. Its terms come from the file at termsUri.
type Escrow = Omit<TransactionMini, "metaEvidence"> &
  Pick<Terms, "sender" | "receiver" | "token"> & { termsUri: string };

//Batch fetch all tx IDs for the connected wallet, from all contracts
async function fetchTxIDsByContract(
  contractAddresses: `0x${string}`[],
  address: `0x${string}`
) {
  return await multicall(wagmiConfig, {
    contracts: [
      {
        abi: MULTIPLE_ARBITRABLE_TRANSACTION_ABI,
        address: contractAddresses[0],
        functionName: "getTransactionIDsByAddress",
        args: [address],
      },
      {
        abi: MULTIPLE_ARBITRABLE_TRANSACTION_ABI,
        address: contractAddresses[1],
        functionName: "getTransactionIDsByAddress",
        args: [address],
      },
      {
        abi: MULTIPLE_ARBITRABLE_TOKEN_TRANSACTION_ABI,
        address: contractAddresses[2],
        functionName: "getTransactionIDsByAddress",
        args: [address],
      },
      {
        abi: MULTIPLE_ARBITRABLE_TOKEN_TRANSACTION_ABI,
        address: contractAddresses[3],
        functionName: "getTransactionIDsByAddress",
        args: [address],
      },
    ],
  });
}

//Batch fetch details for the txIDs, for a given contract
async function fetchContractTxDetails(
  contractAddress: `0x${string}`,
  abi:
    | typeof MULTIPLE_ARBITRABLE_TRANSACTION_ABI
    | typeof MULTIPLE_ARBITRABLE_TOKEN_TRANSACTION_ABI,
  txIDs: readonly bigint[]
) {
  return await multicall(wagmiConfig, {
    contracts: txIDs.map((txID) => ({
      abi,
      address: contractAddress,
      functionName: "transactions" as const,
      args: [txID],
    })),
  });
}

//Batch fetch meta evidence logs for the txIDs, for a given contract
async function fetchContractMetaEvidenceLogs(
  contractAddress: `0x${string}`,
  client: Client,
  txIDs: readonly bigint[]
) {
  return await getLogs(client, {
    address: contractAddress,
    event: metaEvidenceEvent,
    args: { _metaEvidenceID: [...txIDs] },
    fromBlock: 0n,
    toBlock: "latest",
  });
}

//The token each escrow holds, read from the token address the token contracts store after the amount.
//Escrows of the same token share one read. A token that can't be read, for any reason, only loses its own escrows'
//amounts. The list still waits for every token's read, so a slow token delays the whole list.
async function fetchContractTxTokens(
  queryClient: QueryClient,
  client: Client,
  txDetails: Awaited<ReturnType<typeof fetchContractTxDetails>>
): Promise<(TermsToken | undefined)[]> {
  return await Promise.all(
    txDetails.map((tx) =>
      tx.status === "success"
        ? fetchToken(queryClient, client, tx.result[3] as `0x${string}`).catch(
            (error) => {
              console.error(`Failed to read token ${tx.result[3]}: ${error}`);
              return undefined;
            }
          )
        : undefined
    )
  );
}

/**
 * NOTE: This hook intentionally does not use wagmi generated hooks because:
 * 1. It needs to handle 4 different contracts, with 2 different ABIs.
 * 2. It batches information fetching using multicall for better performance.
 * 3. It needs to fetch and process multiple types of data (transactions, logs, IPFS content).
 * Using generated hooks would make the code more complex and not as performant.
 */
export function useTransactions() {
  const { address, chain } = useAccount();
  const client = useClient();
  const queryClient = useQueryClient();

  const contractAddresses = useMemo(() => {
    if (!chain) return [];

    return [
      MULTIPLE_ARBITRABLE_TRANSACTION_ADDRESS[chain.id]
        .BLOCKCHAIN_NON_TECHNICAL,
      MULTIPLE_ARBITRABLE_TRANSACTION_ADDRESS[chain.id].GENERAL_COURT,
      MULTIPLE_ARBITRABLE_TOKEN_TRANSACTION_ADDRESS[chain.id]
        .BLOCKCHAIN_NON_TECHNICAL,
      MULTIPLE_ARBITRABLE_TOKEN_TRANSACTION_ADDRESS[chain.id].GENERAL_COURT,
    ];
  }, [chain]);

  const { data: escrows, isFetching } = useQuery<Escrow[]>({
    queryKey: [QUERY_KEYS.transactionList, address, chain?.id],
    queryFn: async () => {
      if (!chain || !address || !client) return [];

      //First get all txIDs, from the respective contracts
      const txIDsByContract = await fetchTxIDsByContract(
        contractAddresses,
        address
      );

      const escrowsByContract = await Promise.all(
        //Then, for each contract
        contractAddresses.map(async (contractAddress, contractIndex) => {
          //Get the respective txIDs
          const txIDs = txIDsByContract[contractIndex]?.result ?? [];
          if (!txIDs.length) return [];

          const isEth = isEthContract(contractAddress);

          //Batch fetch details for the txIDs
          const txDetails = await fetchContractTxDetails(
            contractAddress,
            isEth
              ? MULTIPLE_ARBITRABLE_TRANSACTION_ABI
              : MULTIPLE_ARBITRABLE_TOKEN_TRANSACTION_ABI,
            txIDs
          );

          //Batch fetch meta evidence logs for the txIDs, and the tokens the escrows hold
          const [metaEvidenceLogs, tokens] = await Promise.all([
            fetchContractMetaEvidenceLogs(contractAddress, client, txIDs),
            isEth
              ? txIDs.map(() => ETH_TERMS_TOKEN)
              : fetchContractTxTokens(queryClient, client, txDetails),
          ]);

          //Batch fetch the timestamps for the block numbers
          const blockTimestamps = await fetchBlockTimestamps(
            client,
            metaEvidenceLogs.map((log) => log.blockNumber)
          );

          //Each escrow emits one meta evidence log, when it is created
          const creationByTxID = new Map(
            metaEvidenceLogs.map(({ args }, index) => [
              args._metaEvidenceID,
              {
                termsUri: args._evidence ?? "",
                timestamp: blockTimestamps[index],
              },
            ])
          );

          return txDetails
            .map((tx, index): Escrow | null => {
              const creation = creationByTxID.get(txIDs[index]);
              //Shouldn't happen, but if we did not get the details or the log, skip for now
              if (tx.status !== "success" || !creation) return null;

              //Some txs may have wrong metaevidence. As an example, two possible scenarios:
              //1. The old frontend uploads the metaevidence before the user is asked to submit the transaction. The user can, in the last step (after the metaevidence is uploaded), switch to a different wallet and submit the transaction.
              //2. A user interacts with the contract directly and uploads badly formed metaevidence.
              //So the sender, receiver and token come from the contract, and each field of the file is checked before it is shown.
              const sender = tx.result[0] as string;
              const receiver = tx.result[1] as string;
              //For escrows between same address, metaevidence.aliases will priorize the receiver role, but the actions will be based on the sender role, so the below check is better for clarity
              //Use lowercase for comparison to account for situations where users copy addresses not checksummed
              const isSender = sender.toLowerCase() === address.toLowerCase();

              return {
                id: txIDs[index],
                createdAt: new Date(
                  Number(creation.timestamp) * 1000
                ).toLocaleDateString("en-US", {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                }),
                arbitrableAddress: contractAddress,
                termsUri: creation.termsUri,
                sender,
                receiver,
                token: tokens[index],
                userPartyLabel: isSender ? "sender" : "receiver",
                otherPartyAddress: isSender ? receiver : sender,
                formattedStatus: mapTransactionStatus(
                  TransactionStatus[tx.result[tx.result.length - 1] as number],
                  tx.result[2].toString() //amount in escrow
                ),
                lastInteraction: Number(tx.result[tx.result.length - 2]),
              };
            })
            .filter((escrow) => escrow !== null); //remove nulls as we don't have the needed information to display
        })
      );

      //Return a single array of all escrows
      return escrowsByContract
        .flat()
        .sort((a, b) => b.lastInteraction - a.lastInteraction);
    },
    enabled: !!chain && !!address,
    initialData: [],
  });

  //One query per escrow, so a slow or missing terms file only keeps its own escrow loading.
  const termsFiles = useQueries({
    queries: escrows.map(({ termsUri, arbitrableAddress, id }) => ({
      //Escrows can share a file, but useQueries needs unique keys, so the key also names the escrow.
      queryKey: [
        QUERY_KEYS.termsFile,
        termsUri,
        arbitrableAddress,
        id.toString(),
      ],
      queryFn: () => ipfsFetch(termsUri),
      //A content-addressed file doesn't change, so a loaded one never needs a refresh.
      staleTime: Infinity,
      //The gateway takes about 55 seconds to report a missing file, and retries would keep the escrow loading for minutes.
      //React-query still tries a failed file again when the user comes back to the list or the tab.
      retry: false,
    })),
  });

  const transactions = escrows.flatMap((escrow, index): ListedTransaction[] => {
    const { data, isFetched } = termsFiles[index];
    //isFetched stays true after the first try, so trying a failed file again doesn't show the escrow as loading.
    if (!isFetched) return [{ ...escrow, metaEvidence: undefined }];

    const metaEvidence = toTerms(
      data,
      escrow.sender,
      escrow.receiver,
      escrow.token
    );
    //Without usable terms there is not enough to display, so skip this escrow; the others still show
    return metaEvidence ? [{ ...escrow, metaEvidence }] : [];
  });

  return { transactions, isFetching };
}
