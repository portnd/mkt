import { AppError, ok, type UserId } from '@agency-os/kernel';
import type {
  ContentIdeasPort,
  ContentProductionHelperPort,
  ContentProductionPort,
  AuthenticatedHelperCaller,
  HelperCaller,
  HelperPresenceDto,
  WaitingJobDto,
  ContentWorkshopPort,
  IdeaBoardDto,
  ProductionJobDto,
  ProductionPlanDto,
} from '../src/ports.js';

export const JOB_1 = '00000000-0000-7000-8000-0000000000d1';

export const planDto = (): ProductionPlanDto => ({
  format: 'thing from life',
  message: 'สีเจล 750',
  idea: 'ใบเสร็จที่พิมพ์ออกมาแล้วหยุดที่ 750',
  rejected: ['ปฏิทิน: ซ้ำกับงานเดิม', 'กล่องของขวัญ: ใช้ไปแล้ว'],
  look: { ground: '#fbe571', typeface: 'Martian Mono', motion: 'prints', opening: 'a receipt' },
  material: ['pictures/hand.jpg: the shop'],
  facts: [{ says: '750 บาท', source: 'brand profile' }],
});

export const productionJobDto = (overrides: Partial<ProductionJobDto> = {}): ProductionJobDto => ({
  id: JOB_1,
  brandId: '00000000-0000-7000-8000-0000000000b1',
  itemId: '00000000-0000-7000-8000-0000000000c1',
  kind: 'fix',
  style: 'cutout-poster',
  basis: 'template',
  status: 'working',
  attempt: 1,
  note: 'ตัดคลิป',
  steps: [{ at: '2026-12-18T03:20:00.000Z', note: 'ตัดคลิป' }],
  requestedAt: '2026-12-18T03:00:00.000Z',
  takenAt: '2026-12-18T03:10:00.000Z',
  ...overrides,
});

/** An order for ideas: it has no item, no style and no basis. */
export function ideasJobDto(overrides: Partial<ProductionJobDto> = {}): ProductionJobDto {
  const {
    itemId: _none,
    style: _noStyle,
    basis: _noBasis,
    ...job
  } = productionJobDto({ kind: 'ideas', ...overrides });
  return job;
}

export const IDEA_1 = '00000000-0000-7000-8000-0000000000e1';

export const ideaBoardDto = (): IdeaBoardDto => ({
  batch: {
    id: '00000000-0000-7000-8000-0000000000e0',
    createdAt: '2026-12-18T02:00:00.000Z',
    learned: { worked: ['คลิปก่อนและหลัง'], notWorked: [], gaps: ['ยังไม่มีข้อมูลโฆษณา'] },
    groups: [
      {
        name: 'คนทำงานออฟฟิศ',
        ideas: [
          {
            id: IDEA_1,
            audience: 'b2c',
            title: 'เล็บสุภาพไปประชุมได้',
            hook: 'เล็บแบบไหนใส่สูทแล้วสวย',
            reason: 'โพสต์เล็บเรียบได้คนทักมากกว่า',
            brief: 'คลิปสั้นจากงานจริงสามชุด',
            sources: ['https://example.com/post'],
          },
        ],
      },
    ],
  },
  research: ideasJobDto({ status: 'done' }),
});

/** Scripted ideas that record their calls; `next` fails the next call once. */
export function fakeContentIdeas() {
  const port = {
    calls: [] as { method: keyof ContentIdeasPort; args: unknown[] }[],
    next: undefined as { ok: false; error: AppError } | undefined,
    found: ideaBoardDto(),
  };
  const answer = <T>(method: keyof ContentIdeasPort, args: unknown[], value: T) => {
    port.calls.push({ method, args });
    const failure = port.next;
    port.next = undefined;
    return Promise.resolve(failure ?? ok(value));
  };
  const methods: ContentIdeasPort = {
    weekly: (...args) => answer('weekly', args, { enabled: false }),
    setWeekly: (...args) =>
      answer('setWeekly', args, { enabled: args[2], changedAt: '2026-12-18T03:00:00.000Z' }),
    board: (...args) => answer('board', args, port.found),
    research: (...args) => answer('research', args, ideasJobDto()),
    cancelResearch: (...args) =>
      answer('cancelResearch', args, ideasJobDto({ status: 'cancelled' })),
    save: (...args) => answer('save', args, { saved: 3 }),
    order: (...args) => answer('order', args, [productionJobDto({ kind: 'make' })]),
  };
  return Object.assign(port, methods);
}

/** A scripted production queue that records its calls; `next` fails the next call once. */
export function fakeContentProduction() {
  const port = {
    calls: [] as { method: keyof ContentProductionPort; args: unknown[] }[],
    next: undefined as { ok: false; error: AppError } | undefined,
    /** What `state` and `take` find. */
    job: productionJobDto() as ProductionJobDto | null,
  };
  const answer = <T>(method: keyof ContentProductionPort, args: unknown[], value: T) => {
    port.calls.push({ method, args });
    const failure = port.next;
    port.next = undefined;
    return Promise.resolve(failure ?? ok(value));
  };
  const methods: ContentProductionPort = {
    queue: (...args) => answer('queue', args, [productionJobDto()]),
    state: (...args) => answer('state', args, port.job),
    order: (...args) => answer('order', args, productionJobDto()),
    cancel: (...args) => answer('cancel', args, productionJobDto({ status: 'cancelled' })),
    take: (...args) => answer('take', args, port.job),
    report: (...args) => answer('report', args, productionJobDto()),
    plan: (...args) => answer('plan', args, productionJobDto({ plan: planDto() })),
    keepAsTemplate: (...args) =>
      answer(
        'keepAsTemplate',
        args,
        productionJobDto({
          kind: 'template',
          template: { title: 'ถาม-ตอบราคา', use: 'กังวลเรื่องราคา', group: 'hook' },
        }),
      ),
    finishLearning: (...args) =>
      answer('finishLearning', args, productionJobDto({ kind: 'learn', status: 'done' })),
    finishTemplate: (...args) =>
      answer(
        'finishTemplate',
        args,
        productionJobDto({
          kind: 'template',
          status: 'done',
          template: { title: 'ถาม-ตอบราคา', use: 'กังวลเรื่องราคา', group: 'hook', name: 'price' },
        }),
      ),
  };
  return Object.assign(port, methods);
}

export const SHA = 'a'.repeat(64);

/** Scripted workshops that record their calls; `next` fails the next call once. */
export function fakeContentWorkshop() {
  const port = {
    calls: [] as { method: keyof ContentWorkshopPort; args: unknown[] }[],
    next: undefined as { ok: false; error: AppError } | undefined,
    /** Whether a ticket opens. */
    valid: true,
    /** Whether the stored copy of a picture or clip is lost. */
    lost: false,
    received: '',
  };
  const answer = <T>(method: keyof ContentWorkshopPort, args: unknown[], value: T) => {
    port.calls.push({ method, args });
    const failure = port.next;
    port.next = undefined;
    return Promise.resolve(failure ?? ok(value));
  };
  const file = { path: 'STANDARD.md', byteSize: 3, sha256: SHA };
  const expiresAt = '2026-12-18T03:15:00.000Z';
  const methods: ContentWorkshopPort = {
    describe: (...args) => answer('describe', args, { version: 'v1', byteSize: 9, files: [file] }),
    createDownload: (...args) =>
      answer('createDownload', args, {
        downloadUrl: 'https://api.example.com/v1/public/workshop/ticket',
        expiresAt,
        version: 'v1',
        byteSize: 9,
        files: 1,
      }),
    createUpload: (...args) =>
      answer('createUpload', args, {
        uploadUrl: 'https://api.example.com/v1/public/workshop/ticket',
        expiresAt,
      }),
    readText: (...args) => answer('readText', args, { path: file.path, sha256: SHA, text: '# x' }),
    media: (...args) =>
      answer('media', args, {
        path: 'raw/shop.mp4',
        byteSize: 10,
        sha256: SHA,
        contentType: 'video/mp4',
        open: (range?: { start: number; end: number }) =>
          Promise.resolve(
            port.lost
              ? undefined
              : (async function* () {
                  await Promise.resolve();
                  yield Buffer.from('0123456789'.slice(range?.start ?? 0, (range?.end ?? 9) + 1));
                })(),
          ),
      }),
    remove: (...args) => answer('remove', args, undefined),
    move: (...args) => answer('move', args, { ...file, path: 'templates-off/a.json' }),
    open: (...args) =>
      port.valid
        ? answer('open', args, {
            byteSize: 3,
            body: (async function* () {
              await Promise.resolve();
              yield Buffer.from('zip');
            })(),
          })
        : Promise.resolve(undefined),
    async acceptUpload(ticket, body) {
      if (!port.valid) return undefined;
      port.received = '';
      for await (const chunk of body) port.received += Buffer.from(chunk).toString('utf8');
      return answer('acceptUpload', [ticket], file);
    },
  };
  return Object.assign(port, methods);
}

export const HELPER_1 = '00000000-0000-7000-8000-0000000000f7';
/** A well-formed key the fake knows; any other is unknown. */
export const HELPER_KEY = 'k'.repeat(43);
/** Who connected HELPER_1; Claude on it acts for them (ADR 0069). */
export const HELPER_OWNER = '00000000-0000-7000-8000-0000000000f8' as UserId;

export const helperPresenceDto = (): HelperPresenceDto => ({
  online: true,
  lastSeenAt: '2026-12-19T03:00:00.000Z',
  diskFreeGb: 120.5,
  running: 1,
  waitingJobIds: [JOB_1],
});

export const waitingJobDto = (): WaitingJobDto => ({
  id: JOB_1,
  kind: 'make',
  brandId: '00000000-0000-7000-8000-0000000000b1',
  itemId: '00000000-0000-7000-8000-0000000000c1',
  attempt: 1,
});

/**
 * Scripted helpers that record their calls; `next` fails the next call once. `wait` answers what
 * `arrive` resolves with, or no jobs when the caller goes away first.
 */
export function fakeContentProductionHelpers(tenantId: HelperCaller['tenantId']) {
  const port = {
    calls: [] as { method: keyof ContentProductionHelperPort; args: unknown[] }[],
    next: undefined as { ok: false; error: AppError } | undefined,
    /** What the key HELPER_KEY belongs to. */
    caller: {
      helperId: HELPER_1,
      tenantId,
      connectedBy: HELPER_OWNER,
    } as AuthenticatedHelperCaller,
    /** Settles a waiting question; replaced by each call to `wait`. */
    arrive: (_jobs: WaitingJobDto[]): void => {
      // Replaced by each call to `wait`.
    },
    /** Whether the last question saw its caller go away. */
    abandoned: false,
    /** Resolves when a question started waiting. */
    waiting: Promise.resolve(),
  };
  const answer = <T>(method: keyof ContentProductionHelperPort, args: unknown[], value: T) => {
    port.calls.push({ method, args });
    const failure = port.next;
    port.next = undefined;
    return Promise.resolve(failure ?? ok(value));
  };
  let started = (): void => {
    // Replaced as soon as the promise below exists.
  };
  port.waiting = new Promise((resolve) => (started = resolve));
  const methods: ContentProductionHelperPort = {
    connect: (...args) => answer('connect', args, { id: HELPER_1, name: 'Mac', token: HELPER_KEY }),
    revoke: (...args) => answer('revoke', args, undefined),
    list: (...args) =>
      answer('list', args, [
        { id: HELPER_1, name: 'Mac', createdAt: '2026-12-19T02:00:00.000Z', online: false },
      ]),
    presence: (...args) => answer('presence', args, helperPresenceDto()),
    authenticate: (token) =>
      Promise.resolve(
        token === HELPER_KEY
          ? ok(port.caller)
          : { ok: false as const, error: new AppError('UNAUTHENTICATED', 'Unknown helper') },
      ),
    wait(caller, heartbeat, options) {
      port.calls.push({ method: 'wait', args: [caller, heartbeat, options] });
      const failure = port.next;
      port.next = undefined;
      if (failure) return Promise.resolve(failure);
      return new Promise((resolve) => {
        port.abandoned = false;
        port.arrive = (jobs) => {
          resolve(ok(jobs));
        };
        options.signal.addEventListener('abort', () => {
          port.abandoned = true;
          resolve(ok([]));
        });
        started();
        port.waiting = new Promise((next) => (started = next));
      });
    },
    progress: (...args) => answer('progress', args, { added: true }),
  };
  return Object.assign(port, methods);
}
