import { Policy } from '@nestjs/authorization';
import type { AuthUser } from '../auth/auth.repository.js';

@Policy()
export class CatalogPolicy {
  write(user: AuthUser | null): boolean {
    return !!user && user.permissions.includes('catalog.write');
  }
}
