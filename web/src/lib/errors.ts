import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from "viem";

const messages: Record<string, string> = {
  AlreadyJoined: "You have already joined this committee.",
  AlreadyPaid: "You have already paid this round.",
  DrawNotReady: "The block for the draw does not exist yet. Try again in half a minute.",
  ERC20InsufficientBalance: "You do not have enough test rupees. Get some with the button at the top.",
  InvalidMember: "A member address is empty or listed twice.",
  InvalidTerms: "The contract refused these terms. Check the amounts and the number of members.",
  JoiningClosed: "The time to join is over.",
  JoiningStillOpen: "Members can still join. Cancelling is possible after the deadline.",
  NotMember: "This account is not a member of this committee.",
  NothingToSettle: "You have nothing to settle.",
  NothingToWithdraw: "You have nothing to withdraw.",
  RoundStillOpen: "This round is still open. It can be closed when everyone has paid or the deadline has passed.",
  WrongState: "The committee has moved on. The page will update in a moment.",
};

export function errorMessage(error: unknown): string {
  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof UserRejectedRequestError)) return "You cancelled the transaction in your wallet.";
    const reverted = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError) {
      const name = reverted.data?.errorName ?? "";
      if (messages[name]) return messages[name];
    }
    if (/insufficient funds/i.test(error.message)) return "You need some Sepolia ETH to pay the network fee.";
    return error.shortMessage;
  }
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}
