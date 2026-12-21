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
  //Always from the contract: ETH for the ETH escrow contracts; for the token escrow contracts, the symbol and decimals
  //the escrow's token reports. Undefined when that token doesn't report them in the standard way.
  token?: TermsToken;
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
