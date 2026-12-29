import type {
  ClientRead,
  ClientStatement,
  DesignCheck,
  DesignCheckId,
  ShownDesign,
  StatementId,
} from '../domain/client-read.js';
import type { BrandId } from '../domain/common.js';
import type { LaunchEffects, LaunchScope } from './ports.js';

/** What the brand's client said, with corrected and erased statements (RLS: the tenant's own). */
export interface StatementStore {
  /** By the day it was said, then as recorded. */
  list(brandId: BrandId): Promise<ClientStatement[]>;
  insert(statements: readonly ClientStatement[]): Promise<void>;
  /** Takes the words out of a statement and keeps the row; false when it was erased already. */
  erase(brandId: BrandId, id: StatementId, at: Date): Promise<boolean>;
}

export interface ShownDesignStore {
  /** By the day it was shown, then as recorded. */
  list(brandId: BrandId): Promise<ShownDesign[]>;
  insert(design: ShownDesign): Promise<void>;
}

export interface ClientReadStore {
  latest(brandId: BrandId): Promise<ClientRead | undefined>;
  /** When the brand's first version was saved. */
  firstSavedAt(brandId: BrandId): Promise<Date | undefined>;
  insert(read: ClientRead): Promise<void>;
}

export interface DesignCheckStore {
  find(brandId: BrandId, id: DesignCheckId): Promise<DesignCheck | undefined>;
  /** Newest first. */
  list(brandId: BrandId, limit: number): Promise<DesignCheck[]>;
  /** Each check's outcome, for the designs that were shown with one. */
  outcomes(
    brandId: BrandId,
    ids: readonly DesignCheckId[],
  ): Promise<ReadonlyMap<string, DesignCheck['outcome']>>;
  insert(check: DesignCheck): Promise<void>;
}

export interface ClientReadTransaction {
  readonly statements: StatementStore;
  readonly designs: ShownDesignStore;
  readonly reads: ClientReadStore;
  readonly checks: DesignCheckStore;
  readonly effects: LaunchEffects;
  /** One writer per brand until the transaction ends, so a read never misses a new statement. */
  lockBrand(brandId: BrandId): Promise<void>;
}

export interface ClientReadUnitOfWork {
  run<T>(scope: LaunchScope, work: (tx: ClientReadTransaction) => Promise<T>): Promise<T>;
}
