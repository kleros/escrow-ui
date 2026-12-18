//Evidence as parseEvidence (utils/evidence) returns it: a field is missing when the stored value could not be used.
export interface Evidence {
  name?: string;
  fileURI?: string;
}
