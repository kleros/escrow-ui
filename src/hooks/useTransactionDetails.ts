import { useAccount, useClient } from "wagmi";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getLogs, readContract } from "viem/actions";
import { formatUnits, type Client } from "viem";
import { ipfsFetch } from "utils/ipfs";
import type { Terms } from "model/Terms";
import { toTerms } from "utils/terms";
import { ETH_TERMS_TOKEN, fetchToken } from "utils/token";
import {
  NO_TIMEOUT_VALUE_OLD_FRONTEND,
  TransactionStatus,
  type Transaction,
} from "model/Transaction";
import { mapTransactionStatus } from "utils/transaction";
import { QUERY_KEYS } from "config/queryKeys";
import {
  addressToAbi,
  fetchBlockTimestamps,
  getBlockExplorerLink,
  isEthContract,
} from "utils/common";
import { formatTimelineEvents } from "utils/transaction";
import { parseEvidence } from "utils/evidence";
import {
  appealDecisionEvent,
  disputeEvent,
  evidenceEvent,
  hasToPayFeeEvent,
  metaEvidenceEvent,
  paymentEvent,
  rulingEvent,
  type EvidenceLogs,
  type MetaEvidenceLogs,
  type TimelineEventLogs,
} from "config/contracts/events";
import type { TimelineEvent } from "model/TimelineEvent";
import type { ArbitrationInfo } from "model/ArbitrationInfo";
import { KLEROS_LIQUID_ABI } from "config/contracts/abi/klerosLiquid";
import type { DisputeInfo } from "model/Dispute";

async function fetchDetails(
  client: Client,
  contractAddress: `0x${string}`,
  id: bigint
) {
  return await readContract(client, {
    abi: addressToAbi(contractAddress),
    address: contractAddress,
    functionName: "transactions" as const,
    args: [id],
  });
}

async function fetchArbitrationInfo(
  client: Client,
  contractAddress: `0x${string}`
) {
  const transactionParams = {
    abi: addressToAbi(contractAddress),
    address: contractAddress,
  };

  const [arbitratorAddress, arbitratorExtraData, feeTimeout] =
    await Promise.all([
      await readContract(client, {
        ...transactionParams,
        functionName: "arbitrator" as const,
      }),
      await readContract(client, {
        ...transactionParams,
        functionName: "arbitratorExtraData" as const,
      }),
      await readContract(client, {
        ...transactionParams,
        functionName: "feeTimeout" as const,
      }),
    ]);

  const arbitrationCost = await readContract(client, {
    address: arbitratorAddress,
    abi: KLEROS_LIQUID_ABI,
    functionName: "arbitrationCost" as const,
    args: [arbitratorExtraData],
  });

  return {
    arbitratorAddress,
    arbitratorExtraData,
    arbitrationCost,
    feeTimeout: Number(feeTimeout),
  };
}

async function fetchTimelineEvents(
  client: Client,
  contractAddress: `0x${string}`,
  arbitratorAddress: `0x${string}`,
  id: bigint,
  disputeId: bigint
) {
  const [
    metaEvidenceLogs,
    paymentLogs,
    hasToPayFeeLogs,
    disputeLogs,
    appealDecisionLogs,
    evidenceLogs,
    rulingLogs,
  ] = await Promise.all([
    await getLogs(client, {
      address: contractAddress,
      event: metaEvidenceEvent,
      args: { _metaEvidenceID: id },
      fromBlock: 0n,
      toBlock: "latest",
    }),
    await getLogs(client, {
      address: contractAddress,
      event: paymentEvent,
      args: { _transactionID: id },
      fromBlock: 0n,
      toBlock: "latest",
    }),
    await getLogs(client, {
      address: contractAddress,
      event: hasToPayFeeEvent,
      args: { _transactionID: id },
      fromBlock: 0n,
      toBlock: "latest",
    }),
    await getLogs(client, {
      address: contractAddress,
      event: disputeEvent,
      args: { _disputeID: disputeId, _arbitrator: arbitratorAddress },
      fromBlock: 0n,
      toBlock: "latest",
    }),
    await getLogs(client, {
      address: arbitratorAddress,
      event: appealDecisionEvent,
      args: { _disputeID: disputeId, _arbitrable: contractAddress },
      fromBlock: 0n,
      toBlock: "latest",
    }),
    await getLogs(client, {
      address: contractAddress,
      event: evidenceEvent,
      args: {
        _arbitrator: arbitratorAddress,
        _evidenceGroupID: id,
      },
      fromBlock: 0n,
      toBlock: "latest",
    }),
    await getLogs(client, {
      address: contractAddress,
      event: rulingEvent,
      args: { _disputeID: disputeId, _arbitrator: arbitratorAddress },
      fromBlock: 0n,
      toBlock: "latest",
    }),
  ]);

  const ordered = [
    ...metaEvidenceLogs,
    ...paymentLogs,
    ...hasToPayFeeLogs,
    ...disputeLogs,
    ...appealDecisionLogs,
    ...evidenceLogs,
    ...rulingLogs,
  ].sort((a, b) => Number(a.blockNumber) - Number(b.blockNumber));

  return ordered;
}

async function fetchDisputeInfo(
  client: Client,
  disputeId: bigint,
  arbitratorAddress: `0x${string}`,
  arbitratorExtraData: `0x${string}`
) {
  const transactionParams = {
    abi: KLEROS_LIQUID_ABI,
    address: arbitratorAddress,
  };

  const [disputeStatus, currentRuling, appealCost, appealPeriod] =
    await Promise.all([
      await readContract(client, {
        ...transactionParams,
        functionName: "disputeStatus" as const,
        args: [disputeId],
      }),
      await readContract(client, {
        ...transactionParams,
        functionName: "currentRuling" as const,
        args: [disputeId],
      }),
      await readContract(client, {
        ...transactionParams,
        functionName: "appealCost" as const,
        args: [disputeId, arbitratorExtraData],
      }),
      await readContract(client, {
        ...transactionParams,
        functionName: "appealPeriod" as const,
        args: [disputeId],
      }),
    ]);

  return {
    disputeStatus,
    currentRuling: Number(currentRuling),
    appealCost,
    appealPeriod: {
      start: Number(appealPeriod[0]),
      end: Number(appealPeriod[1]),
    },
  };
}

//The terms file's JSON content, or null if it fails to load
async function fetchMetaEvidenceContent(
  log: MetaEvidenceLogs[0]
): Promise<unknown> {
  try {
    if (!log.args._evidence) return null;
    return await ipfsFetch(log.args._evidence);
  } catch (error) {
    console.error(
      `Failed to fetch IPFS content for txID ${log.args._metaEvidenceID}: ${error}`
    );
    return null;
  }
}

async function fetchEvidenceContent(logs: EvidenceLogs) {
  return await Promise.all(
    logs.map(async (log) => {
      try {
        if (!log.args._evidence) return null;
        const content = await ipfsFetch(log.args._evidence);

        //Old UI allowed evidence to be text (e.g. links). This will no longer be the case, only PDFs.
        //parseEvidence links such evidence to its own JSON, so the text stays reachable.
        const evidence = parseEvidence(content, log.args._evidence);
        if (!evidence) {
          console.error(
            `Evidence ${log.args._evidence} is not in the expected format`
          );
        }
        return evidence;
      } catch (error) {
        console.error(
          `Failed to fetch IPFS content for evidence ${log.args._evidence}: ${error}`
        );
        return null;
      }
    })
  );
}

function mapToTransaction(
  id: bigint,
  disputeId: bigint,
  blockTimestamp: bigint,
  contractAddress: `0x${string}`,
  arbitrationInfo: ArbitrationInfo,
  disputeInfo: DisputeInfo | undefined,
  metaEvidence: Terms,
  status: number,
  lastInteraction: number,
  timeout: number,
  amount: bigint,
  blockExplorerLink: string,
  timelineEvents: TimelineEvent[]
): Transaction {
  //The timeout is not required in the old frontend and a placeholder value is used instead.
  const isLegacyTimeout = timeout === NO_TIMEOUT_VALUE_OLD_FRONTEND;

  //The due date is not required in the old frontend. As a last resort, we fallback to the last interaction.
  //Not ideal, but it's the best we can do to maintain backwards compatibility. A due date that is not a date counts as missing.
  const deadlineTimestamp = metaEvidence.dueDate
    ? new Date(metaEvidence.dueDate).getTime() / 1000
    : lastInteraction;

  //If the transaction is a legacy transaction without a timeout, we fallback to the deadline timestamp.
  //If the transaction is not a legacy transaction, we use the timeout.
  const expiryTimestamp = isLegacyTimeout
    ? deadlineTimestamp
    : lastInteraction + timeout;

  return {
    id: id,
    disputeId: disputeId,
    createdAt: new Date(
      parseInt(blockTimestamp.toString()) * 1000
    ).toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    }),
    arbitrableAddress: contractAddress,
    arbitrationInfo: arbitrationInfo,
    disputeInfo: disputeInfo,
    metaEvidence: metaEvidence,
    status: status,
    //The raw amount, so a paid-out escrow shows as completed even when its token isn't known
    formattedStatus: mapTransactionStatus(
      TransactionStatus[status],
      amount.toString()
    ),
    lastInteraction: lastInteraction,
    amountInEscrow: metaEvidence.token
      ? formatUnits(amount, metaEvidence.token.decimals)
      : undefined,
    blockExplorerLink: blockExplorerLink,
    timeline: timelineEvents,
    isLegacyTimeout: isLegacyTimeout,
    deadlineTimestamp: deadlineTimestamp,
    expiryTimestamp: expiryTimestamp,
  };
}

interface Props {
  id: bigint;
  contractAddress: `0x${string}`;
}

/**
 * NOTE: This hook intentionally does not use wagmi generated hooks because:
 * 1. It would require determining which generated hooks to use based on the contract address.
 * 2. It batches information fetching for better performance.
 * 3. It needs to fetch and process multiple types of data (transaction details, event logs, IPFS content).
 * Using generated hooks would make the code more complex and not as performant.
 */
export function useTransactionDetails({ id, contractAddress }: Props) {
  const client = useClient();
  const queryClient = useQueryClient();
  const { chainId } = useAccount();

  return useQuery<Transaction | undefined>({
    queryKey: [QUERY_KEYS.transactionDetails, id.toString(), contractAddress],
    queryFn: async () => {
      if (!client) return undefined;

      const [details, arbitrationInfo] = await Promise.all([
        fetchDetails(client, contractAddress, id),
        fetchArbitrationInfo(client, contractAddress),
      ]);

      const disputeId = details[details.length - 5];
      const status = details[details.length - 1] as number;
      const hasDispute =
        status === TransactionStatus.DisputeCreated ||
        status === TransactionStatus.Resolved;

      const timelineEventsLogs = await fetchTimelineEvents(
        client,
        contractAddress,
        arbitrationInfo.arbitratorAddress,
        id,
        disputeId as bigint
      );

      //MetaEvidence event is emmitted when the transaction is created, and since we need it to download the meta evidence from IPFS,
      //we can use it for the Transaction Creation timeline event
      const metaEvidenceLog = timelineEventsLogs[0] as MetaEvidenceLogs[0];
      const evidenceLogs = timelineEventsLogs.filter(
        (log) => log.eventName === evidenceEvent.name
      );

      const [
        disputeInfo,
        termsContent,
        evidenceContent,
        blockTimestamps,
        token,
      ] = await Promise.all([
        hasDispute
          ? fetchDisputeInfo(
              client,
              disputeId as bigint,
              arbitrationInfo.arbitratorAddress,
              arbitrationInfo.arbitratorExtraData
            )
          : Promise.resolve(undefined),
        fetchMetaEvidenceContent(metaEvidenceLog),
        fetchEvidenceContent(evidenceLogs),
        fetchBlockTimestamps(
          client,
          timelineEventsLogs.map((log) => log.blockNumber)
        ),
        //The token contracts store the escrow's token after the amount
        isEthContract(contractAddress)
          ? ETH_TERMS_TOKEN
          : fetchToken(queryClient, client, details[3] as `0x${string}`),
      ]);

      //See useTransactions.ts for why the sender, receiver and token come from the contract
      const metaEvidence = toTerms(
        termsContent,
        details[0] as string,
        details[1] as string,
        token
      );
      if (!metaEvidence) return undefined;

      const blockExplorerLink = getBlockExplorerLink(
        metaEvidenceLog.transactionHash,
        chainId ?? 1
      );

      const timelineEvents = formatTimelineEvents(
        timelineEventsLogs as TimelineEventLogs,
        evidenceLogs,
        evidenceContent,
        blockTimestamps,
        metaEvidence.receiver,
        metaEvidence.sender,
        metaEvidence.token,
        chainId ?? 1
      );

      return mapToTransaction(
        id,
        disputeId as bigint,
        blockTimestamps[0], //we can rely on the order of Promise.all, so we can use the first timestamp for the createdAt date
        contractAddress,
        arbitrationInfo,
        disputeInfo,
        metaEvidence,
        status,
        Number(details[details.length - 2]), //last interaction
        //The contract's timeout is the one it enforces. It matched the terms' timeout on every mainnet escrow checked.
        Number(details[details.length - 6]), //timeout
        details[2], //amount in escrow
        blockExplorerLink,
        timelineEvents
      );
    },
    enabled: typeof id === "bigint" && !!contractAddress,
    refetchOnWindowFocus: false,
  });
}
