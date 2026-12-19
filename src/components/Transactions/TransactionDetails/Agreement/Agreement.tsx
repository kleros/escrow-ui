import styled, { css } from "styled-components";
import { toStoredIpfsUrl } from "utils/ipfs";
import UnverifiedLink from "components/Common/Display/UnverifiedLink";
import DocIcon from "assets/doc.svg?react";
import { TermsNote } from "components/Common/Display/TermsNote";

const StyledP = styled.p`
  font-weight: bold;
  word-break: break-word;
`;

const Description = styled.p`
  word-break: break-word;
  white-space: pre-wrap;
`;

const linkLayout = css`
  display: flex;
  align-items: center;
  gap: 4px;

  p {
    font-size: 14px;
  }
`;

const StyledA = styled.a`
  ${linkLayout}

  p {
    color: ${({ theme }) => theme.colors.primaryBlue};
  }
`;

const StyledUnverifiedLink = styled(UnverifiedLink)`
  ${linkLayout}

  p {
    color: inherit;
  }
`;

interface Props {
  //Undefined when the terms file lacks it or stores it with the wrong type.
  description?: string;
  agreementDocURI?: string;
  //The terms file names an attachment, but not as text.
  agreementDocBroken?: boolean;
  useIpfs?: boolean;
}

export default function Agreement({
  description,
  agreementDocURI,
  agreementDocBroken = false,
  useIpfs = true,
}: Props) {
  // Without IPFS the URI is a blob: URL of the user's own file.
  const documentUrl = useIpfs ? toStoredIpfsUrl(agreementDocURI) : agreementDocURI;
  const linkContent = (
    <>
      <DocIcon />
      <p>Contract details</p>
    </>
  );

  return (
    <>
      <StyledP>Terms</StyledP>

      <Description>
        {description ?? <TermsNote>Couldn't load the description</TermsNote>}
      </Description>

      {agreementDocBroken ? (
        <TermsNote>Couldn't load the attached file</TermsNote>
      ) : documentUrl ? (
        <StyledA href={documentUrl} target="_blank" rel="noopener noreferrer">
          {linkContent}
        </StyledA>
      ) : (
        <StyledUnverifiedLink value={agreementDocURI}>
          {linkContent}
        </StyledUnverifiedLink>
      )}
    </>
  );
}
