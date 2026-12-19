import styled from "styled-components";
import { TermsNote } from "components/Common/Display/TermsNote";

const TitleContainer = styled.div`
  @media (max-width: ${({ theme }) => theme.breakpoints.sm}) {
    text-align: center;
  }
`;

const EscrowType = styled.p`
  font-weight: bold;
  color: ${({ theme }) => theme.colors.primaryPurple};
  word-break: break-word;
`;

const Title = styled.h1`
  font-size: 1.5em;
  font-weight: bold;
  word-break: break-word;
`;

interface Props {
  escrowType?: string;
  title?: string;
}

export default function TitleAndType({ escrowType, title }: Props) {
  return (
    <TitleContainer>
      <EscrowType>
        {escrowType ?? <TermsNote>Couldn't load the escrow type</TermsNote>}
      </EscrowType>
      <Title>{title ?? <TermsNote>Couldn't load the title</TermsNote>}</Title>
    </TitleContainer>
  );
}
