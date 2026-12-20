import { Field, InputType } from '@nestjs/graphql';

@InputType({ description: 'New value of a business parameter (PL-17)' })
export class UpdateSystemParameterInput {
  @Field({ description: 'One of the keys listed by systemParameters' })
  key: string;

  @Field({
    description:
      'Value as text: an integer, an amount with up to 2 decimals or JSON, as the key requires',
  })
  value: string;

  @Field({ description: 'Why it changes; stored in the audit log' })
  reason: string;
}
