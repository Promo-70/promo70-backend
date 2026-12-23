import { Injectable, Logger } from '@nestjs/common';

export const PROCEDURE_INDEXING_GATEWAY = Symbol('PROCEDURE_INDEXING_GATEWAY');

/**
 * Contract for the AI team's document chunking & embedding pipeline (TH-02 RT-04).
 * Called after the publication transaction commits; failures are logged and never roll back publication.
 */
export interface ProcedureIndexingGateway {
  index(documentPublicId: string): Promise<void>;
  retire(documentPublicId: string): Promise<void>;
}

/** Default no-op implementation until the AI team delivers the indexing pipeline. */
@Injectable()
export class NullProcedureIndexingGateway implements ProcedureIndexingGateway {
  private readonly logger = new Logger(NullProcedureIndexingGateway.name);

  async index(documentPublicId: string): Promise<void> {
    this.logger.warn(
      `Procedure indexing gateway not configured: skipping index(${documentPublicId})`,
    );
  }

  async retire(documentPublicId: string): Promise<void> {
    this.logger.warn(
      `Procedure indexing gateway not configured: skipping retire(${documentPublicId})`,
    );
  }
}
