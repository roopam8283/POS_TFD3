export const ZONE_CODES = [
  "ground_dining",
  "outdoor_stall",
  "banquet",
  "rooms",
] as const;

export type ZoneCode = (typeof ZONE_CODES)[number];

export type NameSize = "normal" | "double" | "double_height";
export type CurrencyMode = "symbol" | "rs" | "none";
export type RoomNightsMode = "per_night" | "summarised";

export type BillToggles = {
  serialColumn: boolean;
  guestName: boolean;
  waiter: boolean;
  table: boolean;
  taxBreakup: boolean;
  paymentLines: boolean;
  signatory: boolean;
  hsnSac: boolean;
};

export type BillStyle = {
  nameBoxed: boolean;
  nameSize: NameSize;
  totalSize: NameSize;
  dividerChar: string;
  currencyMode: CurrencyMode;
  nameAsRaster: boolean;
  copies: number;
  paperWidthChars: 42 | 48;
  roomNightsMode: RoomNightsMode;
};

export type ZoneOverride = {
  toggles?: Partial<BillToggles>;
  copies?: number;
  footerText?: string;
};

export type BillTemplateSnapshot = {
  title: string;
  businessName: string;
  addressLines: string[];
  phones: string;
  gstin: string;
  fssai: string;
  footerText: string;
  signatoryLine: string;
  toggles: BillToggles;
  style: BillStyle;
  zoneOverrides: Partial<Record<ZoneCode, ZoneOverride>>;
};

export type ResolvedBillTemplate = BillTemplateSnapshot & {
  copies: number;
  footerText: string;
};

export const DEFAULT_TOGGLES: BillToggles = {
  serialColumn: true,
  guestName: true,
  waiter: true,
  table: true,
  taxBreakup: true,
  paymentLines: true,
  signatory: true,
  hsnSac: false,
};

export const DEFAULT_STYLE: BillStyle = {
  nameBoxed: true,
  nameSize: "double",
  totalSize: "double",
  dividerChar: "-",
  currencyMode: "rs",
  nameAsRaster: false,
  copies: 1,
  paperWidthChars: 42,
  roomNightsMode: "per_night",
};

export function defaultTemplateSnapshot(input: {
  businessName: string;
  address: string;
  phones?: string;
  gstin?: string;
  fssai?: string;
  paperWidthChars?: 42 | 48;
}): BillTemplateSnapshot {
  return {
    title: "Tax Invoice",
    businessName: input.businessName,
    addressLines: input.address
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
    phones: input.phones ?? "",
    gstin: input.gstin ?? "",
    fssai: input.fssai ?? "",
    footerText: "",
    signatoryLine: "Auth. Signatory",
    toggles: { ...DEFAULT_TOGGLES },
    style: {
      ...DEFAULT_STYLE,
      paperWidthChars: input.paperWidthChars ?? 42,
    },
    zoneOverrides: {
      outdoor_stall: {
        toggles: {
          serialColumn: false,
          guestName: false,
          waiter: false,
          table: false,
          signatory: false,
        },
        copies: 1,
      },
    },
  };
}

export function resolveTemplate(
  snapshot: BillTemplateSnapshot,
  zoneCode: string,
): ResolvedBillTemplate {
  const override = snapshot.zoneOverrides[zoneCode as ZoneCode];
  return {
    ...snapshot,
    toggles: { ...snapshot.toggles, ...(override?.toggles ?? {}) },
    copies: override?.copies ?? snapshot.style.copies,
    footerText: override?.footerText ?? snapshot.footerText,
    style: {
      ...snapshot.style,
      copies: override?.copies ?? snapshot.style.copies,
    },
  };
}

export function parseTemplateSnapshot(value: unknown): BillTemplateSnapshot {
  if (!value || typeof value !== "object") {
    throw new Error("Invalid bill template");
  }
  const raw = value as Partial<BillTemplateSnapshot>;
  const fallback = defaultTemplateSnapshot({
    businessName: "Top Family Dhaba",
    address: "",
  });
  return {
    title: typeof raw.title === "string" ? raw.title : fallback.title,
    businessName:
      typeof raw.businessName === "string"
        ? raw.businessName
        : fallback.businessName,
    addressLines: Array.isArray(raw.addressLines)
      ? raw.addressLines.filter((line) => typeof line === "string")
      : fallback.addressLines,
    phones: typeof raw.phones === "string" ? raw.phones : "",
    gstin: typeof raw.gstin === "string" ? raw.gstin : "",
    fssai: typeof raw.fssai === "string" ? raw.fssai : "",
    footerText: typeof raw.footerText === "string" ? raw.footerText : "",
    signatoryLine:
      typeof raw.signatoryLine === "string"
        ? raw.signatoryLine
        : fallback.signatoryLine,
    toggles: { ...DEFAULT_TOGGLES, ...(raw.toggles ?? {}) },
    style: { ...DEFAULT_STYLE, ...(raw.style ?? {}) },
    zoneOverrides: raw.zoneOverrides ?? {},
  };
}
