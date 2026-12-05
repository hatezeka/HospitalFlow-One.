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

```bash
$ npm install
```

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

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
$ npm install @nestjs/observe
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

## Engineering Package 01

Në zhvillim, kopjo .env.example në .env dhe plotëso vlerat për mjedisin tënd.
Aplikacioni lexon konfigurimin nga direktoria backend. Variablat e procesit
kanë përparësi ndaj skedarit. Prodhimi merr konfigurimin vetëm nga procesi.
Porta e parazgjedhur është 3000. Konfigurimi i pavlefshëm ndal nisjen me
emrin e variablës përkatëse. Për testim, cakto NODE_ENV=test nga procesi.
Konfigurimi lexon .env.test dhe kërkon TEST_DATABASE_URL në loopback me
emër databaze që përfundon në _test dhe SUPABASE_URL në loopback. Testet automatike përdorin konfigurim
fiktiv dhe simulojnë kërkesat në PostgreSQL dhe verifikimin në Supabase.

npm run prisma:generate rigjeneron klientin nga skema dhe npm run prisma:validate
verifikon skemën. Të dyja punojnë pa kredenciale kur variablat për migrime
mungojnë. Skriptet për build, test dhe test:e2e gjenerojnë klientin automatikisht.
Për komandat e migrimit përdoret MIGRATION_DATABASE_URL, ose TEST_DATABASE_URL
kur NODE_ENV=test. Shih [strategjinë e migrimeve](prisma/migrations/README.md).

GET /health ruan përgjigjen e liveness. GET /health/ready kryen SELECT 1
me afat 1.5 sekonda dhe kthen HTTP 503 në rast dështimi ose skadimi.
Pool-i hap lidhje sipas kërkesës dhe mbyllet gjatë fikjes së NestJS.
DatabaseService.transaction merr një callback me klientin e transaksionit
Prisma. Prisma kryen commit kur callback përfundon dhe rollback kur dështon.
Nëse një operacion dështon, thirrësi duhet të kthejë një përgjigje të sigurt
dhe të shmangë dërgimin e gabimit të driver-it te klienti.

### Regjistri i verifikimit

| Kontrolli | Rezultati | Kodi i daljes |
| --- | --- | --- |
| Backend build | Passed | 0 |
| Testet unitare | Passed, 20/20 | 0 |
| Testet E2E me PostgreSQL të simuluar | Passed, 5/5 | 0 |
| Backend lint | Passed | 0 |
| Mobile TypeScript | Passed | 0 |
| Gjenerimi i klientit dhe validimi Prisma | Passed | 0 |
| PostgreSQL 18 i izoluar, readiness dhe commit/rollback | Passed | 0 |
| Git diff --check | Passed | 0 |
| npm audit | Failed, 2 low, 3 moderate, 5 high | 1 |
| npm audit --omit=dev | Failed, 3 high në zinxhirin Prisma CLI | 1 |
| Rrjedha mobile në telefon dhe Supabase ekzistuese | Not Tested | — |

Testi real përdori një instancë PostgreSQL 18 të përkohshme në loopback.
Krijoi një databazë testimi dhe verifikoi HTTP 200 te readiness, ruajtjen
pas commit dhe mungesën e ndryshimit pas rollback. Nuk u aplikuan migrime.
Auditimi i varësive raporton GHSA-7589-6fvf-x4pw në effect nëpërmjet
@prisma/config. npm propozon një kthim madhor në Prisma 6.12.0.
