import type { ArbitrationInfo } from "./ArbitrationInfo";
import type { DisputeInfo } from "./Dispute";
import type { Terms } from "./Terms";
import type { TimelineEvent } from "./TimelineEvent";

export enum TransactionStatus {
  NoDispute,
  WaitingSender,
  WaitingReceiver,
  DisputeCreated,
  Resolved,
}

export type FormattedTransactionStatus =
  | "Pending"
  | "Completed"
  | "Disputed"
  | "Sender has to deposit arbitration fee"
  | "Receiver has to deposit arbitration fee"
  | "Unknown";

//This value is used in the old frontend to indicate no timeout, so it is necessary to maintain backwards compatibility.
export const NO_TIMEOUT_VALUE_OLD_FRONTEND = 8640000000000000;

//1 week buffer period in seconds
export const BUFFER_PERIOD_IN_SECONDS = 604800;

interface BaseTransaction {
  id: bigint;
  createdAt: string;
  lastInteraction: number;
  arbitrableAddress: string;
  metaEvidence: Terms;
  formattedStatus: FormattedTransactionStatus;
}

//Used for cards
export interface TransactionMini extends BaseTransaction {
  userPartyLabel: string;
  otherPartyAddress: string;
}

//An escrow in the list. It has no metaEvidence while its terms file is still loading.
export type ListedTransaction =
  | TransactionMini
  | (Omit<TransactionMini, "metaEvidence"> & { metaEvidence?: undefined });

//Used for detailed view
export interface Transaction extends BaseTransaction {
  arbitrationInfo: ArbitrationInfo;
  disputeInfo?: DisputeInfo;
  //Undefined when the token isn't known (metaEvidence.token is undefined), because the amount needs its decimals.
  amountInEscrow?: string;
  disputeId: bigint;
  blockExplorerLink: string;
  timeline: TimelineEvent[];
  status: number;
  isLegacyTimeout: boolean;
  deadlineTimestamp: number;
  expiryTimestamp: number;
}
