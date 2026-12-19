import styled from "styled-components";
import { StyledDisplaySmall } from "components/Common/Form/StyledDisplaySmall";
import { formatDeadlineDate } from "utils/transaction";
import AddressLinkAndCopy from "components/Common/Display/AddressLinkAndCopy";

const Container = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 16px;
  justify-items: center;
`;

interface Props {
  //Undefined when the terms file lacks it or stores it with the wrong type.
  originalAmount?: string;
  escrowAmount: string;
  ticker: string;
  sender: string;
  receiver: string;
  deadline?: string;
  //The terms file has a deadline that is not a date.
  deadlineBroken?: boolean;
  expiryTime: number;
}

export default function Summary({
  originalAmount,
  escrowAmount,
  ticker,
  sender,
  receiver,
  deadline,
  deadlineBroken = false,
  expiryTime,
}: Props) {
  return (
    <Container>
      <StyledDisplaySmall
        label="Original amount"
        text={
          originalAmount === undefined
            ? "Couldn't load the amount"
            : `${originalAmount} ${ticker}`
        }
        Icon={() => <></>}
      />

      <StyledDisplaySmall
        label="Amount in escrow"
        text={`${escrowAmount} ${ticker}`}
        Icon={() => <></>}
      />

      <StyledDisplaySmall
        label="Sender"
        text=""
        Icon={() => <AddressLinkAndCopy address={sender} />}
      />

      <StyledDisplaySmall
        label="Receiver"
        text=""
        Icon={() => <AddressLinkAndCopy address={receiver} />}
      />

      {/* Deadline is optional to maintain backwards compatibility with old frontend. */}
      {(deadline || deadlineBroken) && (
        <StyledDisplaySmall
          label="Delivery deadline (UTC)"
          text={
            deadline
              ? formatDeadlineDate(new Date(deadline))
              : "Couldn't load the deadline"
          }
          Icon={() => <></>}
        />
      )}

      <StyledDisplaySmall
        label="Escrow expiry (UTC)"
        text={formatDeadlineDate(new Date(expiryTime * 1000))}
        Icon={() => <></>}
      />
    </Container>
  );
}
