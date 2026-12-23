import { randomBytes } from 'node:crypto';
import { PasswordHasher } from '@nestjs/authentication';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { notFoundError } from '../common/errors.js';
import { TransactionService } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import { parseDurationMs } from '../config/env.validation.js';
import { Prisma, type User } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { RbacService } from '../rbac/rbac.service.js';
import { AUTH_REPOSITORY, type AuthRepository } from './auth.repository.js';
import {
  AuthService,
  EMAIL,
  hashVerificationToken,
  USERNAME,
} from './auth.service.js';
import {
  STAFF_USERS_REPOSITORY,
  type StaffUsersRepository,
} from './staff-users.repository.js';

export interface CreateStaffUser {
  username?: string | null;
  email?: string | null;
  fullName?: string | null;
  roleCodes?: string[] | null;
}

export interface CreatedStaffUser {
  user: User;
  invitationSent: boolean;
}

/** How long the invitation link lasts unless STAFF_INVITATION_TTL says otherwise. */
export const DEFAULT_STAFF_INVITATION_TTL = '72h';
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const conflict = (field: string, message: string) =>
  new GraphQLError(message, {
    extensions: { code: 'CONFLICT', details: { field } },
  });

/**
 * Staff accounts (PL-16). An administrator creates the account with its roles in one step: it is
 * active at once, the employee gets a link to choose a password (nobody else knows it), and the
 * creation is audited. Deactivating ends every session of the user and is audited with its reason.
 * Customers sign themselves up (register); this is only for internal users.
 */
@Injectable()
export class StaffUsersService {
  private readonly invitationTtlMs: number;

  constructor(
    @Inject(STAFF_USERS_REPOSITORY) private readonly repo: StaffUsersRepository,
    @Inject(AUTH_REPOSITORY) private readonly accounts: AuthRepository,
    private readonly hasher: PasswordHasher,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly auth: AuthService,
    @Optional() private readonly rbac?: RbacService,
    @Optional() config?: ConfigService,
  ) {
    this.invitationTtlMs = parseDurationMs(
      config?.get<string | number>('STAFF_INVITATION_TTL') ??
        DEFAULT_STAFF_INVITATION_TTL,
      'STAFF_INVITATION_TTL',
    );
  }

  async create(
    input: CreateStaffUser,
    actor: AuditActor,
  ): Promise<CreatedStaffUser> {
    const username = text('username', input.username, 50).toLowerCase();
    const email = text('email', input.email, 150).toLowerCase();
    const fullName = text('fullName', input.fullName, 200);
    if (!USERNAME.test(username)) throw validationError('username', 'INVALID');
    if (!EMAIL.test(email)) throw validationError('email', 'INVALID');
    const codes = [
      ...new Set(
        (input.roleCodes ?? []).map((c) => c.trim().toUpperCase()).filter(Boolean),
      ),
    ];
    if (!codes.length) throw validationError('roleCodes', 'REQUIRED');
    const roles = await this.repo.roles(codes);
    if (roles.length !== codes.length || roles.some((r) => !r.isActive))
      throw validationError('roleCodes', 'INVALID');

    const taken = await this.accounts.findTaken(email, username);
    if (taken.email) throw conflict('email', t('errors.auth.emailTaken'));
    if (taken.username)
      throw conflict('username', t('errors.auth.usernameTaken'));

    // Nobody knows this password: the employee sets theirs through the invitation link.
    const passwordHash = await this.hasher.hash(
      randomBytes(32).toString('base64url'),
    );
    const rawToken = randomBytes(32).toString('base64url');
    const now = new Date();
    const user = await this.transactions.run(async (tx) => {
      const account = await this.accounts.createAccount(
        { username, email, fullName, passwordHash },
        tx,
      );
      // The address belongs to the organization: the invitation itself proves it is reachable.
      await this.accounts.markEmailVerified(account.id, now, tx);
      await this.repo.assignRoles(
        tx,
        account.id,
        roles.map((r) => r.id),
        actor.userId,
      );
      await this.accounts.createPasswordResetToken(
        account.id,
        hashVerificationToken(rawToken),
        new Date(now.getTime() + this.invitationTtlMs),
        now,
        tx,
      );
      const created = await this.repo.findById(account.id, tx);
      await this.audit.record(
        actor,
        {
          action: 'CREATE',
          entityName: 'User',
          entityPublicId: created.publicId,
          newValues: {
            username,
            email,
            fullName,
            isActive: true,
            roles: codes,
          },
        },
        tx,
      );
      return created;
    }).catch((error: unknown) => {
      // Two administrators creating the same account at once: the unique index decides.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw conflict('email', t('errors.auth.emailTaken'));
      throw error;
    });
    const invitationSent = await this.auth.sendStaffInvitation(
      { email, fullName, username },
      rawToken,
      this.invitationTtlMs,
    );
    return { user, invitationSent };
  }

  /**
   * Activates or deactivates a user. Deactivating needs a reason, is never done on oneself, and
   * ends every open session at once; sign-in is refused while inactive. Repeating it changes nothing.
   */
  async setActive(
    input: { publicId?: string | null; active?: boolean | null; reason?: string | null },
    actor: AuditActor,
  ): Promise<User> {
    const publicId = input.publicId?.trim().toLowerCase();
    if (!publicId) throw validationError('publicId', 'REQUIRED');
    if (input.active == null) throw validationError('active', 'REQUIRED');
    const active = input.active;
    const reason = input.reason?.trim() || null;
    if (!active && !reason) throw validationError('reason', 'REQUIRED');
    if (reason && reason.length > 500) throw validationError('reason', 'INVALID');
    const found = UUID.test(publicId)
      ? await this.repo.findByPublicId(publicId)
      : null;
    if (!found) throw notFoundError();
    if (!active && found.id === actor.userId)
      throw conflict('publicId', t('errors.auth.selfDeactivation'));

    const { user, changed } = await this.transactions.run(async (tx) => {
      await this.repo.lock(tx, found.id);
      const current = await this.repo.findById(found.id, tx);
      if (current.isActive === active) return { user: current, changed: false };
      await this.repo.setActive(tx, current.id, active);
      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'User',
          entityPublicId: current.publicId,
          oldValues: { isActive: current.isActive },
          newValues: { isActive: active },
          reason,
        },
        tx,
      );
      return { user: await this.repo.findById(current.id, tx), changed: true };
    });
    if (changed && !active) await this.auth.onUserDeactivated(user.publicId);
    if (changed && active) await this.rbac?.invalidateUser(user.publicId);
    return user;
  }
}

function text(field: string, raw: string | null | undefined, max: number) {
  const value = raw?.trim() ?? '';
  if (!value) throw validationError(field, 'REQUIRED');
  if (value.length > max) throw validationError(field, 'INVALID');
  return value;
}
