import type { Tx } from '../../common/transaction.js';
import { PARAMETERS, PARAMETER_KEYS } from '../system-parameters.rules.js';
import type {
  ParameterRecord,
  SystemParametersRepository,
} from '../system-parameters.repository.js';

/** In-memory repository; starts with the catalog's initial values, like a seeded database. */
export class FakeSystemParametersRepository implements SystemParametersRepository {
  rows: ParameterRecord[] = PARAMETER_KEYS.map((key, i) => ({
    id: BigInt(i + 1),
    publicId: `param-${i + 1}`,
    paramKey: key,
    paramValue: PARAMETERS[key].initial,
    dataType: PARAMETERS[key].dataType,
    description: PARAMETERS[key].description,
    updatedBy: null,
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    createdAt: new Date('2026-12-01T00:00:00Z'),
  }));
  locked: string[] = [];

  findByKey(key: string) {
    const row = this.rows.find((r) => r.paramKey === key);
    return Promise.resolve(row ? { ...row } : null);
  }

  list(skip: number, take: number) {
    return Promise.resolve(
      [...this.rows]
        .sort((a, b) => a.paramKey.localeCompare(b.paramKey))
        .slice(skip, skip + take),
    );
  }

  lockByKey(_tx: Tx, key: string) {
    this.locked.push(key);
    return this.findByKey(key);
  }

  update(_tx: Tx, id: bigint, value: string, userId: bigint) {
    const row = this.rows.find((r) => r.id === id)!;
    Object.assign(row, {
      paramValue: value,
      updatedBy: userId,
      updatedAt: new Date(),
    });
    return Promise.resolve({ ...row });
  }
}
