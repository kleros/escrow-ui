import { BigNumberField, Button, TextField } from "@kleros/ui-components-library";
import { useNewTransactionContext } from "context/newTransaction/useNewTransactionContext";
import { useRef } from "react";
import styled from "styled-components";
import { validateAddress } from "utils/common";
import {
  ButtonContainer,
  mobileResponsive,
  StyledForm,
} from "../../Common/Form/StyledForm";
import TokenSelector from "./TokenSelector/TokenSelector";

const StyledTextField = styled(TextField)`
  width: 500px;

  ${mobileResponsive}
`;

const AmountAndTokenContainer = styled.div`
  display: flex;
  width: 500px;
  gap: 16px;

  @media (max-width: ${({ theme }) => theme.breakpoints.sm}) {
    flex-direction: column;
    width: 250px;
    align-items: center;
  }
`;

const StyledBigNumberField = styled(BigNumberField)`
  width: 242px;

  ${mobileResponsive}
`;

interface Props {
  next: () => void;
  back: () => void;
}

export default function Details({ next, back }: Props) {
  const {
    title,
    setTitle,
    receiverAddress,
    setReceiverAddress,
    amount,
    setAmount,
  } = useNewTransactionContext();
  const amountInput = useRef<HTMLInputElement>(null);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();

    //The field doesn't stop the form from being sent, and only shows its error once it loses focus
    if (!(Number(amount) > 0)) {
      amountInput.current?.focus();
      amountInput.current?.blur();
      return;
    }

    next();
  };

  return (
    <StyledForm onSubmit={handleSubmit}>
      <StyledTextField
        value={title}
        onChange={(value) => setTitle(value)}
        isRequired
        label="Title"
        name="title"
        placeholder="Title of the escrow transaction"
        type="text"
        validate={(value) => (value.length > 0 ? true : "Title is required")}
        showFieldError
      />

      <StyledTextField
        value={receiverAddress}
        onChange={(value) => setReceiverAddress(value)}
        isRequired
        label="Receiver"
        name="receiver"
        placeholder="ETH address of the funds receiver"
        type="text"
        maxLength={42}
        autoComplete="off"
        validate={(value) =>
          validateAddress(value) ? true : "Invalid ETH address"
        }
        showFieldError
      />

      <AmountAndTokenContainer>
        <StyledBigNumberField
          value={amount}
          inputRef={amountInput}
          //The value is null while the field holds no number, like "." or "-"
          onValueChange={(value) => setAmount(value?.toString() ?? "")}
          isRequired
          label="Amount"
          name="amount"
          placeholder="Amount"
          validate={(value) =>
            Number(value) > 0 ? true : "Amount must be greater than 0"
          }
          minValue="0"
          showFieldError
        />

        <TokenSelector />
      </AmountAndTokenContainer>

      <ButtonContainer>
        <Button small text="Back" onPress={back} />
        <Button small text="Next" type="submit" />
      </ButtonContainer>
    </StyledForm>
  );
}
