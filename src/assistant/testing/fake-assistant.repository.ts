import type { AssistantQuery } from '../../generated/prisma/client.js';
import type {
  AssistantRepository,
  NewAssistantQuery,
  ValidChunk,
} from '../assistant.repository.js';

/** In-memory AssistantQuery rows, products and chunks for AssistantService tests. */
export class FakeAssistantRepository implements AssistantRepository {
  products = [
    { id: 1n, publicId: 'p-1', isActive: true },
    { id: 2n, publicId: 'p-2', isActive: true },
    { id: 3n, publicId: 'p-off', isActive: false },
  ];
  chunks: Array<ValidChunk & { valid: boolean }> = [
    {
      publicId: 'k-1',
      page: 12,
      section: 'Frenos',
      title: 'Catálogo Denso',
      version: '2026',
      valid: true,
    },
    {
      publicId: 'k-retired',
      page: 3,
      section: null,
      title: 'Catálogo viejo',
      version: '2019',
      valid: false,
    },
  ];
  rows: AssistantQuery[] = [];

  findActiveProducts(publicIds: string[]) {
    return Promise.resolve(
      this.products
        .filter((p) => p.isActive && publicIds.includes(p.publicId))
        .map(({ id, publicId }) => ({ id, publicId })),
    );
  }

  findValidChunks(publicIds: string[]) {
    return Promise.resolve(
      this.chunks
        .filter((c) => c.valid && publicIds.includes(c.publicId))
        .map(({ valid: _valid, ...c }) => c),
    );
  }

  create(data: NewAssistantQuery) {
    const row = {
      ...data,
      id: BigInt(this.rows.length + 1),
      publicId: `q-${this.rows.length + 1}`,
      inputType: 'TEXT',
      chosenProductId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as unknown as AssistantQuery;
    this.rows.push(row);
    return Promise.resolve(row);
  }

  findByPublicId(publicId: string) {
    return Promise.resolve(
      this.rows.find((r) => r.publicId === publicId) ?? null,
    );
  }

  choose(id: bigint, productId: bigint) {
    const row = this.rows.find((r) => r.id === id)!;
    if (row.chosenProductId == null) row.chosenProductId = productId;
    return Promise.resolve({ ...row });
  }

  list(skip: number, take: number) {
    return Promise.resolve([...this.rows].reverse().slice(skip, skip + take));
  }
}
