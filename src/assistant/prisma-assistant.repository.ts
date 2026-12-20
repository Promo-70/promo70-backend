import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  AssistantRepository,
  NewAssistantQuery,
} from './assistant.repository.js';

@Injectable()
export class PrismaAssistantRepository implements AssistantRepository {
  constructor(private readonly prisma: PrismaService) {}

  findActiveProducts(publicIds: string[]) {
    return this.prisma.product.findMany({
      where: { publicId: { in: publicIds }, isActive: true },
      select: { id: true, publicId: true },
    });
  }

  async findValidChunks(publicIds: string[]) {
    const chunks = await this.prisma.knowledgeChunk.findMany({
      where: {
        publicId: { in: publicIds },
        isActive: true,
        technicalSource: { isActive: true, retiredAt: null },
      },
      select: {
        publicId: true,
        page: true,
        section: true,
        technicalSource: { select: { title: true, version: true } },
      },
    });
    return chunks.map((c) => ({
      publicId: c.publicId,
      page: c.page,
      section: c.section,
      title: c.technicalSource!.title,
      version: c.technicalSource!.version,
    }));
  }

  create(data: NewAssistantQuery) {
    return this.prisma.assistantQuery.create({
      data: { ...data, inputType: 'TEXT' },
    });
  }

  findByPublicId(publicId: string) {
    return this.prisma.assistantQuery.findUnique({ where: { publicId } });
  }

  async choose(id: bigint, productId: bigint) {
    await this.prisma.assistantQuery.updateMany({
      where: { id, chosenProductId: null },
      data: { chosenProductId: productId, updatedAt: new Date() },
    });
    return this.prisma.assistantQuery.findUniqueOrThrow({ where: { id } });
  }

  list(skip: number, take: number) {
    return this.prisma.assistantQuery.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }
}
