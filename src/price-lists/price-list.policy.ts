import { Policy } from '@nestjs/authorization';
import type { AuthUser } from '../auth/auth.repository.js';

@Policy()
export class PriceListPolicy {
  write(user: AuthUser | null): boolean {
    return !!user && user.permissions.includes('price_list.write');
  }
}
