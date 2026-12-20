import type {
  AssistantQuery,
  AssistantQueryStatus,
  Prisma,
  SalesChannel,
} from '../generated/prisma/client.js';

export const ASSISTANT_REPOSITORY = Symbol('ASSISTANT_REPOSITORY');

export interface ValidChunk {
  publicId: string;
  page: number | null;
  section: string | null;
  title: string;
  version: string;
}

export interface NewAssistantQuery {
  userId: bigint | null;
  channel: SalesChannel;
  inputText: string;
  interpretation: Prisma.InputJsonValue;
  status: AssistantQueryStatus;
  candidates: Prisma.InputJsonValue;
  traceId: string;
  responseMs: number;
}

export interface AssistantRepository {
  /** Active products among the public ids. */
  findActiveProducts(
    publicIds: string[],
  ): Promise<Array<{ id: bigint; publicId: string }>>;
  /** Active chunks of an active, not retired technical source. */
  findValidChunks(publicIds: string[]): Promise<ValidChunk[]>;
  create(data: NewAssistantQuery): Promise<AssistantQuery>;
  findByPublicId(publicId: string): Promise<AssistantQuery | null>;
  /** Sets the chosen product only if none was chosen yet; returns the row as it is afterwards. */
  choose(id: bigint, productId: bigint): Promise<AssistantQuery>;
  list(skip: number, take: number): Promise<AssistantQuery[]>;
}
