export interface TermsToken {
  ticker: string;
  decimals: number;
}

//An escrow's terms as the app shows them. The terms file (MetaEvidence) is JSON the escrow creator stored on IPFS,
//so a field the file lacks or stores with the wrong type is undefined here, and the page says it couldn't be loaded.
export interface Terms {
  //Always from the contract: the file may name other addresses, or none.
  sender: string;
  receiver: string;
  //ETH for the ETH escrow contracts; for the token escrow contracts, the token the file names.
  token: TermsToken;
  title?: string;
  description?: string;
  //The escrow type, e.g. "General Service".
  subCategory?: string;
  //The agreed amount, as the creator wrote it.
  amount?: string;
  //The attached agreement document.
  fileURI?: string;
  //The file names an attachment, but not as text.
  fileURIBroken: boolean;
  //The delivery deadline, "Due Date (Local Time)" in the file's extraData.
  dueDate?: string;
  //The file has a delivery deadline that is not a date.
  dueDateBroken: boolean;
}
