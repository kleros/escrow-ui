import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "styled-components";
import { describe, expect, it, vi } from "vitest";
import { NewTransactionProvider } from "context/newTransaction/NewTransactionProvider";
import { useNewTransactionContext } from "context/newTransaction/useNewTransactionContext";
import { theme } from "theme/theme";
import Details from "./Details";

vi.mock("wagmi", () => ({ useAccount: () => ({}) }));
vi.mock("./TokenSelector/TokenSelector", () => ({ default: () => null }));

const Amount = () => <output>{useNewTransactionContext().amount}</output>;

const type = (placeholder: string | RegExp, value: string) => {
  const field = screen.getByPlaceholderText(placeholder);
  act(() => field.focus());
  fireEvent.change(field, { target: { value } });
};

//Fills in the step with the given amount, typed one character at a time, and presses Enter in the amount field.
function submit(amount: string) {
  const next = vi.fn();
  render(
    <ThemeProvider theme={theme}>
      <QueryClientProvider client={new QueryClient()}>
        <NewTransactionProvider>
          <Details next={next} back={() => {}} />
          <Amount />
        </NewTransactionProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
  type(/^Title/, "Website");
  type(/^ETH address/, "0xC25a0b9681ABF6F090AEd71a8c08fB564b41dab6");
  for (let i = 1; i <= amount.length; i++) type("Amount", amount.slice(0, i));
  fireEvent.submit(screen.getByPlaceholderText("Amount"));
  return next;
}

describe("Details", () => {
  it('takes an amount that starts with "."', () => {
    expect(submit(".5")).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toBe("0.5");
  });

  it.each(["", "-"])('drops the previous amount for "%s"', (text) => {
    submit("5");
    type("Amount", text);
    expect(screen.getByRole("status").textContent).toBe("");
  });

  //"" leaves the field untouched, at its default of 0.
  it.each(["", ".", "-", "0"])(
    'stays on the step with the amount "%s"',
    (amount) => {
      expect(submit(amount)).not.toHaveBeenCalled();
      expect(screen.getByText("Amount must be greater than 0")).toBeTruthy();
    }
  );
});
