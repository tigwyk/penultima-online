interface KindOfProperty {
  /** What one step adds: a share, or points. */
  each: number;
  /** Has no steps, only itself. */
  single?: true;
  /** As players read it, for the whole of what it adds. */
  text: (value: number) => string;
}

const share = (value: number) => `${Math.round(value * 100)}%`;

/** What found things can do that nobody can make. */
export const PROPERTIES = {
  damage: { each: 0.03, text: (value) => `${share(value)} more damage` },
  accuracy: { each: 0.02, text: (value) => `hits ${share(value)} more often` },
  speed: { each: 0.02, text: (value) => `${share(value)} faster` },
  undead: { each: 0.35, single: true, text: (value) => `${share(value)} more damage to the undead` },
  animals: { each: 0.35, single: true, text: (value) => `${share(value)} more damage to animals` },
  protection: { each: 0.04, text: (value) => `${share(value)} more protection` },
  health: { each: 1, text: (value) => `${value} more health` },
  mana: { each: 1, text: (value) => `${value} more mana` },
  durability: { each: 0.2, text: (value) => `lasts ${share(value)} longer` },
} as const satisfies Record<string, KindOfProperty>;
export type Property = keyof typeof PROPERTIES;
/** The step of each property that a thing has, from 1 to 5. */
export type Properties = Partial<Record<Property, number>>;

export const MAX_STEP = 5;
/** What all that is worn adds together, at most, to health and to mana. */
export const MOST_ADDED = 10;
export function isProperty(name: string): name is Property {
  return Object.hasOwn(PROPERTIES, name);
}

/** What a property adds to a thing, which is 0 when it has none. */
export function added(property: Property, properties?: Properties | null): number {
  return PROPERTIES[property].each * (properties?.[property] ?? 0);
}

/** By how much all that someone wears raises the most health or mana. */
export function addedBy(worn: Iterable<{ properties?: Properties }>, property: 'health' | 'mana'): number {
  let sum = 0;
  for (const { properties } of worn) sum += added(property, properties);
  return Math.min(MOST_ADDED, sum);
}

/** What each property does, for players, always in the same order. */
export function propertyLines(properties: Properties = {}): string[] {
  return (Object.keys(PROPERTIES) as Property[]).filter((property) => properties[property]).map((property) => PROPERTIES[property].text(added(property, properties)));
}
