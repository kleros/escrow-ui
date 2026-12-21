import { Card, Tag } from "@kleros/ui-components-library";
import { type TransactionMini } from "model/Transaction";
import { Link } from "react-router";
import styled from "styled-components";
import { addressToShortString } from "utils/common";
import { TransactionStatusTag } from "components/Transactions/TransactionStatusTag/TransactionStatusTag";
import { TermsNote } from "components/Common/Display/TermsNote";

const StyledCard = styled(Card)`
  display: flex;
  flex-direction: column;
  height: 200px;
  overflow: hidden;

  p {
    font-size: 14px;
  }

  @media (max-width: ${({ theme }) => theme.breakpoints.xs}) {
    height: 280px;
`;

const CardEdge = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  background-color: ${({ theme }) => theme.colors.tintPurple};
  padding: 8px;
  height: 40px;

  @media (max-width: ${({ theme }) => theme.breakpoints.xs}) {
    height: 80px;
    flex-direction: column;
    gap: 8px;
    align-items: center;
  }
`;

const CardBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  flex: 1;
`;

const Title = styled.p`
  font-weight: bold;
  text-overflow: ellipsis;
  overflow: hidden;
  white-space: nowrap;
`;

//The card has a fixed height, so the description loses a line when the amount note takes one.
const Description = styled.p<{ $lines: number }>`
  display: -webkit-box;
  text-overflow: ellipsis;
  overflow: hidden;
  word-break: break-word;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: ${({ $lines }) => $lines};
`;

const AmountNote = styled.p`
  flex-shrink: 0;
`;

const AmountTag = styled(Tag)`
  pointer-events: none;
  text-transform: capitalize;
  font-weight: bold;
  max-width: 50%;

  p {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  @media (max-width: ${({ theme }) => theme.breakpoints.xs}) {
    width: 100%;
    max-width: 100%;
  }
`;

const AddressTag = styled(Tag)`
  pointer-events: none;
`;

interface Props {
  transaction: TransactionMini;
}

export default function TransactionCard({ transaction }: Props) {
  const { metaEvidence, userPartyLabel } = transaction;
  const ticker = metaEvidence.token?.ticker;
  //An amount without its token's symbol can't be shown either.
  const amountMissing =
    metaEvidence.amount === undefined || ticker === undefined;
  //The tag is capped at half the card width, so it keeps only the party label and the note goes in the body.
  const amountText = amountMissing
    ? userPartyLabel
    : `${userPartyLabel}: ${metaEvidence.amount} ${ticker}`;

  return (
    <Link
      to={`/transaction/${transaction.arbitrableAddress}/${transaction.id}`}
    >
      <StyledCard round hover className="w-[1/3]">
        <CardEdge>
          <TransactionStatusTag
            active
            status={transaction.formattedStatus}
            text={transaction.formattedStatus}
            forceMaxWidth
          />
          <AmountTag active text={amountText} />
        </CardEdge>
        <CardBody>
          <Title>
            {metaEvidence.title ?? (
              <TermsNote>Couldn't load the title</TermsNote>
            )}
          </Title>
          <Description $lines={amountMissing ? 2 : 3}>
            {metaEvidence.description ?? (
              <TermsNote>Couldn't load the description</TermsNote>
            )}
          </Description>
          {amountMissing && (
            <AmountNote>
              <TermsNote>Couldn't load the amount</TermsNote>
            </AmountNote>
          )}
        </CardBody>
        <CardEdge>
          <AddressTag
            text={addressToShortString(transaction.otherPartyAddress)}
          />
          <p>{transaction.createdAt}</p>
        </CardEdge>
      </StyledCard>
    </Link>
  );
}
