import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { notFoundError, page } from '../common/errors.js';
import { TransactionService } from '../common/transaction.js';
import '../i18n/translations.js';
import {
  SYSTEM_PARAMETERS_REPOSITORY,
  type ParameterRecord,
  type SystemParametersRepository,
} from './system-parameters.repository.js';
import {
  changeReason,
  PARAMETERS,
  type ParameterKey,
  parameterKey,
  type ParameterValues,
  parameterValue,
} from './system-parameters.rules.js';

export interface UpdateParameter {
  key?: string | null;
  value?: string | null;
  reason?: string | null;
}

/**
 * Business parameters (PL-17). Other modules read them with get(), once, when they create a record,
 * and copy the value into it (a quote's valid_until, a reservation's expiry), so a later change only
 * affects new operations. No cache: every get() reads the database.
 */
@Injectable()
export class SystemParameterService {
  constructor(
    @Inject(SYSTEM_PARAMETERS_REPOSITORY)
    private readonly repo: SystemParametersRepository,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /** Typed value of a key, for services (no permission check). Fails when the seed has not created it. */
  async get<K extends ParameterKey>(key: K): Promise<ParameterValues[K]> {
    const row = await this.repo.findByKey(key);
    if (!row) throw missing(key);
    return PARAMETERS[key].parse(row.paramValue);
  }

  list(skip?: number | null, take?: number | null): Promise<ParameterRecord[]> {
    const p = page(skip, take);
    return this.repo.list(p.skip, p.take);
  }

  async find(key: string | null | undefined): Promise<ParameterRecord> {
    const row = await this.repo.findByKey(parameterKey(key));
    if (!row) throw notFoundError();
    return row;
  }

  /** Changes a value: validated, with the user and the reason, audited in the same transaction. */
  async update(
    input: UpdateParameter,
    actor: AuditActor,
  ): Promise<ParameterRecord> {
    const key = parameterKey(input.key);
    const { stored } = parameterValue(key, input.value);
    const reason = changeReason(input.reason);
    return this.transactions.run(async (tx) => {
      const current = await this.repo.lockByKey(tx, key);
      if (!current) throw missing(key);
      if (current.paramValue === stored) return current;
      const updated = await this.repo.update(
        tx,
        current.id,
        stored,
        actor.userId,
      );
      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'SystemParameter',
          entityPublicId: updated.publicId,
          oldValues: current,
          newValues: updated,
          reason,
        },
        tx,
      );
      return updated;
    });
  }
}

const missing = (key: string) =>
  new GraphQLError(t('errors.systemParameters.missing', { args: { key } }), {
    extensions: { code: 'NOT_FOUND', details: { field: 'key' } },
  });
