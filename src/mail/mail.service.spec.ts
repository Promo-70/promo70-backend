import { Logger } from '@nestjs/common';
import type { Mailer } from '@nestjs/mail';
import { MailService } from './mail.service.js';

describe('MailService', () => {
  it('renders the Spanish email-verification template and sends it via Mailer', async () => {
    const mailer = { send: vi.fn().mockResolvedValue({ id: 'msg-1' }) };
    const service = new MailService(mailer as unknown as Mailer);

    const sent = await service.send({
      to: 'cliente@example.com',
      template: 'email-verification',
      context: {
        fullName: 'María <Admin>',
        verificationUrl: 'https://karsys.example.com/confirmar-correo?token=secret-token-123',
        expiresInLabel: '24 horas',
      },
    });

    expect(sent).toBe(true);
    expect(mailer.send).toHaveBeenCalledTimes(1);
    const [payload] = mailer.send.mock.calls[0];
    expect(payload.to).toBe('cliente@example.com');
    expect(payload.subject).toBe('Confirma tu correo electrónico en Karsys');
    expect(payload.text).toContain('https://karsys.example.com/confirmar-correo?token=secret-token-123');
    expect(payload.text).toContain('24 horas');
    // SafeHtml escapes HTML entities in user-supplied fullName
    expect(String(payload.html)).toContain('María &lt;Admin&gt;');
  });

  it('renders the Spanish password-reset template and sends it via Mailer', async () => {
    const mailer = { send: vi.fn().mockResolvedValue({ id: 'msg-2' }) };
    const service = new MailService(mailer as unknown as Mailer);

    const sent = await service.send({
      to: 'cliente@example.com',
      template: 'password-reset',
      context: {
        fullName: 'Carlos',
        resetUrl: 'https://karsys.example.com/restablecer-contrasena?token=reset-tok-1',
        expiresInLabel: '30 minutos',
      },
    });

    expect(sent).toBe(true);
    const [payload] = mailer.send.mock.calls[0];
    expect(payload.subject).toBe('Restablece tu contraseña en Karsys');
    expect(payload.text).toContain('30 minutos');
    expect(payload.text).toContain('reset-tok-1');
  });

  it('never throws on transport failure and never logs the verification link or token', async () => {
    const secretUrl = 'https://karsys.example.com/confirmar-correo?token=super-secret-xyz';
    const mailer = {
      send: vi.fn().mockRejectedValue(new Error(`SMTP rejected message containing ${secretUrl}`)),
    };
    const errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    try {
      const service = new MailService(mailer as unknown as Mailer);
      const sent = await service.send({
        to: 'cliente@example.com',
        template: 'email-verification',
        context: {
          fullName: 'Carlos',
          verificationUrl: secretUrl,
          expiresInLabel: '24 horas',
        },
      });

      expect(sent).toBe(false);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      const logged = errorSpy.mock.calls.map((args) => args.join(' ')).join(' ');
      expect(logged).toContain('email-verification');
      expect(logged).not.toContain(secretUrl);
      expect(logged).not.toContain('super-secret-xyz');
    } finally {
      errorSpy.mockRestore();
    }
  });
});
