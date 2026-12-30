import { randomUUID } from 'node:crypto';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { AuthenticationEvents } from '@nestjs/authentication';
import type { Subscription } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Listens for `refresh-token-reused` events emitted by `TokenService`, logs a warning
 * with `userId` and `familyId` (never the raw token), and writes an `AuditLog` entry.
 */
@Injectable()
export class RefreshTokenReuseListener implements OnModuleInit {
  private readonly logger = new Logger(RefreshTokenReuseListener.name);
  private subscription?: Subscription;
  private readonly pending = new Set<Promise<void>>();

  constructor(
    private readonly events: AuthenticationEvents,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    // The audit rows need the database: drain right before Prisma disconnects, after the HTTP server closed.
    this.prisma.beforeDisconnect?.(() => this.drain());
    this.subscription = this.events.events$.subscribe((event) => {
      if (event.type !== 'refresh-token-reused') return;
      const { userId, tokenFamilyId } = event;
      this.logger.warn(
        `Refresh token reuse detected (userId=${userId}, familyId=${tokenFamilyId})`,
      );
      const task = this.recordAudit(userId, tokenFamilyId).finally(() => {
        this.pending.delete(task);
      });
      this.pending.add(task);
    });
  }

  /** Stops listening and waits for the audit rows still being written. */
  async drain(): Promise<void> {
    this.subscription?.unsubscribe();
    await Promise.allSettled([...this.pending]);
  }

  private async recordAudit(userPublicId: string, familyId: string): Promise<void> {
    try {
      const user = await this.prisma.user.findUnique({
        where: { publicId: userPublicId },
        select: { id: true },
      });
      await this.prisma.auditLog.create({
        data: {
          userId: user?.id ?? null,
          action: 'REFRESH_TOKEN_REUSED',
          entityName: 'User',
          entityPublicId: userPublicId,
          newValues: { familyId },
          reason: 'Refresh token reuse detected',
          traceId: randomUUID(),
        },
      });
    } catch (error) {
      this.logger.error(
        `Failed to write AuditLog for refresh token reuse (userId=${userPublicId}, familyId=${familyId}): ${(error as Error).message}`,
      );
    }
  }
}
