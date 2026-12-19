import styled from "styled-components";

//Shown in place of a terms field that the terms file lacks or stores with the wrong type.
export const TermsNote = styled.span`
  color: ${({ theme }) => theme.colors.secondaryText};
  font-style: italic;
  font-weight: normal;
`;
