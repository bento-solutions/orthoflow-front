import type { components } from '../api-types';

/** An assistant schema as generated: what may be null stays optional, unlike `Wire`. */
export type Schema<K extends keyof components['schemas']> = components['schemas'][K];
