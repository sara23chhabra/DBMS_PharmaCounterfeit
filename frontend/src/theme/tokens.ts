// The five palette colours and their derived shades. Mirrors index.css.
export const C = {
  cadet: "#25344F",
  slate: "#617891",
  tan: "#D5B893",
  coffee: "#6F4D38",
  mortuum: "#632024",
  ink: "#0D131C",
  cadetDeep: "#1A2538",
  cadetLight: "#34476A",
  slateLight: "#8A9DB2",
  slateMist: "#C3CED9",
  tanLight: "#EADBC4",
  parchment: "#F4ECDF",
  coffeeDark: "#4A3324",
  coffeeLight: "#8F6A50",
  brick: "#A3383F",
  sage: "#7E9479",
  ochre: "#B88A4E",
} as const;

/** Plinth colour for each role's sticker. All drawn from the palette. */
export const ROLE_COLOR: Record<string, string> = {
  SUPPLIER: C.coffeeLight,
  MANUFACTURER: C.slate,
  DISTRIBUTOR: C.cadetLight,
  RETAILER: C.ochre,
  CONSUMER: C.slateLight,
};

export const ROLE_LABEL: Record<string, string> = {
  SUPPLIER: "Supplier",
  MANUFACTURER: "Manufacturer",
  DISTRIBUTOR: "Distributor",
  RETAILER: "Retailer",
  CONSUMER: "Consumer",
};

export const STATUS_COLOR = {
  SEALED: C.sage,
  PENDING_SYNC: C.ochre,
  MYSQL_ONLY: C.slate,
  INTEGRITY_FAILED: C.brick,
} as const;
