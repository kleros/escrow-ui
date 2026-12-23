import { useTransactions } from "hooks/useTransactions";
import TransactionCard from "../TransactionCard/TransactionCard";
import styled from "styled-components";
import { BaseSkeleton } from "components/Common/Skeleton/BaseSkeleton";
import { useState } from "react";
import { Button, Searchbar } from "@kleros/ui-components-library";
import { useNavigate } from "react-router";

const Container = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 80%;
`;

const Header = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;

  @media (max-width: ${({ theme }) => theme.breakpoints.sm}) {
    flex-direction: column;
    justify-content: center;
  }
`;

const StyledSearchbar = styled(Searchbar)`
  width: 100%;
`;

const CardContainer = styled.div`
  display: grid;
  grid-template-columns: repeat(
    auto-fill,
    minmax(min(100%, max(312px, (100% - 16px * 2)/3)), 1fr)
  );
  align-items: center;
  gap: 16px;
`;

const SkeletonCard = styled(BaseSkeleton)`
  border-radius: ${({ theme }) => theme.radius.base};
  height: 200px;

  /* As tall as TransactionCard, so the cards around it don't move when it loads */
  @media (max-width: ${({ theme }) => theme.breakpoints.xs}) {
    height: 280px;
  }
`;

export default function DisplayTransactions() {
  const { transactions, isFetching } = useTransactions();
  const [search, setSearch] = useState<string>("");
  const navigate = useNavigate();

  //Allow users to filter transactions by title or address
  //An escrow that is still loading stays in the results, because its title isn't known yet
  const searchLower = search.toLowerCase();
  const filteredTransactions = transactions.filter(
    ({ metaEvidence }) =>
      !metaEvidence ||
      (metaEvidence.title ?? "").toLowerCase().includes(searchLower) ||
      metaEvidence.sender.toLowerCase().includes(searchLower) ||
      metaEvidence.receiver.toLowerCase().includes(searchLower)
  );

  return (
    <Container>
      <Header>
        <StyledSearchbar
          aria-label="Search by title or address"
          placeholder="Search by title or address"
          value={search}
          onChange={(value) => setSearch(value)}
        />

        <Button text="Create transaction" onPress={() => navigate("/new")} />
      </Header>

      <CardContainer>
        {isFetching
          ? [...Array(9)].map((_, i) => <SkeletonCard key={i} />)
          : filteredTransactions.map((transaction) => {
              const key = `${transaction.id}-${transaction.arbitrableAddress}`;
              return transaction.metaEvidence ? (
                <TransactionCard key={key} transaction={transaction} />
              ) : (
                <SkeletonCard key={key} />
              );
            })}
      </CardContainer>
    </Container>
  );
}
