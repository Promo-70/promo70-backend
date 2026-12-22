<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

Requirements: Node 26 and pnpm 12.25.1 (or Nix, below), and PostgreSQL 18 with pgvector (or Docker, below).

```bash
$ cp .env.example .env        # then set AUTH_ACCESS_TOKEN_KEY (openssl rand -base64 48)
$ pnpm install
$ pnpm db:migrate:deploy      # apply migrations to DATABASE_URL
$ pnpm db:seed                # optional demo data
```

### Database and API with Docker (development)

```bash
$ docker compose up -d db     # PostgreSQL 18 + pgvector on localhost:5432 (matches .env.example)
$ docker compose up           # database + API in watch mode on http://localhost:3000
$ docker compose exec api pnpm db:seed
$ docker compose up -d minio minio-init   # file storage only: S3 API on :9000, console on http://localhost:9001
```

Files (technical sources, SE-04) go to an S3-compatible bucket: MinIO locally, Cloudflare R2 in shared environments. The `.env.example` values match the `minio` service (user `karsys`, password `karsys-secret`, bucket `karsys-files`).

### Development shell with Nix

`flake.nix` provides Node 26, pnpm 12.25.1 (installed in `.nix/`), the PostgreSQL 18 client, openssl, and MinIO with its client `mc`. Without Docker, `minio-dev` starts MinIO on :9000 with the bucket of `.env.example` (data in `.nix/minio`). Flakes must be enabled once, in `~/.config/nix/nix.conf` (or `/etc/nix/nix.conf`):

```
experimental-features = nix-command flakes
```

Then `nix develop`, or with [direnv](https://direnv.net) run `direnv allow` once: `.envrc` loads the shell and `.env` when you enter the folder. Run `nix flake lock` the first time and commit `flake.lock`.

### Production image

The `Dockerfile` builds the API only; the database is external.

```bash
$ docker build -t karsys-api .
$ docker build --target migrate -t karsys-migrate .   # release step: prisma migrate deploy
$ docker run --rm -e DATABASE_URL=... karsys-migrate
$ docker run --env-file .env -e NODE_ENV=production -p 3000:3000 karsys-api
```

The container runs as `node`, answers `GET /health` (liveness) and `GET /ready` (readiness), and stops cleanly on `SIGTERM`.

## Compile and run the project

```bash
# development
$ pnpm run start

# watch mode
$ pnpm run start:dev

# production mode
$ pnpm run start:prod
```

## Run tests

```bash
# unit tests
$ pnpm run test

# e2e tests
$ pnpm run test:e2e

# test coverage
$ pnpm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ pnpm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

### Redis in Coolify (RBAC permission cache & refresh tokens)

In production (`NODE_ENV=production`), `REDIS_URL` is **required** so all API instances share the RBAC permission cache and persist rotating refresh tokens (`auth:rt:*`).

**Mandatory Redis settings for production** (already configured in `docker-compose.yml` for local development):
- `maxmemory-policy noeviction` — **required** so Redis never evicts refresh-token revocation markers (`auth:rt:revoked:*`), which would allow a stolen token to work again.
- `appendonly yes` (AOF persistence) — ensures a Redis restart does not wipe active sessions and sign every user out.

1. In Coolify, open your project/environment and click **+ New → Database → Redis** (keep it inside the same Docker network as the API; do not expose port `6379` publicly).
2. In the Redis resource's **Custom Redis Configuration** (or startup command), ensure:
   ```conf
   maxmemory-policy noeviction
   appendonly yes
   ```
3. In the Redis resource settings, copy the **Redis URL (internal)** — for example:
   ```text
   redis://default:<PASSWORD>@<REDIS_SERVICE_NAME>:6379
   ```
   *(If Coolify provides `REDIS_USERNAME` and `REDIS_PASSWORD` separately, you can either embed them in `REDIS_URL` or set `REDIS_HOST`, `REDIS_PORT`, `REDIS_USERNAME`, and `REDIS_PASSWORD` on the API service.)*
4. On the API service in Coolify, add:
   ```env
   REDIS_URL=redis://default:<PASSWORD>@<REDIS_SERVICE_NAME>:6379
   RBAC_CACHE_TTL=600
   AUTH_REFRESH_TOKEN_TTL=30d
   AUTH_REFRESH_TOKEN_ABSOLUTE_TTL=90d
   ```
5. Redeploy the API and verify `GET /ready` returns `200 OK` with `"redis": { "status": "up" }`.

### Transactional Email (Resend SMTP & Email Verification)

The API sends confirmation emails through `@nestjs/mail` (`src/mail/`):

- **Development / local:** Leave `MAIL_HOST` empty to use `LogMailTransport({ body: false })` — no real emails are sent, and confirmation links/tokens are never written to logs.
- **Production (`NODE_ENV=production`):** `MAIL_HOST`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM`, and `WEB_PUBLIC_URL` are **required**. With Resend SMTP:
  ```env
  MAIL_HOST=smtp.resend.com
  MAIL_PORT=465
  MAIL_USER=resend
  MAIL_PASSWORD=<RESEND_API_KEY>
  MAIL_FROM="Karsys <no-reply@your-verified-domain.com>"
  WEB_PUBLIC_URL=https://app.your-domain.com
  EMAIL_VERIFICATION_PATH=/confirmar-correo
  EMAIL_VERIFICATION_TTL=24h
  EMAIL_RESEND_COOLDOWN=60s
  PASSWORD_RESET_PATH=/restablecer-contrasena
  PASSWORD_RESET_TTL=30m
  PASSWORD_RESET_COOLDOWN=60s
  ```

## Observability

In production applications, observability is essential for understanding how your system behaves, detecting issues early, and maintaining reliable performance.

[NestJS Observe](https://observe.nestjs.com) automatically instruments your NestJS application, giving you deep visibility into your system with minimal setup:

- **Distributed tracing:** Follow requests across services and understand how they flow through your system.
- **Waterfall analysis:** Visualize request execution and identify slow operations, bottlenecks, and unexpected delays.
- **Performance analysis:** Analyze application performance in real time and quickly pinpoint areas that need optimization.
- **Metrics:** Track key application and infrastructure metrics to understand system health and performance trends.
- **Logging:** Centralize and correlate logs with traces and other telemetry to make debugging easier.
- **Error tracking:** Detect errors quickly and investigate their root causes with the surrounding context.
- **SLA monitoring:** Track service-level objectives and identify when your application is approaching or exceeding defined thresholds.
- **Alarms and alerts:** Set up alerts for critical errors, performance degradation, SLA violations, and other anomalies so your team can react quickly.

To add it to this project, run this and approve the code it prints at [observe.nestjs.com/link](https://observe.nestjs.com/link) - signing up for free if you have no account:

```bash
$ npx @nestjs/observe link
```

It installs `@nestjs/observe`, wires it into `AppModule` and `main.ts`, and writes the app key and secret into `.env`, which every `nest start` script (`start`, `start:dev`, `start:debug`) then loads. In production, set `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` in the environment instead.

Or do it by hand:

```bash
$ pnpm install @nestjs/observe
```

Then follow the [setup guide](https://docs.nestjs.com/observability/sdk) - it takes a single import and an app key.

The free plan needs no payment details and covers 300,000 events a month. You can also browse the [live demo](https://www.observe-demo.nestjs.com/dashboard) first - the whole dashboard over a busy service's data, with nothing to install.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Auto-instrument your application with [NestJS Observe](https://observe.nestjs.com). Distributed tracing, metrics, and logging made easy. Error tracking and performance monitoring for your NestJS applications.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
