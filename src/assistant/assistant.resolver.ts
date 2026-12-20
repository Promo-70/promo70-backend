import { CurrentUser } from '@nestjs/authentication';
import {
  Args,
  Context,
  ID,
  Int,
  Mutation,
  Query,
  Resolver,
} from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { requestTraceId } from '../common/audit.js';
import { AssistantQuery } from '../graphql/generated/models.js';
import { AssistantService } from './assistant.service.js';
import {
  AskAssistantInput,
  AssistantAnswer,
  AssistantConfirmation,
} from './assistant.types.js';

type GqlContext = Parameters<typeof requestTraceId>[0];

/** The parts assistant (SE-02): open to visitors; the user is read when a token is sent. */
@Resolver()
export class AssistantResolver {
  constructor(private readonly assistant: AssistantService) {}

  @Query(() => AssistantAnswer, {
    description:
      'Suggests up to 5 parts from authorized sources, or asks, abstains or falls back',
  })
  askAssistant(
    @Args('input', { type: () => AskAssistantInput }) input: AskAssistantInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.assistant.ask(input, user?.id ?? null, requestTraceId(ctx));
  }

  @Mutation(() => AssistantConfirmation, {
    description: "The customer's explicit choice of a suggested part",
  })
  confirmAssistantCandidate(
    @Args('queryId', { type: () => ID }) queryId: string,
    @Args('productId', { type: () => ID }) productId: string,
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.assistant.confirm(queryId, productId, user?.id ?? null);
  }

  @Query(() => [AssistantQuery], {
    description: 'Stored questions for staff review, newest first',
  })
  assistantQueries(
    @Args('skip', { type: () => Int, nullable: true }) skip?: number | null,
    @Args('take', { type: () => Int, nullable: true }) take?: number | null,
  ) {
    return this.assistant.list(skip, take);
  }
}
