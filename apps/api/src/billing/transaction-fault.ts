let faultStep: string | null = null;

/** Test-only. Throw inside a billing transaction after this step name. */
export function setTransactionFault(step: string | null): void {
  faultStep = step;
}

export function throwIfFault(step: string): void {
  if (faultStep === step) {
    faultStep = null;
    throw new Error(`Injected fault after ${step}`);
  }
}
