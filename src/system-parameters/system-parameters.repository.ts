import type { Tx } from '../common/transaction.js';

export const SYSTEM_PARAMETERS_REPOSITORY = Symbol(
  'SYSTEM_PARAMETERS_REPOSITORY',
);

export interface ParameterRecord {
  id: bigint;
  publicId: string;
  paramKey: string;
  paramValue: string;
  dataType: string;
  description: string | null;
  updatedBy: bigint | null;
  updatedAt: Date;
  createdAt: Date;
}

/** Reads and writes SystemParameter. Writes run inside the caller's transaction. */
export interface SystemParametersRepository {
  findByKey(key: string): Promise<ParameterRecord | null>;
  list(skip: number, take: number): Promise<ParameterRecord[]>;
  /** Locks the row until the transaction ends and returns it. */
  lockByKey(tx: Tx, key: string): Promise<ParameterRecord | null>;
  update(
    tx: Tx,
    id: bigint,
    value: string,
    userId: bigint,
  ): Promise<ParameterRecord>;
}
