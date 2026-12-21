import { Injectable, Logger } from '@nestjs/common';
import { Mailer } from '@nestjs/mail';
import type { MailTemplateName, SendMailInput } from './mail.types.js';
import { renderMailTemplate } from './templates/index.js';

/**
 * Application mail facade over `@nestjs/mail`.
 * Never throws delivery failures to callers and never logs links or tokens.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly mailer: Mailer) {}

  async send<T extends MailTemplateName>(input: SendMailInput<T>): Promise<boolean> {
    try {
      const { subject, html, text } = renderMailTemplate(input.template, input.context);
      await this.mailer.send({
        to: input.to,
        subject,
        html,
        text,
      });
      return true;
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      // Log only template and error class (never the context, link, or token).
      this.logger.error(`Failed to send mail (template=${input.template}, error=${reason})`);
      return false;
    }
  }
}
