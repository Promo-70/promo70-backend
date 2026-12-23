import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { conflictError, notFoundError, page } from '../common/errors.js';
import '../i18n/translations.js';
import type { QuoteCaller } from '../sales/quotes.service.js';
import {
  ORDER_STATUS_REPOSITORY,
  type OrderStatusRepository,
} from './order-status.repository.js';
import { fulfillmentFilter, orderStatusView } from './orders.rules.js';

/**
 * Order status for the customer (GC-08): their own orders only, filtered by owner in the query.
 * Someone else's order answers NOT_FOUND, so its existence is not revealed. Staff use
 * ordersToDispatch (GC-07) and order(publicId).
 */
@Injectable()
export class OrderStatusService {
  constructor(
    @Inject(ORDER_STATUS_REPOSITORY)
    private readonly repo: OrderStatusRepository,
  ) {}

  async mine(
    caller: QuoteCaller,
    status?: string | null,
    skip?: number | null,
    take?: number | null,
  ) {
    const customerId = owner(caller);
    const p = page(skip, take);
    const rows = await this.repo.list(
      { customerId, fulfillmentStatus: fulfillmentFilter(status) },
      p.skip,
      p.take,
    );
    return rows.map(orderStatusView);
  }

  count(caller: QuoteCaller, status?: string | null) {
    return this.repo.count({
      customerId: owner(caller),
      fulfillmentStatus: fulfillmentFilter(status),
    });
  }

  async one(caller: QuoteCaller, publicId: string) {
    const row = await this.repo.find(owner(caller), publicId);
    if (!row) throw notFoundError();
    return orderStatusView(row);
  }
}

/** Orders belong to the caller's partner record; a user without one has none to see. */
function owner(caller: QuoteCaller): bigint {
  if (caller.partnerId == null)
    throw conflictError('customerId', t('errors.sales.noPartner'));
  return caller.partnerId;
}
